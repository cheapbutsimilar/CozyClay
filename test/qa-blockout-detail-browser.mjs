#!/usr/bin/env node
// Browser QA for the Blockout Detail Level (#37), over CDP through the QA browser wrapper:
//
//   QA_URL=http://127.0.0.1:5180/app/ node tools/qa-browser.mjs -- \
//     node test/qa-blockout-detail-browser.mjs
//
// It drives the REAL studio with one rigged character and one character imported from a .glb (the repo's own UE5
// fixture, through the Add menu's file input). The viewport toolbar's button is clicked through Lv.3 -> Lv.1 -> Lv.2
// -> Lv.3 and at each level the test reads what the 3D scene draws for each character: the look, the colours of the
// visible meshes, whether the imported file's own bones are on stage. The placements and the shot camera are compared
// before and after, the saved project is read for the level, one undo is pressed, the View menu's group is used, a
// reload at Lv.1 shows the imported character's file is not asked for, an inactive character's keyed IK pose is
// read on the rig each level rebuilds, and the button is read in ko and zh.
// OUT=<path prefix> also saves screenshots of the three levels.
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildUe5Glb } from "./fixtures/ue5-character-glb.mjs";
import { DETAIL_TONES } from "../src/blockout-detail.js";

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
const shot = async (name) => {
	if (!process.env.OUT) return;
	// two frames, so the picture is of the level just set
	await evaluate("new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
	const image = await send("Page.captureScreenshot", { format: "png" });
	await writeFile(`${process.env.OUT}-${name}.png`, Buffer.from(image.data, "base64"));
};
const mouse = (type, x, y) => send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
/** a real pointer click on the control's centre: it fails when anything covers the control */
const click = async (testId) => {
	const at = await evaluate(`(() => { const node = document.querySelector('[data-testid="${testId}"]'); node.scrollIntoView({ block: "nearest", inline: "nearest" }); const box = node.getBoundingClientRect(); const x = box.left + box.width / 2, y = box.top + box.height / 2; return { x, y, hit: node.contains(document.elementFromPoint(x, y)) }; })()`);
	if (!at.hit) throw new Error(`${testId} is covered at its centre`);
	await mouse("mousePressed", at.x, at.y);
	await mouse("mouseReleased", at.x, at.y);
};
const key = async (code, keyName, virtualKey, modifiers = 0) => {
	for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, code, key: keyName, windowsVirtualKeyCode: virtualKey, modifiers });
};
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
const same = (a, b, eps) => Object.keys(a).every((name) => near(a[name], b[name], eps));

