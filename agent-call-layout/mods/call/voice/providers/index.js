// Voice providers. Each file here exports createProvider({ apiKey, config }) and returns:
//
//   connect({ instructions, tools, voice, on }) -> Promise   opens the call; `on` holds the callbacks below
//   sendAudio(buffer)                                       16-bit mono PCM at `rate` from the mic
//   sendText(text)                                          a typed turn from the person (also used to greet)
//   sendToolResults([{ id, output }])                       answers to tool calls, then lets it speak again
//   interrupt()                                             stop the current reply
//   close()
//   rate                                                    the PCM sample rate it sends and expects
//
// Callbacks in `on`:
//   audio(buffer)              speech to play (16-bit mono PCM at `rate`)
//   transcript(role, text)     a finished line: role "user" or "assistant"
//   toolCall({ id, name, args })
//   replyDone()                a reply (and any tool calls in it) has finished
//   usage({ input, output, cached })   tokens for one reply, for the cost log
//   speechStarted()            the person started talking (server-side voice detection)
//   error(message)
//   closed(reason)
//
// Text chat, no call: each file also exports createChat({ apiKey, config, fetchImpl }), returning:
//
//   start({ instructions, tools })            begins a chat (no network until the first send)
//   send(text, { runTool, onToolCall }) -> Promise<{ text, usage }>
//       one message from the person; the provider runs any tool calls through
//       runTool(name, args) -> Promise<output> until the model answers in text.
//       usage: { input, output, cached, requests, reported_usd } summed over the requests.
//   model                                     the model name, for the meeting files
//
// Tools are given as [{ name, description, parameters }] (JSON Schema); each provider
// shapes them for its API. To add one (OpenAI, Claude, ...): write providers/<name>.js,
// add it below, and put its key in the Keychain as "<name>-api-key".
import grok, { createChat as grokChat } from "./grok.js";

export const PROVIDERS = { grok };
export const CHATS = { grok: grokChat };

export function load(name) {
  const make = PROVIDERS[name];
  if (!make) throw new Error(`No voice provider called "${name}". Known: ${Object.keys(PROVIDERS).join(", ")}`);
  return make;
}

export function loadChat(name) {
  const make = CHATS[name];
  if (!make) throw new Error(`No chat provider called "${name}". Known: ${Object.keys(CHATS).join(", ")}`);
  return make;
}
