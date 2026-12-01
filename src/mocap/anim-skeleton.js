// A skeleton and its sampled poses from an .fbx / .glb (mocap/anim-file.js reads them with three.js) in the shape
// parseBvh answers, so guessPreset, retargetBvh, groundSnap and mocapTake take the file unchanged (ROADMAP_FORK.md A1,
// #15). Pure: no three.js, no DOM.
//
// BVH's convention is the target: at rest every joint has the identity world rotation and stands at its OFFSET. A file
// joint's rest world rotation is anything (a bone's own axes, an FBX PreRotation, an armature turned or scaled), so a
// frame is written as the joint's turn since rest: delta = world(f) * world(rest)^-1, and the BVH local rotation is
// delta(parent)^-1 * delta. Rest offsets are the world rest positions minus the parent's. Then bvhWorld(frame) gives back
// world(f) * world(rest)^-1 and the joint's true world position, which is all retargetBvh reads.
//   Root: its position channels are the world position (BVH root channels replace the OFFSET). A non-root joint gets
//   position channels too, but only when its place on its parent moves in the clip (a translated Hips under a Root bone).
//   Rotation channels are Z X Y (R = Rz * Rx * Ry), the order bvh.js reads; any rotation has such angles.
import { qConj, qMul, qRotate } from "../lowvis/rig17.js";

const DEG = 180 / Math.PI;
const ROT = ["Zrotation", "Xrotation", "Yrotation"];
const POS = ["Xposition", "Yposition", "Zposition"];
const MOVES = 1e-5; // a joint's place on its parent that changes by more than this share of the skeleton's size

/** Z, X, Y angles in degrees of a unit quaternion [x, y, z, w], for R = Rz * Rx * Ry (three.js Euler order "ZXY"). */
export function eulerZXY(q) {
	const [x, y, z, w] = q;
	const m12 = 2 * (x * y - z * w), m22 = 1 - 2 * (x * x + z * z), m32 = 2 * (y * z + x * w);
	const m31 = 2 * (x * z - y * w), m33 = 1 - 2 * (x * x + y * y), m11 = 1 - 2 * (y * y + z * z), m21 = 2 * (x * y + z * w);
	const ax = Math.asin(Math.max(-1, Math.min(1, m32)));
	if (Math.abs(m32) < 0.9999999) return [Math.atan2(-m12, m22) * DEG, ax * DEG, Math.atan2(-m31, m33) * DEG];
	return [Math.atan2(m21, m11) * DEG, ax * DEG, 0];
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

/**
 * @param {{ joints: Array<{ name: string, parent: number }>, rest: { quats: number[][], positions: number[][] },
 *   frames: Array<{ quats: number[][], positions: number[][] }>, fps: number }} poses
 *   joints in parent-before-child order, one root; rest and every frame in the same world (Y up), any unit
 * @returns {ReturnType<import("./bvh.js").parseBvh>}
 */
export function bvhFromPoses({ joints, rest, frames, fps }) {
	if (!joints.length || joints[0].parent !== -1 || joints.some((joint, k) => k > 0 && !(joint.parent >= 0 && joint.parent < k))) {
		throw new Error("bvhFromPoses: joints need one root first and every parent before its children");
	}
	if (!frames.length || !(fps > 0)) throw new Error("bvhFromPoses: no frames");
	const restInv = rest.quats.map(qConj);
	const offsets = joints.map((joint, k) => (joint.parent < 0 ? rest.positions[k] : sub(rest.positions[k], rest.positions[joint.parent])));
	const deltas = frames.map((frame) => frame.quats.map((q, k) => qMul(q, restInv[k])));
	// a joint's place on its parent at frame f, in the parent's rest-aligned axes (what a BVH OFFSET plus a shift means)
	const placeAt = (f, k) => qRotate(qConj(deltas[f][joints[k].parent]), sub(frames[f].positions[k], frames[f].positions[joints[k].parent]));
	const size = Math.max(1e-9, ...rest.positions.flatMap((p) => p.map(Math.abs)));
	const moves = joints.map((joint, k) => joint.parent < 0
		|| frames.some((_, f) => Math.max(...sub(placeAt(f, k), offsets[k]).map(Math.abs)) > MOVES * size));
	const channels = joints.map((_, k) => (moves[k] ? [...POS, ...ROT] : [...ROT]));
	const rows = frames.map((frame, f) => joints.flatMap((joint, k) => {
		const local = joint.parent < 0 ? deltas[f][k] : qMul(qConj(deltas[f][joint.parent]), deltas[f][k]);
		const angles = eulerZXY(local);
		if (!moves[k]) return angles;
		const place = joint.parent < 0 ? frame.positions[k] : sub(placeAt(f, k), offsets[k]);
		return [...place, ...angles];
	}));
	return {
		joints: joints.map((joint, k) => ({ name: joint.name, parent: joint.parent, offset: offsets[k], channels: channels[k], end: null })),
		frames: rows,
		dt: 1 / fps,
		channelCount: channels.reduce((sum, list) => sum + list.length, 0),
	};
}
