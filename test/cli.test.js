// The package as an MCP client starts it: a child process with stdin and stdout.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { echo, initialize, startMock } from "./mock-server.js";

const CLI = fileURLToPath(new URL("../src/index.js", import.meta.url));
const VERSION = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;

let mock;
before(async () => {
  mock = await startMock(echo);
});
after(() => mock.close());

/** Runs the CLI, writes `input` to its stdin, closes it and waits for the exit. */
function run(input, env = {}, args = []) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CLI, ...args], { env: { ...process.env, ERGODEX_MCP_URL: mock.url, ...env }, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk) => (stdout += chunk));
    child.stderr.setEncoding("utf8").on("data", (chunk) => (stderr += chunk));
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`the CLI did not exit; stderr: ${stderr}`));
    }, 10_000);
    child.on("error", reject);
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
    child.stdin.end(input);
  });
}

test("stdio in, stdio out: answers only, one JSON-RPC message per line, then a clean exit", async () => {
  const input = [
    JSON.stringify(initialize(1)),
    JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
    JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
    // The last line may come without a line break.
    JSON.stringify({ jsonrpc: "2.0", id: 3, method: "prompts/list" }),
  ].join("\n");
  const { code, stdout, stderr } = await run(input);
  assert.equal(code, 0);
  assert.ok(stdout.endsWith("\n"));
  const messages = stdout.trimEnd().split("\n").map((line) => JSON.parse(line));
  for (const message of messages) assert.equal(message.jsonrpc, "2.0");
  assert.deepEqual(messages.map((message) => message.id).sort(), [1, 2, 3]);
  assert.equal(messages.find((message) => message.id === 1).result.protocolVersion, "2025-06-18");
  assert.match(stderr, /^ergodex-mcp: /m);
});

test("an unreachable server: an error answer on stdout, a clean exit", async () => {
  const gone = await startMock(echo);
  const url = gone.url;
  await gone.close();
  const { code, stdout } = await run(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" })}\n`, { ERGODEX_MCP_URL: url });
  assert.equal(code, 0);
  const [answer] = stdout.trimEnd().split("\n").map((line) => JSON.parse(line));
  assert.equal(answer.id, 1);
  assert.equal(answer.error.code, -32000);
});

test("a bad ERGODEX_MCP_URL stops it with exit code 1 and nothing on stdout", async () => {
  const { code, stdout, stderr } = await run("", { ERGODEX_MCP_URL: "ftp://example.org" });
  assert.equal(code, 1);
  assert.equal(stdout, "");
  assert.match(stderr, /https/);
});

test("--version and --help", async () => {
  assert.equal((await run("", {}, ["--version"])).stdout, `${VERSION}\n`);
  const help = await run("", {}, ["--help"]);
  assert.match(help.stdout, /ERGODEX_MCP_URL/);
  assert.equal(help.code, 0);
});
