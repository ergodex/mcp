// A local stand-in for the MCP server: each test sets `mock.reply(request, res)`.
import http from "node:http";

export async function startMock(reply) {
  const sockets = new Set();
  const mock = {
    url: "",
    requests: [],
    reply,
    /** Resolves when the server has received `count` requests. */
    async waitFor(count) {
      while (mock.requests.length < count) await new Promise((resolve) => setTimeout(resolve, 5));
    },
    close() {
      for (const socket of sockets) socket.destroy();
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", async () => {
      const text = Buffer.concat(chunks).toString("utf8");
      let body = null;
      try {
        body = text ? JSON.parse(text) : null;
      } catch {
        body = null;
      }
      const request = { method: req.method, headers: req.headers, text, body, req };
      mock.requests.push(request);
      try {
        await mock.reply(request, res);
      } catch (error) {
        if (!res.headersSent) res.writeHead(500, { "content-type": "text/plain" });
        res.end(String(error));
      }
    });
  });
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  mock.url = `http://127.0.0.1:${server.address().port}/`;
  return mock;
}

export function sendJson(res, status, value, headers = {}) {
  res.writeHead(status, { "content-type": "application/json", ...headers });
  res.end(typeof value === "string" ? value : JSON.stringify(value));
}

export const result = (id, value) => ({ jsonrpc: "2.0", id, result: value });

/** The usual server: a result for each request, 202 for anything else. */
export function echo(request, res) {
  const message = request.body;
  if (message && typeof message === "object" && !Array.isArray(message) && message.method && message.id !== undefined) {
    const value = message.method === "initialize" ? { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "mock", version: "0" } } : { method: message.method };
    return sendJson(res, 200, result(message.id, value));
  }
  res.writeHead(202);
  res.end();
  return undefined;
}

export const initialize = (id = 1) => ({
  jsonrpc: "2.0",
  id,
  method: "initialize",
  params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } },
});
