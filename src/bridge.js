// The bridge between an MCP client on stdio and the ErgoDEX MCP server over Streamable HTTP.
//
// Every JSON-RPC message the client writes is sent as it is, in one HTTP POST, to the server URL.
// Whatever the server answers (a JSON body or an event stream) goes back to the client one message
// per line. The bridge knows no method of its own: tools, resources, prompts and anything newer pass
// through unchanged. When the server cannot be reached, times out or answers with an HTTP error, the
// client gets a JSON-RPC error for its request instead of silence.

import { readFileSync } from "node:fs";

export const DEFAULT_URL = "https://mcp.ergodex.io";
export const DEFAULT_TIMEOUT_MS = 60_000;
export const VERSION = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;

/** JSON-RPC error codes of the bridge's own answers. */
export const ERROR = {
  /** A line on stdin that is not JSON. */
  parse: -32700,
  /** A line on stdin that is JSON but not a JSON-RPC message. */
  invalidRequest: -32600,
  /** The server's answer could not be read, or there was none. */
  badAnswer: -32603,
  /** The server could not be reached, answered with an HTTP error or ended the stream early. */
  server: -32000,
  /** No answer within the timeout. */
  timeout: -32001,
};

const SESSION_HEADER = "mcp-session-id";
const PROTOCOL_HEADER = "mcp-protocol-version";
const CLOSE_TIMEOUT_MS = 5_000;

/** Reads the settings from the environment; throws an Error with a message for the user. */
export function settingsFromEnv(env = process.env) {
  const text = (env.ERGODEX_MCP_URL ?? "").trim() || DEFAULT_URL;
  let url;
  try {
    url = new URL(text);
  } catch {
    throw new Error(`ERGODEX_MCP_URL is not a URL: ${text}`);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error(`ERGODEX_MCP_URL must start with https:// (got ${url.protocol})`);
  let timeoutMs = DEFAULT_TIMEOUT_MS;
  const timeoutText = (env.ERGODEX_MCP_TIMEOUT_MS ?? "").trim();
  if (timeoutText) {
    timeoutMs = Number(timeoutText);
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1_000 || timeoutMs > 600_000) {
      throw new Error(`ERGODEX_MCP_TIMEOUT_MS must be a whole number of milliseconds from 1000 to 600000 (got ${timeoutText})`);
    }
  }
  const debug = /^(1|true|yes|on)$/i.test((env.ERGODEX_MCP_DEBUG ?? "").trim());
  return { url: url.href, timeoutMs, debug, plainHttp: url.protocol === "http:" && !isLoopback(url.hostname) };
}

function isLoopback(hostname) {
  return hostname === "localhost" || hostname === "[::1]" || /^127\.\d+\.\d+\.\d+$/.test(hostname);
}

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const hasId = (message) => isObject(message) && (typeof message.id === "string" || typeof message.id === "number");
const isRequest = (message) => hasId(message) && typeof message.method === "string";
const isResponse = (message) => hasId(message) && ("result" in message || "error" in message);
const isMessage = (value) => isObject(value) && value.jsonrpc === "2.0";
const idKey = (id) => `${typeof id}:${id}`;

/** The ids of the requests in one message (one, or several in a batch), which each need an answer. */
function requestIds(message) {
  const items = Array.isArray(message) ? message : [message];
  return items.filter(isRequest).map((item) => item.id);
}

function describe(message) {
  if (Array.isArray(message)) return `batch of ${message.length}`;
  if (!isObject(message)) return "message";
  if (typeof message.method === "string") return hasId(message) ? `${message.method} #${message.id}` : message.method;
  return hasId(message) ? `response #${message.id}` : "message";
}

function errorLine(id, code, message, data) {
  const error = data === undefined ? { code, message } : { code, message, data };
  return JSON.stringify({ jsonrpc: "2.0", id, error });
}

/** A JSON text on one line: a literal line break can only be whitespace between JSON tokens. */
const oneLine = (text) => text.replace(/[\r\n]+/g, "");

/** Seconds to wait from a Retry-After header (seconds or an HTTP date), or null. */
function retryAfterSeconds(value) {
  if (!value) return null;
  const text = value.trim();
  if (/^\d+$/.test(text)) return Number(text);
  const at = Date.parse(text);
  return Number.isNaN(at) ? null : Math.max(0, Math.ceil((at - Date.now()) / 1000));
}

