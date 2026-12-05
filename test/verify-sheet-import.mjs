#!/usr/bin/env node
// Pictures picked on the Reference sheet card (src/shell/sheet-import.js; #40 review): a picture decodes for a while, and
// the user keeps editing in that time. Pinned here:
// - the import commits onto the sheet as it stands when the pictures arrive, not the one it started from: a tag or style
//   note edited meanwhile, a picture removed and the pictures of another import are kept, and its own follow them;
// - the role rule (the first picture of a character a turnaround, the next an outfit; a prop's the prop) reads the sheet
//   as it stands too, and no tag is used twice;
// - a picture that cannot be read is named, and the others still land; a sheet with no room for the picked pictures
//   imports only what fits and drops the rest.
import assert from "node:assert/strict";
import { importSheetPictures } from "../src/shell/sheet-import.js";

const img = (n) => `img-${String(n).repeat(32).slice(0, 32)}`;
const picture = (id) => ({ id, type: "image/png", width: 8, height: 8 });
const gate = () => { let open; const promise = new Promise((resolve) => { open = resolve; }); return { promise, open }; };

/* ---- an edit made while the picture decodes survives the import ---- */
let sheet = { images: [{ assetId: img(1), tag: "hero", role: "turnaround" }], styleNote: "warm key" };
const wait = gate();
let importedFiles = 0;
const pending = importSheetPictures([{ name: "a.png" }, { name: "b.png" }], {
	sheet: () => sheet,
	slot: { kind: "character", name: "Hero" },
	importImage: async (file) => { importedFiles += 1; await wait.promise; return file; },
	remember: async (file) => picture(file.name === "a.png" ? img(7) : img(8)),
});
// the user, while the pictures decode: retags the picture, writes another style note, then the pictures arrive
sheet = { images: [{ assetId: img(1), tag: "hero-turn", role: "turnaround" }], styleNote: "flat cel" };
wait.open();
const first = await pending;
assert.equal(importedFiles, 2);
assert.deepEqual(first.sheet, {
	images: [
		{ assetId: img(1), tag: "hero-turn", role: "turnaround" },
		{ assetId: img(7), tag: "hero", role: "outfit" },
		{ assetId: img(8), tag: "hero-2", role: "outfit" },
	], styleNote: "flat cel",
}, "the retag and the new style note are kept, and the imported pictures follow them");
assert.deepEqual([first.added, first.dropped, first.failures.length], [2, 0, 0]);
console.log("PASS import: the sheet as it stands when the pictures arrive, not the one the import started from");

/* ---- a picture removed meanwhile stays out, and one import's pictures survive the next ---- */
sheet = { images: [{ assetId: img(1), tag: "a", role: "turnaround" }, { assetId: img(2), tag: "b", role: "outfit" }] };
const second = gate();
const again = importSheetPictures([{ name: "c.png" }], {
	sheet: () => sheet, slot: { kind: "character", name: "Hero" },
	importImage: async (file) => { await second.promise; return file; },
	remember: async () => picture(img(9)),
});
sheet = { images: [{ assetId: img(2), tag: "b", role: "outfit" }] }; // the first picture was removed
second.open();
const removed = await again;
assert.deepEqual(removed.sheet.images, [{ assetId: img(2), tag: "b", role: "outfit" }, { assetId: img(9), tag: "hero", role: "turnaround" }],
	"the removed picture is not written back, and the picture that arrives while no turnaround is left reads as one");
const other = importSheetPictures([{ name: "d.png" }], {
	sheet: () => removed.sheet, slot: { kind: "character", name: "Hero" },
	importImage: async (file) => file, remember: async () => picture(img(10)),
});
const both = (await other).sheet;
assert.deepEqual(both.images.map((image) => image.tag), ["b", "hero", "hero-2"], "a later import appends to the sheet the earlier one committed");
console.log("PASS import: a removal is not undone and a second import appends to the first");

/* ---- a prop, a failed picture, and a sheet with room for only some of them ---- */
const prop = await importSheetPictures([{ name: "chair.png" }], {
	sheet: () => ({ images: [{ assetId: img(1), tag: "chair", role: "prop" }] }), slot: { kind: "object", name: "Chair" },
	importImage: async (file) => file, remember: async () => picture(img(4)),
});
assert.deepEqual(prop.sheet.images.map((image) => [image.tag, image.role]), [["chair", "prop"], ["chair-2", "prop"]]);
const mixed = await importSheetPictures([{ name: "bad.png" }, { name: "good.png" }], {
	sheet: () => null, slot: { kind: "character", name: "Hero" },
	importImage: async (file) => { if (file.name === "bad.png") throw new Error("undecodable"); return file; },
	remember: async () => picture(img(5)),
});
assert.deepEqual([mixed.sheet.images.length, mixed.failures], [1, [{ message: "undecodable" }]], "one picture that cannot be read is named, the other lands");
let tried = 0;
const nearlyFull = { images: Array.from({ length: 11 }, (_, at) => ({ assetId: img(at + 1), tag: `ref-${at + 1}`, role: "turnaround" })) };
const full = await importSheetPictures([{ name: "1" }, { name: "2" }, { name: "3" }], {
	sheet: () => nearlyFull, slot: { kind: "character", name: "Hero" },
	importImage: async (file) => { tried += 1; return file; }, remember: async () => picture(img(6)),
});
assert.equal(tried, 1, "only the picture the sheet had room for is imported");
assert.deepEqual([full.room, full.added, full.dropped, full.sheet.images.length], [1, 1, 0, 12]);
let crowded = { images: Array.from({ length: 10 }, (_, at) => ({ assetId: img(at + 1), tag: `ref-${at + 1}`, role: "turnaround" })) };
const grew = gate();
const late = importSheetPictures([{ name: "x" }, { name: "y" }], {
	sheet: () => crowded, slot: { kind: "character", name: "Hero" },
	importImage: async (file) => { await grew.promise; return file; }, remember: async () => picture(img(6)),
});
crowded = { images: [...crowded.images, { assetId: img(99), tag: "late", role: "outfit" }] }; // a slower import landed first
grew.open();
const overrun = await late;
assert.deepEqual([overrun.added, overrun.dropped, overrun.sheet.images.length], [1, 1, 12], "a sheet that filled up meanwhile keeps the pictures it took and drops the rest");
let filled = { images: Array.from({ length: 10 }, (_, at) => ({ assetId: img(at + 1), tag: `ref-${at + 1}`, role: "turnaround" })) };
const squeezed = gate();
const none = importSheetPictures([{ name: "p" }, { name: "q" }], {
	sheet: () => filled, slot: { kind: "character", name: "Hero" },
	importImage: async (file) => { await squeezed.promise; return file; }, remember: async () => picture(img(6)),
});
filled = { images: [...filled.images, { assetId: img(98), tag: "x", role: "outfit" }, { assetId: img(99), tag: "y", role: "outfit" }] };
squeezed.open();
const lost = await none;
assert.deepEqual([lost.sheet, lost.added, lost.dropped], [null, 0, 2], "when none of them fit the answer says how many were dropped, with no sheet to write");
console.log("PASS import: a prop's role, a picture that cannot be read, and no room for the rest");
console.log("\nPASS sheet import");
