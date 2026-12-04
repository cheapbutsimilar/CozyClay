#!/usr/bin/env node
// Browser QA for reference sheets (#39), over CDP through the QA browser wrapper:
//
//   QA_URL=http://127.0.0.1:5180/app/ node tools/qa-browser.mjs -- \
//     node test/qa-reference-sheet-browser.mjs
//
// It drives the REAL studio: one character and two props, pictures picked through the Reference sheet card's own file
// input. Two pictures are bound to the character and one to a prop; the test reads the card (thumbnails, tags, roles,
// the style note), the badges on the cast and prop rows, the toast for a duplicate tag, the record the scene holds
// (ids, never bytes), one undo and redo, the card of a picture the store does not hold, and the sheets after a reload.
// Then Export > Seedance shot pack is used for a shot that names the character and one prop, and the ZIP the Studio
// saves is read: its refs/ pictures (longest edge 1024), refs/sheets.json and the manifest.
// OUT=<path prefix> also saves a screenshot of the card.
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { encodePng } from "../mcp/image-file.mjs";
import { unzipStored } from "../mcp/qa-zip.mjs";
import { imageHeader } from "../src/reference-sheet.js";

const port = Number(process.env.CDP_PORT || 9222);
const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = targets.find((target) => target.type === "page" && target.webSocketDebuggerUrl);
if (!page) throw new Error("no page target on the QA browser");
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
let nextId = 1;
const pending = new Map();
ws.onmessage = (event) => {
	const message = JSON.parse(event.data);
	if (!message.id || !pending.has(message.id)) return;
	const { resolve, reject } = pending.get(message.id);
	pending.delete(message.id);
	if (message.error) reject(new Error(JSON.stringify(message.error)));
	else resolve(message.result);
};
const send = (method, params = {}) => new Promise((resolve, reject) => {
	const id = nextId++;
	pending.set(id, { resolve, reject });
	ws.send(JSON.stringify({ id, method, params }));
});
const evaluate = async (expression) => {
	const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
	if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || "evaluate failed");
	return result.result.value;
};
/** poll a page condition: every wait in this file is a state condition, never a delay */
const waitFor = async (expression, timeoutMs = 15000) => {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		if (await evaluate(expression).catch(() => false)) return true;
		await new Promise((resolve) => setTimeout(resolve, 60));
	}
	return false;
};
let failures = 0;
const expect = (name, condition, detail = "") => {
	console.log(`${condition ? "PASS" : "FAIL"} ${name}${condition ? "" : ` — ${detail}`}`);
	if (!condition) failures += 1;
};
const mouse = (type, x, y) => send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
/** a real pointer click on the element's centre: it fails when anything covers it */
const click = async (selector) => {
	const at = await evaluate(`(() => { const node = document.querySelector(${JSON.stringify(selector)}); if (!node) return null; node.scrollIntoView({ block: "nearest", inline: "nearest" }); const box = node.getBoundingClientRect(); const x = box.left + box.width / 2, y = box.top + box.height / 2; const top = document.elementFromPoint(x, y); return { x, y, hit: top === node || node.contains(top) }; })()`);
	if (!at) throw new Error(`${selector} is not on the page`);
	if (!at.hit) throw new Error(`${selector} is covered at its centre`);
	await mouse("mousePressed", at.x, at.y);
	await mouse("mouseReleased", at.x, at.y);
};
const key = async (code, keyName, virtualKey, modifiers = 0) => {
	for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, code, key: keyName, windowsVirtualKeyCode: virtualKey, modifiers });
};
const tid = (id) => `[data-testid="${id}"]`;
/** type into a field the way a user does: click it, select what it holds, type, and leave it with Enter or Tab */
const typeInto = async (selector, text, leave = ["Enter", "Enter", 13]) => {
	await click(selector);
	await key("KeyA", "a", 65, 2);
	await send("Input.insertText", { text });
	await key(...leave);
};
const pick = async (files) => {
	const input = await send("Runtime.evaluate", { expression: `document.querySelector('${tid("sheet-file-input")}')` });
	await send("DOM.setFileInputFiles", { files, objectId: input.result.objectId });
};
const card = () => evaluate(`(() => {
	const node = document.querySelector('${tid("sheet-card")}');
	if (!node) return null;
	const rows = [...node.querySelectorAll('.sheet-row')].map((row, index) => {
		const thumb = row.querySelector('[data-testid="sheet-thumb-' + index + '"]'), image = thumb.querySelector("img");
		return { tag: row.querySelector('[data-testid="sheet-tag-' + index + '"]').value, role: row.querySelector('[data-testid="sheet-role-' + index + '"]').value,
			note: row.querySelector('[data-testid="sheet-note-' + index + '"]').value, missing: thumb.dataset.missing === "true", drawn: Boolean(image?.complete && image.naturalWidth > 0), width: image?.naturalWidth ?? 0 };
	});
	return { slot: node.dataset.slot, rows, styleNote: node.querySelector('${tid("sheet-style-note")}').value, add: node.querySelector('${tid("sheet-add")}').textContent.trim(),
		roles: [...node.querySelectorAll('${tid("sheet-role-0")} option')].map((option) => option.textContent) };
})()`);
const cardIs = (slot, rows) => waitFor(`(() => { const node = document.querySelector('${tid("sheet-card")}'); return node?.dataset.slot === ${JSON.stringify(slot)} && node.querySelectorAll(".sheet-row").length === ${rows} && [...node.querySelectorAll(".sheet-thumb")].every((thumb) => thumb.dataset.missing === "true" || thumb.querySelector("img")?.naturalWidth > 0); })()`, 30000);
const badge = (id) => evaluate(`(() => { const node = document.querySelector('${tid(`sheet-badge-${id}`)}'); return node ? { text: node.textContent, title: node.title, row: node.closest(".hierarchy-row")?.dataset.kind ?? null } : null; })()`);
const sheetOf = (kind, id) => evaluate(`(window.__cozyclay.${kind === "character" ? "characters" : "objects"}.find((row) => row.id === ${JSON.stringify(id)}) ?? {}).sheets ?? null`);
const toast = () => evaluate(`document.querySelector(".toast")?.textContent ?? ""`);
const project = async () => { let doc = await evaluate("window.__cozyclayProject.export('reference-sheet')"); while (typeof doc === "string") doc = JSON.parse(doc); return doc; };
const up = `!!window.__cozyclay?.shotCam && !!window.__cozyclay.runStudioAction && !!window.__cozyclayProject?.export && !!document.querySelector('${tid("menu-file")}')`;
const ready = `!window.__qaLeaving && ${up}`;
const reload = async (timeoutMs = 180000) => { await evaluate("window.__qaLeaving = true"); await send("Page.reload", { ignoreCache: false }); return waitFor(ready, timeoutMs); };
const run = (action, args) => evaluate(`window.__cozyclay.runStudioAction(${JSON.stringify(action)}, ${JSON.stringify(args)})`);

