#!/usr/bin/env node
// Browser QA for the 2D top-down blocking view and the cut board, over CDP
// through the QA browser wrapper:
//
//   QA_URL=http://127.0.0.1:5180/app/ node tools/qa-browser.mjs -- \
//     node test/qa-blocking-view-browser.mjs
//
// It drives the REAL studio: the View menu's Top view toggle, the markers the
// top view draws, a marker drag that moves the character in the 3D scene, cut
// cameras added to the board, the viewport switching to each camera's angle and
// lens on a card click or a marker click, a drag of the live cut camera undone in
// one step with its viewport, rename / duplicate / delete, cuts sent
// to the shot sequence, and the blocking coming back after a reload.
// OUT=<path prefix> also saves screenshots. Evidence script; not part of the manifest.
import { writeFileSync } from "node:fs";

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
	const image = await send("Page.captureScreenshot", { format: "png" });
	writeFileSync(`${process.env.OUT}-${name}.png`, Buffer.from(image.data, "base64"));
};
const mouse = (type, x, y, extra = {}) => send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1, ...extra });
const drag = async (from, to, steps = 6) => {
	await mouse("mousePressed", from.x, from.y);
	for (let step = 1; step <= steps; step += 1) await mouse("mouseMoved", from.x + ((to.x - from.x) * step) / steps, from.y + ((to.y - from.y) * step) / steps);
	await mouse("mouseReleased", to.x, to.y);
};
/** a real pointer click on the control's centre: it fails when anything covers the control */
const click = async (testId, nth = 0) => {
	const at = await evaluate(`(() => { const node = document.querySelectorAll('[data-testid="${testId}"]')[${nth}]; node.scrollIntoView({ block: "nearest", inline: "nearest" }); const box = node.getBoundingClientRect(); const x = box.left + box.width / 2, y = box.top + box.height / 2; return { x, y, hit: node.contains(document.elementFromPoint(x, y)) }; })()`);
	if (!at.hit) throw new Error(`${testId}[${nth}] is covered at its centre`);
	await mouse("mousePressed", at.x, at.y);
	await mouse("mouseReleased", at.x, at.y);
};
const count = (testId) => evaluate(`document.querySelectorAll('[data-testid="${testId}"]').length`);
/** screen centre of the pickable part of a marker */
const centre = (selector) => evaluate(`(() => { const box = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: box.left + box.width / 2, y: box.top + box.height / 2 }; })()`);
const shotCam = () => evaluate(`(() => { const cam = window.__cozyclay.shotCam; return { x: cam.position.x, y: cam.position.y, z: cam.position.z, fov: cam.fov, yaw: cam.rotation.y, pitch: cam.rotation.x }; })()`);
const character = () => evaluate(`(() => { const row = window.__cozyclay.characters[0]; return { x: row.x, z: row.z, rot: row.rot }; })()`);
const near = (a, b, eps = 0.02) => Math.abs(a - b) <= eps;

/* ---------------------------------------------------------- page setup --- */

await waitFor("location.href.startsWith('http')", 30000);
await evaluate("localStorage.setItem('cozyclay.locale', 'en'); localStorage.removeItem('cozyclay.blocking-view.v1')");
await send("Page.enable");
await send("Page.reload", { ignoreCache: false });
expect("the studio comes back up", await waitFor("!!document.querySelector('.view-menu-trigger')", 60000));
expect("the scene-graph hook is live", await waitFor("!!window.__cozyclay?.shotCam && !!window.__cozyclay.runStudioAction", 60000));
// a fresh profile opens an empty stage: stand one character on it
await evaluate(`(async () => { if (!window.__cozyclay.characters?.length) await window.__cozyclay.runStudioAction("character.add", { character: { id: "char-a", model: "x-bot-tpose" } }); })()`);
expect("a character stands on the stage with its rig", await waitFor("window.__cozyclay.characters?.length > 0 && !!window.__cozyclay.rigA?.parent", 60000));

/* ------------------------------------------------- the top view toggle --- */

