#!/usr/bin/env node
/**
 * Read-only front door for the /display board.
 *
 * sparkDash has one all-powerful token, so the wall display cannot hold it. This proxy sits in
 * front of sparkDash on its own port, holds the token server-side and lets a browser see ONLY:
 *
 *   - the page itself (/display and the static files it loads),
 *   - a fixed list of GET endpoints that the board reads,
 *   - /ws, the live snapshot.
 *
 * Everything else is refused: any method other than GET/HEAD (405), any other API path (404),
 * any other page (redirected to /display). The token never reaches the browser.
 *
 * The live snapshot is fetched over ONE upstream WebSocket and fanned out to every viewer, so
 * the number of screens does not add load to sparkDash. Fields the board never draws (unit IPs,
 * conversations, API-key ports) are removed once on the way through, as are gateway URLs.
 *
 * Env: SPARKDASH_TOKEN (required), UPSTREAM (default http://127.0.0.1:5555),
 *      DISPLAY_PORT (5556), DISPLAY_HOST (0.0.0.0), DISPLAY_MAX_CLIENTS (200).
 * No dependency except `ws` (already a sparkDash dependency).
 */
import http from "node:http";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { sanitizeApi, sanitizeSnapshot } from "./sanitize.mjs";

const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
function loadWs() {
  for (const base of [HERE, path.join(HERE, "..", ".."), "/opt/sparkdash/app"]) {
    try {
      return require(require.resolve("ws", { paths: [base] }));
    } catch {
      /* try the next place */
    }
  }
  throw new Error("cannot find the 'ws' package (run from a sparkDash checkout or set NODE_PATH)");
}
const { WebSocket, WebSocketServer } = loadWs();

const TOKEN = (process.env.SPARKDASH_TOKEN || process.env.DASHBOARD_TOKEN || "").trim();
const UPSTREAM = new URL(process.env.UPSTREAM || "http://127.0.0.1:5555");
const PORT = Number(process.env.DISPLAY_PORT || 5556);
const HOST = process.env.DISPLAY_HOST || "0.0.0.0";
const MAX_CLIENTS = Number(process.env.DISPLAY_MAX_CLIENTS || 200);
const UPSTREAM_TIMEOUT_MS = 40_000;

if (!TOKEN) {
  console.error("[display-proxy] SPARKDASH_TOKEN is not set; refusing to start");
  process.exit(1);
}

/** GET endpoints the board reads (query strings are allowed, paths must match exactly). */
const API_ALLOW = new Set([
  "/api/alerts",
  "/api/events",
  "/api/fleet-energy",
  "/api/fleet-energy/history",
  "/api/llm-token-totals/history",
  "/api/site-gateways",
]);
const STATIC_PREFIXES = ["/assets/", "/icons/"];
const STATIC_FILES = new Set(["/manifest.webmanifest", "/sw.js"]);
const PAGE_PATHS = new Set(["/display", "/display/"]);

const log = (...a) => console.log(new Date().toISOString(), "[display-proxy]", ...a);
const authHeaders = { Authorization: `Bearer ${TOKEN}` };

// ---- upstream snapshot, fanned out ------------------------------------------------------------

const viewers = new Set();
let lastSnapshot = null;
let upstream = null;
let retry = 1000;

function connectUpstream() {
  const wsUrl = `${UPSTREAM.protocol === "https:" ? "wss:" : "ws:"}//${UPSTREAM.host}/ws`;
  const ws = new WebSocket(wsUrl, { headers: authHeaders });
  upstream = ws;
  ws.on("open", () => {
    retry = 1000;
    log("upstream snapshot connected");
  });
  ws.on("message", (data) => {
    const text = sanitizeSnapshot(data.toString());
    if (text == null) return;
    lastSnapshot = text;
    for (const client of viewers) {
      if (client.readyState === WebSocket.OPEN && client.bufferedAmount < 8 * 1024 * 1024) client.send(text);
    }
  });
  const again = () => {
    if (upstream !== ws) return;
    upstream = null;
    lastSnapshot = null;
    setTimeout(connectUpstream, retry);
    retry = Math.min(retry * 2, 15_000);
  };
  ws.on("close", again);
  ws.on("error", (err) => {
    log("upstream snapshot error:", err.code || err.message);
    try {
      ws.terminate();
    } catch {
      /* already closed */
    }
    again();
  });
}
connectUpstream();

// ---- http -------------------------------------------------------------------------------------

function send(res, status, body, headers = {}) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers });
  res.end(typeof body === "string" ? body : JSON.stringify(body));
}