const TOGGLE = '[data-testid="detail-level-toggle"]';
const toggle = () => evaluate(`(() => { const node = document.querySelector('${TOGGLE}'); return node && { text: node.textContent.trim(), level: node.dataset.level, title: node.title, label: node.getAttribute("aria-label") }; })()`);
const levelIs = (level) => waitFor(`document.querySelector('${TOGGLE}')?.dataset.level === ${JSON.stringify(level)}`);
/** What the 3D scene draws for the character picked as `id`: everything under the objects tagged with its pick id. */
const drawn = (id, fileBone) => evaluate(`(() => {
	let root = window.__cozyclay.shotCam; while (root.parent) root = root.parent;
	const out = { looks: [], levels: [], colours: [], meshes: 0, lines: 0, noInk: false, fileBone: false, at: null };
	const shown = (node) => { for (let n = node; n; n = n.parent) if (!n.visible) return false; return true; };
	root.traverse((top) => {
		if (top.userData?.characterPick !== ${JSON.stringify(id)}) return;
		top.updateWorldMatrix(true, true);
		top.traverse((node) => {
			if (node.userData?.figureLook && shown(node)) { out.looks.push(node.userData.figureLook); out.levels.push(node.userData.detailLevel); out.noInk ||= Boolean(node.userData.noInk); }
			if (node.isBone && node.name === ${JSON.stringify(fileBone)}) out.fileBone = true;
			if (!shown(node)) return;
			if (node.isLine) out.lines += 1;
			if (node.isMesh) { out.meshes += 1; for (const material of [node.material].flat()) { const hex = "#" + material.color.getHexString(); if (!out.colours.includes(hex)) out.colours.push(hex); } }
		});
		// the character's placement group: the one tagged object that is not the figure itself
		if (!top.userData.figureLook) out.at = { x: top.matrixWorld.elements[12], y: top.matrixWorld.elements[13], z: top.matrixWorld.elements[14] };
	});
	return out;
})()`);
/** Page expression: the look of the figure drawn for the character picked as `id` (its own tag, or under its tagged group). */
const lookOf = (id) => `(() => { let root = window.__cozyclay.shotCam; while (root.parent) root = root.parent; let look = null; root.traverse((top) => { if (top.userData?.characterPick === ${JSON.stringify(id)}) top.traverse((node) => { if (node.userData?.figureLook && node.visible) look = node.userData.figureLook; }); }); return look; })()`;
const onStage = (name) => `(() => { let root = window.__cozyclay.shotCam; while (root.parent) root = root.parent; return Boolean(root.getObjectByName(${JSON.stringify(name)})); })()`;
const shotCam = () => evaluate(`(() => { const cam = window.__cozyclay.shotCam; return { x: cam.position.x, y: cam.position.y, z: cam.position.z, fov: cam.fov, yaw: cam.rotation.y, pitch: cam.rotation.x }; })()`);
const placements = () => evaluate(`window.__cozyclay.characters.map((row) => ({ id: row.id, x: row.x, z: row.z, rot: row.rot ?? 0 }))`);
const savedLevels = async () => {
	let doc = await evaluate("window.__cozyclayProject.export('blockout-detail')");
	while (typeof doc === "string") doc = JSON.parse(doc);
	const stages = [], find = (node) => { if (!node || typeof node !== "object") return; if (node.stage && Array.isArray(node.stage.characters)) stages.push(node.stage); for (const value of Object.values(node)) find(value); };
	find(doc);
	return stages.map((stage) => ("detailLevel" in stage ? stage.detailLevel : null));
};
const up = "!!window.__cozyclay?.shotCam && !!window.__cozyclay.runStudioAction && !!window.__cozyclayProject?.export && !!document.querySelector('[data-testid=\"detail-level-toggle\"]')";

/** Reload and wait for the NEW document's studio: the old one is marked, so a check cannot pass on the page being left. */
const ready = `!window.__qaLeaving && ${up}`;
const reload = async (timeoutMs = 180000) => { await evaluate("window.__qaLeaving = true"); await send("Page.reload", { ignoreCache: false }); return waitFor(ready, timeoutMs); };

/* ---------------------------------------------------------- page setup --- */

await waitFor("location.href.startsWith('http')", 30000);
await evaluate("localStorage.setItem('cozyclay.locale', 'en')");
await send("Page.enable");
expect("the studio comes back up with the detail level button", await reload());
// a fresh profile opens an empty stage: stand one rigged character on it
await evaluate(`(async () => { if (!window.__cozyclay.characters?.length) await window.__cozyclay.runStudioAction("character.add", { character: { id: "char-a", model: "x-bot-tpose" } }); })()`);
expect("a rigged character stands on the stage with its rig", await waitFor("window.__cozyclay.characters?.length > 0 && !!window.__cozyclay.rigA?.parent", 60000));
const rigged = (await placements())[0].id;

// import the UE5 fixture through the Add menu's file input, the path a user's file takes
const { bytes, names } = buildUe5Glb(), folder = join(tmpdir(), `cozyclay-blockout-detail-${process.pid}`), file = join(folder, "ue5-xbot.glb");
await mkdir(folder, { recursive: true });
await writeFile(file, bytes);
await evaluate("document.querySelector('[data-testid=viewport-add]').click()");
expect("the Add menu has the Import character entry", await waitFor("Boolean(document.querySelector('input[data-import-character]'))", 10000));
const input = await send("Runtime.evaluate", { expression: "document.querySelector('input[data-import-character]')" });
await send("DOM.enable");
await send("DOM.setFileInputFiles", { files: [file], objectId: input.result.objectId });
expect("the imported character joins the cast", await waitFor("window.__cozyclay.characters.length === 2 && window.__cozyclay.characters.some((row) => row.rigImport)", 60000));
await key("Escape", "Escape", 27);
const imported = await evaluate("window.__cozyclay.characters.find((row) => row.rigImport).id");
const fileBone = names.Hips;
// stand it beside the rigged one, so both are in the pictures
await evaluate(`window.__cozyclay.runStudioAction("character.update", { characterId: ${JSON.stringify(imported)}, patch: { x: 1.4, z: 0 } })`);
expect("the imported character's own skinned file is on stage at Lv.3", await waitFor(onStage(fileBone), 60000));
expect("the rigged character's figure is on stage", await waitFor(`${lookOf(rigged)} !== null`, 60000));