expect("the top view starts hidden", (await count("blocking-layer")) === 0);
await evaluate("document.querySelector('.view-menu-trigger').click()");
expect("the View menu offers the top view", await waitFor(`!!document.querySelector('[data-testid="view-blocking-split"]')`));
expect("Off is the checked layout", await evaluate(`document.querySelector('[data-testid="view-blocking-off"]').getAttribute('aria-checked') === 'true'`));
await click("view-blocking-split");
expect("Split shows the top view", await waitFor(`document.querySelector('[data-testid="blocking-layer"]')?.dataset.mode === 'split'`));
await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
expect("the top view is an SVG outside the 3D canvas", await evaluate(`(() => { const svg = document.querySelector('[data-testid="blocking-topview"]'); return svg.tagName.toLowerCase() === 'svg' && !svg.closest('canvas') && !document.querySelector('canvas').contains(svg); })()`));
expect("split covers the left half of the stage only", await evaluate(`(() => { const layer = document.querySelector('[data-testid="blocking-layer"]').getBoundingClientRect(); return layer.width > 200 && layer.right < innerWidth * 0.62; })()`));
expect("the character is drawn", await waitFor(`document.querySelectorAll('[data-testid="blocking-character"]').length === window.__cozyclay.characters.length`));
expect("the viewport's shot camera is drawn with its coverage", (await count("blocking-live-camera")) === 1 && await evaluate(`document.querySelector('[data-testid="blocking-live-camera"] .wedge').getAttribute('points').split(' ').length > 3`));
expect("the grid names its step", await evaluate(`/\\d/.test(document.querySelector('[data-testid="blocking-scale"]').textContent)`));
await click("blocking-mode-full");
expect("Full covers the stage", await waitFor(`(() => { const layer = document.querySelector('[data-testid="blocking-layer"]'); return layer.dataset.mode === 'full' && layer.getBoundingClientRect().right > innerWidth * 0.62; })()`));
await click("blocking-mode-split");
await waitFor(`document.querySelector('[data-testid="blocking-layer"]').dataset.mode === 'split'`);
await shot("1-split");

/* -------------------------------- a marker drag moves the 3D character --- */

const before = await character();
const at = await centre('[data-testid="blocking-character"] circle');
await drag(at, { x: at.x + 80, y: at.y - 60 });
expect("dragging the marker moves the character in the scene", await waitFor(`Math.abs(window.__cozyclay.characters[0].x - ${before.x}) > 0.2 && Math.abs(window.__cozyclay.characters[0].z - ${before.z}) > 0.2`), JSON.stringify(await character()));
const moved = await character();
expect("right on the page is +X, up is -Z", moved.x > before.x && moved.z < before.z);
const rigWorld = `(() => { const rig = window.__cozyclay.rigA; rig.updateWorldMatrix(true, false); return { x: rig.matrixWorld.elements[12], z: rig.matrixWorld.elements[14] }; })()`;
expect("the rig in the 3D scene stands where the marker was dropped", await waitFor(`(() => { const at = ${rigWorld}; return Math.abs(at.x - ${moved.x}) < 0.3 && Math.abs(at.z - ${moved.z}) < 0.3; })()`), JSON.stringify(await evaluate(rigWorld)));
expect("the marker is selected and shows its turn handle", (await count("blocking-turn-handle")) === 1);
const handle = await centre('[data-testid="blocking-turn-handle"]');
const marker = await centre('[data-testid="blocking-character"] circle');
// drag the handle to the right of the marker: the character faces +X (rot 90)
await drag(handle, { x: marker.x + 60, y: marker.y });
expect("dragging the handle turns the character", await waitFor(`Math.abs(window.__cozyclay.characters[0].rot - 90) < 6`), JSON.stringify(await character()));

/* ------------------------------------------------------- the cut board --- */

expect("the board starts empty", (await count("cut-card")) === 0 && (await count("cut-empty")) === 1);
const home = await shotCam();
await click("cut-add");
expect("+ Camera adds a card", await waitFor(`document.querySelectorAll('[data-testid="cut-card"]').length === 1`));
expect("and a numbered marker in the top view", (await count("blocking-cut-camera")) === 1);
expect("the card names the camera Cam 1", await evaluate(`document.querySelector('[data-testid="cut-card-name"]').textContent === 'Cam 1'`));
expect("the card shows lens, both FOVs and the frame", await evaluate(`(() => { const text = document.querySelector('[data-testid="cut-card-lens"]').textContent; return /H \\d+\\.\\d°/.test(text) && /V \\d+\\.\\d°/.test(text) && /16:9/.test(text) && Number(document.querySelector('[data-testid="cut-card-focal"]').value) > 0; })()`));
// a second camera, moved and turned in the top view and given a long lens
await click("cut-card-duplicate");
expect("Duplicate adds Cam 2", await waitFor(`document.querySelectorAll('[data-testid="cut-card"]').length === 2`));
const cutMarker = await centre('[data-testid="blocking-cut-camera"]:nth-of-type(2) [data-kind="cut"], [data-testid="blocking-cut-camera"] ~ [data-testid="blocking-cut-camera"] [data-kind="cut"]');
await drag(cutMarker, { x: cutMarker.x - 110, y: cutMarker.y - 90 });
await evaluate(`(() => { const input = document.querySelectorAll('[data-testid="cut-card-focal"]')[1]; input.focus(); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(input, '70'); input.dispatchEvent(new Event('input', { bubbles: true })); input.blur(); })()`);
expect("a typed focal length narrows that camera's FOV", await waitFor(`Number(document.querySelectorAll('[data-testid="cut-card-focal"]')[1].value) === 70`));
await click("cut-card-rename", 1);
await waitFor(`!!document.querySelector('[data-testid="cut-card-name-input"]')`);
await evaluate(`(() => { const input = document.querySelector('[data-testid="cut-card-name-input"]'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(input, 'Close up'); input.dispatchEvent(new Event('input', { bubbles: true })); input.blur(); })()`);
expect("Rename names the card", await waitFor(`document.querySelectorAll('[data-testid="cut-card-name"]')[1]?.textContent === 'Close up'`));

