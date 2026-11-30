// Cinematic camera presets (src/camera-presets-cinema.js, src/camera-handheld.js; ROADMAP_FORK.md A2 / #8): each
// preset's keys are the move it is named for (classifyMove), a dolly zoom holds the subject's size within 3 %, an orbit
// keeps its radius, and handheld drift is seeded: the same shot shakes the same way, in preview and export alike.
import { CINEMA_PRESETS, HANDHELD_LEVELS, cinemaPresetPlan, seedFrom } from "../src/camera-presets-cinema.js";
import { handheldOffset, normalizeHandheld, withHandheld } from "../src/camera-handheld.js";
import { cameraMoveAt, classifyMove } from "../src/camera-move.js";
import { createCameraBlock } from "../src/camera-block.js";
import { createShotAuthoringDocument } from "../src/shot-authoring.js";
import { sampleAt } from "../src/sample-at.js";
import { deriveShot, fovToFocalMm } from "../src/shot.js";
import { buildCameraPrompt } from "../src/camera-prompt.js";
import { shotCameraPromptFacts } from "../src/camera-prompt-shot.js";

let failed = 0;
const expect = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok || !detail ? "" : ` — ${detail}`}`); if (!ok) failed += 1; };
const DEG = Math.PI / 180;
const FF = { sensorId: "fullFrame", aspectRatio: 16 / 9 };
const SCOPE = { sensorId: "fullFrame", aspectRatio: 2.39 };
const A = { x: 0, z: 0, rot: 0, height: 1.75 };
const B = { x: 0, z: 3, rot: 180, height: 1.7 };
const shot = { id: "shot-7", name: "Shot 1", startFrame: 0, endFrame: 71 };
const plan = (id, extra = {}) => cinemaPresetPlan(id, { shot, subjects: [A, B], filmback: FF, ...extra });
const movesOf = (keys, filmback = FF) => keys.slice(1).map((key, i) => classifyMove(keys[i].framing, key.framing, A, { durationS: (key.frame - keys[i].frame) / 24, ...filmback }).id);
const derived = (framing, filmback = FF, subject = A) => deriveShot(framing.pos, subject, framing.fovDeg * DEG, subject.height, filmback);

expect("seven presets, each named in en / ko / zh", CINEMA_PRESETS.length === 7 && CINEMA_PRESETS.every((p) => ["en", "ko", "zh"].every((locale) => p.name[locale] && p.use[locale])));

// --- every preset is the move it is named for
for (const preset of CINEMA_PRESETS) {
	const result = plan(preset.id, preset.id === "handheld" ? { current: { pos: { x: 0, y: 1.6, z: 4 }, yaw: 0, pitch: 0, fovDeg: 40 } } : {});
	const got = movesOf(result.keys);
	expect(`${preset.id}: classifyMove proves ${result.expect.join(" + ")}`, got.join() === result.expect.join(), got.join());
}

// --- angles: where the lens sits and which way it looks
const low = plan("lowAngle").keys[0].framing, lowShot = derived(low);
expect("low angle: lens at 0.6 m, looking up, knee level, 28 mm", low.pos.y === 0.6 && low.pitch > 0 && lowShot.levelLabel === "knee level" && Math.round(fovToFocalMm(low.fovDeg * DEG, "fullFrame", 16 / 9)) === 28, `${lowShot.levelLabel} ${low.pitch}`);
expect("low angle: front three-quarter of the subject", lowShot.viewShort !== "back" && lowShot.screenFraction > 0.6 && lowShot.screenFraction < 0.9, `${lowShot.viewShort} ${lowShot.screenFraction}`);
const high = plan("highAngle").keys[0].framing, highShot = derived(high);
expect("high angle: lens at 2.4 m looking down, named a high angle (not overhead)", high.pitch < 0 && highShot.levelLabel === "high angle", highShot.levelLabel);
const turned = cinemaPresetPlan("lowAngle", { shot, subjects: [{ ...A, rot: 90 }], filmback: FF }).keys[0].framing;
expect("presets follow the subject's facing", turned.pos.x > 0 && Math.abs(turned.pos.z) < Math.abs(turned.pos.x), JSON.stringify(turned.pos));

// --- over the shoulder: behind A's shoulder, on B
expect("over the shoulder needs two subjects", cinemaPresetPlan("overShoulder", { shot, subjects: [A], filmback: FF }).refusal === "needs-two");
const ots = plan("overShoulder").keys[0].framing, dir = { x: 0, z: 1 };
const back = (ots.pos.x - A.x) * dir.x + (ots.pos.z - A.z) * dir.z, aside = Math.abs((ots.pos.x - A.x) * -dir.z + (ots.pos.z - A.z) * dir.x);
expect("over the shoulder: 0.75 m behind, 0.35 m to the side, at shoulder height", Math.abs(back + 0.75) < 1e-9 && Math.abs(aside - 0.35) < 1e-9 && Math.abs(ots.pos.y - 1.75 * 0.84) < 1e-9);
expect("over the shoulder: aimed at B, 50 mm for a 3 m two-shot", Math.abs(ots.yaw - Math.atan2(-(B.x - ots.pos.x), -(B.z - ots.pos.z))) < 1e-9 && Math.round(fovToFocalMm(ots.fovDeg * DEG, "fullFrame", 16 / 9)) === 50);
expect("over the shoulder: the other shoulder on request", plan("overShoulder", { options: { side: -1 } }).keys[0].framing.pos.x === -ots.pos.x);

// --- dolly zoom: the subject's size holds within 3 % across the whole move
for (const [label, filmback] of [["16:9", FF], ["2.39:1", SCOPE]]) {
	for (const direction of ["in", "out"]) {
		const result = cinemaPresetPlan("dollyZoom", { shot, subjects: [A], filmback, options: { direction } });
		const sizes = Array.from({ length: 13 }, (_, i) => derived(cameraMoveAt(result.keys, A, i * 6, filmback), filmback).screenFraction);
		const drift = Math.max(...sizes.map((size) => Math.abs(size - sizes[0]) / sizes[0]));
		expect(`dolly zoom ${direction} on ${label}: size drift ${(drift * 100).toFixed(2)} % < 3 %`, drift < 0.03);
		expect(`dolly zoom ${direction} on ${label}: classified as a dolly-zoom`, movesOf(result.keys, filmback).join() === "dolly-zoom", movesOf(result.keys, filmback).join());
	}
}
const dz = plan("dollyZoom").keys;
expect("dolly zoom in: the camera closes in while the lens widens", Math.hypot(dz[1].framing.pos.x, dz[1].framing.pos.z) < Math.hypot(dz[0].framing.pos.x, dz[0].framing.pos.z) && dz[1].framing.fovDeg > dz[0].framing.fovDeg);

// --- orbit: fixed radius, 90 degrees a key, the sweep asked for
for (const sweepDeg of [90, 180, 360]) {
	const keys = plan("orbit", { options: { sweepDeg } }).keys;
	const radii = keys.map((key) => Math.hypot(key.framing.pos.x, key.framing.pos.z));
	const arcs = keys.slice(1).map((key, i) => classifyMove(keys[i].framing, key.framing, A, { durationS: 1, ...FF }).deltas.dAzDeg);
	expect(`orbit ${sweepDeg}: ${sweepDeg / 90} segment(s) of 90 degrees`, arcs.length === sweepDeg / 90 && arcs.every((arc) => Math.abs(Math.abs(arc) - 90) < 1e-6), arcs.join());
	expect(`orbit ${sweepDeg}: the radius never changes`, radii.every((r) => Math.abs(r - radii[0]) < 1e-9));
	expect(`orbit ${sweepDeg}: eases in, keeps its speed, eases out`, keys.length === 2 ? keys[0].ease === "easeInOut" : keys[0].ease === "easeIn" && keys.at(-2).ease === "easeOut");
}

// --- handheld: seeded, bounded, repeatable, and carried by the shot
const handheld = plan("handheld", { current: { pos: { x: 0, y: 1.6, z: 4 }, yaw: 0, pitch: 0, fovDeg: 40 }, options: { level: "medium" } }).handheld;
expect("handheld: the shot's own seed and the level asked for", handheld.seed === seedFrom("shot-7") && handheld.rotDeg === HANDHELD_LEVELS.medium.rotDeg);
const offsets = Array.from({ length: 481 }, (_, f) => handheldOffset(handheld, f));
expect("handheld: every angle within its amplitude", offsets.every((o) => [o.yawDeg, o.pitchDeg, o.rollDeg].every((v) => Math.abs(v) <= handheld.rotDeg + 1e-12)));
expect("handheld: every position within its amplitude", offsets.every((o) => [o.x, o.y, o.z].every((v) => Math.abs(v) <= handheld.posM + 1e-12)));
expect("handheld: it does move (not a frozen offset)", new Set(offsets.map((o) => o.yawDeg.toFixed(6))).size > 400);
expect("handheld: smooth, no frame-to-frame jump over 35 % of its amplitude (1.2 Hz at most)", offsets.slice(1).every((o, i) => Math.abs(o.yawDeg - offsets[i].yawDeg) < handheld.rotDeg * 0.35));
expect("handheld: the same seed and frame give the same offset", JSON.stringify(handheldOffset(handheld, 37)) === JSON.stringify(handheldOffset({ ...handheld }, 37)));
expect("handheld: another seed shakes differently", handheldOffset({ ...handheld, seed: handheld.seed + 1 }, 37).yawDeg !== handheldOffset(handheld, 37).yawDeg);
expect("handheld: zero drift is no drift", normalizeHandheld({ seed: 3, rotDeg: 0, posM: 0 }) === null && handheldOffset(null, 5).yawDeg === 0);
const block = createCameraBlock({ mode: "keys", handheld });
expect("the camera block carries it; a block without it stays as it was", block.handheld?.seed === handheld.seed && !("handheld" in createCameraBlock({ mode: "keys" })));
const saved = createShotAuthoringDocument({ frameCount: 120, shots: [{ id: "s", startFrame: 0, endFrame: 71, cameraKeys: [], camera: { mode: "keys", handheld } }] }).shots[0];
expect("a saved shot keeps its handheld drift", saved.camera.handheld?.rotDeg === handheld.rotDeg && saved.camera.handheld.seed === handheld.seed);
const still = { pos: { x: 0, y: 1.6, z: 4 }, yaw: 0, pitch: 0, fovDeg: 40 };
const shaken = { ...shot, cameraKeys: [{ frame: 0, framing: still }, { frame: 71, framing: still }], camera: { mode: "keys", handheld } };
const scene = { frameCount: 120, filmback: FF, subject: { x: 0, z: 0 } };
const at = (frame) => sampleAt(scene, shaken, frame).camera;
expect("sampleAt lays the drift on every sampled frame (preview and export)", at(10).yaw !== still.yaw && Math.abs(at(10).pos.x - still.pos.x) <= handheld.posM);
expect("sampleAt: the same frame twice is the same picture", JSON.stringify(at(33)) === JSON.stringify(at(33)));
expect("withHandheld adds roll on top of the camera's own", withHandheld({ ...still, rollDeg: 2 }, handheld, 12).rollDeg !== 2);

// --- action pan: a whip onto the subject, then a hold, and the prompt says so
const pan = plan("actionPan");
expect("action pan: 8 frames of whip, then a hold", pan.keys[1].frame === 8 && pan.keys[0].ease === "easeIn" && pan.hints.includes("motion blur"));
const app = { shotFramingAtFrame: () => null, cameraSubjectsAt: () => [A], filmback: FF, fps: 24, aspect: "16:9" };
const panFacts = shotCameraPromptFacts(app, { ...shot, camera: { mode: "keys" }, cameraKeys: pan.keys });
const panText = buildCameraPrompt(panFacts).text;
expect("prompt: the action pan reads as a whip pan with motion blur", panFacts.moves[0].whip && panText.includes("a whip pan to the right, fast enough to motion-blur the frame"), panText);
const handText = buildCameraPrompt(shotCameraPromptFacts(app, { ...shaken, name: "H" })).text;
expect("prompt: a handheld shot says so, with its size", handText.includes("Handheld: a noticeable handheld drift (about 0.5 degrees and 2 cm)"), handText);
expect("prompt: a slow pan is still a pan, not a whip", !buildCameraPrompt(shotCameraPromptFacts(app, { ...shot, camera: { mode: "keys" }, cameraKeys: [{ frame: 0, framing: still }, { frame: 71, framing: { ...still, yaw: 0.5 } }] })).text.includes("whip"));

if (failed) { console.error(`${failed} failed`); process.exit(1); }
