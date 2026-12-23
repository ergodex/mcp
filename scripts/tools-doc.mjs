#!/usr/bin/env node
// Rewrites the tools table in README.md (between the tools markers) and docs/tools.md from the
// server's own tools/list and prompts/list, so the documentation says what the server says.
//
//   node scripts/tools-doc.mjs                  from the hosted server (or ERGODEX_MCP_URL)
//   node scripts/tools-doc.mjs --url <url>      from another server
//   node scripts/tools-doc.mjs --from <file>    from a saved JSON file: a tools/list answer, its
//                                               result, { tools, prompts, instructions } or an
//                                               array of tools
//   add --check                                 to write nothing and exit 1 when a file would change

import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { createBridge, settingsFromEnv } from "../src/bridge.js";

export const START = "<!-- tools:start -->";
export const END = "<!-- tools:end -->";
const README = new URL("../README.md", import.meta.url);
const DOCS = new URL("../docs/tools.md", import.meta.url);

export const GROUPS = [
  { id: "market", title: "Market", blurb: "Tokens, pools, quotes, candles, depth and trades." },
  { id: "account", title: "Wallet", blurb: "What one address holds, its profit and loss, and its orders." },
  { id: "trade", title: "Trade", blurb: "Quotes, and unsigned transactions for swaps, limit orders, DCA plans, stops, smart orders and cancels." },
  { id: "liquidity", title: "Liquidity", blurb: "Full range pools and Concentrated (V3) positions: fee tiers, quotes, create, deposit, withdraw." },
  { id: "transaction", title: "Transactions", blurb: "Relay a transaction your wallet signed and follow it." },
  { id: "other", title: "More", blurb: "" },
];

/** The server's groups for a list without them (tools/list has no group field); a new tool lands in "More". */
const GROUP_OF = {
  get_network_status: "market",
  find_tokens: "market",
  list_pools: "market",
  get_quote: "market",
  get_price_bars: "market",
  get_indicators: "market",
  get_pool_candles: "market",
  get_order_book: "market",
  get_recent_trades: "market",
  get_market_movers: "market",
  get_balances: "account",
  get_portfolio_pnl: "account",
  list_orders: "account",
  get_order_history: "account",
  get_order_status: "account",
  get_telegram_alerts_link: "account",
  list_pool_positions: "liquidity",
  build_legacy_withdraw: "liquidity",
  build_pool_move: "liquidity",
  list_v3_positions: "liquidity",
  build_v3_collect: "liquidity",
  build_v3_adjust: "liquidity",
  build_v3_close: "liquidity",
  get_sigmausd_bank: "trade",
  get_sigmausd_quote: "trade",
  build_sigmausd_mint_redeem: "trade",
  build_swap: "trade",
  build_limit_order: "trade",
  build_cancel_order: "trade",
  get_dca_quote: "trade",
  build_dca_plan: "trade",
  get_stop_quote: "trade",
  build_stop_order: "trade",
  build_smart_order: "trade",
  build_lithos_order: "trade",
  build_lithos_twap: "trade",
  build_lithos_limit: "trade",
  get_pool_fee_tiers: "liquidity",
  build_pool_create: "liquidity",
  build_pool_deposit: "liquidity",
  build_pool_redeem: "liquidity",
  get_v3_position_quote: "liquidity",
  build_v3_position: "liquidity",
  submit_signed_tx: "transaction",
  get_tx_status: "transaction",
  get_block_headers: "transaction",
  get_ergopay_status: "transaction",
};

const KIND_TEXT = {
  read: "Reads only: changes nothing.",
  build: "Builds an unsigned transaction (or an ErgoPay request): nothing moves until the owner signs it in their wallet.",
  submit: "Relays a transaction its owner already signed. It cannot sign.",
};

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