/* ------------------------------------ one click switches the viewport --- */

await click("cut-card-switch", 1);
expect("a card click looks through the shot camera", await waitFor("window.__cozyclay.lookThroughShot === true"));
expect("the card is marked live", await waitFor(`document.querySelectorAll('[data-testid="cut-card"]')[1].hasAttribute('data-active')`));
const close = await shotCam();
expect("the viewport took Close up's position (it was dragged away from Cam 1)", Math.hypot(close.x - home.x, close.z - home.z) > 0.5, JSON.stringify(close));
expect("and its 70 mm lens", close.fov < home.fov - 1 && close.fov < 22, `fov ${close.fov} vs ${home.fov}`);
await shot("2-cut-2");
await click("cut-card-switch", 0);
expect("the first card switches back", await waitFor(`document.querySelectorAll('[data-testid="cut-card"]')[0].hasAttribute('data-active')`));
await waitFor(`Math.abs(window.__cozyclay.shotCam.fov - ${home.fov}) < 0.01`);
const wide = await shotCam();
expect("Cam 1 is the angle it was added from", near(wide.x, home.x) && near(wide.y, home.y) && near(wide.z, home.z) && near(wide.yaw, home.yaw) && near(wide.pitch, home.pitch) && near(wide.fov, home.fov, 0.01), JSON.stringify({ wide, home }));
// a click on a top-view marker switches too
const second = await centre('[data-testid="blocking-cut-camera"] ~ [data-testid="blocking-cut-camera"] [data-kind="cut"] .body');
await mouse("mousePressed", second.x, second.y);
await mouse("mouseReleased", second.x, second.y);
expect("a click on the top-view marker switches the viewport", await waitFor(`Math.abs(window.__cozyclay.shotCam.fov - ${close.fov}) < 0.01 && document.querySelectorAll('[data-testid="cut-card"]')[1].hasAttribute('data-active')`));
await shot("3-marker-switch");

/* ------------------- dragging the live cut camera: one drag, one undo --- */

