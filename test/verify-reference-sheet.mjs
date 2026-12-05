// Reference sheets (src/reference-sheet.js; #39): the role vocabulary, the tag rules, what a writer must fix, how a
// stored sheet is repaired, the field left out when there is no sheet, the slots a shot uses, the mapping table and its
// file names, a missing picture, and the header reader the MCP sidecar sizes a picture with.
import assert from "node:assert/strict";
import {
	SHEETS_SCHEMA, SHEET_IMAGES_MAX, SHEET_NOTE_MAX, SHEET_PACK_MAX_DIMENSION, SHEET_ROLES, SHEET_ROLE_LABELS, SHEET_STYLE_NOTE_MAX, SHEET_TAG_MAX,
	appendSheetImages, buildSheetRefs, freshSheetTag, imageHeader, isSheetAssetId, isSheetTag, normalizeSheet, sheetAssetIds, sheetField, sheetFileExtension, sheetLine,
	sheetProblems, sheetReadback, sheetSlotCount, sheetTagFrom, sheetTags, shotSheetSlots,
} from "../src/reference-sheet.js";
import { createCharacterEntry } from "../src/scenes.js";
import { createSceneObject, normalizeSceneObject } from "../src/scene-objects.js";
import { isImageAssetId, referencedAssetIds } from "../src/scene-assets.js";

const img = (n) => `img-${String(n).repeat(32).slice(0, 32)}`;
const codes = (sheet) => sheetProblems(sheet).map((problem) => problem.code);

/* ---- vocabulary ---- */
assert.deepEqual(SHEET_ROLES, ["turnaround", "outfit", "prop", "expression", "style"]);
for (const role of SHEET_ROLES) for (const locale of ["en", "ko", "zh"]) assert.ok(SHEET_ROLE_LABELS[role][locale], `${role} has a ${locale} label`);
assert.ok(Object.isFrozen(SHEET_ROLES) && Object.isFrozen(SHEET_ROLE_LABELS) && Object.isFrozen(SHEET_ROLE_LABELS.outfit));
assert.deepEqual([SHEET_TAG_MAX, SHEET_PACK_MAX_DIMENSION, SHEETS_SCHEMA], [32, 1024, "cozyclay.sheets.v1"]);
console.log("PASS roles: five, in order, each named in en / ko / zh");

/* ---- tags and ids ---- */
for (const tag of ["hero", "hero-outfit", "chair-oak", "a", "0", "x".repeat(32)]) assert.equal(isSheetTag(tag), true, tag);
for (const tag of ["", "Hero", "hero outfit", "hero_outfit", "héro", "@hero", "x".repeat(33), null, 7]) assert.equal(isSheetTag(tag), false, String(tag));
assert.equal(sheetTagFrom("Hero Outfit (v2)"), "hero-outfit-v2");
assert.equal(sheetTagFrom("  --Chair_Oak--  "), "chair-oak");
assert.equal(sheetTagFrom("주인공"), "", "text with no a-z or 0-9 leaves no tag");
assert.equal(sheetTagFrom("x".repeat(40)).length, 32);
assert.equal(sheetTagFrom(`${"x".repeat(31)}-tail`), "x".repeat(31), "a cut never ends on a hyphen");
assert.equal(freshSheetTag("hero", []), "hero");
assert.equal(freshSheetTag("hero", ["hero"]), "hero-2");
assert.equal(freshSheetTag("hero", ["hero", "hero-2"]), "hero-3");
assert.equal(freshSheetTag("", ["ref"]), "ref-2", "nothing to name it from: ref");
assert.equal(freshSheetTag("x".repeat(32), ["x".repeat(32)]), `${"x".repeat(30)}-2`, "a numbered tag stays within the limit");
assert.equal(isSheetAssetId(img(1)), true);
assert.equal(isImageAssetId(img(1)), true, "the same ids scene-assets.js stores pictures under");
for (const id of ["img-123", `mesh-${"1".repeat(32)}`, `img-${"G".repeat(32)}`, "data:image/png;base64,AAAA", null]) assert.equal(isSheetAssetId(id), false, String(id));
console.log("PASS tags: a-z, 0-9 and '-', 1 to 32 characters; made from a name, numbered when taken; ids are img-<32 hex>");

