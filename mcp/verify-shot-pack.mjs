#!/usr/bin/env node
/**
 * One sentence to a Seedance shot pack over MCP alone (#33).
 *
 * The sentence: "A courier hands a package to a detective: an orbit around them, then a low hero angle."
 * Every step below is a tool call against the real MCP server over stdio; nothing is clicked.
 *
 *   1. No editor. describe_scene, add_character, place_character, apply_camera_preset, add_shot and plan_sequence
 *      build the scene and its sequence in memory, save_project writes shots the Studio opens, and export_shot_pack
 *      says plainly that rendering needs an editor instead of writing an empty pack.
 *   2. Live hub. An editor connects to the same server through the real hub socket and the real editor client
 *      (src/live-control.js, over Node's own WebSocket), answering with the editor's real command bus and shot document (the bus fixture) and
 *      the real pack assembly (src/shell/seedance-pack-live.js). Only the pixels are scripted: this suite has no
 *      GPU. The same tools then plan the sequence in the editor and export_shot_pack writes one ZIP per shot, read
 *      back here from disk. verify-live-shot-pack.mjs is this flow with a real Chrome rendering the clips.
 */
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

import { createLiveControl, liveControlUrl } from "../src/live-control.js";
import { readProjectDocument } from "../src/project.js";
import { SCENES_VERSION, createSceneStage } from "../src/scenes.js";
import { liveSeedancePack } from "../src/shell/seedance-pack-live.js";
import { createShotAuthoringDocument } from "../src/shot-authoring.js";
import { shotsFixture } from "../test/bus/shots-fixture.mjs";
import { unzipStored } from "./qa-zip.mjs";

