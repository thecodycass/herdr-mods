const NAME = "[A-Za-z0-9_][A-Za-z0-9_.-]*";
const TARGET = new RegExp(`^(${NAME}@)?${NAME}$`);
const FORWARD = new RegExp(`^(?:(localhost|127\\.0\\.0\\.1|\\[::1\\]):)?(\\d+):(${NAME}|\\[[0-9a-fA-F:]+\\]):(\\d+)$`);
const LINK = /^(https?):\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?::(\d+))?([/?#].*)?$/i;

// Connects without asking anything, so a machine has to be known already and not need a password.
const SAFE = ["BatchMode=yes", "StrictHostKeyChecking=yes", "ForwardAgent=no", "ForwardX11=no", "PermitLocalCommand=no", "GatewayPorts=no",
  "ExitOnForwardFailure=yes", "ConnectTimeout=10", "ServerAliveInterval=15", "ServerAliveCountMax=4"].flatMap(option => ["-o", option]);

// The tunnel keeps running after this ends, so it can't hold on to the output.
const START = 'log=$(mktemp) && ssh "$@" </dev/null >/dev/null 2>"$log"; code=$?; cat "$log"; rm -f "$log"; exit $code';
// Only ends the process if it's still the same one. A paused process ignores the first signal until it's resumed.
const STOP = '[ "$(ps -ww -o command= -p "$1")" = "$2" ] && kill "$1" && kill -CONT "$1"';

const validPort = port => port >= 1 && port <= 65535;

// Splits up ssh's arguments the way ssh does.
function readArguments(words) {
  const options = [], rest = [];
  for (let i = 0; i < words.length && rest.length < 2; i++) {
    const word = words[i];
    if (word === "--") continue;
    if (!/^-./.test(word)) { rest.push(word); continue; }
    for (let at = 1; at < word.length; at++) {
      if (!"BbcDEeFIiJLlmOoPpQRSWw".includes(word[at])) { options.push([word[at]]); continue; }
      options.push([word[at], word.slice(at + 1) || words[++i] || ""]);
      break;
    }
  }
  return { options, target: rest[0], command: rest[1] };
}

function readForward(text) {
  const [, , port, host, to] = FORWARD.exec(text) ?? [];
  return port && validPort(+port) && validPort(+to) ? { port: +port, host, to: +to } : null;
}

// What a pasted ssh command asks for. Only these parts are used, and the command itself never runs.
export function readCommand(text) {
  const words = text.trim().replace(/^\$\s+/, "").replace(/\\\n/g, " ").split(/\s+/);
  if (words.shift() !== "ssh") throw new Error("That isn't an ssh command");
  const { options, target, command } = readArguments(words), forwards = [];
  let sshPort;
  for (const [option, value] of options) {
    if (option === "L") {
      const forward = readForward(value);
      if (!forward) throw new Error(`Can't use -L ${value}`);
      forwards.push(forward);
    } else if (option === "p" && /^\d+$/.test(value) && validPort(+value)) sshPort = +value;
    else if (!"NfTnqvC46".includes(option) && !(option === "o" && /^(ServerAlive(Interval|CountMax)|ExitOnForwardFailure|ConnectTimeout)=\w+$/.test(value))) throw new Error(`For safety, -${option}${value ? ` ${value}` : ""} isn't allowed here`);
  }
  if (command) throw new Error("It can't run a command on the other machine");
  if (!TARGET.test(target ?? "")) throw new Error("It doesn't name a machine to connect to");
  if (!forwards.length) throw new Error("It doesn't open a tunnel with -L");
  return { target, sshPort, forwards };
}

export function readLink(url) {
  const [, scheme, host, port, rest = ""] = LINK.exec(url) ?? [];
  if (!scheme || (port && !validPort(+port))) return null;
  return { port: port ? +port : scheme.toLowerCase() === "https" ? 443 : 80, at: port => `${scheme}://${host === "0.0.0.0" ? "localhost" : host}:${port}${rest}` };
}

async function run(exec, ...args) {
  const result = await exec(args[0], args.slice(1));
  if (result.code !== 0) throw new Error(result.stderr.trim() || result.stdout.trim() || `${args[0]} failed`);
  return result.stdout;
}

// Every tunnel on this computer, whoever started it. Without -N it's someone's login, so it isn't ours to close.
export async function list(exec) {
  return (await run(exec, "ps", "-axww", "-o", "pid=,ppid=,stat=,command=")).split("\n").flatMap(line => {
    const [, pid, parent, state, command] = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+((?:\S*\/)?ssh\s.*)$/.exec(line) ?? [];
    if (!pid) return [];
    const { options, target } = readArguments(command.trim().split(/\s+/).slice(1));
    const forwards = options.filter(([option]) => option === "L").map(([, value]) => readForward(value)).filter(Boolean);
    if (!target || !forwards.length || !options.some(([option]) => option === "N")) return [];
    return [{ pid, parent: +parent, command, target, sshPort: +(options.find(([option]) => option === "p")?.[1] ?? 0) || undefined, forwards, paused: state.startsWith("T") }];
  });
}

export const disconnect = (tunnel, exec) => run(exec, "sh", "-c", STOP, "sh", tunnel.pid, tunnel.command);

// One machine can have several names, so compare addresses.
async function addressOf({ target, sshPort }, exec) {
  if (!TARGET.test(target)) return target;
  const config = await run(exec, "ssh", "-G", ...(sshPort ? ["-p", String(sshPort)] : []), "--", target);
  const setting = name => new RegExp(`^${name} (.*)$`, "m").exec(config)?.[1];
  const host = setting("hostname"), found = await exec("dscacheutil", ["-q", "host", "-a", "name", host]);
  return `${/^ip_address: (\S+)/m.exec(found.stdout)?.[1] ?? host} ${setting("port")}`;
}

const loopback = host => /^(localhost|127\.0\.0\.1|\[::1\])$/.test(host) ? "localhost" : host;

// Opens a tunnel and returns the ports it got here. One that's already open is used again.
export async function connect({ target, sshPort, forwards }, exec) {
  if (!TARGET.test(target)) throw new Error(`Can't connect to ${target}`);
  const address = await addressOf({ target, sshPort }, exec), ports = [], missing = [];
  const open = await Promise.all((await list(exec)).map(async tunnel => ({ ...tunnel, address: await addressOf(tunnel, exec).catch(() => null) })));
  const same = wanted => tunnel => tunnel.address === address && tunnel.forwards.some(forward => forward.to === wanted.to && loopback(forward.host) === loopback(wanted.host));
  for (const wanted of forwards) {
    const working = open.find(tunnel => !tunnel.paused && same(wanted)(tunnel));
    if (working) { ports.push(working.forwards.find(forward => forward.to === wanted.to && loopback(forward.host) === loopback(wanted.host)).port); continue; }
    for (const tunnel of open.filter(same(wanted))) await disconnect(tunnel, exec).catch(() => {});
    missing.push({ wanted, index: ports.push(null) - 1 });
  }
  if (!missing.length) return ports;
  const taken = new Set([...(await exec("lsof", ["-nP", "-iTCP", "-sTCP:LISTEN", "-Fn"])).stdout.matchAll(/^n.*:(\d+)$/gm)].map(([, port]) => +port));
  const args = missing.flatMap(({ wanted, index }) => {
    let port = wanted.port < 1024 ? wanted.port + 8000 : wanted.port;
    while (taken.has(port)) port++;
    taken.add(port);
    ports[index] = port;
    return ["-L", `localhost:${port}:${wanted.host}:${wanted.to}`];
  });
  const result = await exec("sh", ["-c", START, "sh", "-f", "-N", "-T", "-S", "none", ...SAFE, ...(sshPort ? ["-p", String(sshPort)] : []), ...args, "--", target]);
  if (result.code === 0) return ports;
  if (/host key|authenticity/i.test(result.stdout)) throw new Error(`Your Mac doesn't recognize ${target}. Run "ssh ${target}" in a terminal first, to check it's the right machine`);
  if (/permission denied/i.test(result.stdout)) throw new Error(`${target} asks for a password, so this tunnel has to be opened in a terminal`);
  throw new Error(result.stdout.trim().split("\n").pop() || `Couldn't connect to ${target}`);
}

// ssh closes the connection at once when nothing is listening at the other end.
export async function answers(port, exec) {
  return (await exec("sh", ["-c", 'curl -s -m 2 "telnet://127.0.0.1:$1" </dev/null >/dev/null', "sh", String(port)])).code !== 0;
}