/* ---- what a writer must fix ---- */
const sheet = { images: [{ assetId: img(1), tag: "hero", role: "turnaround" }, { assetId: img(2), tag: "hero-outfit", role: "outfit", note: "back view only, hair tied" }], styleNote: "flat cel shading, warm key, no rim light" };
assert.deepEqual(sheetProblems(sheet), []);
assert.deepEqual(sheetProblems({ images: [], styleNote: null }), [], "the empty sheet is a legal request: it removes the sheet");
assert.deepEqual(sheetProblems({}), []);
assert.deepEqual(codes(null), ["not-a-sheet"]);
assert.deepEqual(codes({ images: "hero" }), ["not-a-sheet"]);
assert.deepEqual(codes({ images: [sheet.images[0], { ...sheet.images[1], tag: "hero" }] }), ["duplicate-tag"]);
assert.equal(sheetProblems({ images: [sheet.images[0], { ...sheet.images[1], tag: "hero" }] })[0].index, 1, "the second image is the duplicate");
assert.deepEqual(codes({ images: [{ assetId: img(1), tag: "Hero!", role: "turnaround" }] }), ["tag"]);
assert.deepEqual(codes({ images: [{ assetId: img(1), tag: "x".repeat(33), role: "turnaround" }] }), ["tag"]);
assert.deepEqual(codes({ images: [{ assetId: img(1), tag: "hero", role: "poster" }] }), ["role"]);
assert.deepEqual(codes({ images: [{ assetId: "data:image/png;base64,AAAA", tag: "hero", role: "style" }] }), ["asset"], "bytes are not an id");
assert.deepEqual(codes({ images: [{ assetId: img(1), tag: "hero", role: "style", note: "n".repeat(SHEET_NOTE_MAX + 1) }] }), ["note"]);
assert.deepEqual(codes({ images: [], styleNote: "s".repeat(SHEET_STYLE_NOTE_MAX + 1) }), ["style-note"]);
assert.deepEqual(codes({ images: Array.from({ length: SHEET_IMAGES_MAX + 1 }, (_, n) => ({ assetId: img(1), tag: `t-${n}`, role: "style" })) }), ["too-many"]);
assert.deepEqual(codes({ images: [{}] }), ["asset", "tag", "role"], "every fault of an image is named");
console.log("PASS problems: a duplicate tag, bad characters, length, role, bytes for an id, long notes and too many images are each named");

/* ---- a stored sheet is repaired, never refused ---- */
assert.deepEqual(normalizeSheet(sheet), sheet, "a clean sheet is kept as written, in its order");
assert.notEqual(normalizeSheet(sheet).images, sheet.images, "and copied");
for (const empty of [null, undefined, "x", [], {}, { images: [] }, { images: [], styleNote: null }, { images: [], styleNote: "   " }, { images: [{ tag: "hero", role: "style" }] }]) assert.equal(normalizeSheet(empty), null, JSON.stringify(empty));
assert.deepEqual(normalizeSheet({ images: [], styleNote: "  warm key\n" }), { images: [], styleNote: "  warm key\n" }, "a style note alone is a sheet, kept as written");
assert.deepEqual(normalizeSheet({ images: [
	{ assetId: img(1), tag: "Hero Outfit", role: "poster", note: "" },
	{ assetId: "nope", tag: "lost", role: "outfit" },
	{ assetId: img(2), tag: "hero-outfit", role: "outfit", note: 7, bytes: "AAAA" },
	{ assetId: img(3), role: "expression" },
] }), { images: [
	{ assetId: img(1), tag: "hero-outfit", role: "turnaround" },
	{ assetId: img(2), tag: "hero-outfit-2", role: "outfit" },
	{ assetId: img(3), tag: "ref", role: "expression" },
] }, "a tag is cleaned and made unique in order, an unknown role reads as the first, an image with no id is dropped, extra keys are not kept");
assert.equal(normalizeSheet({ images: Array.from({ length: 20 }, (_, n) => ({ assetId: img(1), tag: `t-${n}`, role: "style" })) }).images.length, SHEET_IMAGES_MAX);
assert.deepEqual(sheetField(sheet), { sheets: sheet });
assert.deepEqual(sheetField(null), {});
assert.deepEqual(sheetField({ images: [], styleNote: "" }), {}, "no sheet leaves no field");
console.log("PASS normalization: repaired in order, capped, and absent when empty");