/* --------------------------------------------- Lv.3: today's rendering --- */

const start = await toggle();
expect("the button shows Lv.3 on a scene that never had a level", start.text === "Lv.3" && start.level === "detail", JSON.stringify(start));
expect("its tooltip names the level and the next one", /Blockout detail level: Lv\.3 Detail/.test(start.title) && /Lv\.1 Mass/.test(start.title), start.title);
expect("a scene at Lv.3 is saved without the field", (await savedLevels()).every((level) => level === null), JSON.stringify(await savedLevels()));
const camera0 = await shotCam(), placed0 = await placements();
const rig3 = await drawn(rigged, fileBone), file3 = await drawn(imported, fileBone);
expect("Lv.3 draws the rigged character in the launch look with its own colours", rig3.looks.length > 0 && rig3.levels.every((level) => level === "detail") && rig3.colours.length >= 2 && !rig3.noInk, JSON.stringify(rig3));
expect("Lv.3 draws the imported character's own mesh and no stand-in", file3.fileBone && file3.looks.length === 0 && file3.meshes > 0, JSON.stringify(file3));
await shot("lv3-detail");

/* ------------------------------------------------- Lv.1: the mass pass --- */

await click("detail-level-toggle");
expect("one click goes to Lv.1", await levelIs("mass") && (await toggle()).text === "Lv.1", JSON.stringify(await toggle()));
expect("the rigged character is redrawn as a block figure", await waitFor(`${lookOf(rigged)} === "block"`, 30000));
const rig1 = await drawn(rigged, fileBone), file1 = await drawn(imported, fileBone);
expect("Lv.1 draws the rigged character in the block look, one flat grey, no edge lines", rig1.looks.every((look) => look === "block") && rig1.colours.join() === DETAIL_TONES.mass && rig1.lines === 0 && rig1.meshes > 10, JSON.stringify(rig1));
expect("Lv.1 keeps the rigged character where it stood", same(rig1.at, rig3.at, 1e-6), `${JSON.stringify(rig3.at)} -> ${JSON.stringify(rig1.at)}`);
expect("Lv.1 draws the imported character as a block figure, in the same grey", file1.looks.join() === "block" && file1.colours.join() === DETAIL_TONES.mass && file1.meshes > 0, JSON.stringify(file1));
expect("Lv.1 takes the imported character's own mesh off the stage", !file1.fileBone, JSON.stringify(file1));
expect("the block figure stands at the imported character's placement", same(file1.at, file3.at, 1e-6), `${JSON.stringify(file3.at)} -> ${JSON.stringify(file1.at)}`);
expect("placements are untouched", JSON.stringify(await placements()) === JSON.stringify(placed0));
expect("the shot camera is untouched", same(await shotCam(), camera0, 1e-9), JSON.stringify(await shotCam()));
expect("the saved scene carries Lv.1", (await savedLevels()).includes("mass"), JSON.stringify(await savedLevels()));
await shot("lv1-mass");

/* ------------------------------------------------ Lv.2: the flat doll --- */