/** Only headers the page needs; the browser's own Authorization is never forwarded (ours replaces it). */
function upstreamHeaders(req) {
  const headers = { ...authHeaders };
  for (const name of ["accept", "accept-language", "if-none-match"]) {
    const value = req.headers[name];
    if (typeof value === "string" && value) headers[name] = value;
  }
  return headers;
}

function forward(req, res, { sanitizePath = null } = {}) {
  const url = new URL(req.url, "http://x");
  const options = {
    hostname: UPSTREAM.hostname,
    port: UPSTREAM.port || 80,
    path: url.pathname + url.search,
    method: req.method,
    headers: upstreamHeaders(req),
    timeout: UPSTREAM_TIMEOUT_MS,
  };
  const upstreamReq = http.request(options, (up) => {
    const headers = { ...up.headers };
    delete headers["set-cookie"];
    delete headers["www-authenticate"];
    headers["x-content-type-options"] = "nosniff";
    if (sanitizePath) {
      // JSON that needs rewriting: buffer, rewrite, resend with a new length.
      const chunks = [];
      up.on("data", (c) => chunks.push(c));
      up.on("end", () => {
        const text = sanitizeApi(sanitizePath, Buffer.concat(chunks).toString("utf8"));
        delete headers["content-length"];
        delete headers["content-encoding"];
        delete headers.etag;
        headers["content-length"] = Buffer.byteLength(text);
        headers["cache-control"] = "no-store";
        res.writeHead(up.statusCode || 502, headers);
        res.end(req.method === "HEAD" ? undefined : text);
      });
      return;
    }
    res.writeHead(up.statusCode || 502, headers);
    up.pipe(res);
  });
  upstreamReq.on("timeout", () => upstreamReq.destroy(new Error("upstream timeout")));
  upstreamReq.on("error", (err) => {
    if (!res.headersSent) send(res, 502, { error: "upstream unavailable" });
    else res.destroy();
    log("upstream error:", err.code || err.message, url.pathname);
  });
  upstreamReq.end();
}

const server = http.createServer((req, res) => {
  try {
    handle(req, res);
  } catch (err) {
    log("request failed:", err.message);
    if (!res.headersSent) send(res, 500, { error: "internal error" });
    else res.destroy();
  }
});

function handle(req, res) {
  const pathname = new URL(req.url, "http://x").pathname;
  if (pathname === "/healthz") return send(res, 200, { status: "ok", service: "sparkdash-display-proxy", snapshot: lastSnapshot != null });
  if (req.method !== "GET" && req.method !== "HEAD") {
    return send(res, 405, { error: "read-only display: only GET is allowed" }, { Allow: "GET, HEAD" });
  }
  if (pathname === "/") return send(res, 302, "", { Location: "/display" });
  if (PAGE_PATHS.has(pathname)) return forward(req, res);
  if (STATIC_FILES.has(pathname) || STATIC_PREFIXES.some((p) => pathname.startsWith(p))) {
    if (pathname.includes("..")) return send(res, 400, { error: "bad path" });
    return forward(req, res);
  }
  if (API_ALLOW.has(pathname)) return forward(req, res, { sanitizePath: pathname });
  if (pathname.startsWith("/api/") || pathname === "/metrics" || pathname === "/ws") return send(res, 404, { error: "not available on the display port" });
  // Any other page address belongs to the full dashboard, which this port does not serve.
  return send(res, 302, "", { Location: "/display" });
}

const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
server.on("upgrade", (req, socket, head) => {
  const pathname = new URL(req.url, "http://x").pathname;
  if (pathname !== "/ws" || viewers.size >= MAX_CLIENTS) {
    socket.write(`HTTP/1.1 ${pathname === "/ws" ? "503 Service Unavailable" : "404 Not Found"}\r\nConnection: close\r\n\r\n`);
    return socket.destroy();
  }
  wss.handleUpgrade(req, socket, head, (client) => {
    viewers.add(client);
    if (lastSnapshot) client.send(lastSnapshot);
    // A viewer has nothing to say: anything it sends is dropped (the size limit above closes floods).
    client.on("message", () => {});
    client.on("close", () => viewers.delete(client));
    client.on("error", () => viewers.delete(client));
  });
});

server.requestTimeout = 60_000;
server.listen(PORT, HOST, () => log(`listening on ${HOST}:${PORT}, upstream ${UPSTREAM.origin}`));
process.on("uncaughtException", (err) => log("uncaught:", err.message));
process.on("unhandledRejection", (err) => log("unhandled rejection:", err && err.message));
const stop = () => {
  log("stopping");
  server.close();
  for (const c of viewers) c.terminate();
  process.exit(0);
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