/* ---- the records that carry it ---- */
const bare = createCharacterEntry({ id: "hero", subject: "Hero" });
assert.equal("sheets" in bare, false, "a cast member without a sheet has no field");
assert.equal(JSON.stringify(createCharacterEntry({ id: "hero", subject: "Hero", sheets: { images: [] } })), JSON.stringify(bare), "an empty sheet is stored as no sheet: the same bytes");
const hero = createCharacterEntry({ id: "hero", subject: "Hero", identityImage: "data:image/png;base64,AAAA", sheets: sheet });
assert.deepEqual(hero.sheets, sheet);
assert.equal(hero.identityImage, "data:image/png;base64,AAAA", "the portrait is its own field");
assert.equal(JSON.stringify(createCharacterEntry(hero)), JSON.stringify(hero), "normalizing twice changes nothing");
const cube = createSceneObject("cube");
assert.equal("sheets" in normalizeSceneObject(cube), false);
const chair = normalizeSceneObject({ ...cube, id: "chair", name: "Chair", sheets: { images: [{ assetId: img(4), tag: "chair-oak", role: "prop" }] } });
assert.deepEqual(chair.sheets, { images: [{ assetId: img(4), tag: "chair-oak", role: "prop" }] });
assert.equal(JSON.stringify(normalizeSceneObject({ ...cube, sheets: { styleNote: " " } })), JSON.stringify(normalizeSceneObject(cube)));
assert.deepEqual(sheetAssetIds(hero), [img(1), img(2)]);
assert.deepEqual(sheetAssetIds(bare), []);
assert.deepEqual([...referencedAssetIds([{ stage: { characters: [hero, bare] }, objects: [chair, cube] }])].sort(), [img(1), img(2), img(4)], "the store's usage sweep counts a sheet's ids");
assert.deepEqual([...referencedAssetIds([{ stage: { characters: [bare] }, objects: [cube] }])], []);
assert.equal(sheetSlotCount([hero, bare], [chair, cube]), 2);
assert.deepEqual(sheetTags(hero.sheets), ["hero", "hero-outfit"]);
assert.equal(sheetLine(hero.sheets), "2 images (hero, hero-outfit), style note");
assert.equal(sheetLine(chair.sheets), "1 image (chair-oak)");
assert.equal(sheetLine({ images: [], styleNote: "oak" }), "style note");
assert.equal(sheetLine(null), "no sheet");
assert.deepEqual(sheetReadback(hero.sheets), { sheet: { tags: ["hero", "hero-outfit"], styleNote: true } });
assert.deepEqual(sheetReadback(undefined), {});
console.log("PASS records: character.sheets and object.sheets, left out when empty, counted by the asset sweep");