await click("detail-level-toggle");
expect("the next click goes to Lv.2", await levelIs("low") && (await toggle()).text === "Lv.2");
expect("the rigged character is redrawn as the doll", await waitFor(`${lookOf(rigged)} === "doll"`, 30000));
const rig2 = await drawn(rigged, fileBone), file2 = await drawn(imported, fileBone);
expect("Lv.2 draws the rigged character as the doll in one tone, left out of the outline pass", rig2.looks.every((look) => look === "doll") && rig2.colours.join() === DETAIL_TONES.low && rig2.noInk && rig2.lines === 0, JSON.stringify(rig2));
expect("Lv.2 draws the imported character as the doll in the same tone, not its mesh", file2.looks.join() === "doll" && file2.colours.join() === DETAIL_TONES.low && file2.noInk && !file2.fileBone, JSON.stringify(file2));
expect("Lv.2 keeps both where they stood", same(rig2.at, rig3.at, 1e-6) && same(file2.at, file3.at, 1e-6));
expect("placements and the shot camera are untouched at Lv.2", JSON.stringify(await placements()) === JSON.stringify(placed0) && same(await shotCam(), camera0, 1e-9));
expect("the saved scene carries Lv.2", (await savedLevels()).includes("low"), JSON.stringify(await savedLevels()));
await shot("lv2-low");

/* ------------------------------------------- one undo step per change --- */

await evaluate("document.activeElement?.blur?.()");
await key("KeyZ", "z", 90, 2);
expect("one undo restores the level before the last click", await levelIs("mass"), JSON.stringify(await toggle()));
expect("and the scene draws that level again", await waitFor(`${lookOf(rigged)} === "block"`, 30000));
expect("undo moved nobody", JSON.stringify(await placements()) === JSON.stringify(placed0));
await key("KeyZ", "z", 90, 2);
expect("a second undo is the first click's: back to Lv.3", await levelIs("detail"));
await key("KeyZ", "z", 90, 10);
expect("redo brings Lv.1 back", await levelIs("mass"));

/* ------------------------------------------------ the View menu group --- */

await evaluate("document.querySelector('.view-menu-trigger').click()");
expect("the View menu lists the three levels", await waitFor(`["mass", "low", "detail"].every((level) => document.querySelector('[data-testid="view-detail-' + level + '"]'))`));
expect("Lv.1 is the checked one", await evaluate(`document.querySelector('[data-testid="view-detail-mass"]').getAttribute('aria-checked') === 'true'`));
await click("view-detail-low");
expect("a menu item sets its level and the button follows", await levelIs("low") && await evaluate(`document.querySelector('[data-testid="view-detail-low"]').getAttribute('aria-checked') === 'true'`));
await click("view-detail-mass");
expect("back to Lv.1 from the menu", await levelIs("mass"));
await key("Escape", "Escape", 27);

/* ---------------- a reload at Lv.1: the level is saved, the file is not asked for --- */

expect("the autosave holds Lv.1", await waitFor(`Object.keys(localStorage).some((name) => (localStorage.getItem(name) ?? "").includes('"detailLevel":"mass"'))`, 20000));
expect("after a reload the studio is back", await reload());
expect("the reloaded scene is at Lv.1", await levelIs("mass") && (await toggle()).text === "Lv.1", JSON.stringify(await toggle()));
expect("both characters are back as block figures", await waitFor(`${lookOf(rigged)} === "block" && ${lookOf(imported)} === "block"`, 60000));
const reloaded = await drawn(imported, fileBone);
expect("the imported character's file was not put on stage", !reloaded.fileBone && !(await evaluate(`Boolean(window.__cozyclay.rigs?.[${JSON.stringify(imported)}])`)), JSON.stringify(reloaded));
expect("the placements came back as they were", JSON.stringify(await placements()) === JSON.stringify(placed0), JSON.stringify(await placements()));

/* -------------------------------- Lv.1 -> Lv.2 -> Lv.3 closes the cycle --- */

await click("detail-level-toggle");
expect("Lv.1 -> Lv.2", await levelIs("low"));
await click("detail-level-toggle");
expect("Lv.2 -> Lv.3", await levelIs("detail") && (await toggle()).text === "Lv.3");
expect("at Lv.3 the imported character's own mesh loads and is drawn again", await waitFor(onStage(fileBone), 60000));
const again = await drawn(rigged, fileBone);
expect("and the rigged character has its own colours back", again.levels.every((level) => level === "detail") && again.colours.length >= 2 && !again.noInk, JSON.stringify(again));
expect("a scene back at Lv.3 is saved without the field", (await savedLevels()).every((level) => level === null), JSON.stringify(await savedLevels()));
await click("detail-level-toggle");
expect("Lv.3 -> Lv.1: the button cycles", await levelIs("mass"));
await click("detail-level-toggle");
await click("detail-level-toggle");
await levelIs("detail");

