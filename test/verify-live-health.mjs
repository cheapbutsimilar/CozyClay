#!/usr/bin/env node
// Live hub GET /health (ROADMAP_FORK.md A3, issue #17): the pure reply (src/live-health.js), the studio's one-shot
// read of it (fetchLiveHealth, re-exported by src/live-control.js) against a fake fetch, and one round trip
// through a real hub (mcp/live-hub.mjs) with a real editor socket.
import assert from "node:assert/strict";
import { request as httpRequest } from "node:http";
import { createRequire } from "node:module";
import {
	LIVE_HEALTH_SCHEMA,
	classifyLiveHealth,
	healthReply,
	healthRequestAllowed,
	liveHealthBody,
	loopbackOrigin,
} from "../src/live-health.js";
import { fetchLiveHealth } from "../src/live-control.js";

// --- body: editors -> connected, handshake time, tool count, version ---------------------------------------
const startedAt = "2026-12-01T09:30:00.000Z";
const handshake = "2026-12-01T09:41:00.000Z";
const snapshot = { port: 5184, owner: "mcp", version: "0.1.0", toolCount: 27, editors: 1, heartbeatMs: 15_000, startedAt, lastHandshakeAt: handshake };
assert.deepEqual(liveHealthBody(snapshot), {
	schema: LIVE_HEALTH_SCHEMA, ok: true, port: 5184, owner: "mcp", version: "0.1.0", tools: 27,
	editors: 1, connected: true, heartbeatMs: 15_000, startedAt, lastHandshakeAt: handshake,
});
const empty = liveHealthBody({ port: 5184, editors: 0, startedAt });
assert.equal(empty.connected, false);
assert.equal(empty.editors, 0);
assert.equal(empty.lastHandshakeAt, null, "no editor has said hello yet");
assert.equal(empty.tools, null, "a hub whose owner registered no tools reports null, not 0");
assert.equal(empty.version, null);
// connected is derived, never taken from the caller; junk counts fall back.
assert.equal(liveHealthBody({ editors: 0, connected: true }).connected, false);
assert.equal(liveHealthBody({ editors: -2, toolCount: 2.5 }).editors, 0);
assert.equal(liveHealthBody({ editors: -2, toolCount: 2.5 }).tools, null);
// The body never carries anything it was not asked for (the hub's token, for one).
assert.equal(Object.hasOwn(liveHealthBody({ ...snapshot, token: "secret" }), "token"), false);

// --- Host / Origin ------------------------------------------------------------------------------------------
for (const origin of ["http://127.0.0.1:5180", "http://localhost:5180", "http://127.0.0.1", "http://localhost"]) assert.equal(loopbackOrigin(origin), true, origin);
for (const origin of ["https://127.0.0.1:5180", "http://evil.example", "http://127.0.0.1.evil.example", "null", "", undefined, "http://[::1]:5180"]) assert.equal(loopbackOrigin(origin), false, String(origin));
assert.equal(healthRequestAllowed({ host: "127.0.0.1:5184" }), true, "curl: loopback Host, no Origin");
assert.equal(healthRequestAllowed({ host: "localhost:5184", origin: "http://localhost:5180" }), true);
assert.equal(healthRequestAllowed({ host: "evil.example:5184" }), false, "DNS rebinding: a foreign name pointed at 127.0.0.1");
assert.equal(healthRequestAllowed({ host: "127.0.0.1:5184", origin: "https://cheapbutsimilar.github.io" }), false);
assert.equal(healthRequestAllowed({ host: "127.0.0.1:5184", origin: "null" }), false);
assert.equal(healthRequestAllowed({}), false, "no Host at all");

// --- replies: CORS, preflight, refusals, 426 / 404 fallbacks ------------------------------------------------
const get = (url, headers = {}, method = "GET") => healthReply({ method, url, headers: { host: "127.0.0.1:5184", ...headers } }, snapshot);
const curl = get("/health");
assert.equal(curl.status, 200);
assert.equal(curl.headers["content-type"], "application/json; charset=utf-8");
assert.equal(curl.headers["cache-control"], "no-store");
assert.equal(curl.headers["access-control-allow-origin"], undefined, "no Origin, no CORS grant");
assert.deepEqual(JSON.parse(curl.body), liveHealthBody(snapshot));
assert.equal(get("/health?x=1").status, 200, "a query string does not change the route");
const studio = get("/health", { origin: "http://127.0.0.1:5180" });
assert.equal(studio.status, 200);
assert.equal(studio.headers["access-control-allow-origin"], "http://127.0.0.1:5180", "the exact loopback origin, never *");
assert.equal(studio.headers.vary, "Origin");
const preflight = get("/health", { origin: "http://localhost:5180" }, "OPTIONS");
assert.equal(preflight.status, 204);
assert.equal(preflight.body, "");
assert.equal(preflight.headers["access-control-allow-origin"], "http://localhost:5180");
assert.match(preflight.headers["access-control-allow-methods"], /\bGET\b/);
const foreignPage = get("/health", { origin: "http://evil.example" });
assert.equal(foreignPage.status, 403);
assert.equal(foreignPage.headers["access-control-allow-origin"], undefined, "a refused page cannot read the refusal either");
assert.equal(JSON.parse(foreignPage.body).ok, false);
assert.equal(get("/health", { host: "evil.example:5184" }).status, 403);
assert.equal(get("/health", { origin: "http://evil.example" }, "OPTIONS").status, 403);
const post = get("/health", {}, "POST");
assert.equal(post.status, 405);
assert.match(post.headers.allow, /GET/);
assert.equal(get("/health", {}, "HEAD").status, 200);
const live = get("/live");
assert.equal(live.status, 426, "a plain request to the socket path still says Upgrade Required");
assert.match(live.body, /Upgrade Required/);
assert.equal(get("/").status, 404);
assert.equal(get("/mcp").status, 404);
assert.match(get("/").body, /\/health/, "the 404 names what the port does serve");

