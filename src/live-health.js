// Live hub `GET /health` (ROADMAP_FORK.md A3): the reply the hub serves and how the studio reads it back.
// Pure: no node, no three, no DOM. mcp/live-hub.mjs puts healthReply on its loopback server, and
// src/live-control.js re-exports fetchLiveHealth for Preferences › MCP connection (panels/ConnectPanel.jsx).
// One query per call: nothing here polls or retries, and the query's one deadline is cleared when it settles.

export const LIVE_HEALTH_SCHEMA = "cozyclay.live.health.v1";
const DEFAULT_LIVE_PORT = 5184;
const LIVE_HEALTH_TIMEOUT_MS = 3_000;
// A deadline that fires this much later than asked ran on a stalled page (a long capture, a heavy first render),
// and the hub's answer may already be queued behind it: the deadline is re-armed once instead of counting.
const LIVE_HEALTH_STALL_MS = 500;
const LOOPBACK_HOSTNAMES = new Set(["127.0.0.1", "localhost"]);

const parseUrl = (value) => {
	try {
		return new URL(value);
	} catch {
		return null;
	}
};

/** http://127.0.0.1[:port] or http://localhost[:port]: the rule the hub's /live accept() applies to editors. */
export function loopbackOrigin(origin) {
	const url = typeof origin === "string" ? parseUrl(origin) : null;
	return url?.protocol === "http:" && LOOPBACK_HOSTNAMES.has(url.hostname);
}

/** A loopback `Host` header, and either no `Origin` (curl, a local process) or a loopback one.
 * A rebound DNS name reaches 127.0.0.1 with its own Host, so it is refused (mcp/verify-http-origin.mjs). */
export function healthRequestAllowed({ host, origin } = {}) {
	if (typeof host !== "string" || !LOOPBACK_HOSTNAMES.has(parseUrl(`http://${host}`)?.hostname)) return false;
	return origin === undefined || loopbackOrigin(origin);
}

const count = (value) => (Number.isInteger(value) && value >= 0 ? value : null);
const text = (value) => (typeof value === "string" && value ? value : null);

/** The /health JSON for one hub snapshot. `connected` is derived from `editors`, never handed in. */
export function liveHealthBody({ port = null, owner = null, version = null, toolCount = null, editors = 0, heartbeatMs = null, startedAt = null, lastHandshakeAt = null } = {}) {
	const connectedEditors = count(editors) ?? 0;
	return {
		schema: LIVE_HEALTH_SCHEMA,
		ok: true,
		port: count(port),
		owner: text(owner),
		version: text(version),
		tools: count(toolCount),
		editors: connectedEditors,
		connected: connectedEditors > 0,
		heartbeatMs: Number.isFinite(heartbeatMs) && heartbeatMs > 0 ? heartbeatMs : null,
		startedAt: text(startedAt),
		lastHandshakeAt: text(lastHandshakeAt),
	};
}

const plain = (status, body) => ({ status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" }, body });
const json = (status, body, headers = {}) => ({
	status,
	headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
	body: `${JSON.stringify(body)}\n`,
});

/** One HTTP request on the hub port -> `{ status, headers, body }`. A `/live` upgrade never gets here: the
 * WebSocket server takes it first, so a plain request to /live is told to upgrade (426), as before. */
export function healthReply({ method = "GET", url = "/", headers = {} } = {}, snapshot = {}) {
	const path = String(url).split("?")[0];
	if (path === "/live") return plain(426, "Upgrade Required: /live is the editor WebSocket. GET /health reads the hub's state.\n");
	if (path !== "/health") return plain(404, "Not found. This port serves GET /health and the /live WebSocket.\n");
	const origin = headers.origin;
	if (!healthRequestAllowed({ host: headers.host, origin })) {
		return json(403, { schema: LIVE_HEALTH_SCHEMA, ok: false, error: "GET /health needs a loopback Host and, from a browser, a loopback Origin." });
	}
	// Only a loopback page may read the answer; the reply varies with the Origin it was asked from.
	const cors = origin === undefined ? { vary: "Origin" } : { "access-control-allow-origin": origin, vary: "Origin" };
	if (method === "OPTIONS") {
		return { status: 204, headers: { ...cors, "access-control-allow-methods": "GET, OPTIONS", "access-control-max-age": "600" }, body: "" };
	}
	if (method !== "GET" && method !== "HEAD") return json(405, { schema: LIVE_HEALTH_SCHEMA, ok: false, error: `${method} is not allowed on /health.` }, { ...cors, allow: "GET, HEAD, OPTIONS" });
	return json(200, liveHealthBody(snapshot), cors);
}

/** A response already read: our schema and `ok` -> live/idle; anything else on the port -> foreign. */
export function classifyLiveHealth(status, body) {
	if (body?.schema !== LIVE_HEALTH_SCHEMA) return { state: "foreign", reason: `http-${status}` };
	// Our hub, refusing this caller (a non-loopback Host or Origin): it cannot be read from here.
	if (status !== 200 || body.ok !== true) return { state: "down", reason: "refused" };
	const health = liveHealthBody({ ...body, toolCount: body.tools });
	return health.connected ? { state: "live", health } : { state: "idle", health, reason: "no-editor" };
}

/**
 * Ask the hub once: `{ state: "live" | "idle" | "down" | "foreign", health?, reason? }`.
 * down: nothing answered (reason "unreachable"), or nothing within `timeoutMs` (reason "timeout").
 * A browser cannot read a foreign server that sends no CORS header, so that case also reads as down.
 */
export async function fetchLiveHealth({ port = DEFAULT_LIVE_PORT, fetchImpl = globalThis.fetch, timeoutMs = LIVE_HEALTH_TIMEOUT_MS, timers = globalThis, now = () => globalThis.performance?.now?.() ?? Date.now() } = {}) {
	if (typeof fetchImpl !== "function") return { state: "down", reason: "unreachable" };
	const deadline = new AbortController();
	let armedAt = 0;
	let rearmed = false;
	let timer = null;
	const arm = () => {
		armedAt = now();
		timer = timers.setTimeout(expire, timeoutMs);
	};
	function expire() {
		const stalled = now() - armedAt > timeoutMs + LIVE_HEALTH_STALL_MS;
		if (stalled && !rearmed) {
			rearmed = true;
			arm();
		} else deadline.abort();
	}
	arm();
	try {
		let response;
		try {
			response = await fetchImpl(`http://127.0.0.1:${port}/health`, { signal: deadline.signal, cache: "no-store", credentials: "omit" });
		} catch {
			return { state: "down", reason: deadline.signal.aborted ? "timeout" : "unreachable" };
		}
		let body = null;
		try {
			body = await response.json();
		} catch {
			if (deadline.signal.aborted) return { state: "down", reason: "timeout" };
		}
		return classifyLiveHealth(response.status, body);
	} finally {
		timers.clearTimeout(timer);
	}
}