/* ------- an inactive character's keyed IK pose survives the rig the level rebuilds --- */

// A second rigged character with a keyed head turn at frame 0, while the first stays the active one: its corrections
// are evaluated by the cast pass every other character goes through (playback and exports pose through it too).
const keyed = "char-ik", turn = { x: 0, y: 0.5, z: 0, w: 0.8660254 };
await evaluate(`window.__cozyclay.runStudioAction("character.add", { character: { id: ${JSON.stringify(keyed)}, model: "x-bot-tpose", x: -1.6, z: 0 } })`);
expect("a second rigged character joins with its rig", await waitFor(`Boolean(window.__cozyclay.rigs?.[${JSON.stringify(keyed)}]?.parent)`, 60000));
await evaluate(`window.__cozyclay.runStudioAction("view.select", { selection: { kind: "character", id: ${JSON.stringify(rigged)} } })`);
expect("the first character is the active one again", await waitFor(`window.__cozyclay.activeChar?.id === ${JSON.stringify(rigged)}`, 10000));
const keyReceipt = await evaluate(`Promise.resolve(window.__cozyclay.runStudioAction("character.setIkKey", { characterId: ${JSON.stringify(keyed)}, frame: 0, tracks: { head: { q: [${JSON.stringify(turn)}] } } })).then((r) => ({ ok: Boolean(r?.ok), message: r?.message ?? null }))`);
expect("the inactive character takes an IK key on its head", keyReceipt.ok, JSON.stringify(keyReceipt));
/** Page expression: how far the keyed character's head is from the keyed turn (0: on the key; about 0.5: not applied). */
const headOff = `(() => { const head = window.__cozyclay.rigs[${JSON.stringify(keyed)}]?.getObjectByName("mixamorigHead"); if (!head) return 9; const q = head.quaternion; return 1 - Math.abs(q.x * ${turn.x} + q.y * ${turn.y} + q.z * ${turn.z} + q.w * ${turn.w}); })()`;
const scrub = async () => { await evaluate("window.__cozyclay.setFrame(12)"); await waitFor("window.__cozyclay.tlFrame === 12", 5000); await evaluate("window.__cozyclay.setFrame(0)"); await waitFor("window.__cozyclay.tlFrame === 0", 5000); };
await scrub();
expect("at Lv.3 the inactive character holds its keyed head turn", await waitFor(`${headOff} < 1e-4`, 10000), String(await evaluate(headOff)));
for (const [level, short] of [["mass", "Lv.1"], ["low", "Lv.2"], ["detail", "Lv.3"]]) {
	await evaluate(`window.__keyedRig = window.__cozyclay.rigs[${JSON.stringify(keyed)}]; true`);
	await click("detail-level-toggle");
	expect(`${short}: the level rebuilt the inactive character's rig`, await levelIs(level) && await waitFor(`Boolean(window.__cozyclay.rigs[${JSON.stringify(keyed)}]?.parent) && window.__cozyclay.rigs[${JSON.stringify(keyed)}] !== window.__keyedRig`, 30000));
	expect(`${short}: its keyed head turn is still applied on the new rig`, await waitFor(`${headOff} < 1e-4`, 10000), String(await evaluate(headOff)));
	await scrub();
	expect(`${short}: and after a scrub away and back`, await waitFor(`${headOff} < 1e-4`, 10000), String(await evaluate(headOff)));
}

/* ------------------------------------------------------- ko and zh --- */

for (const [locale, title, name] of [["ko", "블록아웃 디테일 레벨", "디테일"], ["zh", "预演细节级别", "细节"]]) {
	await evaluate(`localStorage.setItem('cozyclay.locale', ${JSON.stringify(locale)})`);
	const back = await reload(), label = back ? await toggle() : null;
	expect(`the button is localized in ${locale}`, label?.text === "Lv.3" && label.label === `${title}: Lv.3 ${name}`, JSON.stringify(label));
}
await evaluate("localStorage.setItem('cozyclay.locale', 'en')");

ws.close();
if (failures) { console.error(`${failures} failed`); process.exit(1); }
console.log("qa-blockout-detail-browser: all passed");
