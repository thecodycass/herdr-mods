// Meeting participants that type: LLM command-line tools run on this Mac on your own logins,
// one read-only turn at a time. Which ones exist, and their model and effort, come from settings ("llms").
import { spawn, execFile } from "node:child_process";
import fs from "node:fs";

export const TURN_TIMEOUT_MS = 180000;

// The command for one turn. The prompt goes on stdin where the tool reads it, else as an argument.
// machine: run it there (null = this Mac), through `hc exec --on`, in that machine's login shell
// so the tool is found where it's installed.
export function buildCommand(llm, prompt, cwd, machine = null) {
  const c = localCommand(llm, prompt, cwd);
  if (!machine) return c;
  return {
    cmd: "hc", stdin: c.stdin, remote: true,
    args: ["exec", "--on", machine, "--cwd", cwd, "--timeout", String(Math.round(TURN_TIMEOUT_MS / 1000)), ...(c.stdin != null ? ["-i"] : []),
      "--", "bash", "-lc", 'exec "$@"', "_", c.cmd, ...c.args],
  };
}

function localCommand(llm, prompt, cwd) {
  if (llm.kind === "claude") {
    return {
      cmd: llm.command ?? "claude", stdin: prompt,
      args: ["-p", "--output-format", "json", "--model", llm.model, ...(llm.effort ? ["--effort", llm.effort] : []),
        "--tools", "Read,Grep,Glob", "--no-session-persistence", "--strict-mcp-config", "--disable-slash-commands"],
    };
  }
  if (llm.kind === "codex") {
    return {
      cmd: llm.command ?? "codex", stdin: null,
      args: ["exec", "--json", "-m", llm.model, ...(llm.effort ? ["-c", `model_reasoning_effort="${llm.effort}"`] : []),
        "-s", "read-only", "--skip-git-repo-check", "--ephemeral", "-C", cwd, prompt],
    };
  }
  const fill = (a) => a.replaceAll("{prompt}", prompt).replaceAll("{model}", llm.model ?? "").replaceAll("{effort}", llm.effort ?? "");
  const args = (llm.args ?? ["-p", "{prompt}"]).map(fill);
  return { cmd: llm.command, args, stdin: (llm.args ?? []).some((a) => a.includes("{prompt}")) ? null : prompt };
}

const priced = (p, { input = 0, cached = 0, output = 0 }) =>
  p ? (Math.max(0, input - cached) * (p.input_per_million ?? 0) + cached * (p.cached_input_per_million ?? 0) + output * (p.output_per_million ?? 0)) / 1e6 : null;

// What a turn said and used: { text, usage: { input, output, cached }, api_cost (dollars or null), error }.
export function parseOutput(llm, stdout) {
  const empty = { input: 0, output: 0, cached: 0 };
  if (llm.kind === "claude") {
    let j;
    try { j = JSON.parse(stdout); } catch { return { text: "", usage: empty, api_cost: null, error: "Claude's answer wasn't JSON" }; }
    const u = j.usage ?? {};
    const cached = (u.cache_read_input_tokens ?? 0);
    const usage = { input: (u.input_tokens ?? 0) + cached + (u.cache_creation_input_tokens ?? 0), output: u.output_tokens ?? 0, cached };
    return { text: String(j.result ?? "").trim(), usage, api_cost: typeof j.total_cost_usd === "number" ? j.total_cost_usd : null, error: j.is_error ? String(j.result ?? "error") : null };
  }
  if (llm.kind === "codex") {
    const usage = { ...empty };
    let text = "", error = null;
    for (const line of stdout.split("\n")) {
      let e;
      try { e = JSON.parse(line); } catch { continue; }
      if (e.type === "item.completed" && e.item?.type === "agent_message") text = String(e.item.text ?? "").trim();
      if (e.type === "turn.completed" && e.usage) { usage.input += e.usage.input_tokens ?? 0; usage.cached += e.usage.cached_input_tokens ?? 0; usage.output += e.usage.output_tokens ?? 0; }
      if (e.type === "turn.failed" || e.type === "error") {
        const raw = e.error?.message ?? e.message ?? "failed";
        try { error = JSON.parse(raw).error?.message ?? raw; } catch { error = raw; }
      }
    }
    return { text, usage, api_cost: priced(llm.prices, usage), error: text ? null : error };
  }
  // Other tools: JSON with a response/result field, or plain text.
  try {
    const j = JSON.parse(stdout);
    const t = j.response ?? j.result ?? j.text;
    if (typeof t === "string") return { text: t.trim(), usage: empty, api_cost: null, error: j.error ? String(j.error.message ?? j.error) : null };
  } catch {}
  return { text: stdout.trim(), usage: empty, api_cost: null, error: null };
}

// Runs one turn. run is injectable for tests: ({ cmd, args, stdin, cwd, timeout }) -> { code, stdout, stderr }.
export async function askLlm(llm, prompt, { cwd, machine = null, run = runCommand, timeout = TURN_TIMEOUT_MS } = {}) {
  const c = buildCommand(llm, prompt, cwd, machine);
  const r = await run({ ...c, cwd: machine ? undefined : cwd, timeout: machine ? timeout + 15000 : timeout });
  const out = parseOutput(llm, r.stdout ?? "");
  if (!out.error && r.code !== 0 && !out.text) out.error = `${(r.stderr || `exited with ${r.code}`).trim().split("\n").slice(-3).join(" ")}${machine ? ` (on ${machine})` : ""}`;
  return out;
}

export function runCommand({ cmd, args, stdin, cwd, timeout }) {
  return new Promise((resolve) => {
    let stdout = "", stderr = "", done = false;
    if (cwd && !fs.existsSync(cwd)) return resolve({ code: 127, stdout: "", stderr: `the folder ${cwd} isn't there` });
    let child;
    try { child = spawn(cmd, args, { cwd, stdio: ["pipe", "pipe", "pipe"] }); }
    catch (e) { return resolve({ code: 127, stdout: "", stderr: e.message }); }
    const finish = (r) => { if (!done) { done = true; clearTimeout(timer); resolve(r); } };
    const timer = setTimeout(() => { try { child.kill("SIGTERM"); } catch {} finish({ code: 124, stdout, stderr: `${stderr}\ntimed out after ${Math.round(timeout / 1000)}s` }); }, timeout);
    child.stdout.on("data", (d) => { stdout += d; });
    child.stderr.on("data", (d) => { stderr += d; });
    child.on("error", (e) => finish({ code: 127, stdout, stderr: e.message }));
    child.on("close", (code) => finish({ code: code ?? 1, stdout, stderr }));
    child.stdin.on("error", () => {});
    child.stdin.end(stdin ?? "");
  });
}

// Which LLMs are installed on this Mac: [{ id, name, model, effort, efforts, installed }].
export async function installedLlms(llms, which = whichCommand) {
  return Promise.all(Object.entries(llms ?? {}).map(async ([id, l]) => ({
    id, name: l.name ?? id, model: l.model ?? null, effort: l.effort ?? null, efforts: l.efforts ?? null, installed: l.command ? await which(l.command) : false,
  })));
}

export const whichCommand = (cmd) => new Promise((resolve) => execFile("/usr/bin/which", [cmd], (err) => resolve(!err)));