// --- classification ----------------------------------------------------------------------------------------
const bodyOf = (overrides) => ({ ...liveHealthBody(snapshot), ...overrides });
assert.deepEqual(classifyLiveHealth(200, bodyOf({})), { state: "live", health: liveHealthBody(snapshot) });
const idle = classifyLiveHealth(200, bodyOf({ editors: 0, connected: false, lastHandshakeAt: null }));
assert.equal(idle.state, "idle");
assert.equal(idle.reason, "no-editor");
assert.equal(idle.health.tools, 27);
assert.equal(classifyLiveHealth(200, bodyOf({ editors: 0, connected: true })).state, "idle", "editors decides, not a stray connected flag");
assert.deepEqual(classifyLiveHealth(404, null), { state: "foreign", reason: "http-404" });
assert.deepEqual(classifyLiveHealth(200, { status: "ok" }), { state: "foreign", reason: "http-200" });
assert.deepEqual(classifyLiveHealth(403, { schema: LIVE_HEALTH_SCHEMA, ok: false }), { state: "down", reason: "refused" });

// --- fetchLiveHealth against a fake fetch: one request, live / idle / down / foreign / timeout ---------------
const calls = [];
const respond = (status, body) => async (url, init) => {
	calls.push({ url, init });
	return { status, json: async () => (typeof body === "string" ? JSON.parse(body) : body) };
};
assert.deepEqual(await fetchLiveHealth({ port: 5184, fetchImpl: respond(200, bodyOf({})) }), { state: "live", health: liveHealthBody(snapshot) });
assert.equal(calls.length, 1, "one query per call");
assert.equal(calls[0].url, "http://127.0.0.1:5184/health");
assert.equal(calls[0].init.cache, "no-store");
assert.ok(calls[0].init.signal instanceof AbortSignal, "the query carries its own deadline");
assert.equal(calls[0].init.signal.aborted, false);
assert.equal((await fetchLiveHealth({ port: 5200, fetchImpl: respond(200, bodyOf({ editors: 0 })) })).state, "idle");
assert.equal(calls[1].url, "http://127.0.0.1:5200/health", "the port the tab was built for");
assert.deepEqual(await fetchLiveHealth({ fetchImpl: async () => { throw new TypeError("fetch failed"); } }), { state: "down", reason: "unreachable" });
assert.deepEqual(await fetchLiveHealth({ fetchImpl: respond(200, "<html>vite</html>") }), { state: "foreign", reason: "http-200" });
assert.deepEqual(await fetchLiveHealth({ fetchImpl: respond(426, "Upgrade Required") }), { state: "foreign", reason: "http-426" });
assert.deepEqual(await fetchLiveHealth({ fetchImpl: null }), { state: "down", reason: "unreachable" });
// A hub that never answers: the request's own deadline ends it.
const hang = (url, { signal }) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
const startedWait = Date.now();
assert.deepEqual(await fetchLiveHealth({ fetchImpl: hang, timeoutMs: 40 }), { state: "down", reason: "timeout" });
assert.ok(Date.now() - startedWait < 2_000, "the timeout is the one asked for");
// A body that stalls past the deadline is a timeout too, not a foreign server.
const slowBody = async (url, { signal }) => ({ status: 200, json: () => new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason))) });
assert.deepEqual(await fetchLiveHealth({ fetchImpl: slowBody, timeoutMs: 40 }), { state: "down", reason: "timeout" });