// the user's pictures: PNGs of one colour each; the turnaround is wider than the pack's limit
const folder = join(tmpdir(), `cozyclay-reference-sheet-${process.pid}`);
await mkdir(folder, { recursive: true });
const file = async (name, width, height, [r, g, b]) => {
	const pixels = new Uint8Array(width * height * 4);
	for (let offset = 0; offset < pixels.length; offset += 4) pixels.set([r, g, b, 255], offset);
	await writeFile(join(folder, name), encodePng(width, height, pixels));
	return join(folder, name);
};
const turnaround = await file("hero-turnaround.png", 1600, 800, [196, 92, 60]), outfit = await file("hero-outfit.png", 300, 480, [60, 110, 190]), oak = await file("chair-oak.png", 256, 256, [150, 110, 70]);

/* ---------------------------------------------------------- page setup --- */

await waitFor("location.href.startsWith('http')", 30000);
await evaluate("localStorage.setItem('cozyclay.locale', 'en')");
await send("Page.enable");
await send("DOM.enable");
expect("the studio comes up", await reload());
await evaluate(`(async () => { if (!window.__cozyclay.characters?.length) await window.__cozyclay.runStudioAction("character.add", { character: { id: "char-a", model: "x-bot-tpose", subject: "Hero" } }); })()`);
expect("a character stands on the stage", await waitFor("window.__cozyclay.characters?.length > 0 && !!window.__cozyclay.rigA?.parent", 60000));
const hero = await evaluate("window.__cozyclay.characters[0].id");
await run("character.update", { characterId: hero, patch: { subject: "Hero" } });
await run("object.add", { kind: "cube", name: "Chair", placement: { x: 1.2, z: 0.4 } });
await run("object.add", { kind: "sphere", name: "Ball", placement: { x: -1.2, z: 0.6 } });
expect("two props stand in the set", await waitFor("window.__cozyclay.objects?.length === 2"));
const [chair, ball] = await evaluate("window.__cozyclay.objects.map((row) => row.id)");
const charRow = `.hierarchy-row[data-kind="character"]`, propRow = (id) => `[data-node-id="object:${id}"] > .hierarchy-row`;
/** click a prop's row in the Outliner, opening the Props group first when it is folded */
const selectProp = async (id) => {
	if (!(await evaluate(`!!document.querySelector('${propRow(id)}')`))) await click(`[data-node-id="props"] > .hierarchy-toggle`);
	if (!(await waitFor(`!!document.querySelector('${propRow(id)}')`))) throw new Error(`no Outliner row for prop ${id}`);
	await click(propRow(id));
};
expect("no row wears a sheet badge yet", await evaluate(`document.querySelectorAll('[data-testid^="sheet-badge-"]').length === 0`));

