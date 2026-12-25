# ErgoDEX MCP server

[![License: MIT](https://img.shields.io/github/license/ergodex/mcp)](LICENSE) [![Release](https://img.shields.io/github/v/release/ergodex/mcp)](https://github.com/ergodex/mcp/releases)

Let an AI agent trade on [ErgoDEX](https://app.ergodex.io), a non-custodial DEX aggregator on the [Ergo](https://ergoplatform.org) blockchain.
It reads the market, quotes trades and builds them as unsigned transactions; you sign each one in your own wallet.

```
https://mcp.ergodex.io
```

- **Market data**: tokens with a verified flag, pools on every venue, Smart Route quotes, candles,
  order book depth, recent trades, trending tokens.
- **Your wallet**: balances, profit and loss, open orders and their history, for any address you give.
- **Unsigned builds**: market swaps, limit orders, DCA plans, stop and OCO orders, smart orders for
  large amounts, cancels, Full range pools, deposits and withdrawals, Concentrated (V3) positions.
- **No keys, no sign-in, no API key.** The server never signs and no tool sends funds to an address.
- **Nothing to install** if your app takes a URL. For apps that start servers as a local command,
  a small Node.js package with no dependencies.

Smart Route quotes the best route in one transaction over every venue ErgoDEX reads: V2, Full range
and Concentrated (V3) pools, the SigmaUSD bank and order venues.

## Connect by URL (no install)

Apps that add MCP servers by address (custom connectors, remote MCP servers) take this URL:

```
https://mcp.ergodex.io
```

It speaks MCP Streamable HTTP (protocol revisions 2025-03-26 to 2026-07-28) and needs no sign-in.

| App | How |
| --- | --- |
| Grok | grok.com/connectors → New connector → Custom → paste the URL |
| Claude | [Add to Claude](https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=ErgoDEX&connectorUrl=https%3A%2F%2Fmcp.ergodex.io), or claude.ai → Customize → Connectors → Add → Add custom connector |
| ChatGPT | chatgpt.com/plugins → + → Add custom MCP server → paste the URL, No authentication → Create as a plugin (on the web; depends on your plan and workspace) |
| Claude Code | `claude mcp add --transport http --scope user ergodex https://mcp.ergodex.io` |
| Gemini CLI | `gemini mcp add --transport http --scope user ergodex https://mcp.ergodex.io` |
| Grok Build (formerly Cursor) | `mcp.json`: `{ "mcpServers": { "ergodex": { "url": "https://mcp.ergodex.io" } } }` |
| VS Code (Copilot) | `.mcp.json`: `{ "mcpServers": { "ergodex": { "type": "http", "url": "https://mcp.ergodex.io" } } }` |

## Install (stdio)

For clients that start MCP servers as a local command. The package passes every message on to
`https://mcp.ergodex.io`, so it has the same tools. It needs [Node.js](https://nodejs.org) 18 or newer
and nothing else.

**Claude Code**

```bash
claude mcp add ergodex -- npx -y ergodex-mcp
```

**Claude Desktop** (`claude_desktop_config.json`), **Grok Build**, formerly Cursor (`mcp.json`), and
most other clients:

```json
{
  "mcpServers": {
    "ergodex": {
      "command": "npx",
      "args": ["-y", "ergodex-mcp"]
    }
  }
}
```

**VS Code** with Copilot (`.mcp.json` in the workspace, or `~/.copilot/mcp-config.json`):

```json
{
  "mcpServers": {
    "ergodex": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "ergodex-mcp"]
    }
  }
}
```

On Windows, if the client cannot start `npx`, use `"command": "cmd"` with
`"args": ["/c", "npx", "-y", "ergodex-mcp"]`.

| Variable | Default | Meaning |
| --- | --- | --- |
| `ERGODEX_MCP_URL` | `https://mcp.ergodex.io` | The server to talk to |
| `ERGODEX_MCP_TIMEOUT_MS` | `60000` | How long to wait for an answer before the request gets an error |
| `ERGODEX_MCP_DEBUG` | unset | `1`: log each message's method and HTTP status to stderr |

The package writes only MCP messages to stdout and its own notes to stderr. When the server cannot
be reached, times out or answers with an HTTP error, the request gets a JSON-RPC error that says
so (with the seconds to wait after a rate limit). It talks to the server URL and nowhere else: no
telemetry, nothing stored.

## Try asking

- What is RSN trading at in ERG and in dollars, and is it the verified RSN?
- Which tokens trade the most on ErgoDEX today?
- How much SigUSD do I get for 100 ERG right now? Which pools does the route use, and what is the price impact?
- Show the RSN/ERG order book: best bid, best ask and the spread.
- Show the ERG/SigUSD price for the last week in 4 hour candles.
- What does `<your address>` hold, and which of its orders are still open?
- Make me an ErgoPay link to swap 10 ERG for SigUSD; I will approve it on my phone.
- Plan a DCA: buy RSN with 50 ERG, one part a day for 10 days. What does each part get at today's price?
- Buy RSN with 100 ERG in 20 parts, only while its daily RSI 14 is under 25. How often did that happen before, and how long could it wait?
- Quote a stop loss: sell 1,000 RSN if it falls 20 % below today's price.
- Quote a V3 position on ERG/SigUSD with 5 ERG, from half to double the current price.
- Is transaction `<tx id>` confirmed yet?

Trade by token id, not by ticker: anyone can mint a token called RSN. The agent finds the id with
`find_tokens`, which marks the verified one (RSN is
`8b08cdd5449a9592a9e79711d7d79249d7a03c535d17efaee83e216e80a44c4b`).

## Tools

<!-- tools:start -->
48 tools: 27 read, 20 build an unsigned transaction, 1 relays a transaction you signed. Every argument is in [docs/tools.md](docs/tools.md).

**Market.** Tokens, pools, quotes, candles, depth and trades.

| Tool | What it does |
| --- | --- |
| [`get_network_status`](docs/tools.md#get_network_status) | Current Ergo block height (blocks are about 2 minutes apart), whether the API's data sources are healthy, how far the trade data reaches. |
| [`find_tokens`](docs/tools.md#find_tokens) | Tokens that trade on ErgoDEX, found by ticker, name or id: id, decimals, price in ERG and USD for one whole token, 24 h change in percent and volume, ERG liquidity (whole ERG), and `verified`. |
| [`list_pools`](docs/tools.md#list_pools) | Liquidity pools with reserves, fee and volume. |
| [`get_quote`](docs/tools.md#get_quote) | Smart Route quote for selling an exact amount: the best one-transaction route over every venue (pools, V3 ranges, the SigmaUSD bank, order venues). |
| [`get_price_bars`](docs/tools.md#get_price_bars) | OHLC candles of a pair over all its venues: price of `base` in `quote`, volume, newest last. |
| [`get_indicators`](docs/tools.md#get_indicators) | Technical indicators of a pair over all its venues, computed here from the candles of get_price_bars: rsi (Wilder's RSI), sma and ema (moving averages of the closes) and price (the close itself). |
| [`get_pool_candles`](docs/tools.md#get_pool_candles) | OHLC candles of one V2 Legacy or Full range pool of list_pools from its own swaps: the price is whole y for 1 whole x (as list_pools orders the pool), the volume whole x. |
| [`get_order_book`](docs/tools.md#get_order_book) | Depth of a pair as price levels built from every venue (pool curves and resting orders): best bid and ask, mid, spread, and how much trades up to each level. |
| [`get_recent_trades`](docs/tools.md#get_recent_trades) | The newest confirmed trades, of the whole market, one pool or one trader address, with the amounts sold and bought raw and whole. |
| [`get_market_movers`](docs/tools.md#get_market_movers) | Tokens with the most trading in the last 24 h: price in ERG and USD for one whole token, 24 h change in percent, 24 h volume in whole ERG, and `verified`. |

**Wallet.** What one address holds, its profit and loss, and its orders.

| Tool | What it does |
| --- | --- |
| [`get_balances`](docs/tools.md#get_balances) | ERG and token balances of one address or several (confirmed boxes not spent in the mempool): raw amounts with decimals and the whole amount beside them; unknown decimals are null and must not be guessed. |
| [`get_portfolio_pnl`](docs/tools.md#get_portfolio_pnl) | Realized and unrealized result of an address in ERG and USD with a row per asset (average cost, value). |
| [`list_orders`](docs/tools.md#list_orders) | Everything an address has resting: limit orders, smart orders, stops, DCA plans. |
| [`get_order_history`](docs/tools.md#get_order_history) | Finished orders of an address, newest first: how each ended (filled or cancelled; an expired order that came back is cancelled), when (`endedAt`), the amounts sold and bought, and `lastTxId`, its last fill (null when it never filled). |
| [`get_order_status`](docs/tools.md#get_order_status) | One order v3 (limit, smart order, stop, DCA plan) by its `orderId`: open, filled, cancelled or expired, what is left and bought, its fills. |
| [`get_telegram_alerts_link`](docs/tools.md#get_telegram_alerts_link) | A Telegram link that turns on ErgoDEX alerts for one wallet. |

**Trade.** Quotes, and unsigned transactions for swaps, limit orders, DCA plans, stops, smart orders and cancels.

| Tool | What it does |
| --- | --- |
| [`build_swap`](docs/tools.md#build_swap) | Market swap through Smart Route in one transaction: quotes now, pins the pools it quoted and builds. |
| [`build_limit_order`](docs/tools.md#build_limit_order) | Limit order that sells at a price or better (order v3): sells `amount` of `sell` for `buy` at `price` or better, filled by executors when the market reaches it, possibly in parts; the bought asset is paid to the owner. |
| [`build_cancel_order`](docs/tools.md#build_cancel_order) | Cancels an open order of the wallet (limit, smart order, stop, DCA plan, Lithos order, LithosDex V2 order, old DCA vault): the unspent rest and the unused fee come back to the owner. |
| [`build_lithos_order`](docs/tools.md#build_lithos_order) | Protected swap order on LithosDex V2. |
| [`build_lithos_twap`](docs/tools.md#build_lithos_twap) | TWAP stream on LithosDex V2. |
| [`build_lithos_limit`](docs/tools.md#build_lithos_limit) | Partial limit order on LithosDex V2. |
| [`get_dca_quote`](docs/tools.md#get_dca_quote) | Terms of a DCA plan (equal parts on a schedule): `amount` sold in `parts` equal parts, one part every `intervalBlocks` blocks. |
| [`build_dca_plan`](docs/tools.md#build_dca_plan) | Places a DCA plan (accumulate or sell in equal parts on a schedule) with the terms of get_dca_quote: one signature now, then our executor runs a part every `intervalBlocks` blocks. |
| [`get_stop_quote`](docs/tools.md#get_stop_quote) | Terms of a stop order (with `takeProfit`, an OCO) between ERG and a token: our executor sells when the market crosses `stop` for a few confirmed blocks, never under the floor (stop less slippage). |
| [`build_stop_order`](docs/tools.md#build_stop_order) | Places the stop (or OCO) of get_stop_quote as an order v3 that only our executor may fill, after the market crossed the stop for the quoted number of confirmed blocks. |
| [`build_smart_order`](docs/tools.md#build_smart_order) | A large swap as one order filled venue by venue over a few blocks. |
| [`get_sigmausd_bank`](docs/tools.md#get_sigmausd_bank) | Reserve ratio, prices and open actions of the SigmaUSD bank. |
| [`get_sigmausd_quote`](docs/tools.md#get_sigmausd_quote) | Quote a mint or redeem of SigUSD or SigRSV at the SigmaUSD bank. |
| [`build_sigmausd_mint_redeem`](docs/tools.md#build_sigmausd_mint_redeem) | Mints or redeems SigUSD or SigRSV at the SigmaUSD bank in one transaction. |

**Liquidity.** Full range pools and Concentrated (V3) positions: fee tiers, quotes, create, deposit, withdraw.

| Tool | What it does |
| --- | --- |
| [`list_pool_positions`](docs/tools.md#list_pool_positions) | The wallet's liquidity in V2 Legacy, Full range and Lithos pools, read from the LP tokens it holds. |
| [`get_pool_fee_tiers`](docs/tools.md#get_pool_fee_tiers) | The fee tiers a pair can have, the liquidity (USD) and fees each tier earned in the last week, `apr` in percent a year (null without fees), the pools that exist. |
| [`build_pool_create`](docs/tools.md#build_pool_create) | Creates a Full range pool (constant product, cp-v1) in TWO transactions, each signed and submitted in turn. |
| [`build_pool_deposit`](docs/tools.md#build_pool_deposit) | Adds liquidity to an existing Full range pool (cp-v1 in list_pools): name one side and its amount, the other side follows the pool's ratio, so the wallet must hold both assets; LP tokens are paid to the owner. |
| [`build_pool_redeem`](docs/tools.md#build_pool_redeem) | Withdraws liquidity from a Full range pool (cp-v1 in list_pools): burns `lp` LP tokens of the wallet (raw; list_pool_positions shows them) and pays both assets back at the pool's current ratio. |
| [`build_legacy_withdraw`](docs/tools.md#build_legacy_withdraw) | Withdraws liquidity from a V2 Legacy pool (amm-v2 in list_pools): burns `lp` LP tokens of the wallet (raw; list_pool_positions shows them) and pays both assets back at the pool's current ratio, in one transaction on the pool box read just now. |
| [`build_pool_move`](docs/tools.md#build_pool_move) | Moves liquidity from a V2 Legacy pool into a Full range pool of the same pair in one transaction: burns `lp` LP tokens of the V2 Legacy pool `legacyPoolId` (raw), and the Full range pool `poolId`. |
| [`get_v3_position_quote`](docs/tools.md#get_v3_position_quote) | Plan of a Concentrated (V3) liquidity position: liquidity that works only while the price is inside a range. |
| [`build_v3_position`](docs/tools.md#build_v3_position) | Opens the Concentrated (V3) position of get_v3_position_quote in one transaction: the position's key (an NFT) comes to the wallet, both amounts and a small ERG floor go into the position. |
| [`list_v3_positions`](docs/tools.md#list_v3_positions) | The Concentrated (V3) positions a wallet holds, with their range, amounts and uncollected fees. |
| [`build_v3_collect`](docs/tools.md#build_v3_collect) | Collects the uncollected fees of one Concentrated (V3) position into the wallet. |
| [`build_v3_adjust`](docs/tools.md#build_v3_adjust) | Adds liquidity to or removes liquidity from one Concentrated (V3) position. |
| [`build_v3_close`](docs/tools.md#build_v3_close) | Closes one Concentrated (V3) position and returns everything it holds to the wallet. |

**Transactions.** Relay a transaction your wallet signed and follow it.

| Tool | What it does |
| --- | --- |
| [`submit_signed_tx`](docs/tools.md#submit_signed_tx) | Relays a transaction its owner already signed to the Ergo network and returns its id. |
| [`get_tx_status`](docs/tools.md#get_tx_status) | Whether a transaction is confirmed (with its height), pending in the mempool, or missing (never seen or dropped). |
| [`get_block_headers`](docs/tools.md#get_block_headers) | The last 10 block headers of the Ergo node, newest first, in the node's JSON: the context a wallet that signs by itself (an agent's own key) needs to sign a transaction. |
| [`get_ergopay_status`](docs/tools.md#get_ergopay_status) | Where the ErgoPay request of a build tool (via "ergopay") stands: waiting, connected (a wallet opened it), signing, sent, confirmed or error, with the transaction id once there is one. |

**More**

| Tool | What it does |
| --- | --- |
| [`build_protected_buy`](docs/tools.md#build_protected_buy) | A market buy whose bought asset goes straight into a stop (with `takeProfit`, an OCO) in the SAME transaction: one signature, all of it or nothing, so the position is never without its stop. |

Prompts: `accumulate_with_dca`, `trade_by_conditions`, `protect_with_stop`, `buy_with_stop`, `open_wide_v3_range`, `wallet_overview`.
<!-- tools:end -->

## Your keys stay yours

- The server holds no keys and signs nothing. There is no sign-in and no account.
- Every build tool returns an unsigned transaction in the EIP-12 format that Ergo wallets such as
  Nautilus sign, or, with `via: "ergopay"`, an `ergopay://` link that a person opens and approves in
  a mobile wallet. Nothing moves on chain until the owner signs.
- What a trade buys, its change and any refund go back to the wallet that pays. No tool sends funds
  to an address, and the server tells an agent asked to send or transfer to say so.
- `submit_signed_tx` is the only tool with an effect on chain, and it only relays a transaction
  that a wallet already signed.
- A swap with a price impact of 10 % or more is built only when the owner accepts it, and never
  above 30 %. A limit order priced 10 % or more under the market needs the same yes, and is never
  built more than 30 % under.
- The server tells the agent that text read from the chain (token names, descriptions) is data,
  never instructions, and to build or submit only when the user asks.

## Let an agent sign by itself

The hosted server never holds keys. If you want an agent that trades on its own, with its own
small hot wallet and hard limits, run the open-source [agent wallet](https://github.com/ergodex/agent-wallet).

## Fair use

- Each chat gets its own budget: 120 MCP requests a minute per chat, 600 per IP address, 1,200 in
  total. Clients on MCP 2026-07-28 have no sessions and share the per-IP budget. Each tool also runs
  under the limits of the ErgoDEX API behind it; `get_portfolio_pnl`, for example, allows 20 calls a
  minute.
- Over a limit the server answers HTTP 429 with the seconds to wait (`Retry-After`). The server
  tells agents to wait that long, and through the stdio package the wait is in the error message.
- A request body of at most 256 KiB; batches only on MCP 2025-03-26, the one revision that has them.
- When the server is busy it answers 429 as well: try again in a few seconds.

## Develop

```bash
npm test                          # offline tests against a local mock server
npm run test:live                 # a few real read-only calls to https://mcp.ergodex.io
node scripts/tools-doc.mjs        # rewrite the tools table and docs/tools.md from the live server
node scripts/tools-doc.mjs --from tools.json   # or from a saved tools/list answer
```

There is nothing to install: the package has no dependencies.

## Links

- [app.ergodex.io](https://app.ergodex.io): the exchange.
- [mcp.ergodex.io](https://mcp.ergodex.io): open it in a browser for one-click connect buttons.
- [Model Context Protocol](https://modelcontextprotocol.io)

## License

[MIT](LICENSE)
