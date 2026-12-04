#!/usr/bin/env node
/**
 * set_detail_level over MCP alone (#37): the scene's blockout detail level, set and read back by tool calls against
 * the real MCP server over stdio.
 *
 *   1. No editor. The tool writes the level on the in-memory scene by number, name or label, describe_scene reports
 *      it, an unknown level or scene is refused, save_project stores the field at Lv.1 and Lv.2 and leaves it out at
 *      Lv.3, and open_project brings it back.
 *   2. Live hub. An editor connects through the real hub socket and the real editor client (src/live-control.js),
 *      answering with the editor's real command bus and stage owner (the bus fixture). The same tool is then the
 *      editor's stage.setDetailLevel: one undo step there, a no-op for the level the scene has, and describe_scene
 *      reads the level from the editor.
 */
import assert from "node:assert/strict";
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

import { createLiveControl, liveControlUrl } from "../src/live-control.js";
import { readProjectDocument } from "../src/project.js";
import { SCENES_VERSION } from "../src/scenes.js";
import { stageFixture } from "../test/bus/stage-fixture.mjs";

const SERVER = fileURLToPath(new URL("./server.mjs", import.meta.url));
const projectRoot = await realpath(await mkdtemp(join(tmpdir(), "cozyclay-detail-level-")));
const livePort = await new Promise((resolve, reject) => {
	const probe = createServer();
	probe.once("error", reject);
	probe.listen(0, "127.0.0.1", () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
});
const client = new Client({ name: "cozyclay-detail-level-verify", version: "1.0.0" });
await client.connect(new StdioClientTransport({
	command: process.execPath, args: [SERVER, "--live-port", String(livePort)],
	// its own config home: the hub's endpoint file must not land in the user's
	env: { ...process.env, COZYCLAY_PROJECT_ROOT: projectRoot, XDG_CONFIG_HOME: join(projectRoot, ".config") },
}));
const raw = (name, args = {}) => client.callTool({ name, arguments: args });
const call = async (name, args = {}) => {
	const result = await raw(name, args);
	assert.equal(result.isError, undefined, `${name} ${JSON.stringify(args)} -> ${result.content[0]?.text}`);
	return result.content[0].text;
};
const refused = async (args, pattern) => {
	const result = await raw("set_detail_level", args);
	assert.equal(result.isError, true, `set_detail_level ${JSON.stringify(args)} should be refused: ${result.content[0]?.text}`);
	assert.match(result.content[0].text, pattern);
};
const reported = (report) => /^\s+shotAspect: .* {2}detailLevel: (\w+) \((Lv\.\d \w+)\)$/m.exec(report)?.slice(1, 3);
const savedStage = async (file) => {
	const saved = readProjectDocument(await readFile(join(projectRoot, file), "utf8"));
	assert.equal(saved.ok, true, saved.reason);
	return saved.project.scenesDocument.scenes.map((scene) => scene.stage);
};
let fixture, control;
try {
	/* ------------------------------ the surface ------------------------------ */
	const { tools } = await client.listTools();
	const tool = tools.find((entry) => entry.name === "set_detail_level");
	assert.ok(tool, "tools/list has no set_detail_level");
	assert.equal(tools.length, 32, `tools/list returned ${tools.length} tools`);
	assert.ok(tool.title && tool.description.length > 80, "set_detail_level is missing its title or description");
	assert.deepEqual(tool.inputSchema.required, ["level"]);
	assert.deepEqual(Object.keys(tool.inputSchema.properties).slice(0, 2), ["level", "scene"]);
	assert.ok(tool.inputSchema.properties.workspace_handle, "set_detail_level does not take workspace_handle");
	assert.deepEqual(tool.annotations, { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false });
	console.log("PASS tools/list: 32 tools, set_detail_level with its title, schema and annotations");

	/* --------------------------- 1. the memory path -------------------------- */
	assert.deepEqual(reported(await call("describe_scene")), ["detail", "Lv.3 Detail"], "a new scene is at Lv.3");
	for (const [level, name, label] of [[1, "mass", "Lv.1 Mass"], ["low", "low", "Lv.2 Low"], ["lv1", "mass", "Lv.1 Mass"], ["2", "low", "Lv.2 Low"], [3, "detail", "Lv.3 Detail"], ["Mass", "mass", "Lv.1 Mass"]]) {
		const answer = await call("set_detail_level", { level });
		assert.ok(answer.startsWith(`Detail level of "SCENE 01": ${label}.`), `${JSON.stringify(level)} -> ${answer.split("\n")[0]}`);
		assert.deepEqual(reported(answer), [name, label], "the answer's scene report carries the level");
		assert.deepEqual(reported(await call("describe_scene")), [name, label], "describe_scene reads it back");
	}
	await refused({ level: "huge" }, /No detail level "huge"\. Levels: 1 "mass", 2 "low", 3 "detail"\./);
	await refused({ level: "lv4" }, /No detail level "lv4"/);
	assert.deepEqual(reported(await call("describe_scene")), ["mass", "Lv.1 Mass"], "a refused level changes nothing");

	// a named scene: only that scene's stage takes the level
	await call("add_scene", { name: "Second" });
	assert.deepEqual(reported(await call("describe_scene")), ["detail", "Lv.3 Detail"], "a new scene starts at Lv.3");
	assert.match(await call("set_detail_level", { level: 2, scene: "second" }), /^Detail level of "Second": Lv\.2 Low\./);
	assert.match(await call("set_detail_level", { level: 3, scene: "SCENE 01" }), /^Detail level of "SCENE 01": Lv\.3 Detail\./);
	await refused({ level: 1, scene: "Nowhere" }, /No scene "Nowhere"\. Have: SCENE 01, Second/);
	assert.deepEqual(reported(await call("describe_scene")), ["low", "Lv.2 Low"], "the active scene (Second) kept its own level");

	// saved as the Studio stores it: the name at Lv.1 and Lv.2, no field at Lv.3; and opened again
	await call("save_project", { path: join(projectRoot, "levels.cclayproject"), name: "Levels" });
	const stages = await savedStage("levels.cclayproject");
	assert.equal("detailLevel" in stages[0], false, "a scene at Lv.3 is saved with no detailLevel field");
	assert.equal(stages[1].detailLevel, "low", "a scene at Lv.2 is saved with its level");
	await call("set_detail_level", { level: 1 });
	assert.deepEqual(reported(await call("open_project", { path: join(projectRoot, "levels.cclayproject") })), ["low", "Lv.2 Low"], "the opened project comes back at the saved level");
	console.log("PASS no editor: the level set by number, name and label, read back by describe_scene, refused when unknown, per scene, saved and opened");

	/* ------------------------ 2. the live hub path -------------------------- */
	fixture = stageFixture();
	const stage = fixture.stage;
	// the editor's describe answer: the stage as the editor's stage owner holds it now
	const describe = () => ({
		document: { version: SCENES_VERSION, activeSceneId: "scene", scenes: [{ id: "scene", name: "LIVE", objects: [], stage: stage.document().stage }, { id: "other", name: "Other", objects: [], stage: {} }] },
		sceneName: "LIVE", camera: { x: 0, y: 1.6, z: 5, focalMm: 35 }, stage: fixture.live.current.stage,
		timeline: fixture.live.current.timeline, characters: fixture.live.current.characters, objects: [],
	});
	const connected = new Promise((resolve) => {
		control = createLiveControl({
			handlers: { ...fixture.binding.handlers, describe },
			workspaceId: "detail-editor", meta: { project: "Levels", scene: "LIVE" }, url: liveControlUrl(String(livePort)),
			onWorkspace: resolve, captureTelemetry: () => {},
		});
	});
	assert.equal(await connected, "detail-editor");
	assert.match(await call("live_status"), /Live editor connected[\s\S]*detail-editor/);
	const past = () => stage.documentStore.depths().past, receipt = async (args) => { const result = await raw("set_detail_level", args); return { ...JSON.parse(result.content[0].text), isError: result.isError }; };

	assert.deepEqual(reported(await call("describe_scene")), ["detail", "Lv.3 Detail"], "describe_scene reads the editor's level, not the memory scene's");
	const depth = past(), mass = await receipt({ level: "lv1" });
	assert.equal(mass.action, "stage.setDetailLevel"); assert.equal(mass.ok, true, JSON.stringify(mass));
	assert.equal(mass.status, "applied");
	assert.match(mass.summary, /Detail level: Lv\.1 Mass\./, "the receipt answers the level it set");
	assert.ok(mass.undo?.historyEntryId, "a live set_detail_level is one undo step in the editor");
	assert.equal(stage.read().detailLevel, "mass", "the editor's stage took the level");
	assert.equal(past(), depth + 1);
	assert.deepEqual(reported(await call("describe_scene")), ["mass", "Lv.1 Mass"], "describe_scene reports the editor's level");

	const same = await receipt({ level: 1 });
	assert.equal(same.ok, true, JSON.stringify(same)); assert.equal(same.status, "noop", "the level the scene has is a no-op");
	assert.match(same.summary, /Lv\.1 Mass/); assert.equal(past(), depth + 1);

	const low = await receipt({ level: "low", scene: "LIVE" });
	assert.equal(low.ok, true, JSON.stringify(low)); assert.equal(stage.read().detailLevel, "low", "the active scene may be named");
	const elsewhere = await raw("set_detail_level", { level: 1, scene: "Other" });
	assert.equal(elsewhere.isError, true); assert.match(elsewhere.content[0].text, /"Other" is not the scene the editor shows\. Call switch_scene, then set_detail_level\./);
	const nowhere = await raw("set_detail_level", { level: 1, scene: "Nowhere" });
	assert.equal(nowhere.isError, true); assert.match(nowhere.content[0].text, /No scene "Nowhere"/);
	await refused({ level: 9 }, /./);
	assert.equal(stage.read().detailLevel, "low", "a refused call left the editor's level");

	const detail = await receipt({ level: 3 });
	assert.equal(detail.ok, true, JSON.stringify(detail)); assert.match(detail.summary, /Lv\.3 Detail/);
	assert.equal("detailLevel" in stage.read(), false, "back at Lv.3 the editor's stage has no field");
	assert.deepEqual(reported(await call("describe_scene")), ["detail", "Lv.3 Detail"]);
	assert.equal(stage.stepHistory(false), true);
	assert.deepEqual(reported(await call("describe_scene")), ["low", "Lv.2 Low"], "an undo in the editor is what describe_scene reads next");
	console.log("PASS live hub: set_detail_level ran the editor's stage.setDetailLevel (one undo step, no-op, refusals) and describe_scene read it back");
	console.log("\nPASS set_detail_level over MCP alone (no editor, and through the live hub)");
} finally {
	control?.close();
	fixture?.dispose();
	await client.close().catch(() => {});
	await rm(projectRoot, { recursive: true, force: true });
}