/* ------------------------------------------- a character: two pictures --- */

await click(charRow);
expect("selecting the character shows its Reference sheet card, empty", await cardIs(`character:${hero}`, 0), JSON.stringify(await card()));
const empty = await card();
expect("the card offers to add pictures and a style note", empty.add === "Add reference images" && empty.styleNote === "", JSON.stringify(empty));
await pick([turnaround, outfit]);
expect("two picked pictures become two rows with their thumbnails", await cardIs(`character:${hero}`, 2), JSON.stringify(await card()));
const picked = await card();
expect("the first picture reads as the turnaround and the second as an outfit, tagged from the character's name", picked.rows.map((row) => `${row.tag}:${row.role}`).join() === "hero:turnaround,hero-2:outfit" && picked.rows.every((row) => row.drawn && !row.missing), JSON.stringify(picked.rows));
expect("the role select lists the five roles", picked.roles.join() === "Turnaround,Outfit,Prop,Expression,Style", picked.roles.join());
const stored = await sheetOf("character", hero);
expect("the scene holds picture ids, not bytes", stored.images.length === 2 && stored.images.every((image) => /^img-[0-9a-f]{32}$/.test(image.assetId)) && !JSON.stringify(stored).includes("data:"), JSON.stringify(stored));
expect("the stored turnaround was kept within the store's limit, wider than the pack's", picked.rows[0].width === 1600, String(picked.rows[0].width));

