// Mocap from a .glb (src/mocap/anim-file.js; ROADMAP_FORK.md A1 / #15): three's GLTFLoader reads a skinned glTF, the
// chosen clip goes the BVH path. The fixture walk.glb carries walk.bvh's walk under an armature scaled 0.01 and turned
// to face -Z, with a second clip, so units, facing, the armature and the clip choice are all exercised. The panel loads
// all of this on demand: neither it nor anim-file.js imports a loader statically.
import { readFileSync } from "node:fs";
import { readAnimFile } from "../src/mocap/anim-file.js";
import { mocapTake } from "../src/mocap/import-take.js";
import { makeWalkGlb } from "../tools/mocap/make-walk-glb.mjs";

let failed = 0;
const expect = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok || !detail ? "" : ` — ${detail}`}`); if (!ok) failed += 1; };
const bytes = (name) => { const b = readFileSync(new URL(`./fixtures/mocap/${name}`, import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
const source = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
const angle = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]))) * (180 / Math.PI);

const fixture = bytes("walk.glb");
expect("the fixture is what tools/mocap/make-walk-glb.mjs writes", Buffer.from(makeWalkGlb()).equals(Buffer.from(fixture)));
const file = await readAnimFile(fixture, "glb");
expect("two clips listed by name: walk (30 fps keys, 3.3 s) and idle (1 s)", file.clips.map((clip) => clip.name).join() === "walk,idle"
	&& file.clips[0].keyFps === 30 && file.clips[0].seconds === 3.3 && file.clips[1].seconds === 1);
const walk = file.bvh(0), idle = file.bvh(1);
expect("the skin's 22 bones are the joints; the armature and the mesh are not", file.joints === 22 && walk.joints[0].name === "mixamorigHips" && !walk.joints.some((joint) => /Armature|Body/.test(joint.name)));
expect("metres: the armature's 0.01 scale is in the rest places (hips 0.95 m up)", Math.abs(walk.joints[0].offset[1] - 0.95) < 1e-4);
expect("facing -Z: the left hip sits on -X", walk.joints.find((joint) => joint.name === "mixamorigLeftUpLeg").offset[0] < 0);

// --- the walk: the same take as the BVH's, though the file is in metres and faces the other way
const fromGlb = mocapTake(walk, "x-bot-tpose"), fromBvh = mocapTake(readFileSync(new URL("./fixtures/mocap/walk.bvh", import.meta.url), "utf8"), "x-bot-tpose");
let hips = 0, turn = 0;
for (let f = 0; f < fromBvh.take.frameCount; f += 1) hips = Math.max(hips, Math.hypot(...[0, 1, 2].map((a) => fromGlb.take.hips[f * 3 + a] - fromBvh.take.hips[f * 3 + a])));
for (let k = 0; k < fromBvh.take.rot.length; k += 4) turn = Math.max(turn, angle(fromGlb.take.rot.subarray(k, k + 4), fromBvh.take.rot.subarray(k, k + 4)));
expect("80 frames at 24 fps, Mixamo preset", fromGlb.report.frames === 80 && fromGlb.report.preset === "mixamo");
expect("pelvis within 2 cm of the BVH take on every frame (root motion forward, as the BVH's)", hips < 0.02 && fromGlb.take.hips[79 * 3 + 2] > 0.3, `${(hips * 100).toFixed(3)} cm`);
expect("every bone within half a degree of the BVH take", turn < 0.5, `${turn.toFixed(3)} deg`);
const slide = Math.max(fromGlb.report.slide.left.max, fromGlb.report.slide.right.max);
expect("feet slide at most 0.05 m/frame after the snap", slide <= 0.05, `${slide}`);

// --- the other clip
const held = mocapTake(idle, "x-bot-tpose");
let still = 0;
for (let f = 1; f < held.take.frameCount; f += 1) for (let k = 0; k < held.take.bones.length; k += 1) still = Math.max(still, angle(held.take.rot.subarray((f * 65 + k) * 4, (f * 65 + k) * 4 + 4), held.take.rot.subarray(k * 4, k * 4 + 4)));
expect("the idle clip: 1 s is 25 frames, a held pose", idle.frames.length === 25 && held.report.frames === 25 && still < 0.1, `${still} deg`);
expect("sampling one clip leaves the other as it was", mocapTake(file.bvh(0), "x-bot-tpose").take.hips.every((v, k) => v === fromGlb.take.hips[k]));

// --- files that are not mocap
const refusal = async (buffer) => { try { await readAnimFile(buffer, "glb"); return null; } catch (error) { return error.code; } };
const json = (doc) => { const text = new TextEncoder().encode(JSON.stringify(doc)); return text.buffer; };
expect("a glTF with nodes but no skeleton is refused", (await refusal(json({ asset: { version: "2.0" }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: "Box" }] }))) === "NO_SKELETON");
expect("a file that is not a glTF is refused as unreadable", (await refusal(new TextEncoder().encode("nope").buffer)) === "UNREADABLE");

// --- loaded on demand
const panel = source("panels/MocapImportPanel.jsx"), reader = source("mocap/anim-file.js");
expect("the panel imports the reader dynamically", /import\(\s*["']\.\.\/mocap\/anim-file\.js["']\s*\)/.test(panel) && !/^import[^\n]*anim-file/m.test(panel));
expect("the reader imports FBXLoader and GLTFLoader dynamically", /import\(\s*"three\/examples\/jsm\/loaders\/FBXLoader\.js"\s*\)/.test(reader)
	&& /import\(\s*"three\/examples\/jsm\/loaders\/GLTFLoader\.js"\s*\)/.test(reader) && !/^import[^\n]*Loader\.js/m.test(reader));

console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