/** Accepts the shapes a saved list comes in and returns { tools, prompts, instructions }. */
export function readCatalogue(value) {
  let body = value;
  if (isObject(body) && isObject(body.result)) body = body.result;
  let catalogue;
  if (Array.isArray(body)) catalogue = { tools: body, prompts: [], instructions: null };
  else if (isObject(body) && Array.isArray(body.tools)) {
    catalogue = { tools: body.tools, prompts: Array.isArray(body.prompts) ? body.prompts : [], instructions: typeof body.instructions === "string" ? body.instructions : null };
  } else throw new Error("expected a tools/list answer, its result, { tools: [...] } or an array of tools");
  for (const [index, tool] of catalogue.tools.entries()) {
    if (!isObject(tool) || typeof tool.name !== "string" || !tool.name) throw new Error(`tool ${index} has no name`);
  }
  return catalogue;
}

export function kindOf(tool) {
  if (tool.kind === "read" || tool.kind === "build" || tool.kind === "submit") return tool.kind;
  if (tool.name.startsWith("build_")) return "build";
  if (isObject(tool.annotations) && (tool.annotations.readOnlyHint === false || tool.annotations.destructiveHint === true)) return "submit";
  return "read";
}

export function groupOf(tool) {
  const id = typeof tool.group === "string" ? tool.group : GROUP_OF[tool.name];
  return GROUPS.some((group) => group.id === id) ? id : "other";
}

/** The first sentence of a description, shortened at a clause when it is long, for the README table. */
export function summary(text, max = 250) {
  const clean = String(text ?? "").replace(/\s+/g, " ").trim();
  const first = firstSentence(clean);
  if (first.length <= max) return first;
  const head = first.slice(0, max);
  for (const mark of [" (", "; ", ": "]) {
    const at = head.lastIndexOf(mark);
    if (at > 60) return `${head.slice(0, at).replace(/[,;:]$/, "")}.`;
  }
  return `${head.slice(0, head.lastIndexOf(" "))} ...`;
}

function firstSentence(text) {
  const end = /[.!?](?=\s)/g;
  for (let match = end.exec(text); match; match = end.exec(text)) {
    if (/\b(e\.g|i\.e|etc|vs)\.$/i.test(text.slice(Math.max(0, match.index - 4), match.index + 1))) continue;
    return text.slice(0, match.index + 1);
  }
  return text;
}

