#!/usr/bin/env node
// MCP one-click connect (ROADMAP_FORK.md A3, issue #17): the four client strings, the Desktop JSON and the Cursor
// deeplink all launch this fork from GitHub, and the live state reads as the right plain sentence.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CONNECT_CLIENTS, FORK_PACKAGE, liveStatusText } from "../src/connect-clients.js";
import { ZH } from "../src/locale-zh.js";
import { liveHealthBody } from "../src/live-health.js";

const FORK_LAUNCH = "npx -y github:cheapbutsimilar/CozyClay2-Director mcp";
const byId = Object.fromEntries(CONNECT_CLIENTS.map((client) => [client.id, client]));
assert.deepEqual(CONNECT_CLIENTS.map((client) => client.id), ["claude-code", "claude-desktop", "codex", "cursor"]);
assert.equal(FORK_PACKAGE, "github:cheapbutsimilar/CozyClay2-Director");
for (const client of CONNECT_CLIENTS) {
	assert.ok(client.label && client.language && client.snippet, `${client.id} declares label, language and snippet`);
	assert.equal(typeof client.where(), "string");
}

// --- the four strings, exactly ---------------------------------------------------------------------------
assert.equal(byId["claude-code"].snippet, `claude mcp add cozyclay -- ${FORK_LAUNCH}`);
assert.equal(byId.codex.snippet, `codex mcp add cozyclay -- ${FORK_LAUNCH}`);
const CURSOR = "cursor://anysphere.cursor-deeplink/mcp/install?name=cozyclay&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsImdpdGh1YjpjaGVhcGJ1dHNpbWlsYXIvQ296eUNsYXkyLURpcmVjdG9yIiwibWNwIl19";
assert.equal(byId.cursor.snippet, CURSOR);
assert.equal(byId.cursor.deepLink, CURSOR, "Open in Cursor opens the same link the copy button copies");
for (const id of ["claude-code", "claude-desktop", "codex"]) assert.equal(byId[id].deepLink, undefined, `${id} has no deeplink`);

// --- the Desktop JSON parses back to the fork path ----------------------------------------------------------
const desktop = JSON.parse(byId["claude-desktop"].snippet);
assert.deepEqual(desktop, { mcpServers: { cozyclay: { command: "npx", args: ["-y", "github:cheapbutsimilar/CozyClay2-Director", "mcp"] } } });
assert.equal([desktop.mcpServers.cozyclay.command, ...desktop.mcpServers.cozyclay.args].join(" "), FORK_LAUNCH);

// --- the Cursor deeplink's base64 decodes (UTF-8) to the same server entry --------------------------------
const link = new URL(byId.cursor.deepLink);
assert.equal(link.protocol, "cursor:");
assert.equal(link.searchParams.get("name"), "cozyclay");
const config = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(link.searchParams.get("config")), (char) => char.charCodeAt(0))));
assert.deepEqual(config, desktop.mcpServers.cozyclay, "Cursor installs exactly what Claude Desktop is told to run");

