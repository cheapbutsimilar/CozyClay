// The reference sheets inside a Seedance shot pack (src/seedance-pack.js, src/reference-sheet.js,
// src/shell/sheet-pack-files.js; #39): the refs/ entries after the existing ones, the mapping table, the manifest and
// the README, a shot that uses two of three slots, a picture the store does not hold, and the re-encode to the pack's
// own limit. The ZIP is read back (STORE entries), so what the user unzips is what is checked.
import assert from "node:assert/strict";
import { buildSeedancePack } from "../src/seedance-pack.js";
import { aimAngles } from "../src/camera-follow.js";
import { cameraPromptRecord } from "../src/camera-prompt.js";
import { shotCameraPromptFacts } from "../src/camera-prompt-shot.js";
import { captureRecipe } from "../src/shot-recipe.js";
import { createCharacterEntry } from "../src/scenes.js";
import { createSceneObject, normalizeSceneObject } from "../src/scene-objects.js";
import { packSheetPicture, shotSheetFiles } from "../src/shell/sheet-pack-files.js";
import { unzipStored } from "../mcp/qa-zip.mjs";

const img = (n) => `img-${String(n).repeat(32).slice(0, 32)}`;
const text = (data) => (typeof data === "string" ? data : new TextDecoder().decode(data));
const blob = (n, seed) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + seed) % 256);
const TARGET = { x: 0, y: 1.3, z: 0 };
const aimed = (z) => ({ pos: { x: 0, y: 1.5, z }, ...aimAngles({ x: 0, y: 1.5, z }, TARGET), fovDeg: 40 });
const shotOf = (extra = {}) => ({ id: "shot-3", name: "Low push-in", startFrame: 24, endFrame: 95, camera: { mode: "keys" }, cameraKeys: [{ frame: 24, framing: aimed(5) }, { frame: 95, framing: aimed(2.5) }], ...extra });
const app = { shotFramingAtFrame: () => null, cameraSubjectsAt: () => [], filmback: { sensorId: "fullFrame", aspectRatio: 16 / 9 }, fps: 24, aspect: "16:9" };
const packOf = (shot, sheets) => buildSeedancePack({
	shot, index: 2, fps: 24, aspect: "16:9", size: { width: 1920, height: 1080 },
	rgb: { first: blob(64, 1), last: blob(64, 2), clip: { data: blob(512, 3), ext: "mp4" } },
	depth: { data: blob(400, 4), ext: "mp4" }, normal: { data: blob(420, 5), ext: "mp4" },
	camera: { keys: shot.cameraKeys }, promptRecord: cameraPromptRecord(shotCameraPromptFacts(app, shot)),
	recipe: captureRecipe({ shot, stage: { shotAspect: "16:9", sensorId: "fullFrame", keyLight: { x: 1, y: 4, z: 2, intensity: 1 }, lighting: { exposure: 1 } }, guideMode: "thirds" }), stepMode: "2",
	...(sheets === undefined ? {} : { sheets }),
});
const folder = "3-low-push-in";
const EXISTING = ["rgb/clip.mp4", "rgb/first.png", "rgb/last.png", "depth/depth.mp4", "normal/normal.mp4", "camera_prompt.txt", "camera_prompt.json", "shot.recipe.json", "camera.json", "manifest.json", "README.md"];
const names = (pack) => unzipStored(pack.bytes).map(([name]) => name.replace(`${folder}/`, ""));

/* ---- the cast and the props: three slots carry a sheet ---- */
const hero = createCharacterEntry({ id: "hero", subject: "Hero", sheets: { images: [{ assetId: img(1), tag: "hero", role: "turnaround" }, { assetId: img(2), tag: "hero-outfit", role: "outfit", note: "back view only, hair tied" }], styleNote: "flat cel shading, warm key, no rim light" } });
const villain = createCharacterEntry({ id: "villain", subject: "Villain", sheets: { images: [{ assetId: img(3), tag: "villain", role: "turnaround" }] } });
const chair = normalizeSceneObject({ ...createSceneObject("cube"), id: "chair", name: "Chair", sheets: { images: [{ assetId: img(4), tag: "chair-oak", role: "prop" }] } });
const plain = normalizeSceneObject({ ...createSceneObject("sphere"), id: "ball", name: "Ball" });
const scene = { characters: [hero, villain], objects: [chair, plain] };
// the asset store, as records: a small PNG kept as stored, a large JPEG, a large PNG, and no record for img(3)
const records = new Map([
	[img(1), { id: img(1), type: "image/png", width: 800, height: 600, bytes: blob(90, 7).buffer }],
	[img(2), { id: img(2), type: "image/jpeg", width: 3000, height: 1500, bytes: blob(120, 8).buffer }],
	[img(4), { id: img(4), type: "image/png", width: 1200, height: 2048, bytes: blob(150, 9).buffer }],
]);
// the browser's decoder and canvas, scripted: what was asked of them is recorded
const drawn = [];
const ports = {
	createBitmap: async (source) => { const record = [...records.values()].find((entry) => entry.bytes.byteLength === source.size); return { width: record.width, height: record.height, close() { drawn.push("closed"); } }; },
	makeCanvas: (width, height) => ({ getContext: () => ({ drawImage: (_bitmap, _x, _y, w, h) => drawn.push(`draw ${w}x${h}`) }),
		convertToBlob: async ({ type }) => { drawn.push(`encode ${type} ${width}x${height}`); return new Blob([blob(width / 16, height)], { type }); } }),
};
const encode = (asset) => packSheetPicture(asset, ports);
const readAsset = async (id) => records.get(id) ?? null;

