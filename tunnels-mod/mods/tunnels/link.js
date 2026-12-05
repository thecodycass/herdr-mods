import { exec, hc, notify } from "herdr";
import { connect, readLink } from "./tunnels.js";

// Opens a localhost link from another machine's terminal in this computer's browser, through a tunnel.
export async function handleLink({ link, source }) {
  const page = source.machine && readLink(link.url);
  if (!page) return "pass";
  try {
    const machine = JSON.parse((await hc(["machine", "ls", "--json"])).stdout).machines.find(machine => machine.name === source.machine);
    if (!machine || machine.via) throw new Error(`${source.machine} isn't connected over plain ssh`);
    const [port] = await connect({ target: machine.target, forwards: [{ port: page.port, host: "localhost", to: page.port }] }, exec);
    if (port !== page.port) notify({ title: `Opened on port ${port}`, body: `Port ${page.port} is in use on this computer` });
    await exec("open", [page.at(port)]);
  } catch (error) { notify({ title: "Tunnel not opened", body: error.message, level: "error" }); }
  return "handled";
}
