import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createBridge, ERROR, settingsFromEnv } from "../src/bridge.js";
import { echo, initialize, result, sendJson, startMock } from "./mock-server.js";

let mock;
before(async () => {
  mock = await startMock(echo);
});
after(() => mock.close());

/** A bridge on the mock server that keeps what it writes and logs. */
function onMock(options = {}) {
  mock.requests.length = 0;
  mock.reply = options.reply ?? echo;
  const lines = [];
  const logs = [];
  const bridge = createBridge({
    url: options.url ?? mock.url,
    timeoutMs: options.timeoutMs ?? 5_000,
    write: (line) => {
      assert.equal(typeof line, "string");
      assert.ok(!/[\r\n]/.test(line), "one message is one line");
      lines.push(line);
    },
    log: (text) => logs.push(text),
  });
  return {
    bridge,
    lines,
    logs,
    send: (message) => bridge.handleLine(typeof message === "string" ? message : JSON.stringify(message)),
    messages: () => lines.map((line) => JSON.parse(line)),
    idle: () => bridge.idle(),
    done: () => bridge.close(),
  };
}

test("a request goes out as it came and its answer comes back", async () => {
  const h = onMock();
  h.send({ jsonrpc: "2.0", id: 1, method: "tools/list" });
  await h.done();
  assert.deepEqual(h.messages(), [result(1, { method: "tools/list" })]);
  const [request] = mock.requests;
  assert.equal(request.method, "POST");
  assert.equal(request.headers["content-type"], "application/json");
  assert.match(request.headers.accept, /application\/json/);
  assert.match(request.headers.accept, /text\/event-stream/);
  assert.match(request.headers["user-agent"], /^ergodex-mcp\//);
  assert.equal(request.headers["mcp-protocol-version"], undefined);
});

test("every method passes through, resources and prompts included, byte for byte", async () => {
  const h = onMock();
  const lines = [
    '{"jsonrpc":"2.0","id":"r1","method":"resources/list","params":{}}',
    '{"jsonrpc":"2.0","id":"r2","method":"resources/read","params":{"uri":"ergodex://example"}}',
    '{"jsonrpc":"2.0","id":"p1","method":"prompts/list"}',
    '{"jsonrpc":"2.0","id":"p2","method":"prompts/get","params":{"name":"x","arguments":{"n":12345678901234567890}}}',
    '{"jsonrpc":"2.0","id":"c1","method":"completion/complete","params":{}}',
  ];
  for (const line of lines) h.send(line);
  await h.done();
  assert.deepEqual(mock.requests.map((request) => request.text).sort(), [...lines].sort());
  assert.deepEqual(h.messages().map((message) => message.id).sort(), ["c1", "p1", "p2", "r1", "r2"]);
});

test("the server's answer is passed on unchanged, large numbers too, on one line", async () => {
  const h = onMock({ reply: (request, res) => sendJson(res, 200, `{\n  "jsonrpc": "2.0",\n  "id": ${request.body.id},\n  "result": { "value": 123456789012345678901234567890 }\n}`) });
  h.send({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "x" } });
  await h.done();
  assert.equal(h.lines.length, 1);
  assert.match(h.lines[0], /123456789012345678901234567890/);
  assert.equal(JSON.parse(h.lines[0]).id, 4);
});

