#!/usr/bin/env node
/**
 * set_reference_sheet over MCP alone (#39): reference pictures and a style note bound to a cast member or a prop by
 * tool calls against the real MCP server over stdio.
 *
 *   1. No editor. The tool writes the sheet on the in-memory scene, keeps a picture sent as a data URL as an asset
 *      record, answers the sheet it set, describe_scene lists each slot's tags, a bad tag or target is refused,
 *      save_project stores ids in the scene and the bytes as an embedded asset, and open_project brings both back.
 *   2. Live hub. An editor connects through the real hub socket and the real editor client (src/live-control.js),
 *      answering with the editor's real command bus and cast and objects owners (the bus fixtures). The same tool is
 *      then cast.setReferenceSheet / object.setReferenceSheet: one undo step there, a no-op for the sheet the slot
 *      has, a data URL stored by the editor's import_sheet_image command, and describe_scene reads the editor's sheets.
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
import { imageHeader } from "../src/reference-sheet.js";
import { assetIdForBytes, importImageFile } from "../src/scene-assets.js";
import { SCENES_VERSION, createSceneStage } from "../src/scenes.js";
import { liveImportSheetImage } from "../src/shell/sheet-live.js";
import { castFixture } from "../test/bus/cast-fixture.mjs";
import { objectsFixture } from "../test/bus/objects-fixture.mjs";
import { encodePng } from "./image-file.mjs";

const SERVER = fileURLToPath(new URL("./server.mjs", import.meta.url));
const projectRoot = await realpath(await mkdtemp(join(tmpdir(), "cozyclay-reference-sheet-")));
const livePort = await new Promise((resolve, reject) => {
	const probe = createServer();
	probe.once("error", reject);
	probe.listen(0, "127.0.0.1", () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
});
const client = new Client({ name: "cozyclay-reference-sheet-verify", version: "1.0.0" });
await client.connect(new StdioClientTransport({
	command: process.execPath, args: [SERVER, "--live-port", String(livePort)],
	// its own config home: the hub's endpoint file must not land in the user's
	env: { ...process.env, COZYCLAY_PROJECT_ROOT: projectRoot, XDG_CONFIG_HOME: join(projectRoot, ".config") },
}));
const raw = (name, args = {}) => client.callTool({ name, arguments: args });
const call = async (name, args = {}) => {
	const result = await raw(name, args);
	assert.equal(result.isError, undefined, `${name} ${JSON.stringify(args).slice(0, 300)} -> ${result.content[0]?.text}`);
	return result.content[0].text;
};
const refused = async (args, pattern) => {
	const result = await raw("set_reference_sheet", args);
	assert.equal(result.isError, true, `set_reference_sheet ${JSON.stringify(args).slice(0, 300)} should be refused: ${result.content[0]?.text.slice(0, 300)}`);
	assert.match(result.content[0].text, pattern);
};
// real pictures: PNGs of one colour each, as data URLs, with the id the store gives their bytes
const picture = async (width, height, shade) => {
	const png = encodePng(width, height, new Uint8Array(width * height * 4).fill(shade));
	return { dataUrl: `data:image/png;base64,${png.toString("base64")}`, bytes: png, id: await assetIdForBytes(png.buffer.slice(png.byteOffset, png.byteOffset + png.byteLength)) };
};
const turnaround = await picture(48, 32, 200), outfit = await picture(24, 40, 90), oak = await picture(16, 16, 140);
const answered = (answer) => JSON.parse(answer.split("\n")[1]);
const img = (n) => `img-${String(n).repeat(32).slice(0, 32)}`;
let fixture, control;
try {
	/* ------------------------------ the surface ------------------------------ */
	const { tools } = await client.listTools();
	const tool = tools.find((entry) => entry.name === "set_reference_sheet");
	assert.ok(tool, "tools/list has no set_reference_sheet");
	assert.equal(tools.length, 33, `tools/list returned ${tools.length} tools`);
	assert.equal(tools.at(-1).name, "set_reference_sheet", "the new tool is last: the earlier ones keep their order");
	assert.ok(tool.title && tool.description.length > 80, "set_reference_sheet is missing its title or description");
	assert.deepEqual(tool.inputSchema.required, ["target"]);
	assert.deepEqual(Object.keys(tool.inputSchema.properties).slice(0, 4), ["target", "images", "styleNote", "scene"]);
	assert.deepEqual(tool.inputSchema.properties.target.properties.kind.enum, ["character", "object"]);
	assert.ok(tool.inputSchema.properties.workspace_handle, "set_reference_sheet does not take workspace_handle");
	assert.deepEqual(tool.annotations, { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false });
	console.log("PASS tools/list: 33 tools, set_reference_sheet with its title, schema and annotations");

	/* --------------------------- 1. the memory path -------------------------- */
	const start = await call("describe_scene");
	const heroId = /Character 1 (\S+)/.exec(start)[1];
	assert.doesNotMatch(start, /sheet:/, "a new scene has no sheet");
	await call("place_object", { kind: "cube", name: "Crate", x: 2, z: 1 });
	const crateId = /^ {2}(\S+) {2}Crate /m.exec(await call("describe_scene"))[1];

	// a character: two pictures as data URLs and a style note; tags and roles are given or made
	const set = await call("set_reference_sheet", { target: { kind: "character", id: heroId }, styleNote: "flat cel shading, warm key, no rim light",
		images: [{ dataUrl: turnaround.dataUrl, name: "hero-turn.png", tag: "hero" }, { dataUrl: outfit.dataUrl, tag: "hero-outfit", role: "outfit", note: "back view only, hair tied" }] });
	assert.match(set.split("\n")[0], new RegExp(`^Reference sheet of character ${heroId} in "SCENE 01": 2 images \\(hero, hero-outfit\\), style note\\. 1 slot of the scene carries a sheet\\.$`));
	const heroSheet = { images: [{ assetId: turnaround.id, tag: "hero", role: "turnaround" }, { assetId: outfit.id, tag: "hero-outfit", role: "outfit", note: "back view only, hair tied" }], styleNote: "flat cel shading, warm key, no rim light" };
	assert.deepEqual(answered(set), { target: { kind: "character", id: heroId }, sheet: heroSheet }, "the answer is the sheet it set, with the ids the pictures were stored under");
	assert.match(set, new RegExp(`Character 1 ${heroId} .* sheet: hero, hero-outfit \\+style$`, "m"), "the answer's scene report lists the slot's tags");
	// a prop, by an id already known; the tag is made from the prop's name
	const prop = await call("set_reference_sheet", { target: { kind: "object", id: crateId }, images: [{ assetId: turnaround.id }, { dataUrl: oak.dataUrl, role: "style" }] });
	assert.deepEqual(answered(prop).sheet, { images: [{ assetId: turnaround.id, tag: "crate", role: "prop" }, { assetId: oak.id, tag: "crate-2", role: "style" }] });
	const report = await call("describe_scene");
	assert.match(report, new RegExp(`^ {2}${crateId} {2}Crate .* sheet: crate, crate-2$`, "m"), "describe_scene lists a prop's tags");
	assert.match(report, / sheet: hero, hero-outfit \+style$/m);

	// omitted fields keep what the slot has; null and [] remove
	assert.deepEqual(answered(await call("set_reference_sheet", { target: { kind: "character", id: heroId }, styleNote: "ink outline" })).sheet, { ...heroSheet, styleNote: "ink outline" }, "styleNote alone keeps the pictures");
	assert.deepEqual(answered(await call("set_reference_sheet", { target: { kind: "character", id: heroId }, images: [{ assetId: outfit.id, tag: "hero-outfit", role: "outfit" }] })).sheet, { images: [{ assetId: outfit.id, tag: "hero-outfit", role: "outfit" }], styleNote: "ink outline" }, "images alone keeps the style note");
	assert.deepEqual(answered(await call("set_reference_sheet", { target: { kind: "character", id: heroId }, styleNote: null })).sheet, { images: [{ assetId: outfit.id, tag: "hero-outfit", role: "outfit" }] });
	// an id the store does not hold is accepted: the picture can arrive later
	assert.deepEqual(answered(await call("set_reference_sheet", { target: { kind: "character", id: heroId }, images: [{ assetId: img(7), tag: "later", role: "expression" }] })).sheet.images[0].assetId, img(7));
	await call("set_reference_sheet", { target: { kind: "character", id: heroId }, images: heroSheet.images, styleNote: heroSheet.styleNote });

	// refusals change nothing
	await refused({ target: { kind: "character", id: heroId }, images: [{ assetId: turnaround.id, tag: "hero" }, { assetId: outfit.id, tag: "hero" }] }, /tag "hero" is already used on this sheet/);
	await refused({ target: { kind: "character", id: heroId }, images: [{ assetId: turnaround.id, tag: "Hero Outfit" }] }, /a-z, 0-9 and "-"/);
	await refused({ target: { kind: "character", id: heroId }, images: [{ assetId: "img-123" }] }, /stored picture id/);
	await refused({ target: { kind: "character", id: heroId }, images: [{ tag: "hero" }] }, /exactly one of assetId .* or dataUrl/);
	await refused({ target: { kind: "character", id: heroId }, images: [{ assetId: turnaround.id, dataUrl: outfit.dataUrl }] }, /exactly one of assetId/);
	await refused({ target: { kind: "character", id: heroId }, images: [{ dataUrl: "data:text/plain;base64,aGVsbG8=" }] }, /dataUrl must be a base64 data URL of a PNG, JPEG, WebP or GIF image/);
	await refused({ target: { kind: "character", id: heroId }, images: [{ dataUrl: `data:image/png;base64,${Buffer.from("not a picture at all, only text").toString("base64")}` }] }, /does not hold a readable image\/png image/);
	await refused({ target: { kind: "character", id: "nobody" } }, new RegExp(`No character "nobody" in "SCENE 01"\\. Characters: ${heroId}\\.`));
	await refused({ target: { kind: "object", id: heroId }, styleNote: "x" }, new RegExp(`No object "${heroId}"`));
	await refused({ target: { kind: "character", id: heroId }, styleNote: "x", scene: "Nowhere" }, /No scene "Nowhere"\. Have: SCENE 01/);
	assert.match(await call("describe_scene"), / sheet: hero, hero-outfit \+style$/m, "a refused call left the sheet");

	// saved as the Studio stores it: ids in the scene, the bytes as embedded assets; and opened again
	await call("save_project", { path: join(projectRoot, "sheets.cclayproject"), name: "Sheets" });
	const file = await readFile(join(projectRoot, "sheets.cclayproject"), "utf8"), saved = readProjectDocument(file);
	assert.equal(saved.ok, true, saved.reason);
	const savedScene = saved.project.scenesDocument.scenes[0];
	assert.deepEqual(savedScene.stage.characters[0].sheets, heroSheet, "the saved cast member carries its sheet");
	assert.deepEqual(savedScene.objects.find((row) => row.id === crateId).sheets.images.map((image) => image.tag), ["crate", "crate-2"]);
	assert.equal(JSON.stringify(JSON.parse(file).scenes).includes("base64"), false, "the scene document holds ids, never bytes");
	assert.deepEqual(saved.project.assets.map((asset) => asset.id).sort(), [turnaround.id, outfit.id, oak.id].sort(), "the pictures travel as embedded assets");
	const embedded = saved.project.assets.find((asset) => asset.id === turnaround.id);
	assert.deepEqual([embedded.type, embedded.width, embedded.height, embedded.name, Buffer.from(embedded.bytes).equals(turnaround.bytes)], ["image/png", 48, 32, "hero-turn.png", true], "an embedded picture is the bytes that were sent");
	await call("set_reference_sheet", { target: { kind: "character", id: heroId }, images: [], styleNote: null });
	assert.doesNotMatch(await call("describe_scene"), /hero-outfit/, "images: [] and styleNote: null remove the sheet");
	assert.match(await call("open_project", { path: join(projectRoot, "sheets.cclayproject") }), / sheet: hero, hero-outfit \+style$/m, "the opened project comes back with its sheets");
	await call("save_project", { path: join(projectRoot, "again.cclayproject") });
	assert.equal(readProjectDocument(await readFile(join(projectRoot, "again.cclayproject"), "utf8")).project.assets.length, 3, "a project opened and saved again still carries the pictures");
	// a scene with no sheet is saved as it was before the field existed
	await call("set_reference_sheet", { target: { kind: "character", id: heroId }, images: [], styleNote: null });
	await call("set_reference_sheet", { target: { kind: "object", id: crateId }, images: [] });
	await call("save_project", { path: join(projectRoot, "bare.cclayproject") });
	const bare = await readFile(join(projectRoot, "bare.cclayproject"), "utf8");
	assert.equal(bare.includes("sheets"), false, "a removed sheet leaves no field in the file");
	assert.equal(readProjectDocument(bare).project.assets.length, 0, "and no picture is embedded for it");
	console.log("PASS no editor: sheets set on a character and a prop, data URLs kept as assets, tags listed by describe_scene, refusals, saved and opened");

	/* ------------------------ 2. the live hub path -------------------------- */
	fixture = castFixture(objectsFixture());
	const cast = fixture.scope.appContext.storeDomain("cast"), objects = fixture.scope.appContext.storeDomain("objects"), stored = new Map();
	const describe = () => ({
		document: { version: SCENES_VERSION, activeSceneId: "scene", scenes: [{ id: "scene", name: "LIVE", objects: objects.read(), stage: createSceneStage({ characters: cast.read() }) }, { id: "other", name: "Other", objects: [], stage: {} }] },
		sceneName: "LIVE", camera: { x: 0, y: 1.6, z: 5, focalMm: 35 }, timeline: fixture.live.current.timeline, characters: cast.read(), objects: objects.read(),
	});
	// the editor's import with the browser's decoder scripted: the picture's size is read from its header
	const import_sheet_image = (args) => liveImportSheetImage(args, {
		importImage: (picked) => importImageFile(picked, { createBitmap: async (source) => imageHeader(new Uint8Array(await source.arrayBuffer())) }),
		remember: async (asset) => { stored.set(asset.id, asset); return asset; },
	});
	const connected = new Promise((resolve) => {
		control = createLiveControl({
			handlers: { ...fixture.binding.handlers, describe, import_sheet_image },
			workspaceId: "sheet-editor", meta: { project: "Sheets", scene: "LIVE" }, url: liveControlUrl(String(livePort)),
			onWorkspace: resolve, captureTelemetry: () => {},
		});
	});
	assert.equal(await connected, "sheet-editor");
	assert.match(await call("live_status"), /Live editor connected[\s\S]*sheet-editor/);
	const past = (owner) => owner.documentStore.depths().past, actor = () => cast.read().find((row) => row.id === "actor-a"), cube = () => objects.read().find((row) => row.id === "cube");
	const receipt = async (args) => { const result = await raw("set_reference_sheet", args); return { ...JSON.parse(result.content[0].text), isError: result.isError }; };
	assert.doesNotMatch(await call("describe_scene"), /sheet:/, "describe_scene reads the editor's scene, not the memory scene's");

	const depth = past(cast), live = await receipt({ target: { kind: "character", id: "actor-a" }, styleNote: "flat cel shading",
		images: [{ dataUrl: turnaround.dataUrl, name: "turn.png", tag: "hero" }, { assetId: img(2), tag: "hero-outfit", role: "outfit" }] });
	assert.equal(live.action, "cast.setReferenceSheet"); assert.equal(live.ok, true, JSON.stringify(live));
	assert.equal(live.status, "applied");
	assert.match(live.summary, /2 images \(hero, hero-outfit\), style note\. 1 slot of this scene carries a sheet\./, "the receipt's summary says what was set and how many slots carry a sheet");
	assert.ok(live.undo?.historyEntryId, "a live set_reference_sheet is one undo step in the editor");
	const liveSheet = { images: [{ assetId: turnaround.id, tag: "hero", role: "turnaround" }, { assetId: img(2), tag: "hero-outfit", role: "outfit" }], styleNote: "flat cel shading" };
	assert.deepEqual(live.sheet, liveSheet, "the answer is the sheet it set, the data URL bound by the id the editor stored it under");
	assert.deepEqual(actor().sheets, liveSheet, "the editor's cast took the sheet");
	assert.equal(past(cast), depth + 1);
	assert.deepEqual([...stored.keys()], [turnaround.id], "the editor stored the picture that came as a data URL");
	assert.deepEqual([stored.get(turnaround.id).width, stored.get(turnaround.id).height, stored.get(turnaround.id).name], [48, 32, "turn.png"]);
	assert.equal(JSON.stringify(cast.read()).includes("base64"), false, "the editor's scene holds ids, never bytes");
	assert.match(await call("describe_scene"), /actor-a .* sheet: hero, hero-outfit \+style$/m, "describe_scene reports the editor's sheet");

	const same = await receipt({ target: { kind: "character", id: "actor-a" }, images: liveSheet.images, styleNote: "flat cel shading" });
	assert.equal(same.ok, true, JSON.stringify(same)); assert.equal(same.status, "noop", "the sheet the slot has is a no-op");
	assert.equal(past(cast), depth + 1);
	const note = await receipt({ target: { kind: "character", id: "actor-a" }, styleNote: null });
	assert.equal(note.ok, true, JSON.stringify(note)); assert.deepEqual(actor().sheets, { images: liveSheet.images }, "styleNote: null keeps the editor's pictures");

	const objectDepth = past(objects), prop2 = await receipt({ target: { kind: "object", id: "cube" }, images: [{ dataUrl: oak.dataUrl }], scene: "LIVE" });
	assert.equal(prop2.action, "object.setReferenceSheet"); assert.equal(prop2.ok, true, JSON.stringify(prop2));
	assert.deepEqual(cube().sheets, { images: [{ assetId: oak.id, tag: "cube", role: "prop" }] }, "the active scene may be named; the tag is made from the prop's name");
	assert.match(prop2.summary, /2 slots of this scene carry a sheet/);
	assert.equal(past(objects), objectDepth + 1);

	const elsewhere = await raw("set_reference_sheet", { target: { kind: "object", id: "cube" }, styleNote: "x", scene: "Other" });
	assert.equal(elsewhere.isError, true); assert.match(elsewhere.content[0].text, /"Other" is not the scene the editor shows\. Call switch_scene, then set_reference_sheet\./);
	await refused({ target: { kind: "object", id: "no-object" }, styleNote: "x" }, /No object "no-object" in "LIVE"\. Objects: cube, sphere, cylinder\./);
	await refused({ target: { kind: "character", id: "actor-a" }, images: [{ assetId: img(2), tag: "a" }, { assetId: img(3), tag: "a" }] }, /already used on this sheet/);
	await refused({ target: { kind: "character", id: "actor-a" }, images: [{ dataUrl: "data:image/png;base64,AAAA" }] }, /The picture could not be stored/);
	assert.deepEqual(actor().sheets, { images: liveSheet.images }, "a refused call left the editor's sheet");

	const removed = await receipt({ target: { kind: "character", id: "actor-a" }, images: [] });
	assert.equal(removed.ok, true, JSON.stringify(removed)); assert.equal(removed.sheet, null);
	assert.equal("sheets" in actor(), false, "an emptied sheet leaves no field on the editor's record");
	assert.equal(cast.stepHistory(false), true);
	assert.match(await call("describe_scene"), /actor-a .* sheet: hero, hero-outfit$/m, "an undo in the editor is what describe_scene reads next");
	console.log("PASS live hub: set_reference_sheet ran the editor's sheet actions (one undo step, no-op, refusals), the editor stored a data URL, describe_scene read it back");
	console.log("\nPASS set_reference_sheet over MCP alone (no editor, and through the live hub)");
} finally {
	control?.close();
	fixture?.dispose();
	await client.close().catch(() => {});
	await rm(projectRoot, { recursive: true, force: true });
}