await typeInto(tid("sheet-tag-1"), "hero-outfit");
expect("a typed tag is stored", await waitFor(`window.__cozyclay.characters[0].sheets?.images[1]?.tag === "hero-outfit"`), JSON.stringify(await sheetOf("character", hero)));
await typeInto(tid("sheet-tag-1"), "hero");
expect("a duplicate tag is refused with a toast and the field goes back", /already used on this sheet/.test(await toast()) && (await card()).rows[1].tag === "hero-outfit" && (await sheetOf("character", hero)).images[1].tag === "hero-outfit", `${await toast()} / ${JSON.stringify((await card()).rows)}`);
await typeInto(tid("sheet-tag-1"), "Hero Outfit!");
expect("a tag outside a-z, 0-9 and - is refused with a toast", /a-z, 0-9 and "-"/.test(await toast()) && (await sheetOf("character", hero)).images[1].tag === "hero-outfit", await toast());
await typeInto(tid("sheet-note-1"), "back view only, hair tied");
expect("a note is stored with its picture", await waitFor(`window.__cozyclay.characters[0].sheets?.images[1]?.note === "back view only, hair tied"`));
await evaluate(`(() => { const select = document.querySelector('${tid("sheet-role-0")}'); select.value = "expression"; select.dispatchEvent(new Event("change", { bubbles: true })); })()`);
expect("a role picked in the select is stored", await waitFor(`window.__cozyclay.characters[0].sheets?.images[0]?.role === "expression"`));
await evaluate(`(() => { const select = document.querySelector('${tid("sheet-role-0")}'); select.value = "turnaround"; select.dispatchEvent(new Event("change", { bubbles: true })); })()`);
await waitFor(`window.__cozyclay.characters[0].sheets?.images[0]?.role === "turnaround"`);
await typeInto(tid("sheet-style-note"), "flat cel shading, warm key, no rim light", ["Tab", "Tab", 9]);
expect("the style note is stored as written", await waitFor(`window.__cozyclay.characters[0].sheets?.styleNote === "flat cel shading, warm key, no rim light"`), JSON.stringify(await sheetOf("character", hero)));
const heroBadge = await badge(hero);
expect("the character's row wears a badge that counts its pictures", heroBadge?.text === "2" && heroBadge.row === "character" && /2 images \(hero, hero-outfit\), style note/.test(heroBadge.title), JSON.stringify(heroBadge));
expect("the character's portrait field is untouched", await evaluate("window.__cozyclay.characters[0].identityImage === null"));
await cardIs(`character:${hero}`, 2);
if (process.env.OUT) {
	const box = await evaluate(`(() => { const node = document.querySelector('${tid("sheet-card")}'), section = node.closest("section"); section.scrollIntoView({ block: "nearest" }); const rect = section.getBoundingClientRect(), inner = node.getBoundingClientRect(); return { x: rect.left, y: rect.top, width: rect.width, height: inner.bottom - rect.top + 12 }; })()`);
	await evaluate("new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
	await writeFile(`${process.env.OUT}-card.png`, Buffer.from((await send("Page.captureScreenshot", { format: "png", clip: { ...box, scale: 2 } })).data, "base64"));
	await writeFile(`${process.env.OUT}-studio.png`, Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64"));
}

/* ------------------------------------------------------ a prop: one --- */

await selectProp(chair);
expect("selecting the prop shows the same card for it, empty", await cardIs(`object:${chair}`, 0), JSON.stringify(await card()));
await pick([oak]);
expect("the prop's picture becomes a row", await cardIs(`object:${chair}`, 1), JSON.stringify(await card()));
const propCard = await card();
expect("a prop's picture reads as a prop, tagged from its name", propCard.rows.map((row) => `${row.tag}:${row.role}`).join() === "chair:prop" && propCard.rows[0].drawn, JSON.stringify(propCard.rows));
await typeInto(tid("sheet-tag-0"), "chair-oak");
expect("the prop's tag is stored", await waitFor(`window.__cozyclay.objects.find((row) => row.id === ${JSON.stringify(chair)}).sheets?.images[0]?.tag === "chair-oak"`));
const chairBadge = await badge(chair);
expect("the prop's row wears a badge; the other prop's does not", chairBadge?.text === "1" && chairBadge.row === "object" && (await badge(ball)) === null && (await badge(hero))?.text === "2", JSON.stringify([chairBadge, await badge(ball)]));

/* ------------------------------------------------- one undo per edit --- */

await evaluate("document.activeElement?.blur()");
await key("KeyZ", "z", 90, 2);
expect("one undo takes back the last edit: the prop's tag", await waitFor(`window.__cozyclay.objects.find((row) => row.id === ${JSON.stringify(chair)}).sheets?.images[0]?.tag === "chair"`), JSON.stringify(await sheetOf("object", chair)));
await key("KeyZ", "z", 90, 2);
expect("a second undo takes the prop's sheet off: no field, no badge", await waitFor(`!("sheets" in window.__cozyclay.objects.find((row) => row.id === ${JSON.stringify(chair)})) && !document.querySelector('${tid(`sheet-badge-${chair}`)}')`), JSON.stringify(await sheetOf("object", chair)));
expect("undo left the character's sheet alone", (await sheetOf("character", hero)).images.length === 2 && (await badge(hero))?.text === "2");
await key("KeyZ", "z", 90, 10);
await key("KeyZ", "z", 90, 10);
expect("redo puts the prop's sheet and badge back", await waitFor(`window.__cozyclay.objects.find((row) => row.id === ${JSON.stringify(chair)}).sheets?.images[0]?.tag === "chair-oak" && document.querySelector('${tid(`sheet-badge-${chair}`)}')?.textContent === "1"`), JSON.stringify(await sheetOf("object", chair)));

/* ------------------------------- a picture the store does not hold --- */

const lost = `img-${"f".repeat(32)}`, oakId = (await sheetOf("object", chair)).images[0].assetId;
const bound = await run("object.setReferenceSheet", { objectId: chair, sheet: { images: [{ assetId: oakId, tag: "chair-oak", role: "prop" }, { assetId: lost, tag: "chair-detail", role: "prop" }] } });
expect("an id the store does not hold is accepted", bound?.ok === true, JSON.stringify(bound));
expect("the card shows that picture as missing and the other one drawn", await cardIs(`object:${chair}`, 2) && (await card()).rows.map((row) => row.missing).join() === "false,true", JSON.stringify((await card())?.rows));
expect("the prop's badge counts both", (await badge(chair))?.text === "2");

/* ------------------------------------------- saved, and after a reload --- */

const doc = await project(), scene = doc.scenes.scenes[0], heroSheet = await sheetOf("character", hero);
expect("the saved project carries the sheets on the cast member and the prop", JSON.stringify(scene.stage.characters[0].sheets) === JSON.stringify(heroSheet) && scene.objects.find((row) => row.id === chair).sheets.images.length === 2 && !("sheets" in scene.objects.find((row) => row.id === ball)), JSON.stringify(scene.stage.characters[0].sheets));
expect("the scene document holds no picture bytes", !JSON.stringify(doc.scenes).includes("base64") && !JSON.stringify(doc.scenes).includes("data:image"));
const embedded = (doc.resources?.assets ?? []).map((asset) => asset.id).sort(), bindable = [...heroSheet.images.map((image) => image.assetId), oakId].sort();
expect("the three stored pictures travel with the project as assets; the missing one is not invented", JSON.stringify(embedded) === JSON.stringify(bindable), JSON.stringify(embedded));
expect("the scene is saved to this browser", await waitFor(`(localStorage.getItem("cozyclay.scenes.v5") ?? "").includes("chair-detail") && (localStorage.getItem("cozyclay.scenes.v5") ?? "").includes("hero-outfit")`, 20000));
expect("the studio comes back after a reload", await reload());
expect("the cast and the props come back", await waitFor("window.__cozyclay.characters?.length === 1 && window.__cozyclay.objects?.length === 2", 60000));
expect("the sheets come back as they were", JSON.stringify(await sheetOf("character", hero)) === JSON.stringify(heroSheet) && (await sheetOf("object", chair)).images.map((image) => image.tag).join() === "chair-oak,chair-detail", JSON.stringify(await sheetOf("character", hero)));
await selectProp(chair);
expect("the badges come back with them", await waitFor(`document.querySelector('${tid(`sheet-badge-${hero}`)}')?.textContent === "2" && document.querySelector('${tid(`sheet-badge-${chair}`)}')?.textContent === "2"`) && (await badge(ball)) === null, JSON.stringify([await badge(hero), await badge(chair), await badge(ball)]));
expect("the prop's card comes back with its missing picture marked", await cardIs(`object:${chair}`, 2) && (await card()).rows.map((row) => `${row.tag}:${row.missing}`).join() === "chair-oak:false,chair-detail:true", JSON.stringify((await card())?.rows));
await click(charRow);
expect("the card comes back with its thumbnails read from the store", await cardIs(`character:${hero}`, 2) && (await card()).rows.every((row) => row.drawn && !row.missing) && (await card()).styleNote === "flat cel shading, warm key, no rim light", JSON.stringify(await card()));

/* ------------------------------------- the shot pack carries the sheets --- */

expect("the character's rig is back on stage", await waitFor("!!window.__cozyclay.rigA?.parent", 60000));
const added = await run("shot.add", { name: "Hero and chair", frames: 6, preset: "lowAngle" });
expect("a shot is on the timeline", added?.ok === true, JSON.stringify(added));
const shotId = added.affectedIds?.[0];
const named = await run("shot.set", { id: shotId, set: { subjectIds: [hero, chair] } });
expect("the shot names the character and the chair as its subjects", named?.ok === true, JSON.stringify(named));
// keep the ZIP the Studio saves: every save path hands a Blob to URL.createObjectURL or to a writable
await evaluate(`(() => { window.__qaZips = []; const make = URL.createObjectURL.bind(URL); URL.createObjectURL = (source) => { if (source instanceof Blob && source.type === "application/zip") window.__qaZips.push(source); return make(source); }; })()`);
await click(tid("menu-file"));
expect("the File menu opens", await waitFor(`!!document.querySelector("#export-menu-trigger")`));
await evaluate(`document.querySelector("#export-menu-trigger").click()`);
expect("the Export menu offers the Seedance shot pack", await waitFor(`!!document.querySelector('${tid("export-seedance-pack")}') && !document.querySelector('${tid("export-seedance-pack")}').disabled`), "no enabled item");
await evaluate(`document.querySelector('${tid("export-seedance-pack")}').click()`);
const exported = await waitFor("window.__qaZips.length > 0", 600000);
expect("the pack is exported", exported, await toast());
if (exported) {
	const base64 = await evaluate(`(async () => { const bytes = new Uint8Array(await window.__qaZips[0].arrayBuffer()); let binary = ""; for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode.apply(null, bytes.subarray(offset, offset + 0x8000)); return btoa(binary); })()`);
	const entries = unzipStored(new Uint8Array(Buffer.from(base64, "base64"))), root = entries[0][0].split("/")[0], byName = new Map(entries.map(([name, data]) => [name.slice(root.length + 1), data]));
	const names = [...byName.keys()], text = (name) => new TextDecoder().decode(byName.get(name));
	const firstRef = names.findIndex((name) => name.startsWith("refs/"));
	expect("the existing entries keep their names and order, then refs/", names.slice(0, firstRef).join() === "rgb/clip.mp4,rgb/first.png,rgb/last.png,depth/depth.mp4,normal/normal.mp4,camera_prompt.txt,camera_prompt.json,shot.recipe.json,camera.json,manifest.json,README.md".replace("clip.mp4", names[0].slice(4)).replace("depth.mp4", names[3].slice(6)).replace("normal.mp4", names[4].slice(7)) && names.slice(firstRef).every((name) => name.startsWith("refs/")), names.join());
	const refNames = names.slice(firstRef);
	expect("refs/ carries the character's two pictures, the chair's stored one, the table and the note", refNames.join() === "refs/hero.png,refs/hero-outfit.png,refs/chair-oak.png,refs/sheets.json,refs/assemble.md", refNames.join());
	const sizes = Object.fromEntries(["refs/hero.png", "refs/hero-outfit.png", "refs/chair-oak.png"].filter((name) => byName.has(name)).map((name) => [name, imageHeader(byName.get(name))]));
	expect("the wide turnaround is re-encoded to longest edge 1024; the others are kept", JSON.stringify(sizes) === JSON.stringify({ "refs/hero.png": { type: "image/png", width: 1024, height: 512 }, "refs/hero-outfit.png": { type: "image/png", width: 300, height: 480 }, "refs/chair-oak.png": { type: "image/png", width: 256, height: 256 } }), JSON.stringify(sizes));
	const table = byName.has("refs/sheets.json") ? JSON.parse(text("refs/sheets.json")) : {};
	expect("refs/sheets.json is the mapping table: slot, tag, prompt tag, role, file, note", table.schema === "cozyclay.sheets.v1" && JSON.stringify(table.sheets?.map((row) => [row.slot.id, row.slot.kind, row.slot.name, row.tag, row.promptTag, row.role, row.file, row.note])) === JSON.stringify([
		[hero, "character", "Hero", "hero", "@hero", "turnaround", "refs/hero.png", null],
		[hero, "character", "Hero", "hero-outfit", "@hero-outfit", "outfit", "refs/hero-outfit.png", "back view only, hair tied"],
		[chair, "object", "Chair", "chair-oak", "@chair-oak", "prop", "refs/chair-oak.png", null],
	]), JSON.stringify(table));
	expect("the table carries the character's style note", JSON.stringify(table.styleNotes) === JSON.stringify([{ slot: { id: hero, kind: "character", name: "Hero" }, styleNote: "flat cel shading, warm key, no rim light" }]), JSON.stringify(table.styleNotes));
	const manifest = JSON.parse(text("manifest.json"));
	expect("the manifest counts the refs and lists their files", JSON.stringify(manifest.refs) === JSON.stringify({ files: 3, slots: 2 }) && refNames.every((name) => manifest.files.includes(name)), JSON.stringify([manifest.refs, manifest.files]));
	expect("the picture the store does not hold is a warning, not a refused export", manifest.warnings.filter((warning) => warning.code === "missing-reference").map((warning) => `${warning.slot}:${warning.tag}:${warning.assetId}`).join() === `${chair}:chair-detail:${lost}`, JSON.stringify(manifest.warnings));
	expect("the README and assemble.md say how to use them", /## Reference sheets/.test(text("README.md")) && /attach `refs\/hero-outfit\.png` and say `@hero-outfit` for the outfit \(back view only, hair tied\)/.test(text("refs/assemble.md")) && /style text to paste: flat cel shading, warm key, no rim light/.test(text("refs/assemble.md")), text("refs/assemble.md"));
}

/* ------------------------------------------------------------- locale --- */

for (const [locale, title, add] of [["ko", "레퍼런스 시트", "레퍼런스 이미지 추가"], ["zh", "参考设定", "添加参考图"]]) {
	await evaluate(`localStorage.setItem('cozyclay.locale', ${JSON.stringify(locale)})`);
	await reload();
	await waitFor(`!!document.querySelector('${charRow}')`, 60000);
	await click(charRow);
	await cardIs(`character:${hero}`, 2);
	const shown = await evaluate(`(() => { const node = document.querySelector('${tid("sheet-card")}'); return { title: node.closest("section").querySelector(".foldout-title").textContent, add: node.querySelector('${tid("sheet-add")}').textContent.trim(), role: node.querySelector('${tid("sheet-role-0")} option').textContent }; })()`);
	expect(`the card reads in ${locale}`, shown.title === title && shown.add === add && shown.role !== "Turnaround", JSON.stringify(shown));
}
await evaluate("localStorage.setItem('cozyclay.locale', 'en')");

ws.close();
console.log(failures ? `\nFAIL ${failures} reference sheet check(s) failed` : "\nPASS reference sheet browser QA");
process.exit(failures ? 1 : 0);