function causeOf(error) {
  const cause = error && error.cause;
  if (cause && typeof cause === "object") return cause.code || cause.message || String(cause);
  return (error && error.message) || String(error);
}

/**
 * Creates a bridge. `write(line)` receives each message for the client as one line of JSON text
 * (no line break); `log(text)` receives diagnostics, never protocol messages.
 */
export function createBridge({ url = DEFAULT_URL, timeoutMs = DEFAULT_TIMEOUT_MS, write, log = () => {}, debug = false, fetch: fetchImpl = globalThis.fetch }) {
  if (typeof fetchImpl !== "function") throw new Error("this Node.js has no fetch: use Node.js 18 or newer");
  if (typeof write !== "function") throw new Error("write is required");
  const host = new URL(url).host;
  const userAgent = `ergodex-mcp/${VERSION} (node ${process.versions.node})`;

  /** Set when the server gives one (a stateful server); sent back on every later request. */
  let sessionId = null;
  /** The protocol version the server chose in its answer to initialize. */
  let protocolVersion = null;
  /** The client's last initialize, to start a new session when the server ends the old one. */
  let lastInitialize = null;
  let renewing = null;
  let renewals = 0;
  /** Requests waiting for the server, by id, so notifications/cancelled can stop them. */
  const inFlight = new Map();
  const pending = new Set();

  function openCall(ids) {
    const controller = new AbortController();
    const call = {
      signal: controller.signal,
      ids,
      timedOut: false,
      cancelled: false,
      timer: null,
      /** The timeout counts from the last sign of life, so a long event stream that keeps talking lives on. */
      touch() {
        clearTimeout(call.timer);
        call.timer = setTimeout(() => {
          call.timedOut = true;
          controller.abort();
        }, timeoutMs);
      },
      cancel() {
        call.cancelled = true;
        controller.abort();
      },
      close() {
        clearTimeout(call.timer);
        for (const id of ids) if (inFlight.get(idKey(id)) === call) inFlight.delete(idKey(id));
      },
    };
    for (const id of ids) inFlight.set(idKey(id), call);
    call.touch();
    return call;
  }

  /** One HTTP POST. Event-stream messages go to `onMessage` as they arrive; a plain body comes back as text. */
  async function exchange(body, initialize, call, onMessage) {
    const headers = { "content-type": "application/json", accept: "application/json, text/event-stream", "user-agent": userAgent };
    if (protocolVersion && !initialize) headers[PROTOCOL_HEADER] = protocolVersion;
    const sentSession = initialize ? null : sessionId;
    if (sentSession) headers[SESSION_HEADER] = sentSession;
    const started = Date.now();
    const response = await fetchImpl(url, { method: "POST", headers, body, signal: call.signal });
    call.touch();
    if (debug) log(`HTTP ${response.status} in ${Date.now() - started} ms`);
    const given = response.headers.get(SESSION_HEADER);
    if (given) sessionId = given;
    // A stateful server forgets a session (a restart, an expiry) with 404: start a new one.
    if (response.status === 404 && sentSession) {
      await discard(response);
      return { sessionGone: sentSession };
    }
    const type = (response.headers.get("content-type") || "").toLowerCase();
    if (response.ok && type.includes("text/event-stream") && response.body) {
      await readEventStream(response, call, onMessage);
      return { status: response.status, ok: true, streamed: true };
    }
    const text = await response.text();
    return { status: response.status, ok: response.ok, text, retryAfter: response.headers.get("retry-after") };
  }

  async function discard(response) {
    try {
      await response.body?.cancel();
    } catch {
      // nothing to free
    }
  }

  /** Server-Sent Events: each event's data is one JSON-RPC message. */
  async function readEventStream(response, call, onMessage) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let data = [];
    const dispatch = () => {
      if (!data.length) return;
      const payload = data.join("\n");
      data = [];
      let message;
      try {
        message = JSON.parse(payload);
      } catch {
        log("the event stream sent an event that is not JSON; skipped");
        return;
      }
      onMessage(message, oneLine(payload));
    };
    const readLine = (line) => {
      if (line === "") return dispatch();
      if (line.startsWith(":")) return undefined;
      const colon = line.indexOf(":");
      const field = colon === -1 ? line : line.slice(0, colon);
      let value = colon === -1 ? "" : line.slice(colon + 1);
      if (value.startsWith(" ")) value = value.slice(1);
      if (field === "data") data.push(value);
      return undefined;
    };
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      call.touch();
      buffer += decoder.decode(value, { stream: true });
      for (;;) {
        const at = buffer.search(/[\r\n]/);
        if (at === -1) break;
        // A \r at the very end may be the first half of \r\n: wait for the next chunk.
        if (buffer[at] === "\r" && at === buffer.length - 1) break;
        const width = buffer[at] === "\r" && buffer[at + 1] === "\n" ? 2 : 1;
        readLine(buffer.slice(0, at));
        buffer = buffer.slice(at + width);
      }
      // Every request of the message has its answer: the rest of the stream is not needed.
      if (call.answered()) {
        await reader.cancel().catch(() => {});
        return;
      }
    }
    buffer += decoder.decode();
    for (const line of buffer.split(/\r\n|\r|\n/)) readLine(line);
    dispatch();
  }

  /** The client's initialize again, quietly, after the server ended the session. */
  async function renewSession(stale) {
    if (sessionId && sessionId !== stale) return;
    if (sessionId === stale) sessionId = null;
    if (!renewing) {
      renewing = (async () => {
        log("the server ended the session; starting a new one");
        const initialize = { ...lastInitialize, id: `ergodex-mcp-renew-${++renewals}` };
        const answers = await quietExchange(JSON.stringify(initialize), true);
        const answer = answers.find((item) => isObject(item) && item.id === initialize.id);
        if (!answer || !isObject(answer.result)) throw new Error("the server refused a new session");
        if (typeof answer.result.protocolVersion === "string") protocolVersion = answer.result.protocolVersion;
        await quietExchange(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }), false);
      })().finally(() => {
        renewing = null;
      });
    }
    await renewing;
  }

  async function quietExchange(body, initialize) {
    const call = openCall([]);
    call.answered = () => false;
    const answers = [];
    try {
      const outcome = await exchange(body, initialize, call, (message) => answers.push(message));
      if (outcome.sessionGone || !outcome.ok) throw new Error(`HTTP ${outcome.status ?? 404}`);
      if (outcome.text && outcome.text.trim()) answers.push(JSON.parse(outcome.text));
      return answers.flat();
    } finally {
      call.close();
    }
  }

  async function forward(message, raw) {
    const ids = requestIds(message);
    const initialize = isObject(message) && message.method === "initialize";
    if (initialize) {
      lastInitialize = message;
      sessionId = null;
      protocolVersion = null;
    }
    if (debug) log(`-> ${describe(message)}`);
    const call = openCall(ids);
    const answered = new Set();
    call.answered = () => ids.length > 0 && ids.every((id) => answered.has(idKey(id)));
    const deliver = (answer, line) => {
      if (call.cancelled) return;
      // Only JSON-RPC messages reach the client; anything else would break its stream.
      if (Array.isArray(answer)) {
        const messages = answer.filter(isMessage);
        if (messages.length !== answer.length) {
          log(`${host} sent ${answer.length - messages.length} item(s) that are not JSON-RPC; dropped`);
          if (!messages.length) return;
          answer = messages;
          line = JSON.stringify(messages);
        }
      } else if (!isMessage(answer)) {
        log(`${host} sent an answer that is not JSON-RPC; dropped`);
        return;
      }
      for (const item of Array.isArray(answer) ? answer : [answer]) {
        if (!isResponse(item)) continue;
        answered.add(idKey(item.id));
        if (initialize && item.id === message.id && isObject(item.result) && typeof item.result.protocolVersion === "string") {
          protocolVersion = item.result.protocolVersion;
        }
      }
      write(line);
    };
    const fail = (code, text, data) => {
      if (call.cancelled) return;
      if (!ids.length) {
        log(`${describe(message)}: ${text}`);
        return;
      }
      for (const id of ids) {
        if (answered.has(idKey(id))) continue;
        answered.add(idKey(id));
        write(errorLine(id, code, text, data));
      }
    };
    try {
      if (renewing && !initialize) await renewing.catch(() => {});
      let outcome = await exchange(raw, initialize, call, deliver);
      if (outcome.sessionGone && lastInitialize && !initialize) {
        await renewSession(outcome.sessionGone);
        outcome = await exchange(raw, initialize, call, deliver);
      }
      if (outcome.sessionGone) return fail(ERROR.server, `${host} ended the session; restart the MCP server`, { httpStatus: 404 });
      if (!outcome.streamed) settle(outcome, message, ids, deliver, fail);
      // Whatever came back, every request gets an answer.
      if (ids.length && !call.answered()) {
        if (outcome.streamed) fail(ERROR.server, `${host} ended the event stream without an answer`);
        else fail(ERROR.badAnswer, `${host} sent no answer to this request`, { httpStatus: outcome.status });
      }
      return undefined;
    } catch (error) {
      if (call.cancelled) return undefined;
      if (call.timedOut) return fail(ERROR.timeout, `no answer from ${host} in ${Math.round(timeoutMs / 1000)} s`, { timeoutMs });
      return fail(ERROR.server, `cannot reach ${host}: ${causeOf(error)}`);
    } finally {
      call.close();
    }
  }

  /** A plain (not streamed) answer: pass it on, or turn an HTTP error into JSON-RPC errors. */
  function settle(outcome, message, ids, deliver, fail) {
    const { status, ok, text, retryAfter } = outcome;
    let parsed;
    try {
      parsed = text.trim() ? JSON.parse(text) : undefined;
    } catch {
      parsed = undefined;
    }
    if (!ids.length) {
      // A notification or a response of the client: nothing goes back, only a note when it failed.
      if (!ok) log(`${describe(message)}: ${host} answered HTTP ${status}`);
      return;
    }
    if (ok) {
      if (parsed === undefined) return fail(ERROR.badAnswer, text.trim() ? `${host} sent an answer that is not JSON` : `${host} sent no answer`, { httpStatus: status });
      return deliver(parsed, oneLine(text));
    }
    // An HTTP error that still carries a JSON-RPC error: pass it on, with the request's id when the
    // server could not read one (a parse error answers with id null).
    if (isObject(parsed) && parsed.jsonrpc === "2.0" && isObject(parsed.error) && ids.length === 1) {
      const id = parsed.id ?? ids[0];
      return deliver({ ...parsed, id }, JSON.stringify({ ...parsed, id }));
    }
    const wait = retryAfterSeconds(retryAfter);
    const said = isObject(parsed) ? (typeof parsed.error === "string" ? parsed.error : isObject(parsed.error) ? parsed.error.message : null) : null;
    const reason = typeof said === "string" && said ? ` (${said.slice(0, 200)})` : "";
    const data = { httpStatus: status };
    if (wait !== null) data.retryAfterSeconds = wait;
    return fail(ERROR.server, `${host} answered HTTP ${status}${reason}${wait !== null ? `; retry after ${wait} s` : ""}`, data);
  }

  function track(promise) {
    const done = promise
      .catch((error) => log(`unexpected error: ${error && error.stack ? error.stack : error}`))
      .finally(() => pending.delete(done));
    pending.add(done);
  }

  /** One line from the client. */
  function handleLine(line) {
    const text = String(line).replace(/^\uFEFF/, "").trim();
    if (!text) return;
    let message;
    try {
      message = JSON.parse(text);
    } catch {
      log("a line on stdin is not JSON; answered with a parse error");
      write(errorLine(null, ERROR.parse, "Parse error: the line is not JSON"));
      return;
    }
    if (message === null || typeof message !== "object" || (Array.isArray(message) && message.length === 0)) {
      write(errorLine(null, ERROR.invalidRequest, "Invalid Request: not a JSON-RPC message"));
      return;
    }
    // A cancelled request is stopped here as well; the notification still goes to the server.
    if (isObject(message) && message.method === "notifications/cancelled" && isObject(message.params)) {
      const call = inFlight.get(idKey(message.params.requestId));
      if (call && call.ids.length === 1) call.cancel();
    }
    track(forward(message, text));
  }

  /** Resolves when no message is waiting for the server. */
  async function idle() {
    while (pending.size) await Promise.allSettled([...pending]);
  }

  /** Waits for every request in flight, then ends the session if the server gave one. */
  async function close() {
    await idle();
    if (!sessionId) return;
    const headers = { [SESSION_HEADER]: sessionId, "user-agent": userAgent };
    if (protocolVersion) headers[PROTOCOL_HEADER] = protocolVersion;
    sessionId = null;
    try {
      const response = await fetchImpl(url, { method: "DELETE", headers, signal: AbortSignal.timeout(CLOSE_TIMEOUT_MS) });
      await discard(response);
    } catch {
      // the server may already have forgotten it
    }
  }

  return {
    handleLine,
    idle,
    close,
    get sessionId() {
      return sessionId;
    },
    get protocolVersion() {
      return protocolVersion;
    },
  };
}