// --- fork fact: nothing here launches upstream's npm package --------------------------------------------------
for (const client of CONNECT_CLIENTS) assert.doesNotMatch(client.snippet, /npx (-y )?cozyclay\b/, `${client.id} must not run upstream's npm cozyclay`);
assert.ok(!config.args.includes("cozyclay"), "the server args name the fork, not the npm package");
const panelSource = readFileSync(new URL("../src/panels/ConnectPanel.jsx", import.meta.url), "utf8");
assert.match(panelSource, /npm package cozyclay is upstream's/, "the panel states the fork fact");

// --- status -> text: every branch ----------------------------------------------------------------------------
const health = liveHealthBody({ port: 5184, owner: "mcp", version: "0.1.0", toolCount: 27, editors: 1, heartbeatMs: 15_000, startedAt: "2026-12-01T09:30:00.000Z", lastHandshakeAt: "2026-12-01T09:41:00.000Z" });
const now = Date.parse("2026-12-01T09:41:30.000Z");
const checking = liveStatusText(null, { port: 5184 });
assert.equal(checking.tone, "pending");
assert.match(checking.sentence, /Checking the live hub on port 5184/);

const here = liveStatusText({ state: "live", health }, { thisWindow: true, port: 5184, now });
assert.equal(here.tone, "on");
assert.equal(here.sentence, "An agent can drive this window right now.");
assert.equal(here.facts, "27 tools · server 0.1.0 · last handshake 30 s ago");
assert.equal(here.action, null, "an MCP-owned hub needs no note");
const elsewhere = liveStatusText({ state: "live", health }, { thisWindow: false, port: 5184, now });
assert.equal(elsewhere.tone, "warn");
assert.match(elsewhere.sentence, /1 studio window\(s\) connected, but not this one/);
assert.match(elsewhere.action, /reload this one/);
const minutes = liveStatusText({ state: "live", health: { ...health, lastHandshakeAt: "2026-12-01T09:29:00.000Z" } }, { thisWindow: true, now });
assert.match(minutes.facts, /last handshake 13 min ago/);
const bare = liveStatusText({ state: "live", health: { ...health, tools: null, version: null, lastHandshakeAt: null } }, { thisWindow: true, now });
assert.equal(bare.facts, "", "a hub that did not report tools or a version says nothing about them");

const idle = liveStatusText({ state: "idle", reason: "no-editor", health: { ...health, editors: 0, connected: false } }, { port: 5184, now });
assert.equal(idle.tone, "warn");
assert.match(idle.sentence, /hub on port 5184 is running, but no studio window is connected as an editor/);
assert.match(idle.action, /Reload this window/);

// Port occupied by a hub the studio itself hosts: true for its Agent panel, not for an MCP client started now.
const devHub = liveStatusText({ state: "live", health: { ...health, owner: "dev-full" } }, { thisWindow: true, now });
assert.equal(devHub.tone, "on");
assert.match(devHub.action, /belongs to the dev server \(npm run dev\).*memory-only.*COZYCLAY_LIVE_PORT/);
assert.match(liveStatusText({ state: "idle", health: { ...health, owner: "cozyclay", editors: 0 } }, { now }).action, /studio launcher/);

const down = liveStatusText({ state: "down", reason: "unreachable" }, { port: 5184 });
assert.equal(down.tone, "off");
assert.match(down.sentence, /Nothing answers on port 5184: the live hub is not running/);
assert.match(down.action, /client launches the hub/);
const timeout = liveStatusText({ state: "down", reason: "timeout" }, { port: 5184 });
assert.match(timeout.sentence, /did not answer in time/);
assert.match(timeout.action, /Restart your MCP client/);
const foreign = liveStatusText({ state: "foreign", reason: "http-200" }, { port: 5184 });
assert.equal(foreign.tone, "off");
assert.match(foreign.sentence, /Another program holds port 5184.*memory-only/);
assert.match(foreign.action, /Quit the program on port 5184/);
assert.notEqual(down.sentence, foreign.sentence, "hub not running and port occupied read differently");
assert.notEqual(down.sentence, idle.sentence, "hub not running and no editor read differently");

// --- wiring and copy rules ----------------------------------------------------------------------------------
const dialogSource = readFileSync(new URL("../src/shell/PreferencesDialog.jsx", import.meta.url), "utf8");
assert.match(dialogSource, /\{ id: "MCP", label: ko\("MCP connection", "MCP 연결", "MCP 连接"\) \}/);
assert.match(readFileSync(new URL("../src/shell/preference-pages.jsx", import.meta.url), "utf8"), /case "MCP":\s*return <ConnectPanel \/>;/);
// One query per open or per press: no timer drives the read (the query's own deadline is covered in verify-live-health).
for (const file of ["../src/panels/ConnectPanel.jsx", "../src/live-health.js", "../src/connect-clients.js"]) {
	assert.doesNotMatch(readFileSync(new URL(file, import.meta.url), "utf8"), /setInterval|requestAnimationFrame/, `${file} must not poll`);
}
for (const file of ["../src/panels/ConnectPanel.jsx", "../src/connect-clients.js"]) assert.doesNotMatch(readFileSync(new URL(file, import.meta.url), "utf8"), /setTimeout/, `${file} keeps no timer`);
// Two-literal ko() pairs in the new files have their Chinese in the fork dictionary.
for (const file of ["../src/panels/ConnectPanel.jsx", "../src/connect-clients.js"]) {
	const pairs = [...readFileSync(new URL(file, import.meta.url), "utf8").matchAll(/ko\("((?:[^"\\]|\\.)*)", "(?:[^"\\]|\\.)*"\)/g)];
	assert.ok(pairs.length > 0);
	for (const [, en] of pairs) assert.ok(Object.hasOwn(ZH, JSON.parse(`"${en}"`)), `${file}: no zh for ${JSON.stringify(en)}`);
}

console.log("PASS connect panel: four fork commands, Desktop JSON, Cursor base64, live/idle/down/timeout/foreign text");
