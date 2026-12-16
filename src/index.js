#!/usr/bin/env node
// ergodex-mcp: the ErgoDEX MCP server for clients that start servers over stdio.
// stdin and stdout carry MCP messages, one JSON-RPC message per line; logs go to stderr only.

import { createBridge, DEFAULT_URL, settingsFromEnv, VERSION } from "./bridge.js";

const HELP = `ergodex-mcp ${VERSION}

The ErgoDEX MCP server over stdio. An MCP client starts it and talks to it on
stdin and stdout; every message goes on to ${DEFAULT_URL}.

Settings (environment variables):
  ERGODEX_MCP_URL         server URL (default ${DEFAULT_URL})
  ERGODEX_MCP_TIMEOUT_MS  how long to wait for an answer, in ms (default 60000)
  ERGODEX_MCP_DEBUG       1 to log each message's method and HTTP status to stderr

More: https://github.com/ergodex/mcp
`;

function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    process.stdout.write(HELP);
    return;
  }
  if (args.includes("--version") || args.includes("-v")) {
    process.stdout.write(`${VERSION}\n`);
    return;
  }

  const log = (text) => process.stderr.write(`ergodex-mcp: ${text}\n`);
  if (args.length) log(`unknown arguments ignored: ${args.join(" ")}`);

  let settings;
  try {
    settings = settingsFromEnv(process.env);
  } catch (error) {
    log(error.message);
    process.exitCode = 1;
    return;
  }
  if (typeof globalThis.fetch !== "function") {
    log(`Node.js ${process.versions.node} has no fetch: use Node.js 18 or newer`);
    process.exitCode = 1;
    return;
  }

  // The client went away: nobody is left to answer.
  process.stdout.on("error", (error) => {
    if (error && error.code === "EPIPE") process.exit(0);
    log(`stdout: ${error && error.message}`);
    process.exit(1);
  });

  const bridge = createBridge({
    url: settings.url,
    timeoutMs: settings.timeoutMs,
    debug: settings.debug,
    log,
    write: (line) => process.stdout.write(`${line}\n`),
  });
  log(`version ${VERSION}, forwarding stdio to ${settings.url}`);
  if (settings.plainHttp) log("warning: ERGODEX_MCP_URL is plain http; signed transactions would cross the network unencrypted");

  let buffer = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk) => {
    buffer += chunk;
    for (let at = buffer.indexOf("\n"); at !== -1; at = buffer.indexOf("\n")) {
      const line = buffer.slice(0, at);
      buffer = buffer.slice(at + 1);
      bridge.handleLine(line);
    }
  });
  // The client closed stdin: answer what is in flight, end the session if there is one, then exit.
  process.stdin.on("end", () => {
    if (buffer.trim()) bridge.handleLine(buffer);
    buffer = "";
    // The empty write's callback runs once every earlier line is flushed (pipes can be asynchronous).
    const exit = () => process.stdout.write("", () => process.exit(0));
    bridge.close().then(exit, exit);
  });
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => process.exit(0));
}

main();
