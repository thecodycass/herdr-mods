import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { splitMermaid, frontMatterAsCode, renderToFile } from "../mods/md-files/mermaid.js";

const kinds = markdown => splitMermaid(markdown).map(part => part.kind);
const APP = fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, "");

test("splits diagrams out of the text around them", () => {
  const parts = splitMermaid("# T\n\n```mermaid\nflowchart LR\n A --> B\n```\n\nmore\n\n~~~mermaid\nsequenceDiagram\n A->>B: hi\n~~~\n");
  assert.deepEqual(parts.map(part => part.kind), ["markdown", "mermaid", "markdown", "mermaid"]);
  assert.equal(parts[1].text, "flowchart LR\n A --> B");
});

test("leaves other code, nested examples and unclosed diagrams as text", () => {
  assert.deepEqual(kinds("```js\nx\n```\n"), ["markdown"]);
  assert.deepEqual(kinds("````markdown\n```mermaid\nflowchart LR\n A-->B\n```\n````\n"), ["markdown"]);
  assert.deepEqual(kinds("a\n```mermaid\nflowchart LR\n"), ["markdown"]);
});

test("shows front matter as code, and leaves a later --- alone", () => {
  assert.equal(frontMatterAsCode("---\nname: x\n---\n# T"), "```yaml\nname: x\n```\n# T");
  assert.equal(frontMatterAsCode("# T\n\n---\n\na\n\n---\n"), "# T\n\n---\n\na\n\n---\n");
});

function herdr({ node = true } = {}) {
  const files = new Map();
  return {
    files, appHome: APP, dir: "data/md-files", colors: { bg: "#000000", fg: "#ffffff" },
    readTextFile: async path => files.get(path) ?? null,
    writeTextFile: async (path, text) => { files.set(path, text); },
    exec: (command, args) => node
      ? new Promise(done => execFile(process.execPath, args, { maxBuffer: 8 << 20 }, (error, stdout, stderr) => done({ code: error?.code ?? 0, stdout, stderr })))
      : Promise.reject(new Error("cannot start node")),
  };
}

for (const [name, source] of Object.entries({
  flowchart: "flowchart TD\n A[Start] --> B{Ok?}\n B -->|yes| C[(DB)]",
  sequence: "sequenceDiagram\n A->>B: hi",
  class: "classDiagram\n class A\n A <|-- B",
  state: "stateDiagram-v2\n [*] --> A\n A --> [*]",
  er: "erDiagram\n U ||--o{ O : places",
  xychart: "xychart-beta\n x-axis [a,b,c]\n bar [1,2,3]",
})) test(`draws a ${name} diagram in plain colors`, async () => {
  const io = herdr(), { path, width, height } = await renderToFile(source, io);
  const svg = io.files.get(`${APP}/${path}`);
  assert.ok(width > 0 && height > 0);
  assert.match(svg, /^<svg/);
  assert.doesNotMatch(svg, /var\(|color-mix|@import/);
});

test("draws without Node, the same way", async () => {
  const [a, b] = [herdr(), herdr({ node: false })], source = "flowchart LR\n A --> B";
  const path = (await renderToFile(source, a)).path;
  await renderToFile(source, b);
  assert.equal(a.files.get(`${APP}/${path}`), b.files.get(`${APP}/${path}`));
});

test("reports a diagram type it can't draw", () => assert.rejects(renderToFile('pie\n "a": 1', herdr())));

test("the bundle runs in Herdr's script runtime", () => {
  const bundle = new URL("../mods/md-files/mermaid.bundle.js", import.meta.url).href;
  const out = execFileSync(process.execPath, ["--import", new URL("./fixtures/herdr-like-runtime.js", import.meta.url).href, "--input-type=module", "-e",
    `const { renderMermaidSVG } = await import(${JSON.stringify(bundle)}); console.log(renderMermaidSVG("flowchart TD\\n A --> B", { bg: "#000000", fg: "#ffffff" }).slice(0, 4));`], { encoding: "utf8" });
  assert.equal(out.trim(), "<svg");
});
