#!/usr/bin/env node
/**
 * One sentence to a Seedance shot pack, through a real editor (#33).
 *
 * Starts Vite, a headless Chrome on the Studio and the real MCP server, then drives only MCP tools, the way an agent
 * would: describe_scene, add_character, place_character, apply_camera_preset, plan_sequence, add_shot and
 * export_shot_pack. Nothing touches the page but those tool calls. The proof is on disk: one ZIP per shot, each
 * holding the rendered RGB / depth / normal clips, the end frames, the camera prompt, the recipe and a manifest
 * that names the shot, its frames and the pose step it was rendered on.
 *
 * It renders video, which software GL does slowly (about five minutes here), so like verify-live-capture it is run
 * by hand rather than on every pull request; verify-shot-pack.mjs covers the same flow against a scripted renderer.
 * QA_OUT=<dir> keeps the packs.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cp, mkdtemp, readFile, readdir, realpath, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

import { chromeArgs, resolveChromePath, seedCharacterStage } from "./qa-chrome.mjs";
import { unzipStored } from "./qa-zip.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const serverPath = fileURLToPath(new URL("./server.mjs", import.meta.url));
const projectRoot = await realpath(await mkdtemp(join(tmpdir(), "cozyclay-shot-pack-")));

const reservePort = () => new Promise((resolve, reject) => {
	const server = createServer();
	server.once("error", reject);
	server.listen(0, "127.0.0.1", () => {
		const { port } = server.address();
		server.close((error) => (error ? reject(error) : resolve(port)));
	});
});
const withTimeout = (promise, label, milliseconds = 60_000) => {
	let timer;
	return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`Timed out waiting for ${label}.`)), milliseconds); })]).finally(() => clearTimeout(timer));
};
const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g");
const waitForOutput = (child, pattern, label) => withTimeout(new Promise((resolve, reject) => {
	let output = "";
	// strip ANSI: a CI runner colours the ready banner even without a TTY
	const inspect = (chunk) => { output += chunk.toString().replace(ANSI, ""); if (pattern.test(output)) resolve(); };
	child.stdout.on("data", inspect); child.stderr.on("data", inspect);
	child.once("exit", (code, signal) => reject(new Error(`${label} exited (${code ?? signal}): ${output}`)));
}), label);
const terminate = async (child) => {
	if (!child || child.exitCode !== null || child.signalCode !== null) return;
	const exited = new Promise((resolve) => child.once("exit", resolve));
	child.kill("SIGTERM");
	await withTimeout(exited, "child cleanup", 5_000).catch(() => child.kill("SIGKILL"));
};

const vitePort = Number(process.env.QA_VITE_PORT) || await reservePort();
const livePort = Number(process.env.COZYCLAY_LIVE_PORT) || await reservePort();
const cdpPort = Number(process.env.CDP_PORT) || await reservePort();
const vite = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "--host", "127.0.0.1", "--port", String(vitePort), "--strictPort"], {
	cwd: root, env: { ...process.env, COZYCLAY_LIVE_PORT: String(livePort) }, stdio: ["ignore", "pipe", "pipe"],
});
const browser = spawn(resolveChromePath(), chromeArgs(cdpPort), { stdio: ["ignore", "pipe", "pipe"] });
let cdp, client;
try {
	await waitForOutput(vite, new RegExp(`http://127\\.0\\.0\\.1:${vitePort}/`), "Vite");
	await waitForOutput(browser, /DevTools listening on (ws:\/\/[^\s]+)/, "Chrome");
	const targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json();
	const page = targets.find((target) => target.type === "page" && target.webSocketDebuggerUrl);
	assert.ok(page, "Chrome did not expose a page target.");
	cdp = new WebSocket(page.webSocketDebuggerUrl);
	await withTimeout(new Promise((resolve, reject) => { cdp.onopen = resolve; cdp.onerror = reject; }), "CDP connection");
	let nextId = 1;
	const pending = new Map();
	cdp.onmessage = (event) => {
		const frame = JSON.parse(event.data);
		if (!frame.id || !pending.has(frame.id)) return;
		const request = pending.get(frame.id); pending.delete(frame.id);
		frame.error ? request.reject(new Error(JSON.stringify(frame.error))) : request.resolve(frame.result);
	};
	const send = (method, params = {}) => new Promise((resolve, reject) => {
		const id = nextId++; pending.set(id, { resolve, reject }); cdp.send(JSON.stringify({ id, method, params }));
	});
	const ready = (expression, label) => withTimeout(send("Runtime.evaluate", { expression, awaitPromise: true }).then((response) => assert.equal(response.exceptionDetails, undefined, label)), label, 120_000);
	await send("Page.enable");
	await seedCharacterStage(send);
	await send("Page.navigate", { url: `http://127.0.0.1:${vitePort}/app/` });
	client = new Client({ name: "cozyclay-shot-pack-verify", version: "1.0.0" });
	await client.connect(new StdioClientTransport({ command: process.execPath, args: [serverPath, "--live-port", String(livePort)], env: { ...process.env, COZYCLAY_PROJECT_ROOT: projectRoot } }));
	// The page is only waited on, never driven: renderer and the seeded rig up, as verify-live-capture waits.
	console.log(`editor ${`http://127.0.0.1:${vitePort}/app/`} loading, live hub on ${livePort}`);
	await ready("window.__cozyclayMcpCaptureReady ? true : new Promise((resolve) => window.addEventListener('cozyclay:mcp-capture-ready', () => resolve(true), { once: true }))", "shot renderer readiness");
	await ready("window.__cozyclayMcpRigReady?.includes('char-a') ? true : new Promise((resolve) => window.addEventListener('cozyclay:mcp-rig-ready', (event) => event.detail === 'char-a' && resolve(true)))", "character rig readiness");

	const call = async (name, args = {}) => {
		const began = Date.now();
		const result = await client.callTool({ name, arguments: args }, undefined, { timeout: 600_000 });
		console.log(`${name} ${JSON.stringify(args)} (${((Date.now() - began) / 1000).toFixed(1)} s)`);
		assert.equal(result.isError, undefined, `${name} ${JSON.stringify(args)} -> ${JSON.stringify(result.content).slice(0, 1200)}`);
		return result.content.map((entry) => entry.text ?? "");
	};
	const receipt = async (name, args) => (await call(name, args)).map((entry) => JSON.parse(entry));

	// "A courier hands a package to a detective in an alley: a low angle, an orbit, then over the shoulder."
	assert.match((await call("live_status"))[0], /Live editor connected/);
	const before = (await call("describe_scene"))[0];
	assert.match(before, /CAST \(total: 1,/, before);
	const [added] = await receipt("add_character", { subject: "a detective in a trench coat", x: 1.4, z: 0.2, facing: -90 });
	assert.equal(added.ok, true, JSON.stringify(added));
	const [placed] = await receipt("place_character", { character: "char-a", x: -0.2, z: 0, facing: 90, subject: "a courier holding a package" });
	assert.equal(placed.ok, true, JSON.stringify(placed));

	// A preset on an empty timeline adds the shot that carries it.
	const [preset] = await receipt("apply_camera_preset", { preset: "Low angle" });
	assert.equal(preset.action, "shot.applyPreset"); assert.equal(preset.ok, true, JSON.stringify(preset));
	// The sequence: the preset shot kept by name and retimed, an orbit added, on twos.
	const [planned, stepped] = await receipt("plan_sequence", { shots: [{ name: "Shot 1", frames: 12 }, { name: "Orbit", duration_s: 0.5, preset: "orbit", sweep_deg: 90 }], step: "2s" });
	assert.equal(planned.action, "shot.planSequence"); assert.equal(planned.ok, true, JSON.stringify(planned));
	assert.equal(stepped.action, "view.setStepMode"); assert.equal(stepped.ok, true, JSON.stringify(stepped));
	const [extra] = await receipt("add_shot", { name: "OTS", frames: 10, preset: "overShoulder" });
	assert.equal(extra.action, "shot.add"); assert.equal(extra.ok, true, JSON.stringify(extra));
	const scene = (await call("describe_scene"))[0];
	assert.match(scene, /SHOTS\n {2}Shot 1 {2}frames 0-11 {2}keys\n {2}Orbit {2}frames 12-23 {2}keys\n {2}OTS {2}frames 24-33 {2}keys/, scene);

	const started = Date.now();
	const [report] = await receipt("export_shot_pack", { out_dir: "packs" });
	assert.equal(report.exported, 3, JSON.stringify(report));
	assert.equal(report.outDir, join(projectRoot, "packs"));
	assert.deepEqual((await readdir(report.outDir)).sort(), ["cozyclay-seedance-1-shot-1.zip", "cozyclay-seedance-2-orbit.zip", "cozyclay-seedance-3-ots.zip"]);
	const summary = [];
	for (const [index, pack] of report.packs.entries()) {
		const bytes = await readFile(pack.path), entries = unzipStored(bytes), folder = `${index + 1}-${["shot-1", "orbit", "ots"][index]}`;
		assert.equal(bytes.length, pack.byteSize);
		const names = entries.map(([name]) => name);
		for (const file of ["rgb/first.png", "rgb/last.png", "camera_prompt.txt", "camera_prompt.json", "shot.recipe.json", "camera.json", "manifest.json", "README.md"]) assert.ok(names.includes(`${folder}/${file}`), `${folder}/${file} missing: ${names}`);
		for (const clip of ["rgb/clip", "depth/depth", "normal/normal"]) {
			const entry = entries.find(([name]) => name.startsWith(`${folder}/${clip}.`));
			assert.ok(entry && entry[1].length > 1000, `${folder}/${clip} is not a rendered clip`);
		}
		const png = entries.find(([name]) => name === `${folder}/rgb/first.png`)[1];
		assert.deepEqual([...png.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47], "first.png is a PNG");
		const manifest = JSON.parse(new TextDecoder().decode(entries.find(([name]) => name === `${folder}/manifest.json`)[1]));
		assert.equal(manifest.schema, "cozyclay.seedance-pack.v1");
		assert.equal(manifest.shot.index, index + 1);
		assert.equal(manifest.stepMode, "2", "the pack was rendered on the step plan_sequence set");
		assert.equal(manifest.frames.count, [12, 12, 10][index]);
		assert.equal(pack.frames, manifest.frames.count);
		summary.push({ file: pack.file, byteSize: pack.byteSize, files: names.length, frames: manifest.frames.count, stepMode: manifest.stepMode });
	}
	// A second export refuses to overwrite, then replaces on request.
	const again = await client.callTool({ name: "export_shot_pack", arguments: { out_dir: "packs", shots: ["Orbit"] } }, undefined, { timeout: 600_000 });
	assert.equal(again.isError, true); assert.match(again.content[0].text, /already exists; pass overwrite: true/);
	const [replaced] = await receipt("export_shot_pack", { out_dir: "packs", shots: ["2"], overwrite: true });
	assert.equal(replaced.exported, 1); assert.equal(replaced.packs[0].shot.name, "Orbit");
	// QA_OUT keeps the rendered packs for a look, as the keyframe pack suite does.
	if (process.env.QA_OUT) await cp(report.outDir, process.env.QA_OUT, { recursive: true });
	console.log(JSON.stringify({ vitePort, livePort, seconds: Math.round((Date.now() - started) / 1000), packs: summary }));
	console.log("PASS one sentence to shot pack through a real editor: 3 ZIPs rendered and written by export_shot_pack");
} finally {
	cdp?.close();
	await client?.close().catch(() => {});
	await Promise.all([terminate(browser), terminate(vite)]);
	await rm(projectRoot, { recursive: true, force: true });
}