// The deadline is one timer, cleared when the query settles. A timer that fires long after it was due ran on a
// stalled page: it is re-armed once (the answer may be queued behind the stall), then it counts.
const fakeClock = () => {
	const clock = { at: 0, armed: [], cleared: [] };
	clock.timers = {
		setTimeout: (fn, ms) => { clock.armed.push({ fn, ms }); return clock.armed.length; },
		clearTimeout: (id) => { clock.cleared.push(id); },
	};
	clock.now = () => clock.at;
	return clock;
};
const pendingFetch = () => {
	let settle;
	const fetchImpl = (url, { signal }) => new Promise((resolve, reject) => {
		settle = resolve;
		signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
	});
	return { fetchImpl, answer: (status, body) => settle({ status, json: async () => body }) };
};
{
	const clock = fakeClock();
	const hub = pendingFetch();
	const query = fetchLiveHealth({ fetchImpl: hub.fetchImpl, timers: clock.timers, now: clock.now });
	assert.equal(clock.armed.length, 1);
	assert.equal(clock.armed[0].ms, 3_000, "the default deadline");
	clock.at = 9_000; // the page was stalled for 9 s, far past 3 s + slack
	clock.armed[0].fn();
	assert.equal(clock.armed.length, 2, "a late deadline is re-armed, not counted");
	hub.answer(200, bodyOf({}));
	assert.equal((await query).state, "live", "the queued answer is read");
	assert.deepEqual(clock.cleared, [2], "the live timer is cleared when the query settles");
}
{
	const clock = fakeClock();
	const hub = pendingFetch();
	const query = fetchLiveHealth({ fetchImpl: hub.fetchImpl, timers: clock.timers, now: clock.now });
	clock.at = 3_100; // on time: the hub really is silent
	clock.armed[0].fn();
	assert.deepEqual(await query, { state: "down", reason: "timeout" });
	assert.equal(clock.armed.length, 1, "no second chance without a stall");
}
{
	const clock = fakeClock();
	const hub = pendingFetch();
	const query = fetchLiveHealth({ fetchImpl: hub.fetchImpl, timers: clock.timers, now: clock.now });
	clock.at = 9_000;
	clock.armed[0].fn();
	clock.at = 20_000; // stalled again: the one re-arm is spent
	clock.armed[1].fn();
	assert.deepEqual(await query, { state: "down", reason: "timeout" });
	assert.equal(clock.armed.length, 2, "re-armed once, never in a loop");
}

// --- one real round trip: startLiveHub, GET /health, a real editor hello, GET /health again --------------------
const { startLiveHub } = await import("../mcp/live-hub.mjs");
const { WebSocket } = createRequire(new URL("../mcp/package.json", import.meta.url))("ws");
const hub = await startLiveHub(0, { owner: "mcp", toolCount: 27, version: "0.1.0" });
assert.ok(hub, "a free port starts a hub");
const raw = (path, headers = {}, method = "GET") => new Promise((resolve, reject) => {
	const req = httpRequest({ host: "127.0.0.1", port: hub.port, path, method, headers }, (res) => {
		let text = "";
		res.on("data", (chunk) => { text += chunk; });
		res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, text }));
	});
	req.on("error", reject);
	req.end();
});
const before = await raw("/health");
assert.equal(before.status, 200);
const beforeBody = JSON.parse(before.text);
assert.equal(beforeBody.schema, LIVE_HEALTH_SCHEMA);
assert.equal(beforeBody.port, hub.port);
assert.equal(beforeBody.tools, 27);
assert.equal(beforeBody.version, "0.1.0");
assert.equal(beforeBody.owner, "mcp");
assert.equal(beforeBody.connected, false);
assert.equal(beforeBody.lastHandshakeAt, null);
assert.ok(Date.parse(beforeBody.startedAt) <= Date.now());
assert.deepEqual(await fetchLiveHealth({ port: hub.port }), { state: "idle", health: liveHealthBody({ ...beforeBody, toolCount: 27 }), reason: "no-editor" });

const editor = new WebSocket(`ws://127.0.0.1:${hub.port}/live`, { origin: "http://127.0.0.1:5180" });
await new Promise((resolve, reject) => { editor.once("open", resolve); editor.once("error", reject); });
const workspace = new Promise((resolve) => editor.on("message", (data) => { const frame = JSON.parse(String(data)); if (frame.type === "workspace") resolve(frame); }));
editor.send(JSON.stringify({ type: "hello", role: "editor", version: 1, workspaceId: "health-tab" }));
assert.equal((await workspace).handle, "health-tab");
const after = await raw("/health", { origin: "http://localhost:5180" });
assert.equal(after.headers["access-control-allow-origin"], "http://localhost:5180");
const afterBody = JSON.parse(after.text);
assert.equal(afterBody.editors, 1);
assert.equal(afterBody.connected, true);
assert.ok(Date.parse(afterBody.lastHandshakeAt) >= Date.parse(afterBody.startedAt), "the handshake time is set by the hello");
assert.equal((await fetchLiveHealth({ port: hub.port })).state, "live");
assert.equal((await raw("/health", { host: "evil.example" })).status, 403, "the real server refuses a rebound Host");
assert.equal((await raw("/live")).status, 426);
assert.equal((await raw("/nope")).status, 404);
assert.equal((await raw("/health", {}, "OPTIONS")).status, 204);

// A second hub on the same port is the memory-only mode: null, no throw.
assert.equal(await startLiveHub(hub.port), null);
editor.terminate();
const port = hub.port;
await new Promise((resolve) => hub.server.close(resolve));
assert.deepEqual(await fetchLiveHealth({ port }), { state: "down", reason: "unreachable" }, "closing the hub frees its HTTP port too");
const again = await startLiveHub(port);
assert.ok(again, "the port is free for the next hub");
await new Promise((resolve) => again.server.close(resolve));

console.log("PASS live /health: body, Host/Origin/CORS, 426/404, fetchLiveHealth live/idle/down/foreign/timeout, real hub round trip");