/* ---- the re-encode: longest edge 1024, PNG or WebP; a picture that fits is kept as stored ---- */
const kept = await encode(records.get(img(1)));
assert.deepEqual([kept.type, kept.ext, [...kept.data]], ["image/png", "png", [...new Uint8Array(records.get(img(1)).bytes)]], "a PNG within the limit is the stored bytes");
assert.deepEqual(drawn, [], "and is not decoded");
const photo = await encode(records.get(img(2)));
assert.deepEqual([photo.type, photo.ext], ["image/webp", "webp"], "a photograph is re-encoded lossy");
const tall = await encode(records.get(img(4)));
assert.deepEqual([tall.type, tall.ext], ["image/png", "png"]);
assert.deepEqual(drawn, ["draw 1024x512", "encode image/webp 1024x512", "closed", "draw 600x1024", "encode image/png 600x1024", "closed"], "each large picture is drawn once at longest edge 1024");
assert.equal(new Uint8Array(records.get(img(2)).bytes).length, 120, "the stored bytes are untouched");
// a browser with no WebP encoder answers PNG: the file is named for what it is
const noWebp = await packSheetPicture(records.get(img(2)), { ...ports, makeCanvas: (w, h) => ({ ...ports.makeCanvas(w, h), convertToBlob: async () => new Blob([blob(8, 1)], { type: "image/png" }) }) });
assert.deepEqual([noWebp.type, noWebp.ext], ["image/png", "png"]);
console.log("PASS re-encode: kept when it fits, drawn at longest edge 1024 otherwise, PNG or WebP");

