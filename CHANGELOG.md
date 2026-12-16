# Changelog

## 0.1.0 (2026-12-16)

- First release. The hosted ErgoDEX MCP server at https://mcp.ergodex.io (Streamable HTTP,
  stateless, no sign-in): market reads, quotes and unsigned transaction builders for swaps, limit
  orders, DCA plans, stop and OCO orders, smart orders, cancels, Full range pools and Concentrated
  (V3) positions. Signed transactions are relayed with `submit_signed_tx`.
- `ergodex-mcp`, a stdio package for clients that start servers as a local command: it passes every
  MCP message to the hosted server and back, with no dependencies (Node.js 18 or newer). Event
  stream answers, sessions if the server ever uses them, cancellation, timeouts and HTTP errors
  (with the wait after a rate limit) as JSON-RPC errors; only protocol messages on stdout.
- `scripts/tools-doc.mjs` writes the tools table in the README and `docs/tools.md` from the server's
  own `tools/list`, or from a saved copy with `--from`.
- `server.json` for the MCP Registry (remote server), `glama.json`, a Dockerfile, CI on Node.js 18,
  20 and 22.