/** `<` outside code spans would be read as HTML. */
export function escapeText(text) {
  return String(text)
    .split(/(`[^`]*`)/)
    .map((part) => (part.startsWith("`") && part.endsWith("`") && part.length > 1 ? part : part.replace(/</g, "&lt;")))
    .join("");
}

/** One table cell: one line, pipes escaped (also inside code spans, as tables need). */
export function cell(text) {
  return escapeText(String(text ?? "").replace(/\s+/g, " ").trim()).replace(/\|/g, "\\|");
}

const code = (value) => `\`${value}\``;

export function typeText(schema) {
  if (!isObject(schema)) return "";
  const type = Array.isArray(schema.type) ? schema.type.join(" or ") : schema.type;
  let text;
  if (Array.isArray(schema.enum)) text = `${type ?? "value"}: ${schema.enum.map((value) => code(typeof value === "string" ? value : JSON.stringify(value))).join(", ")}`;
  else if (type === "array") text = `array of ${isObject(schema.items) ? typeText(schema.items) : "values"}${typeof schema.maxItems === "number" ? `, up to ${schema.maxItems}` : ""}`;
  else if (type === "object" && isObject(schema.properties)) text = `object with ${Object.keys(schema.properties).map(code).join(", ")}`;
  else text = type ?? "any";
  const low = schema.minimum;
  const high = schema.maximum;
  if (typeof low === "number" && typeof high === "number") text += `, ${low} to ${high}`;
  else if (typeof low === "number") text += `, at least ${low}`;
  else if (typeof high === "number") text += `, at most ${high}`;
  if (typeof schema.pattern === "string") text += `, matching ${code(schema.pattern)}`;
  if (schema.default !== undefined) text += `, default ${code(JSON.stringify(schema.default))}`;
  return text;
}

function grouped(tools) {
  return GROUPS.map((group) => ({ ...group, tools: tools.filter((tool) => groupOf(tool) === group.id) })).filter((group) => group.tools.length);
}

function countLine(tools) {
  const kinds = { read: 0, build: 0, submit: 0 };
  for (const tool of tools) kinds[kindOf(tool)] += 1;
  const parts = [`${kinds.read} read`, `${kinds.build} build an unsigned transaction`];
  if (kinds.submit) parts.push(`${kinds.submit} relays a transaction you signed`);
  return `${tools.length} tools: ${parts.join(", ")}.`;
}

/** The block between the markers in README.md. */
export function renderReadmeBlock(catalogue) {
  const out = [`${countLine(catalogue.tools)} Every argument is in [docs/tools.md](docs/tools.md).`, ""];
  for (const group of grouped(catalogue.tools)) {
    out.push(group.blurb ? `**${group.title}.** ${group.blurb}` : `**${group.title}**`, "", "| Tool | What it does |", "| --- | --- |");
    for (const tool of group.tools) out.push(`| [${code(tool.name)}](docs/tools.md#${tool.name}) | ${cell(summary(tool.description))} |`);
    out.push("");
  }
  if (catalogue.prompts.length) out.push(`Prompts: ${catalogue.prompts.map((prompt) => code(prompt.name)).join(", ")}.`, "");
  return out.join("\n").trimEnd();
}

function argumentsTable(schema) {
  const properties = isObject(schema) && isObject(schema.properties) ? schema.properties : {};
  const names = Object.keys(properties);
  if (!names.length) return ["No arguments."];
  const required = new Set(Array.isArray(schema.required) ? schema.required : []);
  const rows = ["| Argument | Type | Required | Description |", "| --- | --- | --- | --- |"];
  for (const name of names) {
    const property = properties[name];
    rows.push(`| ${code(name)} | ${cell(typeText(property))} | ${required.has(name) ? "yes" : "no"} | ${cell(isObject(property) ? property.description ?? "" : "")} |`);
  }
  return rows;
}

/** docs/tools.md in full. */
export function renderDocs(catalogue) {
  const groups = grouped(catalogue.tools);
  const out = [
    "# ErgoDEX MCP tools",
    "",
    "Every tool of the ErgoDEX MCP server (`https://mcp.ergodex.io`) with the description and the arguments the server gives your AI agent.",
    "Generated by `scripts/tools-doc.mjs` from the server's `tools/list`; do not edit by hand.",
    "",
    countLine(catalogue.tools),
    "",
  ];
  for (const group of groups) out.push(`- **${group.title}**: ${group.tools.map((tool) => `[${code(tool.name)}](#${tool.name})`).join(", ")}`);
  if (catalogue.prompts.length) out.push(`- **Prompts**: ${catalogue.prompts.map((prompt) => code(prompt.name)).join(", ")}`);
  out.push("");
  if (catalogue.instructions) {
    out.push("## What the server tells the agent", "", "The `instructions` of the server's answer to `initialize`:", "");
    out.push(...escapeText(catalogue.instructions).split("\n").map((line) => `> ${line}`.trimEnd()), "");
  }
  for (const group of groups) {
    out.push(`## ${group.title}`, "");
    if (group.blurb) out.push(group.blurb, "");
    for (const tool of group.tools) {
      out.push(`### ${code(tool.name)}`, "");
      const title = tool.title ?? (isObject(tool.annotations) ? tool.annotations.title : undefined);
      out.push(`${title ? `**${escapeText(title)}.** ` : ""}${KIND_TEXT[kindOf(tool)]}`, "");
      if (tool.description) out.push(escapeText(String(tool.description).trim()), "");
      out.push(...argumentsTable(tool.inputSchema), "");
    }
  }
  if (catalogue.prompts.length) {
    out.push("## Prompts", "");
    for (const prompt of catalogue.prompts) {
      out.push(`### ${code(prompt.name)}`, "");
      if (prompt.description) out.push(escapeText(String(prompt.description).trim()), "");
      const args = Array.isArray(prompt.arguments) ? prompt.arguments : [];
      if (!args.length) out.push("No arguments.", "");
      else {
        out.push("| Argument | Required | Description |", "| --- | --- | --- |");
        for (const arg of args) out.push(`| ${code(arg.name)} | ${arg.required ? "yes" : "no"} | ${cell(arg.description ?? "")} |`);
        out.push("");
      }
    }
  }
  return `${out.join("\n").trimEnd()}\n`;
}

/** Puts `block` between the markers; the rest of the README stays as it is. */
export function replaceBlock(text, block) {
  const start = text.indexOf(START);
  const end = text.indexOf(END);
  if (start === -1 || end === -1 || end < start) throw new Error(`README.md needs the markers ${START} and ${END}`);
  return `${text.slice(0, start + START.length)}\n${block}\n${text.slice(end)}`;
}

/** initialize, tools/list (every page) and prompts/list through the package's own bridge. */
export async function fetchCatalogue(url) {
  const answers = new Map();
  const bridge = createBridge({
    url,
    timeoutMs: 30_000,
    write: (line) => {
      const message = JSON.parse(line);
      if (isObject(message) && message.id !== undefined) answers.set(message.id, message);
    },
    log: (text) => process.stderr.write(`tools-doc: ${text}\n`),
  });
  let next = 0;
  const ask = async (method, params) => {
    const id = ++next;
    bridge.handleLine(JSON.stringify({ jsonrpc: "2.0", id, method, params }));
    await bridge.idle();
    return answers.get(id);
  };
  const listAll = async (method, key) => {
    const items = [];
    let cursor;
    do {
      const answer = await ask(method, cursor ? { cursor } : {});
      if (!answer || answer.error) {
        if (answer && answer.error && answer.error.code === -32601) return items;
        throw new Error(`${method}: ${answer ? answer.error.message : "no answer"}`);
      }
      items.push(...(answer.result[key] ?? []));
      cursor = answer.result.nextCursor;
    } while (cursor);
    return items;
  };
  try {
    const init = await ask("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "ergodex-mcp-tools-doc", version: "1" } });
    if (!init || !isObject(init.result)) throw new Error(`initialize: ${init && init.error ? init.error.message : "no answer"}`);
    bridge.handleLine(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }));
    await bridge.idle();
    const tools = await listAll("tools/list", "tools");
    const prompts = await listAll("prompts/list", "prompts");
    return { tools, prompts, instructions: typeof init.result.instructions === "string" ? init.result.instructions : null };
  } finally {
    await bridge.close();
  }
}

function parseArgs(argv) {
  const options = { from: null, url: null, check: false };
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === "--check") options.check = true;
    else if (arg === "--from" || arg === "--url") {
      const value = argv[++index];
      if (!value) throw new Error(`${arg} needs a value`);
      options[arg.slice(2)] = value;
    } else throw new Error(`unknown argument: ${arg} (use --from <file>, --url <url>, --check)`);
  }
  return options;
}

async function main(argv) {
  const options = parseArgs(argv);
  const url = options.url ?? settingsFromEnv(process.env).url;
  const catalogue = options.from ? readCatalogue(JSON.parse(readFileSync(options.from, "utf8"))) : await fetchCatalogue(url);
  if (!catalogue.tools.length) throw new Error("the list has no tools: nothing written");
  const files = [
    { url: README, name: "README.md", text: replaceBlock(readFileSync(README, "utf8"), renderReadmeBlock(catalogue)) },
    { url: DOCS, name: "docs/tools.md", text: renderDocs(catalogue) },
  ];
  const source = options.from ? "the file" : url;
  let stale = 0;
  for (const file of files) {
    let current = null;
    try {
      current = readFileSync(file.url, "utf8");
    } catch {
      current = null;
    }
    if (current === file.text) continue;
    stale += 1;
    if (options.check) process.stderr.write(`${file.name} differs from ${source}\n`);
    else writeFileSync(file.url, file.text);
  }
  const prompts = catalogue.prompts.length ? `, ${catalogue.prompts.length} prompts` : "";
  process.stderr.write(`${catalogue.tools.length} tools${prompts} from ${source}: ${stale ? (options.check ? `${stale} file(s) out of date` : `${stale} file(s) written`) : "up to date"}\n`);
  if (options.check && stale) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`tools-doc: ${error.message}\n`);
    process.exitCode = 1;
  });
}
