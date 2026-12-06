import { exec, notify, readTextFile, run, setShared } from "herdr";
import { locate } from "./locate.js";

// Opens a file Cmd-clicked in a terminal in the Files panel.
export async function handleLink(click) {
  const { link, source } = click, on = source.machine;
  const path = await locate(click, exec);
  if (!path) {
    if (!on) return "pass";
    notify({ title: "File not found", body: `${link.raw} isn't a file on ${on}`, level: "warning" });
    return "handled";
  }
  // Images, PDFs and so on already open in their own apps on this computer.
  if (!on && !await readTextFile(path).then(text => text !== null && !text.includes("\0"), () => false)) return "pass";
  setShared("md-files.open", { path, on, line: link.line, at: Date.now() });
  run("layout.select", { stack: "panel-body", child: "files" });
  run("layout.show", { id: "panel" });
  return "handled";
}