test("after initialize, requests carry the protocol version the server chose", async () => {
  const h = onMock();
  h.send(initialize(1));
  await h.idle();
  h.send({ jsonrpc: "2.0", method: "notifications/initialized" });
  h.send({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  await h.done();
  assert.equal(mock.requests[0].headers["mcp-protocol-version"], undefined);
  assert.equal(mock.requests[1].headers["mcp-protocol-version"], "2025-06-18");
  assert.equal(mock.requests[2].headers["mcp-protocol-version"], "2025-06-18");
  assert.equal(h.bridge.protocolVersion, "2025-06-18");
});

test("a notification is sent and nothing is written back", async () => {
  const h = onMock();
  h.send({ jsonrpc: "2.0", method: "notifications/initialized" });
  await h.done();
  assert.equal(mock.requests.length, 1);
  assert.equal(mock.requests[0].body.method, "notifications/initialized");
  assert.deepEqual(h.lines, []);
});

test("a failed notification is only logged", async () => {
  const h = onMock({ reply: (request, res) => sendJson(res, 500, { error: "down" }) });
  h.send({ jsonrpc: "2.0", method: "notifications/initialized" });
  await h.done();
  assert.deepEqual(h.lines, []);
  assert.ok(h.logs.some((line) => /HTTP 500/.test(line)));
});

test("the client's answer to a server request is sent and nothing is written back", async () => {
  const h = onMock();
  h.send({ jsonrpc: "2.0", id: "server-1", result: { action: "accept" } });
  await h.done();
  assert.equal(mock.requests.length, 1);
  assert.deepEqual(mock.requests[0].body, { jsonrpc: "2.0", id: "server-1", result: { action: "accept" } });
  assert.deepEqual(h.lines, []);
});

test("an event stream answer: every event in order, split chunks and multi-line data", async () => {
  const h = onMock({
    reply: async (request, res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      const progress = JSON.stringify({ jsonrpc: "2.0", method: "notifications/progress", params: { progressToken: "t", progress: 1 } });
      const event = `: keep-alive\r\nevent: message\r\nid: 1\r\ndata: ${progress}\r\n\r\n`;
      res.write(event.slice(0, 25));
      await new Promise((resolve) => setTimeout(resolve, 20));
      res.write(event.slice(25));
      res.write(`data: {"jsonrpc":"2.0",\ndata: "id":${request.body.id},"result":{"ok":true}}\n\n`);
      // The stream stays open: the bridge stops reading once the request has its answer.
    },
  });
  const started = Date.now();
  h.send({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "x", _meta: { progressToken: "t" } } });
  await h.done();
  assert.ok(Date.now() - started < 3_000, "did not wait for the stream to end");
  assert.deepEqual(h.messages(), [
    { jsonrpc: "2.0", method: "notifications/progress", params: { progressToken: "t", progress: 1 } },
    { jsonrpc: "2.0", id: 3, result: { ok: true } },
  ]);
});

test("an event stream that ends without the answer gives an error", async () => {
  const h = onMock({
    reply: (request, res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.end('data: {"jsonrpc":"2.0","method":"notifications/message","params":{"level":"info","data":"hi"}}\n\n');
    },
  });
  h.send({ jsonrpc: "2.0", id: 5, method: "tools/call" });
  await h.done();
  const [note, error] = h.messages();
  assert.equal(note.method, "notifications/message");
  assert.equal(error.id, 5);
  assert.equal(error.error.code, ERROR.server);
  assert.match(error.error.message, /event stream/);
});

test("HTTP 429 becomes a JSON-RPC error that says how long to wait", async () => {
  const h = onMock({ reply: (request, res) => sendJson(res, 429, { error: "too many requests" }, { "retry-after": "17" }) });
  h.send({ jsonrpc: "2.0", id: 6, method: "tools/call" });
  await h.done();
  const [answer] = h.messages();
  assert.equal(answer.id, 6);
  assert.equal(answer.error.code, ERROR.server);
  assert.match(answer.error.message, /HTTP 429 \(too many requests\); retry after 17 s/);
  assert.deepEqual(answer.error.data, { httpStatus: 429, retryAfterSeconds: 17 });
});

test("HTTP 500 with a text body becomes a JSON-RPC error", async () => {
  const h = onMock({
    reply: (request, res) => {
      res.writeHead(502, { "content-type": "text/html" });
      res.end("<html>bad gateway</html>");
    },
  });
  h.send({ jsonrpc: "2.0", id: "a", method: "tools/list" });
  await h.done();
  const [answer] = h.messages();
  assert.equal(answer.id, "a");
  assert.equal(answer.error.code, ERROR.server);
  assert.deepEqual(answer.error.data, { httpStatus: 502 });
});

test("a JSON-RPC error with id null under an HTTP error gets the request's id", async () => {
  const h = onMock({ reply: (request, res) => sendJson(res, 400, { jsonrpc: "2.0", id: null, error: { code: -32600, message: "not a JSON-RPC request" } }) });
  h.send({ jsonrpc: "2.0", id: 8, method: "tools/list" });
  await h.done();
  assert.deepEqual(h.messages(), [{ jsonrpc: "2.0", id: 8, error: { code: -32600, message: "not a JSON-RPC request" } }]);
});

test("an answer that is not JSON, or no answer at all, gives an error", async () => {
  const h = onMock({
    reply: (request, res) => {
      if (request.body.id === 1) {
        res.writeHead(200, { "content-type": "text/plain" });
        return res.end("hello");
      }
      if (request.body.id === 2) {
        res.writeHead(202);
        return res.end();
      }
      return sendJson(res, 200, { error: "not json-rpc" });
    },
  });
  h.send({ jsonrpc: "2.0", id: 1, method: "tools/list" });
  h.send({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  h.send({ jsonrpc: "2.0", id: 3, method: "tools/list" });
  await h.done();
  const answers = h.messages().sort((a, b) => a.id - b.id);
  assert.deepEqual(answers.map((answer) => [answer.id, answer.error.code]), [
    [1, ERROR.badAnswer],
    [2, ERROR.badAnswer],
    [3, ERROR.badAnswer],
  ]);
});

test("no answer in time gives a timeout error", async () => {
  const h = onMock({ timeoutMs: 300, reply: () => {} });
  const started = Date.now();
  h.send({ jsonrpc: "2.0", id: 9, method: "tools/call" });
  await h.done();
  const [answer] = h.messages();
  assert.equal(answer.id, 9);
  assert.equal(answer.error.code, ERROR.timeout);
  assert.match(answer.error.message, /^no answer from /);
  assert.ok(Date.now() - started < 3_000);
});

test("a server that cannot be reached gives an error", async () => {
  const closed = await startMock(echo);
  const url = closed.url;
  await closed.close();
  const h = onMock({ url });
  h.send({ jsonrpc: "2.0", id: 10, method: "ping" });
  await h.done();
  const [answer] = h.messages();
  assert.equal(answer.id, 10);
  assert.equal(answer.error.code, ERROR.server);
  assert.match(answer.error.message, /^cannot reach /);
});

test("a line that is not JSON gets a parse error and is not sent", async () => {
  const h = onMock();
  h.send("{not json");
  h.send("   ");
  h.send("42");
  await h.done();
  assert.equal(mock.requests.length, 0);
  assert.deepEqual(h.messages(), [
    { jsonrpc: "2.0", id: null, error: { code: ERROR.parse, message: "Parse error: the line is not JSON" } },
    { jsonrpc: "2.0", id: null, error: { code: ERROR.invalidRequest, message: "Invalid Request: not a JSON-RPC message" } },
  ]);
});

test("a batch goes out as one POST and its answers come back as one line", async () => {
  const h = onMock({ reply: (request, res) => sendJson(res, 200, request.body.filter((item) => item.id !== undefined).map((item) => result(item.id, {}))) });
  h.send([
    { jsonrpc: "2.0", id: 1, method: "ping" },
    { jsonrpc: "2.0", method: "notifications/initialized" },
    { jsonrpc: "2.0", id: 2, method: "ping" },
  ]);
  await h.done();
  assert.equal(mock.requests.length, 1);
  assert.deepEqual(h.messages(), [[result(1, {}), result(2, {})]]);
});

test("notifications/cancelled stops the request: no answer is written", async () => {
  const h = onMock({
    reply: (request, res) => {
      if (request.body.method === "tools/call") return; // never answers
      res.writeHead(202);
      res.end();
    },
  });
  h.send({ jsonrpc: "2.0", id: 11, method: "tools/call" });
  await mock.waitFor(1);
  h.send({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 11, reason: "user" } });
  await h.done();
  assert.deepEqual(h.lines, []);
  assert.equal(mock.requests[1].body.method, "notifications/cancelled");
});

test("a session id from the server is sent back, and the session is ended on close", async () => {
  const h = onMock({
    reply: (request, res) => {
      if (request.method === "DELETE") {
        res.writeHead(204);
        return res.end();
      }
      res.setHeader("mcp-session-id", "s-1");
      return echo(request, res);
    },
  });
  h.send(initialize(1));
  await h.idle();
  assert.equal(h.bridge.sessionId, "s-1");
  h.send({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  await h.done();
  const [init, list, end] = mock.requests;
  assert.equal(init.headers["mcp-session-id"], undefined);
  assert.equal(list.headers["mcp-session-id"], "s-1");
  assert.equal(list.headers["mcp-protocol-version"], "2025-06-18");
  assert.equal(end.method, "DELETE");
  assert.equal(end.headers["mcp-session-id"], "s-1");
});

test("a session the server forgot is started again and the request is retried", async () => {
  const live = new Set();
  let next = 0;
  const h = onMock({
    reply: (request, res) => {
      if (request.method === "DELETE") {
        res.writeHead(204);
        return res.end();
      }
      const message = request.body;
      if (message.method === "initialize") {
        const id = `s-${++next}`;
        live.add(id);
        return sendJson(res, 200, result(message.id, { protocolVersion: "2025-06-18", capabilities: {}, serverInfo: { name: "mock", version: "0" } }), { "mcp-session-id": id });
      }
      if (!live.has(request.headers["mcp-session-id"])) return sendJson(res, 404, { jsonrpc: "2.0", id: null, error: { code: -32001, message: "session not found" } });
      if (message.id === undefined) {
        res.writeHead(202);
        return res.end();
      }
      return sendJson(res, 200, result(message.id, { session: request.headers["mcp-session-id"] }));
    },
  });
  h.send(initialize(1));
  await h.idle();
  live.clear(); // the server restarts
  h.send({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  await h.done();
  assert.deepEqual(h.messages().map((message) => message.id), [1, 2]);
  assert.deepEqual(h.messages()[1].result, { session: "s-2" });
  const methods = mock.requests.map((request) => request.body?.method ?? request.method);
  assert.deepEqual(methods, ["initialize", "tools/list", "initialize", "notifications/initialized", "tools/list", "DELETE"]);
});

test("settings: the default URL, an override, and refusals", () => {
  assert.equal(settingsFromEnv({}).url, "https://mcp.ergodex.io/");
  assert.equal(settingsFromEnv({}).timeoutMs, 60_000);
  assert.equal(settingsFromEnv({ ERGODEX_MCP_URL: "https://example.org/mcp" }).url, "https://example.org/mcp");
  assert.equal(settingsFromEnv({ ERGODEX_MCP_URL: "http://localhost:3000/" }).plainHttp, false);
  assert.equal(settingsFromEnv({ ERGODEX_MCP_URL: "http://example.org/" }).plainHttp, true);
  assert.equal(settingsFromEnv({ ERGODEX_MCP_TIMEOUT_MS: "90000" }).timeoutMs, 90_000);
  assert.equal(settingsFromEnv({ ERGODEX_MCP_DEBUG: "1" }).debug, true);
  assert.throws(() => settingsFromEnv({ ERGODEX_MCP_URL: "ftp://example.org" }), /https/);
  assert.throws(() => settingsFromEnv({ ERGODEX_MCP_URL: "not a url" }), /not a URL/);
  assert.throws(() => settingsFromEnv({ ERGODEX_MCP_TIMEOUT_MS: "5" }), /TIMEOUT/);
});
