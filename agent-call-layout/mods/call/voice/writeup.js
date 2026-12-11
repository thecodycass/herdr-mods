// The write-up when a meeting ends: Grok fills in the template's Markdown files from the transcript.
// It fills the formats in; it doesn't invent its own layout.
import { transcriptMd, addGrokUsage, day, mmss } from "./meeting.js";

export const WRITE_UP_TIMEOUT_MS = 90000;

export function writeUpPrompt(m, formats) {
  return [
    `Write the files for this "${m.template}" meeting, held ${day(m.startedAt)}, ${mmss(m.endedAt - m.startedAt)} long.`,
    "Fill in each format below with what the transcript actually says. Keep each format's headings and line shapes exactly; replace the <placeholders>; drop example lines that don't apply. Don't add sections. If nothing fits a section, write '- None'.",
    'Answer with JSON only, no code fence: {"files": {"<file name>": "<the whole file>"}} with every file below.',
    ...Object.entries(formats).flatMap(([name, text]) => [`<format file="${name}">`, text.trim(), "</format>"]),
    "<transcript>",
    transcriptMd(m),
    "</transcript>",
  ].join("\n");
}

// The files from Grok's answer: only the ones asked for, only text.
export function parseWriteUp(text, formats) {
  const raw = String(text ?? "").trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  const start = raw.indexOf("{"), end = raw.lastIndexOf("}");
  const j = JSON.parse(start >= 0 ? raw.slice(start, end + 1) : raw);
  const files = {};
  for (const name of Object.keys(formats)) if (typeof j?.files?.[name] === "string" && j.files[name].trim()) files[name] = j.files[name];
  if (!Object.keys(files).length) throw new Error("the write-up had none of the files");
  return files;
}

// chat: a fresh provider chat (no tools). Adds its usage as "Grok (write-up)". Returns { file: text }.
export async function writeUp({ chat, meeting, formats, timeout = WRITE_UP_TIMEOUT_MS }) {
  chat.start({ instructions: "You write a meeting's files from its transcript, in the formats given, accurately and briefly.", tools: [] });
  let timer;
  const r = await Promise.race([
    chat.send(writeUpPrompt(meeting, formats)),
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("the write-up took too long")), timeout); }),
  ]).finally(() => clearTimeout(timer));
  addGrokUsage(meeting, { turns: 1, input: r.usage.input, output: r.usage.output, cached: r.usage.cached }, { writeUp: true });
  return parseWriteUp(r.text, formats);
}