/* ---- the slots a shot uses ---- */
const villain = createCharacterEntry({ id: "villain", subject: "Villain", sheets: { images: [{ assetId: img(5), tag: "villain", role: "turnaround" }] } });
const extra = createCharacterEntry({ id: "extra", subject: "Extra", hidden: true, sheets: { images: [], styleNote: "muted" } });
const sword = normalizeSceneObject({ ...cube, id: "sword", name: "Sword", attach: { characterId: "villain", bone: "rightHand" }, sheets: { images: [{ assetId: img(6), tag: "sword", role: "prop" }] } });
const lamp = normalizeSceneObject({ ...cube, id: "lamp", name: "Lamp", hidden: true, sheets: { images: [{ assetId: img(7), tag: "lamp", role: "prop" }] } });
const world = { characters: [hero, villain, extra], objects: [chair, sword, lamp, cube], nameOf: (character) => character.subject };
const ids = (slots) => slots.map((slot) => `${slot.kind}:${slot.id}`);
assert.deepEqual(ids(shotSheetSlots({ shot: {}, ...world })), ["character:hero", "character:villain", "object:chair", "object:sword", "object:cube"], "no subjects named: the shown cast and the shown props");
assert.deepEqual(ids(shotSheetSlots({ shot: { subjectIds: ["hero"] }, ...world })), ["character:hero"], "the named subject only");
assert.deepEqual(ids(shotSheetSlots({ shot: { subjectIds: ["villain", "chair"] }, ...world })), ["character:villain", "object:chair", "object:sword"], "a named prop, and the prop a named character carries");
assert.deepEqual(ids(shotSheetSlots({ shot: { subjectIds: ["extra", "lamp"] }, ...world })), ["character:extra", "object:lamp"], "a named slot is used even while hidden");
assert.deepEqual(ids(shotSheetSlots({ shot: { subjectIds: ["gone"] }, ...world })), ids(shotSheetSlots({ shot: {}, ...world })), "ids that name nothing here read as no subjects");
assert.deepEqual(ids(shotSheetSlots({ shot: {}, characters: [hero, { ...villain, hidden: true }], objects: [sword] })), ["character:hero"], "a prop carried by a hidden character is out with it");
const [heroSlot, , chairSlot, , cubeSlot] = shotSheetSlots({ shot: {}, ...world });
assert.deepEqual([heroSlot.name, heroSlot.sheet, chairSlot.name, cubeSlot.sheet], ["Hero", sheet, "Chair", null]);
console.log("PASS slots: subjectIds when the shot names any (with carried props), otherwise the shown cast and props");

/* ---- the slots a shot uses: the visibility the renderer reads, not the record's own flag (#40 review) ---- */
const group = normalizeSceneObject({ ...cube, id: "crew", name: "Crew", hidden: true });
const inGroup = normalizeSceneObject({ ...cube, id: "stool", name: "Stool", parent: "crew", sheets: { images: [{ assetId: img(9), tag: "stool", role: "prop" }] } });
const shelf = normalizeSceneObject({ ...cube, id: "shelf", name: "Shelf", parent: "crew" });
const mug = normalizeSceneObject({ ...cube, id: "mug", name: "Mug", parent: "shelf", sheets: { images: [{ assetId: img(9), tag: "mug", role: "prop" }] } });
const held = normalizeSceneObject({ ...cube, id: "torch", name: "Torch", attach: { characterId: "hero" }, parent: "crew", sheets: { images: [{ assetId: img(9), tag: "torch", role: "prop" }] } });
const shownGroup = normalizeSceneObject({ ...cube, id: "floor", name: "Floor" });
const rug = normalizeSceneObject({ ...cube, id: "rug", name: "Rug", parent: "floor", sheets: { images: [{ assetId: img(9), tag: "rug", role: "prop" }] } });
assert.deepEqual(ids(shotSheetSlots({ shot: {}, characters: [hero], objects: [group, inGroup, shelf, mug, held, shownGroup, rug] })),
	["character:hero", "object:floor", "object:rug"], "a prop under a hidden group, or under one two levels up, is out of the default slots");
assert.deepEqual(ids(shotSheetSlots({ shot: { subjectIds: ["mug", "hero"] }, characters: [hero], objects: [group, shelf, mug] })), ["character:hero", "object:mug"],
	"a slot the shot names is used whether or not it is shown");
assert.deepEqual(ids(shotSheetSlots({ shot: {}, characters: [hero], objects: [group, held] })), ["character:hero"], "a prop hidden by its parent is out even while its character is shown");
console.log("PASS slots: the pack follows effective visibility — a prop hidden by its group or carrying character is out");

/* ---- pictures imported into the sheet as it stands ---- */
const plainHeroSheet = { images: [{ assetId: img(1), tag: "hero-face", role: "outfit" }], styleNote: "flat cel" };
const imported = appendSheetImages(plainHeroSheet, [img(8), img(9)], { kind: "character", name: "Hero" });
assert.deepEqual(imported.sheet, { images: [{ assetId: img(1), tag: "hero-face", role: "outfit" }, { assetId: img(8), tag: "hero", role: "turnaround" }, { assetId: img(9), tag: "hero-2", role: "outfit" }], styleNote: "flat cel" },
	"appended after the pictures the sheet holds now, its style note kept, the first picture a turnaround and the next an outfit");
