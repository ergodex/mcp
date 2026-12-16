import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { cell, END, kindOf, readCatalogue, renderDocs, renderReadmeBlock, replaceBlock, START, summary, typeText } from "../scripts/tools-doc.mjs";

const SCRIPT = fileURLToPath(new URL("../scripts/tools-doc.mjs", import.meta.url));
const README = new URL("../README.md", import.meta.url);
const DOCS = new URL("../docs/tools.md", import.meta.url);

const TOOLS = [
  {
    name: "get_quote",
    title: "Quote a swap",
    description: "Best route for an amount: pools, the bank. Second sentence.",
    inputSchema: {
      type: "object",
      properties: {
        sell: { type: "string", description: "Token id or \"ERG\"." },
        slippageBps: { type: "integer", minimum: 0, maximum: 5000, description: "Default 50 (0.5 %)." },
        via: { type: "string", enum: ["unsigned", "ergopay"], description: "a | b <c>" },
      },
      required: ["sell"],
    },
    annotations: { readOnlyHint: true },
  },
  { name: "build_swap", title: "Build a market swap", description: "Builds a swap.", inputSchema: { type: "object", properties: {} }, annotations: { readOnlyHint: true } },
  { name: "submit_signed_tx", title: "Submit", description: "Relays a signed transaction.", inputSchema: { type: "object", properties: { tx: { type: "string" } }, required: ["tx"] }, annotations: { readOnlyHint: false, destructiveHint: true } },
  { name: "brand_new_tool", description: "Something new.", inputSchema: { type: "object" } },
];

test("readCatalogue takes a tools/list answer, its result, a catalogue or a bare array", () => {
  const answer = { jsonrpc: "2.0", id: 1, result: { tools: TOOLS } };
  assert.equal(readCatalogue(answer).tools.length, 4);
  assert.equal(readCatalogue(answer.result).tools.length, 4);
  assert.equal(readCatalogue(TOOLS).tools.length, 4);
  const catalogue = readCatalogue({ tools: TOOLS, prompts: [{ name: "p" }], instructions: "Be careful." });
  assert.equal(catalogue.prompts.length, 1);
  assert.equal(catalogue.instructions, "Be careful.");
  assert.throws(() => readCatalogue({ nope: true }), /expected/);
  assert.throws(() => readCatalogue([{ description: "no name" }]), /no name/);
});

test("kinds come from the name and the annotations, or from a kind field", () => {
  assert.deepEqual(TOOLS.map(kindOf), ["read", "build", "submit", "read"]);
  assert.equal(kindOf({ name: "x", kind: "build" }), "build");
});

test("summary is the first sentence, shortened at a clause when long", () => {
  assert.equal(summary("One thing. Two things."), "One thing.");
  assert.equal(summary("Use e.g. this one. Then more."), "Use e.g. this one.");
  assert.equal(summary("Price 0.5 % and `x`. Next"), "Price 0.5 % and `x`.");
  const long = `${"word ".repeat(30)}(an aside that goes on ${"and on ".repeat(30)}).`;
  assert.equal(summary(long), `${"word ".repeat(30).trim()}.`);
});

test("table cells stay on one line, with pipes and HTML escaped outside code", () => {
  assert.equal(cell("a | b\n<c> `<d>`"), "a \\| b &lt;c> `<d>`");
});

test("argument types show enums, ranges, arrays and patterns", () => {
  assert.equal(typeText({ type: "string", enum: ["1H", "1D"] }), "string: `1H`, `1D`");
  assert.equal(typeText({ type: "integer", minimum: 1, maximum: 50 }), "integer, 1 to 50");
  assert.equal(typeText({ type: "array", items: { type: "string" }, maxItems: 19 }), "array of string, up to 19");
  assert.equal(typeText({ type: "string", pattern: "^[1-9][0-9]*$" }), "string, matching `^[1-9][0-9]*$`");
  assert.equal(typeText({ type: "object", properties: { x: {}, y: {} } }), "object with `x`, `y`");
});

test("the README block groups the tools and links each to its docs entry", () => {
  const block = renderReadmeBlock(readCatalogue(TOOLS));
  assert.match(block, /^4 tools: 2 read, 1 build an unsigned transaction, 1 relays a transaction you signed\./);
  assert.match(block, /\| \[`get_quote`\]\(docs\/tools\.md#get_quote\) \| Best route for an amount: pools, the bank\. \|/);
  assert.match(block, /\*\*More\*\*[\s\S]*brand_new_tool/);
  assert.ok(block.indexOf("**Market.**") < block.indexOf("**Trade.**"));
});

test("docs list every tool with its arguments, and the prompts when there are any", () => {
  const docs = renderDocs(readCatalogue({ tools: TOOLS, prompts: [{ name: "swap-help", description: "Help.", arguments: [{ name: "pair", required: true }] }], instructions: "Read first." }));
  for (const tool of TOOLS) assert.match(docs, new RegExp(`^### \`${tool.name}\`$`, "m"));
  assert.match(docs, /\| `slippageBps` \| integer, 0 to 5000 \| no \| Default 50 \(0\.5 %\)\. \|/);
  assert.match(docs, /\| `via` \| string: `unsigned`, `ergopay` \| no \| a \\\| b &lt;c> \|/);
  assert.match(docs, /^> Read first\.$/m);
  assert.match(docs, /## Prompts[\s\S]*### `swap-help`[\s\S]*\| `pair` \| yes \|/);
  assert.ok(docs.endsWith("\n") && !docs.endsWith("\n\n"));
});

test("replaceBlock changes only what is between the markers", () => {
  const text = `# Title\n\n${START}\nold\n${END}\n\nAfter.\n`;
  assert.equal(replaceBlock(text, "new"), `# Title\n\n${START}\nnew\n${END}\n\nAfter.\n`);
  assert.throws(() => replaceBlock("# no markers", "x"), /markers/);
});

test("README.md and docs/tools.md name the same tools", () => {
  const readme = readFileSync(README, "utf8");
  const block = readme.slice(readme.indexOf(START), readme.indexOf(END));
  const inReadme = [...block.matchAll(/^\| \[`([a-z0-9_]+)`\]/gm)].map((match) => match[1]);
  const docs = readFileSync(DOCS, "utf8");
  // Only the tool sections: the prompts come after "## Prompts" and are not in the README's tool table.
  const toolsPart = docs.includes("\n## Prompts") ? docs.slice(0, docs.indexOf("\n## Prompts")) : docs;
  const inDocs = [...toolsPart.matchAll(/^### `([a-z0-9_]+)`$/gm)].map((match) => match[1]);
  assert.ok(inReadme.length > 0);
  assert.deepEqual(inReadme, inDocs);
});

test("--from with --check writes nothing and reports a difference", () => {
  const dir = mkdtempSync(join(tmpdir(), "ergodex-mcp-test-"));
  const file = join(dir, "tools.json");
  writeFileSync(file, JSON.stringify({ jsonrpc: "2.0", id: 1, result: { tools: TOOLS } }));
  const before = [readFileSync(README, "utf8"), readFileSync(DOCS, "utf8")];
  let run;
  try {
    run = spawnSync(process.execPath, [SCRIPT, "--from", file, "--check"], { encoding: "utf8" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  assert.equal(run.status, 1);
  assert.match(run.stderr, /out of date/);
  assert.equal(run.stdout, "");
  assert.deepEqual([readFileSync(README, "utf8"), readFileSync(DOCS, "utf8")], before);
});
