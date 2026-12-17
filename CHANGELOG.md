# Changelog

## 0.1.2 (2026-12-17)

- The hosted server has 43 tools. New: a wallet's Concentrated (V3) positions can be listed, their fees
  collected, liquidity added or removed, and a position closed (`list_v3_positions`, `build_v3_collect`,
  `build_v3_adjust`, `build_v3_close`); pool shares by LP token and the way out of V2 Legacy pools
  (`list_pool_positions`, `build_legacy_withdraw`, `build_pool_move`); the SigmaUSD bank
  (`get_sigmausd_bank`, `get_sigmausd_quote`, `build_sigmausd_mint_redeem`); old DCA vaults in
  `list_orders` and their cancel in `build_cancel_order`.
- After an ErgoPay request the server asks the agent to tell the person how they learn it went through.
- The README table and `docs/tools.md` list every tool. The package itself is unchanged: it passes every
  message on.

## 0.1.1 (2026-12-17)

- On npm: `npx -y ergodex-mcp` works as the README says, and the README no longer points to the
  GitHub fallback.
- The hosted server has a 33rd tool, `get_telegram_alerts_link` (Wallet): a Telegram link that turns
  on ErgoDEX alerts for one wallet. It only reads. The README table and `docs/tools.md` list it. The
  package itself is unchanged: it passes every message on.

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
