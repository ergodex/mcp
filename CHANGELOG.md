# Changelog

## 0.1.7 (2026-12-27)

- Every transaction the server builds pays the network 0.001 ERG by default, the least the network takes:
  swaps (0.002 ERG before) and pool actions (0.0011 ERG before) too. `minerFee` still takes any amount from
  0.001 to 1 ERG.

## 0.1.6 (2026-12-25)

The tool descriptions of the server, as they are now (48 tools):

- Orders and cancels pay the network 0.001 ERG by default instead of 0.002 ERG. Swaps keep 0.002 ERG, pool
  actions 0.0011 ERG.
- `list_orders` says what `type` (the kind of order) and `venue` (only the contract of its box) mean, and
  marks a DCA plan with `pending` while a part is on its way into a block.
- `get_order_history` says how each order ended, when, and its last fill.
- A quote names the block its pool last changed in as `poolLastChangedAtHeight`.
- On the server: a refusal for a short balance now counts the executor fee too, so the amount it names is
  the amount an order needs.

The package itself is unchanged: it passes every message on.

## 0.1.5 (2026-12-24)

- New tool `build_protected_buy` (48 in all) and new prompt `buy_with_stop`: a market buy and its stop, or
  a stop with a take profit (OCO), in one transaction and one signature. All of it goes through, or nothing.
- `list_orders` and `get_order_history` name a stop as a stop and give its prices, as tokens per ERG and as
  ERG per token.
- A price with an endless decimal (1 / 0.035) is rounded to what an order can hold instead of refused.
- Fixed on the server: `get_indicators` answered `stale_data` to every question. It now reads the candles at
  the newest indexed block.
- The README table and `docs/tools.md` list every tool. The package itself is unchanged: it passes every
  message on.

## 0.1.4 (2026-12-23)

- DCA plans by conditions: `get_dca_quote` and `build_dca_plan` take `conditions` (price, RSI, SMA or EMA
  on 15 minute to weekly candles, up to 6, all of which must hold), `priceOf` and `waitBlocks` (up to a
  year). The quote says what its owner agrees to (`tellTheOwner`: the whole amount stays locked, it may
  trade nothing, one payout at the end) and how likely a part is to run soon (`outlook`: each condition
  against the market now, and how often all of them held in the past). `list_orders` says what an open
  plan waits for.
- New tool `get_indicators` (47 in all) and new prompt `trade_by_conditions`.
- The README table and `docs/tools.md` list every tool. The package itself is unchanged: it passes every
  message on.

## 0.1.3 (2026-12-18)

- The hosted server has 46 tools. New: LithosDex V2 orders, filled inside a Lithos block's batch
  settlement at one price per side: a protected swap (`build_lithos_order`), a TWAP stream
  (`build_lithos_twap`) and a partial limit (`build_lithos_limit`), all under Trade. `list_orders`
  lists them in `lithosV2Orders`, and `build_cancel_order` cancels one with `venue: "lithos-v2"`; with
  `reduced: true` it also returns the transaction's reduced form (EIP-19), for a signer that cannot
  evaluate the order's Sigma 6.0 script.
- Other descriptions follow the server: `get_network_status` is read when the height or ERG in USD is
  needed, `get_recent_trades` and `list_pools` give whole amounts beside raw ones.
- The README table and `docs/tools.md` list every tool. The package itself is unchanged: it passes every
  message on.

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