assert.deepEqual([imported.added, imported.dropped], [2, 0]);
const intoProp = appendSheetImages({ images: [{ assetId: img(1), tag: "chair", role: "prop" }] }, [img(8)], { kind: "object", name: "Chair" });
assert.deepEqual(intoProp.sheet, { images: [{ assetId: img(1), tag: "chair", role: "prop" }, { assetId: img(8), tag: "chair-2", role: "prop" }] }, "a prop's picture reads as the prop, on a tag the sheet does not hold");
assert.deepEqual(appendSheetImages(null, [img(7)], { kind: "character", name: "" }), { sheet: { images: [{ assetId: img(7), tag: "character", role: "turnaround" }] }, added: 1, dropped: 0 },
	"no sheet yet: one picture on the slot kind's tag, a note left out");
const full = { images: Array.from({ length: SHEET_IMAGES_MAX }, (_, at) => ({ assetId: img(at + 1), tag: `ref-${at + 1}`, role: "turnaround" })) };
assert.deepEqual(appendSheetImages(full, [img(8)], {}), { sheet: full, added: 0, dropped: 1 }, "a full sheet drops the picture instead of writing a 13th");
assert.deepEqual(appendSheetImages(null, ["not-a-picture", img(2), img(2)]).added, 2, "only stored picture ids are appended");
assert.equal(appendSheetImages(null, ["nope"]).dropped, 1);
console.log("PASS import merge: pictures appended to the sheet as it stands, its tags, note and room respected");

