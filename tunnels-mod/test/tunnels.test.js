import { test } from "node:test";
import assert from "node:assert/strict";
import { connect, list, readCommand, readLink } from "../mods/tunnels/tunnels.js";

// A Mac with these processes and ports in use. `box` and 10.0.0.5 are the same machine.
function mac({ processes = "", ports = [], fails } = {}) {
  const started = [], ended = [];
  const exec = async (command, args) => {
    if (command === "ps") return { code: 0, stdout: processes };
    if (command === "lsof") return { code: 0, stdout: ports.map(port => `n[::1]:${port}\n`).join("") };
    if (command === "ssh") return { code: 0, stdout: `hostname ${args.at(-1).split("@").pop()}\nport 22\n` };
    if (command === "dscacheutil") return { code: 0, stdout: args.at(-1) === "box" ? "ip_address: 10.0.0.5\n" : "" };
    if (args.includes("-f")) { started.push(args.slice(args.indexOf("-f"))); return { code: fails ? 255 : 0, stdout: fails ?? "" }; }
    ended.push(args[3]);
    return { code: 0, stdout: "" };
  };
  return { exec, started, ended };
}
const to = port => ({ target: "box", forwards: [{ port, host: "localhost", to: port }] });

test("a pasted command only gives a machine and ports", () => {
  assert.deepEqual(readCommand("$ ssh -N -L 4181:127.0.0.1:4181 me@box"), { target: "me@box", sshPort: undefined, forwards: [{ port: 4181, host: "127.0.0.1", to: 4181 }] });
  assert.equal(readCommand("ssh box -p 2222 -fNL 80:db:5432").sshPort, 2222);
});

test("a pasted command that could do anything else is refused", () => {
  for (const command of [
    "rm -rf ~", "ssh box", "ssh -N -L 1:localhost:1 box rm -rf /", "ssh -N -L 1:localhost:1 box; rm x", "ssh -N -L 1:localhost:1 $(whoami)",
    "ssh -N -L 1:localhost:1 -o ProxyCommand=evil box", "ssh -N -L 1:localhost:1 -oProxyCommand=evil box", "ssh -N -L 1:localhost:1 -- -oProxyCommand=evil",
    "ssh -N -L 1:localhost:1 -F evil box", "ssh -A -N -L 1:localhost:1 box", "ssh -N -R 1:localhost:1 -L 1:localhost:1 box",
    "ssh -g -N -L 1:localhost:1 box", "ssh -N -L 0.0.0.0:1:localhost:1 box", "ssh -N -L *:1:localhost:1 box", "ssh -N -L 99999:localhost:1 box",
  ]) assert.throws(() => readCommand(command), command);
});

test("only localhost links are read, and the rest of the address is kept", () => {
  assert.equal(readLink("http://localhost:4181/a?b=1#c").at(5000), "http://localhost:5000/a?b=1#c");
  assert.equal(readLink("http://0.0.0.0:4181").at(4181), "http://localhost:4181");
  assert.equal(readLink("https://localhost/").port, 443);
  for (const url of ["http://localhost:80@evil.com/", "http://localhost.evil.com", "http://evil.com", "file://localhost/x"]) assert.equal(readLink(url), null);
});

test("tunnels are only open to this Mac, and only to machines it already knows", async () => {
  const { exec, started } = mac();
  assert.deepEqual(await connect(to(4181), exec), [4181]);
  assert.ok(started[0].includes("localhost:4181:localhost:4181"));
  assert.ok(started[0].includes("StrictHostKeyChecking=yes"));
});

test("a port that's in use moves to the next free one", async () => {
  assert.deepEqual(await connect(to(4181), mac({ ports: [4181, 4182] }).exec), [4183]);
});

test("a working tunnel is used again, whatever name the machine was given", async () => {
  const { exec, started } = mac({ processes: "7 1 S ssh -N -L 9000:127.0.0.1:4181 me@10.0.0.5\n" });
  assert.deepEqual(await connect(to(4181), exec), [9000]);
  assert.equal(started.length, 0);
});

test("a paused tunnel to the same place is replaced, and others are left alone", async () => {
  const { exec, started, ended } = mac({ processes: "7 1 T ssh -N -L 4181:127.0.0.1:4181 box\n8 1 T ssh -N -L 4182:127.0.0.1:4182 box\n" });
  await connect(to(4181), exec);
  assert.deepEqual(ended, ["7"]);
  assert.equal(started.length, 1);
});

test("logins and Herdr's own connections aren't listed", async () => {
  const processes = "1 1 S ssh -L 1:localhost:1 box\n2 1 S ssh -S /x -o BatchMode=yes -T box sh\n3 1 S+ /usr/bin/ssh -fNL 5:localhost:6 box\n4 1 S vim ssh -N -L 1:localhost:1 box\n";
  assert.deepEqual((await list(mac({ processes }).exec)).map(tunnel => tunnel.pid), ["3"]);
});

test("a machine it doesn't know gives a reason", async () => {
  await assert.rejects(connect(to(1), mac({ fails: "Host key verification failed." }).exec), /doesn't recognize box/);
});
