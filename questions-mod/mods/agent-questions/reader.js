// Runs in Node on the machine the agents are on, so it can't import the mod's other files.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { homedir } from "node:os";

const plain = text => text.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/\*\*|__|`/g, "").replace(/^\s*([-*]|\d+\.)\s+/, "").trim();

// The questions in a message. Code, quotes, tables and headings don't count.
function asked(message) {
  return message.replace(/```[\s\S]*?(```|$)/g, "").split("\n").filter(line => !/^\s*([|>]|#+ )/.test(line))
    .flatMap(line => line.split(/(?<=[.!?][*_)]*)\s+/)).filter(sentence => /\?[*_)]*$/.test(sentence)).map(plain);
}

// What happened in a saved conversation, in order: the person wrote, or the agent said or did something.
function* claude(entry) {
  if (entry.isSidechain) return;
  if ((entry.origin ?? entry.attachment?.origin)?.kind === "human") yield { person: true };
  if (entry.type !== "assistant") return;
  const { model, usage, content } = entry.message;
  if (usage) yield { model, context: usage.input_tokens + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0) };
  for (const part of content) {
    if (part.type === "text") yield { says: part.text };
    if (part.type === "tool_use") yield { works: true };
  }
}

function* codex(entry) {
  if (entry.type === "turn_context") yield { model: entry.payload.model };
  const usage = entry.payload.info?.last_token_usage;
  if (usage) yield { context: usage.total_tokens };
  if (entry.payload.type !== "item_completed") return;
  const { type, content } = entry.payload.item;
  if (type === "UserMessage") yield { person: true };
  else if (type === "AgentMessage") yield { says: content.map(part => part.text ?? "").join("") };
  else yield { works: true };
}

// The questions still open in a conversation, with the message each was in, and the agent's model and context size.
// Replying straight after a question answers it. Once the agent has carried on, a reply may be about
// something else, so the question stays.
export function summarize(conversation) {
  let open = [], model, context;
  for (const line of conversation.split("\n")) {
    let entry;
    try { entry = JSON.parse(line); } catch { continue; }
    for (const event of entry.payload ? codex(entry) : claude(entry)) {
      model = event.model ?? model;
      context = event.context ?? context;
      if (event.person) open = open.filter(question => question.passed);
      if (!event.says && !event.works) continue;
      for (const question of open) question.passed = true;
      const found = asked(event.says ?? "");
      open = open.filter(old => !found.includes(old.text));
      open.push(...found.map(text => ({ text, message: event.says, at: entry.timestamp })));
    }
  }
  return { questions: open.map(({ text, message, at }) => ({ text, message, at })), model, context };
}

function conversationOf(pid) {
  const folder = `${homedir()}/.claude`, session = `${folder}/sessions/${pid}.json`;
  if (existsSync(session)) {
    const { sessionId } = JSON.parse(readFileSync(session, "utf8"));
    return readdirSync(`${folder}/projects`).map(project => `${folder}/projects/${project}/${sessionId}.jsonl`).find(existsSync);
  }
  try { return execFileSync("lsof", ["-p", pid, "-Fn"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).match(/^n(.*\/rollout-.*\.jsonl)$/m)?.[1]; }
  catch { return undefined; }
}

export function read(pids) {
  return pids.map(pid => {
    const file = conversationOf(pid);
    return summarize(file ? readFileSync(file, "utf8") : "");
  });
}