/* ---- a shot with no subjects named: the shown cast and props ---- */
const all = await shotSheetFiles({ shot: shotOf(), ...scene }, { readAsset, encode });
assert.deepEqual(all.slots.map((slot) => slot.id), ["hero", "villain", "chair", "ball"]);
assert.deepEqual([...all.files.keys()], [img(1), img(2), img(4)], "the picture the store does not hold has no file");
const pack = packOf(shotOf(), all), entries = new Map(unzipStored(pack.bytes));
assert.deepEqual(names(pack), [...EXISTING, "refs/hero.png", "refs/hero-outfit.webp", "refs/chair-oak.png", "refs/sheets.json", "refs/assemble.md"], "the existing entries keep their names and order; refs/ follows");
assert.deepEqual([...entries.get(`${folder}/refs/hero.png`)], [...new Uint8Array(records.get(img(1)).bytes)]);
const manifest = JSON.parse(text(entries.get(`${folder}/manifest.json`)));
assert.deepEqual(manifest.files, [...EXISTING.filter((name) => name !== "manifest.json"), "refs/hero.png", "refs/hero-outfit.webp", "refs/chair-oak.png", "refs/sheets.json", "refs/assemble.md"]);
assert.ok(manifest.files.every((name) => entries.has(`${folder}/${name}`)), "the manifest lists files that are in the ZIP");
assert.deepEqual(manifest.refs, { files: 3, slots: 3 });
assert.deepEqual(manifest.warnings.map(({ message, ...rest }) => rest), [{ code: "missing-reference", slot: "villain", tag: "villain", assetId: img(3) }], "a missing picture is a warning, not a refused export");
const table = JSON.parse(text(entries.get(`${folder}/refs/sheets.json`)));
assert.equal(table.schema, "cozyclay.sheets.v1");
assert.deepEqual(table.sheets.map((row) => [row.slot.id, row.slot.kind, row.slot.name, row.tag, row.promptTag, row.role, row.file, row.note]), [
	["hero", "character", "Hero", "hero", "@hero", "turnaround", "refs/hero.png", null],
	["hero", "character", "Hero", "hero-outfit", "@hero-outfit", "outfit", "refs/hero-outfit.webp", "back view only, hair tied"],
	["chair", "object", "Chair", "chair-oak", "@chair-oak", "prop", "refs/chair-oak.png", null],
]);
assert.ok(table.sheets.every((row) => entries.has(`${folder}/${row.file}`)), "every row's file is in the ZIP");
assert.deepEqual(table.styleNotes, [{ slot: { id: "hero", kind: "character", name: "Hero" }, styleNote: "flat cel shading, warm key, no rim light" }]);
const assemble = text(entries.get(`${folder}/refs/assemble.md`));
assert.match(assemble, /attach `refs\/hero-outfit\.webp` and say `@hero-outfit` for the outfit/);
assert.match(assemble, /style text to paste: flat cel shading, warm key, no rim light/);
assert.doesNotMatch(assemble, /villain\./, "a picture that is not in the pack is not offered");
const readme = text(entries.get(`${folder}/README.md`));
assert.match(readme, /## Reference sheets\n\n`refs\/` holds 3 reference pictures for 3 of this shot's slots/);
assert.match(readme, /- `refs\/chair-oak\.png`: Chair, prop, prompt tag `@chair-oak`\./);
assert.match(readme, /## Warnings\n\n- The reference picture "villain" of Villain \(character villain\) is not in this browser's storage/);
console.log("PASS a shot with no named subjects: refs/ for the shown slots after the existing entries, the table, the manifest, the README, a missing picture warned");

/* ---- a shot that uses two of the three slots ---- */
const two = await shotSheetFiles({ shot: shotOf({ subjectIds: ["hero", "chair"] }), ...scene }, { readAsset, encode });
assert.deepEqual(two.slots.map((slot) => slot.id), ["hero", "chair"]);
const twoPack = packOf(shotOf({ subjectIds: ["hero", "chair"] }), two);
assert.deepEqual(names(twoPack).slice(EXISTING.length), ["refs/hero.png", "refs/hero-outfit.webp", "refs/chair-oak.png", "refs/sheets.json", "refs/assemble.md"]);
assert.deepEqual(twoPack.manifest.refs, { files: 3, slots: 2 });
assert.deepEqual(twoPack.manifest.warnings, [], "the villain is not in this shot: its missing picture is not this pack's concern");
assert.equal(JSON.parse(text(new Map(unzipStored(twoPack.bytes)).get(`${folder}/refs/sheets.json`))).sheets.some((row) => row.slot.id === "villain"), false);
const one = await shotSheetFiles({ shot: shotOf({ subjectIds: ["villain"] }), ...scene }, { readAsset, encode });
const onePack = packOf(shotOf({ subjectIds: ["villain"] }), one);
assert.deepEqual(names(onePack).slice(EXISTING.length), ["refs/sheets.json", "refs/assemble.md"], "a slot whose only picture is missing still has its table");
assert.deepEqual(onePack.manifest.refs, { files: 0, slots: 1 });
console.log("PASS a shot that names its subjects packs those slots only");

/* ---- no sheet in the shot: the pack is what it was ---- */
const none = await shotSheetFiles({ shot: shotOf({ subjectIds: ["ball"] }), ...scene }, { readAsset: () => { throw new Error("no picture should be read"); }, encode });
const before = packOf(shotOf({ subjectIds: ["ball"] })), after = packOf(shotOf({ subjectIds: ["ball"] }), none);
assert.deepEqual(names(after), EXISTING);
assert.deepEqual(after.manifest.refs, { files: 0, slots: 0 });
assert.deepEqual([...after.bytes], [...before.bytes], "a pack built with no sheets handed in is the same bytes");
assert.doesNotMatch(text(new Map(unzipStored(after.bytes)).get(`${folder}/README.md`)), /Reference sheets/);
// a picture this browser cannot decode is left out like a missing one
const broken = await shotSheetFiles({ shot: shotOf({ subjectIds: ["hero"] }), ...scene }, { readAsset, encode: async (asset) => { if (asset.id === img(2)) throw new Error("decode failed"); return encode(asset); } });
assert.deepEqual([...broken.files.keys()], [img(1)]);
assert.deepEqual(packOf(shotOf({ subjectIds: ["hero"] }), broken).manifest.warnings.map((warning) => [warning.code, warning.tag]), [["missing-reference", "hero-outfit"]]);
console.log("PASS no sheet in the shot leaves the pack as it was; an unreadable picture is skipped with a warning");
console.log("\nPASS shot pack reference sheets");