const key = async (code, keyName, virtualKey, modifiers = 0) => {
	for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, code, key: keyName, windowsVirtualKeyCode: virtualKey, modifiers });
};
const liveMarker = '[data-testid="blocking-cut-camera"].active [data-kind="cut"] .body';
const markerAt = () => centre(liveMarker);
await evaluate("document.activeElement?.blur?.()");
expect("the live cut camera wears the active marker", await waitFor(`!!document.querySelector(${JSON.stringify(liveMarker)})`));
const viewBefore = await shotCam(), markerBefore = await markerAt();
await drag(markerBefore, { x: markerBefore.x + 70, y: markerBefore.y + 50 });
expect("dragging the live cut camera carries the viewport along", await waitFor(`Math.hypot(window.__cozyclay.shotCam.position.x - ${viewBefore.x}, window.__cozyclay.shotCam.position.z - ${viewBefore.z}) > 0.3`), JSON.stringify(await shotCam()));
const viewDragged = await shotCam(), markerDragged = await markerAt();
expect("the marker moved with the pointer", Math.hypot(markerDragged.x - markerBefore.x, markerDragged.y - markerBefore.y) > 40);
expect("the dragged camera keeps its lens and stays live", near(viewDragged.fov, viewBefore.fov, 0.01) && await evaluate(`document.querySelectorAll('[data-testid="cut-card"]')[1].hasAttribute('data-active')`));
await key("KeyZ", "z", 90, 2);
expect("one Undo puts the viewport back where the drag began", await waitFor(`Math.abs(window.__cozyclay.shotCam.position.x - ${viewBefore.x}) < 0.01 && Math.abs(window.__cozyclay.shotCam.position.z - ${viewBefore.z}) < 0.01`), JSON.stringify({ now: await shotCam(), viewBefore }));
const markerUndone = await markerAt();
expect("the same Undo puts the cut marker back", near(markerUndone.x, markerBefore.x, 1.5) && near(markerUndone.y, markerBefore.y, 1.5), JSON.stringify({ markerUndone, markerBefore }));
expect("and it took one step: the camera's lens, set before the drag, is still 70 mm", Number(await evaluate(`document.querySelectorAll('[data-testid="cut-card-focal"]')[1].value`)) === 70 && (await count("cut-card")) === 2);
await key("KeyZ", "z", 90, 10);
expect("one Redo brings the marker and the viewport to the drag's end together", await waitFor(`Math.abs(window.__cozyclay.shotCam.position.x - ${viewDragged.x}) < 0.01 && Math.abs(window.__cozyclay.shotCam.position.z - ${viewDragged.z}) < 0.01`) && near((await markerAt()).x, markerDragged.x, 1.5), JSON.stringify(await shotCam()));
// turning it is one step too
const liveHandle = await centre('[data-testid="blocking-turn-handle"]'), turnFrom = await shotCam();
await drag(liveHandle, { x: liveHandle.x + 45, y: liveHandle.y + 30 });
expect("turning the live cut camera turns the viewport", await waitFor(`Math.abs(window.__cozyclay.shotCam.rotation.y - ${turnFrom.yaw}) > 0.05`), JSON.stringify(await shotCam()));
await key("KeyZ", "z", 90, 2);
expect("one Undo turns the viewport back and leaves it at the drag's end", await waitFor(`Math.abs(window.__cozyclay.shotCam.rotation.y - ${turnFrom.yaw}) < 0.001 && Math.abs(window.__cozyclay.shotCam.position.x - ${viewDragged.x}) < 0.01`), JSON.stringify(await shotCam()));
await shot("3b-live-drag");

/* ------------------------------------------- the sequence and the save --- */

await click("cut-send-all");
expect("All to sequence gives every camera a shot", await waitFor(`document.querySelectorAll('[data-testid="cut-card-shot"]').length === 2`));
expect("the shots carry the cameras' names", await evaluate(`[...document.querySelectorAll('[data-testid="cut-card-shot"]')].map((tag) => tag.textContent).join() === 'Cam 1,Close up'`));
await click("blocking-tool-note");
const paper = await evaluate(`(() => { const box = document.querySelector('[data-testid="blocking-topview"]').getBoundingClientRect(); return { x: box.left + box.width * 0.82, y: box.top + box.height * 0.82 }; })()`);
await mouse("mousePressed", paper.x, paper.y);
await mouse("mouseReleased", paper.x, paper.y);
expect("the note tool drops a pin and opens its editor", await waitFor(`document.querySelectorAll('[data-testid="blocking-note"]').length === 1 && !!document.querySelector('[data-testid="blocking-note-editor"]')`));
await click("cut-card-delete", 0);
expect("Delete removes the card and its marker", await waitFor(`document.querySelectorAll('[data-testid="cut-card"]').length === 1 && document.querySelectorAll('[data-testid="blocking-cut-camera"]').length === 1`));
await shot("4-board");
// the scene autosaves; a reload brings the blocking back
await evaluate("window.dispatchEvent(new Event('pagehide'))");
await new Promise((resolve) => setTimeout(resolve, 700));
await send("Page.reload", { ignoreCache: false });
expect("after a reload the studio is back", await waitFor("!!window.__cozyclay?.shotCam", 60000));
expect("the layout choice is remembered", await waitFor(`document.querySelector('[data-testid="blocking-layer"]')?.dataset.mode === 'split'`, 30000));
expect("the cut camera, its name and the note pin are back", await waitFor(`document.querySelectorAll('[data-testid="cut-card"]').length === 1 && document.querySelector('[data-testid="cut-card-name"]').textContent === 'Close up' && document.querySelectorAll('[data-testid="blocking-note"]').length === 1`, 30000));
await click("blocking-close");
expect("× hides the top view", await waitFor(`!document.querySelector('[data-testid="blocking-layer"]')`));

ws.close();
if (failures) { console.error(`${failures} failed`); process.exit(1); }
console.log("qa-blocking-view-browser: all passed");
