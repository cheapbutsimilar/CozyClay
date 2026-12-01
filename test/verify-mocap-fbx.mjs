// Mocap from an .fbx (src/mocap/anim-file.js, src/mocap/anim-skeleton.js; ROADMAP_FORK.md A1 / #15): three's FBXLoader
// reads the file, its clip is sampled at 24 fps and put in parseBvh's shape, and the BVH path (guessPreset, retargetBvh,
// groundSnap, mocapTake) does the rest. The fixture walk.fbx carries walk.bvh's walk on bones with rest rotations of
// their own (PreRotation), "mixamorig:" names and centimetres, so the two files must give one take.
import { readFileSync } from "node:fs";
import { bvhFromPoses, eulerZXY } from "../src/mocap/anim-skeleton.js";
import { bvhWorld } from "../src/mocap/bvh.js";
import { guessPreset, mapBones } from "../src/mocap/bone-map.js";
import { readAnimFile } from "../src/mocap/anim-file.js";
import { mocapTake } from "../src/mocap/import-take.js";
import { qAxisAngle, qMul } from "../src/lowvis/rig17.js";
import { makeWalkFbx } from "../tools/mocap/make-walk-fbx.mjs";

let failed = 0;
const expect = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok || !detail ? "" : ` — ${detail}`}`); if (!ok) failed += 1; };
const bytes = (name) => { const b = readFileSync(new URL(`./fixtures/mocap/${name}`, import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
const angle = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]))) * (180 / Math.PI);
const close = (a, b, eps) => a.every((v, k) => Math.abs(v - b[k]) < eps);

// --- the pure half: Z X Y angles and the BVH shape of a posed skeleton
const turns = [[0.3, -1.1, 2.4], [1.2, 0.2, -0.4], [-2.9, 1.5, 0.7], [0, Math.PI / 2, 0.5]];
const zxy = ([z, x, y]) => qMul(qMul(qAxisAngle([0, 0, 1], z), qAxisAngle([1, 0, 0], x)), qAxisAngle([0, 1, 0], y));
expect("eulerZXY gives back the rotation, the X = 90 degree lock too", turns.every((t) => angle(zxy(eulerZXY(zxy(t)).map((d) => (d * Math.PI) / 180)), zxy(t)) < 1e-4));
{
	// two joints whose rest is turned (as a modelling tool's bones are): the child moves off its parent in frame 1
	const restQ = [qAxisAngle([1, 0, 0], 0.7), qAxisAngle([0, 0, 1], -1.2)], turn = qAxisAngle([0, 1, 0], 0.5);
	const poses = { joints: [{ name: "Hips", parent: -1 }, { name: "Spine", parent: 0 }], fps: 24,
		rest: { quats: restQ, positions: [[0, 100, 0], [0, 110, 0]] },
		frames: [{ quats: restQ, positions: [[0, 100, 0], [0, 110, 0]] }, { quats: restQ.map((q) => qMul(turn, q)), positions: [[5, 100, 2], [5, 115, 2]] }] };
	const shaped = bvhFromPoses(poses), rest = bvhWorld(shaped, null), moved = bvhWorld(shaped, 1);
	expect("rest is the identity at the file's rest places, as a BVH's", rest.quats.every((q) => angle(q, [0, 0, 0, 1]) < 1e-9) && close(rest.positions[1], [0, 110, 0], 1e-9));
	expect("a frame is the turn since rest, the joints where the file puts them", moved.quats.every((q) => angle(q, turn) < 1e-4) && close(moved.positions[0], [5, 100, 2], 1e-9) && close(moved.positions[1], [5, 115, 2], 1e-6));
	expect("only a joint that moves on its parent gets position channels", shaped.joints[0].channels.length === 6 && shaped.joints[1].channels.length === 6 && bvhFromPoses({ ...poses, frames: [poses.frames[0]] }).joints[1].channels.length === 3);
	let refused = null;
	try { bvhFromPoses({ ...poses, joints: [{ name: "Spine", parent: 1 }, { name: "Hips", parent: -1 }] }); } catch (error) { refused = error; }
	expect("a joint list out of order is refused", refused instanceof Error);
}

// --- the file
const fixture = bytes("walk.fbx");
expect("the fixture is what tools/mocap/make-walk-fbx.mjs writes", Buffer.from(makeWalkFbx()).equals(Buffer.from(fixture)));
const file = await readAnimFile(fixture, "fbx");
expect("one Mixamo take, keys at 30 fps, 3.3 s", file.clips.length === 1 && file.clips[0].name === "mixamo.com" && file.clips[0].keyFps === 30 && file.clips[0].seconds === 3.3);
const clip = file.bvh(0);
expect("22 joints, root first, names as FBXLoader leaves them (mixamorigHips)", file.joints === 22 && clip.joints.length === 22 && clip.joints[0].name === "mixamorigHips" && clip.joints[0].parent === -1);
expect("sampled at 24 fps: 80 frames", clip.frames.length === 80 && Math.abs(clip.dt - 1 / 24) < 1e-12);
expect("the Mixamo preset is guessed without the colon, and with a numbered prefix", guessPreset(clip.joints) === "mixamo"
	&& mapBones(clip.joints.map((joint) => ({ ...joint, name: joint.name.replace("mixamorig", "mixamorig1:") })), { preset: "mixamo" }).missing.length === 0
	&& mapBones(clip.joints.map((joint) => ({ ...joint, name: joint.name.replace("mixamorig", "mixamorig2") }))).missing.length === 0);
expect("a clip is sampled once", file.bvh(0) === clip);

// --- the take: the same as the BVH's
const fromFbx = mocapTake(clip, "x-bot-tpose"), fromBvh = mocapTake(readFileSync(new URL("./fixtures/mocap/walk.bvh", import.meta.url), "utf8"), "x-bot-tpose");
let hips = 0, turn = 0;
for (let f = 0; f < fromBvh.take.frameCount; f += 1) hips = Math.max(hips, Math.hypot(...[0, 1, 2].map((a) => fromFbx.take.hips[f * 3 + a] - fromBvh.take.hips[f * 3 + a])));
for (let k = 0; k < fromBvh.take.rot.length; k += 4) turn = Math.max(turn, angle(fromFbx.take.rot.subarray(k, k + 4), fromBvh.take.rot.subarray(k, k + 4)));
expect("as long as the BVH take", fromFbx.take.frameCount === fromBvh.take.frameCount && fromFbx.report.frames === 80 && fromFbx.report.totalFrames === 80);
expect("pelvis within 2 cm of the BVH take on every frame", hips < 0.02, `${(hips * 100).toFixed(3)} cm`);
expect("every bone within half a degree of the BVH take", turn < 0.5, `${turn.toFixed(3)} deg`);
expect("cm: the hip height scale matches the BVH's (both in cm)", Math.abs(fromFbx.report.scale - fromBvh.report.scale) / fromBvh.report.scale < 1e-4);
const slide = Math.max(fromFbx.report.slide.left.max, fromFbx.report.slide.right.max);
expect("ground snap: the clip moved onto the floor once, feet slide at most 0.05 m/frame", Math.abs(fromFbx.report.offset - fromBvh.report.offset) < 0.005 && slide <= 0.05, `${slide}`);
const trimmed = mocapTake(clip, "y-bot-tpose", { trim: [24, 47], snap: false });
expect("trim and the Y Bot rig take a file's clip as a BVH's", trimmed.take.rig === "y-bot-tpose" && trimmed.report.frames === 24 && trimmed.report.offset === 0);

// --- files that are not mocap
const refusal = async (buffer, format) => { try { await readAnimFile(buffer, format); return null; } catch (error) { return error.code; } };
expect("a file that is not an FBX is refused as unreadable", (await refusal(new TextEncoder().encode("not an fbx").buffer, "fbx")) === "UNREADABLE");

console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
