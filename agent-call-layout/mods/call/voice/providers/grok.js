// xAI's Grok: the voice agent at wss://api.x.ai/v1/realtime (the OpenAI Realtime event shapes),
// and text chat on the Responses API at https://api.x.ai/v1/responses.
const URL = "wss://api.x.ai/v1/realtime";
const CHAT_URL = "https://api.x.ai/v1/responses";
const MAX_TOOL_ROUNDS = 8;   // tool calls one message of yours can lead to, so a chat can't loop

export default function createProvider({ apiKey, config = {}, WebSocketImpl = globalThis.WebSocket }) {
  const rate = 24000;
  let ws = null, on = {}, calls = [];
  const send = (event) => { if (ws?.readyState === 1) ws.send(JSON.stringify(event)); };

  function handle(m) {
    switch (m.type) {
      case "response.output_audio.delta":
      case "response.audio.delta":
        if (m.delta) on.audio?.(Buffer.from(m.delta, "base64"));
        break;
      case "response.output_audio_transcript.done":
        if (m.transcript?.trim()) on.transcript?.("assistant", m.transcript.trim());
        break;
      case "conversation.item.input_audio_transcription.completed":
        if (m.transcript?.trim()) on.transcript?.("user", m.transcript.trim(), m.item_id ?? null);
        break;
      case "input_audio_buffer.speech_started":
        on.speechStarted?.();
        break;
      case "response.function_call_arguments.done": {
        let args = {};
        try { args = JSON.parse(m.arguments || "{}"); } catch { args = {}; }
        calls.push(m.call_id);
        on.toolCall?.({ id: m.call_id, name: m.name, args });
        break;
      }
      case "response.done":
        if (m.response?.usage) on.usage?.(normalizeUsage(m.response.usage));
        on.replyDone?.({ toolCalls: calls.splice(0) });
        break;
      case "error":
        on.error?.(m.error?.message ?? m.message ?? JSON.stringify(m));
        break;
    }
  }

  return {
    name: "grok",
    rate,
    connect({ instructions, tools, voice, on: callbacks }) {
      on = callbacks ?? {};
      const model = config.model ?? "grok-voice-latest";
      ws = new WebSocketImpl(`${URL}?model=${encodeURIComponent(model)}`, { headers: { Authorization: `Bearer ${apiKey}` } });
      return new Promise((resolve, reject) => {
        ws.onopen = () => {
          send({
            type: "session.update",
            session: {
              instructions,
              voice: voice ?? config.voice ?? "eve",
              turn_detection: { type: "server_vad" },
              audio: {
                input: { format: { type: "audio/pcm", rate }, transcription: { model: "grok-transcribe" } },
                output: { format: { type: "audio/pcm", rate } },
              },
              tools: tools.map((t) => ({ type: "function", name: t.name, description: t.description, parameters: t.parameters })),
            },
          });
          resolve();
        };
        ws.onmessage = (e) => { if (typeof e.data === "string") { try { handle(JSON.parse(e.data)); } catch {} } };
        ws.onerror = (e) => { const msg = e?.message ?? "connection error"; on.error?.(msg); reject(new Error(msg)); };
        ws.onclose = (e) => on.closed?.(e?.reason || `closed (${e?.code ?? "?"})`);
      });
    },
    sendAudio(buffer) { send({ type: "input_audio_buffer.append", audio: buffer.toString("base64") }); },
    sendText(text) {
      send({ type: "conversation.item.create", item: { type: "message", role: "user", content: [{ type: "input_text", text }] } });
      send({ type: "response.create" });
    },
    // Something Grok should know, without asking it to answer now.
    note(text) { send({ type: "conversation.item.create", item: { type: "message", role: "user", content: [{ type: "input_text", text }] } }); },
    sendToolResults(results) {
      for (const r of results) send({ type: "conversation.item.create", item: { type: "function_call_output", call_id: r.id, output: JSON.stringify(r.output) } });
      send({ type: "response.create" });
    },
    interrupt() { send({ type: "response.cancel" }); },
    close() { try { ws?.close(); } catch {} },
    _handle: handle,   // for tests
  };
}

// Token counts from either of xAI's usage shapes (Responses or Chat Completions).
export function normalizeUsage(u = {}) {
  const ticks = u.cost_in_usd_ticks, nano = u.cost_in_nano_usd;
  return {
    input: u.input_tokens ?? u.prompt_tokens ?? 0,
    output: u.output_tokens ?? u.completion_tokens ?? 0,
    cached: u.input_tokens_details?.cached_tokens ?? u.prompt_tokens_details?.cached_tokens ?? 0,
    reported_usd: typeof ticks === "number" ? ticks / 1e10 : typeof nano === "number" ? nano / 1e9 : null,
  };
}

// Text chat with Grok, no call. See providers/index.js for the interface.
export function createChat({ apiKey, config = {}, fetchImpl = globalThis.fetch, url = config.chat_url ?? CHAT_URL }) {
  const model = config.chat_model ?? "grok-4.3";
  let instructions = "", tools = [], previous = null;

  async function post(input) {
    const body = { model, input, tools: tools.map((t) => ({ type: "function", name: t.name, description: t.description, parameters: t.parameters })) };
    if (previous) body.previous_response_id = previous;
    const r = await fetchImpl(url, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` }, body: JSON.stringify(body) });
    const raw = await r.text();
    let j = null;
    try { j = JSON.parse(raw); } catch {}
    if (!r.ok || !j) throw new Error(`xAI ${r.status}: ${j?.error?.message ?? j?.error ?? raw.slice(0, 300)}`);
    previous = j.id ?? previous;
    return j;
  }

  return {
    name: "grok",
    model,
    start({ instructions: i, tools: t }) { instructions = i ?? ""; tools = t ?? []; previous = null; },
    // One message from the person. Runs Grok's tool calls through runTool until it answers.
    // Returns { text, usage: { input, output, cached, requests, reported_usd } }.
    async send(text, { runTool, onToolCall } = {}) {
      const usage = { input: 0, output: 0, cached: 0, requests: 0, reported_usd: null };
      const add = (u) => {
        const n = normalizeUsage(u);
        usage.input += n.input; usage.output += n.output; usage.cached += n.cached; usage.requests += 1;
        if (n.reported_usd != null) usage.reported_usd = (usage.reported_usd ?? 0) + n.reported_usd;
      };
      let input = previous ? [{ role: "user", content: text }] : [{ role: "system", content: instructions }, { role: "user", content: text }];
      const said = [];
      for (let round = 0; ; round++) {
        const j = await post(input);
        add(j.usage);
        const out = Array.isArray(j.output) ? j.output : [];
        for (const item of out) {
          if (item.type !== "message") continue;
          for (const c of item.content ?? []) if ((c.type === "output_text" || c.type === "text") && c.text?.trim()) said.push(c.text.trim());
        }
        const calls = out.filter((item) => item.type === "function_call");
        if (!calls.length) break;
        if (round >= MAX_TOOL_ROUNDS) { said.push("(Stopped: too many tool calls for one message.)"); break; }
        input = [];
        for (const c of calls) {
          let args = {};
          try { args = JSON.parse(c.arguments || "{}"); } catch {}
          onToolCall?.({ id: c.call_id, name: c.name, args });
          const output = runTool ? await runTool(c.name, args).catch((e) => ({ error: String(e?.message ?? e) })) : { error: "no tools" };
          input.push({ type: "function_call_output", call_id: c.call_id, output: JSON.stringify(output) });
        }
      }
      return { text: said.join("\n\n"), usage };
    },
  };
}
