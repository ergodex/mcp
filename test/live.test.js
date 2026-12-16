// A few real calls to the hosted server through the CLI. Skipped unless ERGODEX_MCP_LIVE=1
// (npm run test:live). Read-only: it lists the tools and reads the network status.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const LIVE = /^(1|true|yes)$/i.test(process.env.ERGODEX_MCP_LIVE ?? "");
const CLI = fileURLToPath(new URL("../src/index.js", import.meta.url));

function run(messages) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CLI], { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk) => (stdout += chunk));
    child.stderr.setEncoding("utf8").on("data", (chunk) => (stderr += chunk));
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`no exit in 90 s; stderr: ${stderr}`));
    }, 90_000);
    child.on("error", reject);
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, answers: stdout.trimEnd().split("\n").filter(Boolean).map((line) => JSON.parse(line)), stderr });
    });
    child.stdin.end(messages.map((message) => JSON.stringify(message)).join("\n") + "\n");
  });
}

test("the hosted server answers initialize, tools/list and a read tool", { skip: !LIVE && "set ERGODEX_MCP_LIVE=1 to run", timeout: 120_000 }, async () => {
  const { code, answers } = await run([
    { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "ergodex-mcp-live-test", version: "0" } } },
    { jsonrpc: "2.0", method: "notifications/initialized" },
    { jsonrpc: "2.0", id: 2, method: "tools/list" },
    { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "get_network_status", arguments: {} } },
  ]);
  assert.equal(code, 0);
  const byId = new Map(answers.map((answer) => [answer.id, answer]));
  assert.equal(byId.get(1).result.serverInfo.name, "ergodex");
  const names = byId.get(2).result.tools.map((tool) => tool.name);
  for (const name of ["find_tokens", "get_quote", "build_swap", "submit_signed_tx"]) assert.ok(names.includes(name), name);
  const status = byId.get(3).result;
  assert.equal(status.isError, false);
  const body = JSON.parse(status.content[0].text);
  assert.ok(Number.isInteger(body.height) && body.height > 1_000_000);
});
