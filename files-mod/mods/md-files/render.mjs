import { renderMermaidSVG } from "./mermaid.bundle.js";

const [source, options] = process.argv.slice(2);
try { process.stdout.write(renderMermaidSVG(source, JSON.parse(options))); }
catch (error) {
  process.stderr.write(String(error?.message ?? error));
  process.exitCode = 1;
}