const SERVER = fileURLToPath(new URL("./server.mjs", import.meta.url));
const CLI = fileURLToPath(new URL("../bin/cozyclay.mjs", import.meta.url));
const NEW_TOOLS = ["apply_camera_preset", "add_shot", "plan_sequence", "export_shot_pack"];
const projectRoot = await realpath(await mkdtemp(join(tmpdir(), "cozyclay-shot-pack-")));
const outsideRoot = await realpath(await mkdtemp(join(tmpdir(), "cozyclay-shot-pack-outside-")));
const livePort = await new Promise((resolve, reject) => {
	const probe = createServer();
	probe.once("error", reject);
	probe.listen(0, "127.0.0.1", () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
});
const client = new Client({ name: "cozyclay-shot-pack-verify", version: "1.0.0" });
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
const refused = async (name, args, pattern) => {
	const result = await raw(name, args);
	assert.equal(result.isError, true, `${name} ${JSON.stringify(args)} should be refused: ${result.content[0]?.text}`);
	assert.match(result.content[0].text, pattern);
};
const shotsOf = (report) => report.split("SHOTS\n")[1]?.split("\n\n")[0].split("\n").map((line) => line.trim()) ?? [];
let fixture, control;
try {
	/* ------------------------------ the surface ------------------------------ */
	const { tools } = await client.listTools();
	assert.equal(tools.length, 33, `tools/list returned ${tools.length} tools`);
	// the four sequence tools, then set_detail_level (#37, verified in verify-detail-level.mjs) and set_reference_sheet (#39, verify-reference-sheet.mjs)
	assert.deepEqual(tools.slice(-6).map((tool) => tool.name), [...NEW_TOOLS, "set_detail_level", "set_reference_sheet"]);
	for (const tool of tools.slice(-6, -2)) {
		assert.ok(tool.title && tool.description.length > 80 && tool.annotations, `${tool.name} is missing its title, description or annotations`);
		assert.ok(tool.inputSchema.properties.workspace_handle, `${tool.name} does not take workspace_handle`);
	}
	console.log("PASS tools/list: 33 tools, the four sequence tools with titles, annotations and workspace_handle");

	/* ------------------- 1. one sentence, with no editor --------------------- */
	assert.match(await call("live_status"), /No live editor connected/);
	assert.match(await call("describe_scene"), /CAST \(total: 1,/);
	await call("place_character", { subject: "a courier holding a package", x: -0.4, z: 0, facing: 90 });
	await refused("apply_camera_preset", { preset: "over the shoulder" }, /needs two characters/);
	const cast = await call("add_character", { subject: "a detective in a trench coat", x: 1.2, z: 0.2, facing: -90 });
	assert.match(cast, /CAST \(total: 2,/);

	// a preset on an empty timeline adds the shot that carries it
	assert.match(await call("apply_camera_preset", { preset: "로우앵글" }), /Laid the Low angle preset \(2 camera keys\) onto "Shot 1" .* frames 0-47, 2\.0 s\. The timeline had no shot/);
	assert.match(await call("frame_shot", { size: "wide shot", view: "front", level: "eye" }), /WIDE SHOT/);
	assert.match(await call("add_shot", { name: "Wide", duration_s: 3 }), /Added shot "Wide" .* frames 48-119, 3\.0 s\./);
	assert.match(await call("add_shot", { name: "Orbit", frames: 96, preset: 5, sweep_deg: 180 }), /Added shot "Orbit" .* frames 120-215, 4\.0 s with the Orbit preset \(3 camera keys\)/);
	await refused("add_shot", { name: "Clash", start_frame: 100 }, /overlaps another shot.*It would overlap "Wide"/);
	await refused("apply_camera_preset", { preset: "crane up" }, /No cinematic preset "crane up"\. Presets: 1 lowAngle/);
	assert.match(await call("apply_camera_preset", { preset: "whip pan", shot: "Wide", side: "left" }), /Laid the Action whip pan preset \(3 camera keys\) onto "Wide"/);
	assert.match(await call("apply_camera_preset", { preset: "handheld", shot: "3", level: "medium" }), /Laid the Handheld preset \(3 camera keys\) onto "Orbit"/);

	// the sequence: Orbit and Wide kept by name and retimed, a hero shot added, the first preset shot dropped
	const planned = await call("plan_sequence", { shots: [{ name: "Orbit", duration_s: 4 }, { name: "Wide", duration_s: 2 }, { name: "Hero", frames: 36, preset: "lowAngle" }], step: "2s" });
	assert.match(planned, /Planned 3 shots over 180 frames \(7\.5 s\): 2 kept, 1 new, 1 removed \(Shot 1\)\. Pose step on 2s/);
	assert.deepEqual(shotsOf(planned), ["Orbit  frames 0-95  keys", "Wide  frames 96-143  keys", "Hero  frames 144-179  keys"]);
	assert.match(planned, /frameCount: 180 {2}fps: 24/);
	await refused("plan_sequence", { shots: [{ name: "A", preset: "nope" }] }, /shots\[0\]: no cinematic preset "nope"/);

	await refused("export_shot_pack", {}, /export_shot_pack requires a connected CozyClay editor to render the pack\. Open the Studio/);
	assert.deepEqual(await readdir(projectRoot), [".config"], "a refused export wrote nothing");

	// what was planned in memory is a project the Studio opens: shots, keys and the handheld layer travel
	await call("save_project", { path: join(projectRoot, "sentence.cclayproject"), name: "Sentence" });
	const saved = readProjectDocument(await readFile(join(projectRoot, "sentence.cclayproject"), "utf8"));
	assert.equal(saved.ok, true, saved.reason);
	const document = saved.project.scenesDocument.scenes[0].shotDocument;
	assert.equal(document.frameCount, 180);
	assert.deepEqual(document.shots.map((shot) => [shot.name, shot.startFrame, shot.endFrame, shot.cameraKeys.map((key) => key.frame)]),
		[["Orbit", 0, 95, [0, 48, 95]], ["Wide", 96, 143, [96, 101, 143]], ["Hero", 144, 179, [144, 179]]]);
	assert.equal(document.shots[0].camera.handheld.rotDeg, 0.5, "the handheld layer is saved with its shot");
	console.log("PASS no editor: scene, presets and a three-shot sequence planned in memory, saved, and the export refused with the reason");

	/* ------------------------ 2. the live hub path -------------------------- */
	fixture = shotsFixture();
	const live = fixture.live.current, clip = (seed) => Uint8Array.from({ length: 2048 }, (_, index) => (index * 7 + seed) % 251);
	const rendered = [];
	// The editor's pack pipeline with the renderer scripted: every pass is asked for by shot id, as the Studio asks.
	const shell = {
		appContext: { live: { state: {
			get shots() { return live.shots; },
			shotIndexForPack: (shotId) => live.shots.findIndex((shot) => shot.id === shotId),
			buildShotKeyframePack: async (shot) => ({ entries: [["clip.mp4", clip(1)], ["first.png", clip(2)], ["last.png", clip(3)], ["camera.json", "{}"]].map(([name, data]) => ({ name: `${shot.name}/${name}`, data })) }),
			exportShotVideo: async ({ shotId, passKind }) => { rendered.push(`${shotId}:${passKind}`); return { blob: new Blob([clip(passKind.length)]), mimeType: "video/mp4" }; },
		} } },
		shotFramingAtFrame: (shot, frame) => shot.cameraKeys.filter((key) => key.frame <= frame).at(-1)?.framing ?? null,
		cameraSubjectsAt: () => [], filmback: { sensorId: "fullFrame", aspectRatio: 16 / 9 }, tlFps: 24, shotAspectKey: "16:9",
		characters: live.characters, sceneObjects: [], guideMode: "off", keyLight: { x: 6, y: 9, z: 4, intensity: 0.9 }, lighting: {},
	};
	const describe = () => ({
		document: { version: SCENES_VERSION, activeSceneId: "scene", scenes: [{ id: "scene", name: "SENTENCE", objects: [], stage: createSceneStage(),
			shotDocument: createShotAuthoringDocument({ shots: live.shots, frameCount: live.timeline.frameCount }) }] },
		sceneName: "SENTENCE", camera: { x: 0, y: 1.6, z: 5, focalMm: 35 }, timeline: live.timeline, characters: live.characters, objects: [],
	});
	const connected = new Promise((resolve) => {
		control = createLiveControl({
			handlers: { ...fixture.binding.handlers, describe, export_shot_pack: (args) => liveSeedancePack(shell, args) },
			workspaceId: "sentence-editor", meta: { project: "Sentence", scene: "SENTENCE" }, url: liveControlUrl(String(livePort)),
			onWorkspace: resolve, captureTelemetry: () => {},
		});
	});
	assert.equal(await connected, "sentence-editor");
	assert.match(await call("live_status"), /Live editor connected[\s\S]*sentence-editor — Sentence \/ SENTENCE/);

	const receipts = async (name, args) => (await raw(name, args)).content.map((entry) => JSON.parse(entry.text));
	// the editor starts with one shot, "Hero" [0, 24): the same tools now run its command bus
	const [added] = await receipts("add_shot", { name: "Orbit", duration_s: 2, preset: "orbit" });
	assert.equal(added.action, "shot.add"); assert.equal(added.ok, true, JSON.stringify(added));
	assert.ok(added.undo?.historyEntryId, "a live add_shot is one undo step in the editor");
	const [laid] = await receipts("apply_camera_preset", { preset: "High angle", shot: "Hero" });
	assert.equal(laid.action, "shot.applyPreset"); assert.equal(laid.ok, true, JSON.stringify(laid));
	assert.deepEqual(laid.affectedIds, ["shot-a"], "the shot was named, so the preset went to it and not to the playhead's");
	const [sequence, stepped] = await receipts("plan_sequence", { shots: [{ name: "Orbit", duration_s: 1 }, { name: "Hero", frames: 12 }, { name: "Push", frames: 30, preset: "dollyZoom" }], step: 3 });
	assert.equal(sequence.action, "shot.planSequence"); assert.equal(sequence.ok, true, JSON.stringify(sequence));
	assert.equal(stepped.action, "view.setStepMode"); assert.equal(stepped.status, "transient", JSON.stringify(stepped));
	assert.deepEqual(live.shots.map((shot) => [shot.name, shot.startFrame, shot.endFrame, shot.cameraKeys.length]), [["Orbit", 0, 23, 2], ["Hero", 24, 35, 2], ["Push", 36, 65, 2]]);
	assert.equal(live.timeline.frameCount, 66, "the editor's timeline is the sequence's length");
	const missing = await raw("apply_camera_preset", { preset: "orbit", shot: "Nope" });
	assert.equal(missing.isError, true); assert.match(missing.content[0].text, /No shot "Nope"\. Shots: 1=Orbit/);
	assert.deepEqual(shotsOf(await call("describe_scene")), ["Orbit  frames 0-23  keys", "Hero  frames 24-35  keys", "Push  frames 36-65  keys"]);

	const outside = await raw("export_shot_pack", { out_dir: "../elsewhere" });
	assert.equal(outside.isError, true); assert.match(outside.content[0].text, /written under the project root .*; "\.\.\/elsewhere" is outside it/);
	// A link out of the project root is refused before anything is made: nothing appears on its far side.
	await mkdir(join(outsideRoot, "kept"));
	await symlink(outsideRoot, join(projectRoot, "escape"));
	await symlink(join(outsideRoot, "gone"), join(projectRoot, "dangling"));
	for (const out_dir of ["escape", "escape/new/deeper", "escape/kept/new", "dangling", "dangling/new"]) {
		const escaped = await raw("export_shot_pack", { out_dir });
		assert.equal(escaped.isError, true, `out_dir ${out_dir} was not refused: ${escaped.content[0].text}`);
		assert.match(escaped.content[0].text, /leads outside the project root/, out_dir);
		assert.deepEqual([await readdir(outsideRoot), await readdir(join(outsideRoot, "kept"))], [["kept"], []], `out_dir ${out_dir} left something outside the project root`);
	}
	assert.equal(rendered.length, 0, "a refused folder renders nothing");
	const report = JSON.parse(await call("export_shot_pack", { out_dir: "packs" }));
	assert.equal(report.exported, 3); assert.equal(report.outDir, join(projectRoot, "packs")); assert.equal(report.failed, undefined);
	assert.deepEqual([report.refs, ...report.packs.map((pack) => pack.refs)], Array(4).fill({ files: 0, slots: 0 }), "no slot of these shots carries a reference sheet: the answer counts none");
	assert.deepEqual((await readdir(report.outDir)).sort(), ["cozyclay-seedance-1-orbit.zip", "cozyclay-seedance-2-hero.zip", "cozyclay-seedance-3-push.zip"]);
	assert.deepEqual(rendered, live.shots.flatMap((shot) => [`${shot.id}:depth`, `${shot.id}:normal`]), "each shot's passes were rendered once, by shot id");
	for (const [index, pack] of report.packs.entries()) {
		const folder = `${index + 1}-${["orbit", "hero", "push"][index]}`, entries = new Map(unzipStored(await readFile(pack.path)));
		assert.deepEqual([...entries.keys()], ["rgb/clip.mp4", "rgb/first.png", "rgb/last.png", "depth/depth.mp4", "normal/normal.mp4", "camera_prompt.txt", "camera_prompt.json", "shot.recipe.json", "camera.json", "manifest.json", "README.md"].map((name) => `${folder}/${name}`));
		const manifest = JSON.parse(new TextDecoder().decode(entries.get(`${folder}/manifest.json`)));
		assert.deepEqual([manifest.shot.name, manifest.frames.count, manifest.stepMode], [live.shots[index].name, [24, 12, 30][index], "3"], "the manifest names the shot, its frames and the step plan_sequence set");
		assert.deepEqual([pack.shot.index, pack.frames, pack.files, pack.stepMode, pack.file], [index + 1, manifest.frames.count, 11, "3", join("packs", `cozyclay-seedance-${folder}.zip`)]);
		assert.deepEqual([...entries.get(`${folder}/depth/depth.mp4`)], [...clip(5)], "the clip bytes on disk are the bytes the editor rendered");
	}
	assert.match(new TextDecoder().decode(new Map(unzipStored(await readFile(report.packs[2].path))).get("3-push/camera_prompt.txt")), /dolly-zoom \(vertigo effect\)/, "the pack's prompt names the preset's move");

	// one shot by index on another step; an existing pack is kept unless overwrite is asked for
	const again = await raw("export_shot_pack", { out_dir: "packs", shots: ["2"], step: "keys" });
	assert.equal(again.isError, true); assert.match(JSON.parse(again.content[0].text).failed[0].error, /already exists; pass overwrite: true/);
	const replaced = JSON.parse(await call("export_shot_pack", { out_dir: "packs", shots: ["Hero"], overwrite: true }));
	assert.deepEqual([replaced.exported, replaced.packs[0].shot.name, replaced.packs[0].stepMode], [1, "Hero", "keys"]);
	const unknown = await raw("export_shot_pack", { shots: ["Nope"] });
	assert.equal(unknown.isError, true); assert.match(unknown.content[0].text, /No shot "Nope"\. Shots: 1=Orbit/);
	console.log("PASS live hub: the same tools ran the editor's command bus and export_shot_pack wrote 3 shot pack ZIPs to disk");

	// from a shell: `cclay live tool` runs the same registry tool on the hub this server hosts
	const terminal = await new Promise((resolve) => execFile(process.execPath, [CLI, "live", "tool", "export_shot_pack", "--args", JSON.stringify({ out_dir: "cli-packs", shots: ["Push"] }), "--live-port", String(livePort), "--workspace", "sentence-editor"],
		{ env: { ...process.env, XDG_CONFIG_HOME: join(projectRoot, ".config") } }, (error, stdout, stderr) => resolve({ code: error?.code ?? 0, stdout, stderr })));
	assert.equal(terminal.code, 0, `cclay live tool export_shot_pack failed: ${terminal.stdout}${terminal.stderr}`);
	assert.match(terminal.stdout, /cozyclay-seedance-3-push\.zip/, terminal.stdout);
	assert.deepEqual(await readdir(join(projectRoot, "cli-packs")), ["cozyclay-seedance-3-push.zip"]);
	console.log("PASS cclay live tool export_shot_pack wrote the same pack from a terminal");
	console.log("\nPASS one sentence to shot pack over MCP alone (no editor, and through the live hub)");
} finally {
	control?.close();
	fixture?.dispose();
	await client.close().catch(() => {});
	await rm(projectRoot, { recursive: true, force: true });
	await rm(outsideRoot, { recursive: true, force: true });
}