/* ---- the mapping table and its files ---- */
const png = (n) => Uint8Array.from({ length: 16 }, (_, index) => (index * n) % 251);
const files = new Map([[img(1), { data: png(3), type: "image/png" }], [img(2), { data: png(5), type: "image/webp" }], [img(4), { data: png(7), ext: "jpg" }]]);
const refs = buildSheetRefs({ slots: shotSheetSlots({ shot: { subjectIds: ["hero", "chair", "extra"] }, ...world }), files });
assert.deepEqual(refs.entries.map((entry) => entry.name), ["refs/hero.png", "refs/hero-outfit.webp", "refs/chair-oak.jpg", "refs/sheets.json", "refs/assemble.md"]);
assert.deepEqual(refs.count, { files: 3, slots: 3 });
assert.deepEqual(refs.warnings, []);
assert.equal(refs.entries[0].data, files.get(img(1)).data, "the picture bytes are the bytes handed in");
const table = JSON.parse(refs.entries[3].data);
assert.deepEqual(table, refs.table);
assert.equal(table.schema, "cozyclay.sheets.v1");
assert.deepEqual(table.sheets, [
	{ slot: { id: "hero", kind: "character", name: "Hero" }, tag: "hero", promptTag: "@hero", role: "turnaround", file: "refs/hero.png", note: null },
	{ slot: { id: "hero", kind: "character", name: "Hero" }, tag: "hero-outfit", promptTag: "@hero-outfit", role: "outfit", file: "refs/hero-outfit.webp", note: "back view only, hair tied" },
	{ slot: { id: "chair", kind: "object", name: "Chair" }, tag: "chair-oak", promptTag: "@chair-oak", role: "prop", file: "refs/chair-oak.jpg", note: null },
]);
assert.deepEqual(table.styleNotes, [
	{ slot: { id: "hero", kind: "character", name: "Hero" }, styleNote: "flat cel shading, warm key, no rim light" },
	{ slot: { id: "extra", kind: "character", name: "Extra" }, styleNote: "muted" },
]);
const assemble = refs.entries[4].data;
assert.match(assemble, /^# Reference sheets\n/);
assert.match(assemble, /## Hero \(character\)\n\n- attach `refs\/hero\.png` and say `@hero` for the turnaround\n- attach `refs\/hero-outfit\.webp` and say `@hero-outfit` for the outfit \(back view only, hair tied\)\n- style text to paste: flat cel shading, warm key, no rim light\n/);
assert.match(assemble, /## Chair \(object\)\n\n- attach `refs\/chair-oak\.jpg` and say `@chair-oak` for the prop\n/);
assert.match(assemble, /## Extra \(character\)\n\n- style text to paste: muted\n/);

// a picture the store does not hold: left out, warned about, and the rest still packed
const partial = buildSheetRefs({ slots: shotSheetSlots({ shot: { subjectIds: ["hero"] }, ...world }), files: new Map([[img(2), files.get(img(2))]]) });
assert.deepEqual(partial.entries.map((entry) => entry.name), ["refs/hero-outfit.webp", "refs/sheets.json", "refs/assemble.md"]);
assert.deepEqual(partial.count, { files: 1, slots: 1 });
assert.deepEqual(partial.warnings.map(({ message, ...rest }) => rest), [{ code: "missing-reference", slot: "hero", tag: "hero", assetId: img(1) }]);
assert.match(partial.warnings[0].message, /"hero" of Hero \(character hero\) is not in this browser's storage/);
assert.deepEqual(partial.table.sheets.map((row) => row.tag), ["hero-outfit"], "the table lists what is in the pack");
// two slots, one tag: the later file is numbered and its prompt tag follows the file
const twin = { id: "twin", kind: "character", name: "Twin", sheet: { images: [{ assetId: img(2), tag: "hero", role: "turnaround" }] } };
const clash = buildSheetRefs({ slots: [...shotSheetSlots({ shot: { subjectIds: ["hero"] }, ...world }), twin], files });
assert.deepEqual(clash.table.sheets.map((row) => [row.slot.id, row.tag, row.promptTag, row.file]), [["hero", "hero", "@hero", "refs/hero.png"], ["hero", "hero-outfit", "@hero-outfit", "refs/hero-outfit.webp"], ["twin", "hero", "@hero-2", "refs/hero-2.webp"]]);
assert.deepEqual(clash.warnings.map((warning) => warning.code), ["duplicate-tag"]);
// no slot of the shot carries a sheet: no refs at all
assert.deepEqual(buildSheetRefs({ slots: shotSheetSlots({ shot: { subjectIds: ["cube"] }, ...world }), files }), { entries: [], table: null, warnings: [], count: { files: 0, slots: 0 } });
assert.deepEqual(buildSheetRefs({}), { entries: [], table: null, warnings: [], count: { files: 0, slots: 0 } });
assert.deepEqual(["image/png", "image/webp", "image/jpeg", "image/gif", "IMAGE/WEBP", "text/plain", undefined].map(sheetFileExtension), ["png", "webp", "jpg", "gif", "webp", "png", "png"]);
console.log("PASS mapping table: refs/<tag>.<ext>, sheets.json (cozyclay.sheets.v1), assemble.md, a missing picture, a tag two slots share");

/* ---- the header reader ---- */
const bytes = (...parts) => Uint8Array.from(parts.flat());
const be32 = (n) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255], le16 = (n) => [n & 255, n >> 8], pad = (n) => Array(n).fill(0);
const ascii = (text) => [...text].map((char) => char.charCodeAt(0));
assert.deepEqual(imageHeader(bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], be32(13), ascii("IHDR"), be32(640), be32(360), pad(8))), { type: "image/png", width: 640, height: 360 });
assert.deepEqual(imageHeader(bytes(ascii("GIF89a"), le16(320), le16(200), pad(20))), { type: "image/gif", width: 320, height: 200 });
assert.deepEqual(imageHeader(bytes(ascii("RIFF"), pad(4), ascii("WEBPVP8X"), pad(8), [0xff, 0x03, 0x00], [0xff, 0x01, 0x00], pad(4))), { type: "image/webp", width: 1024, height: 512 });
assert.deepEqual(imageHeader(bytes(ascii("RIFF"), pad(4), ascii("WEBPVP8 "), pad(10), le16(800), le16(600), pad(4))), { type: "image/webp", width: 800, height: 600 });
assert.deepEqual(imageHeader(bytes([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10], pad(14), [0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0x68, 0x02, 0x80], pad(12))), { type: "image/jpeg", width: 640, height: 360 });
for (const not of [new Uint8Array(40), bytes(ascii("<svg xmlns='http://www.w3.org/2000/svg'/>")), new Uint8Array(4), "text", null]) assert.equal(imageHeader(not), null);
console.log("PASS header reader: PNG, GIF, WebP and JPEG sizes with no decoder; anything else is null");
console.log("\nPASS reference sheets");
