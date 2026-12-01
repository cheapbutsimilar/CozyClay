// A BVH clip retargeted onto a Studio rig (X Bot / Y Bot, x-bot-tpose.json's shape) as the raw take motion.v4.install
// installs (motion-v4/track/codec.js): local rotations of every rig bone and the Hips position in metres, at 24 fps.
// ROADMAP_FORK.md A1. Pure: no three.js, no DOM.
//
// The method is the world delta from rest, as lowvis's clipTrack plays a clip (lowvis/studio/take.js): a mapped bone
// turns in the world by what its source joint turned since the source's rest, on top of the rig's own rest. Two fixes
// make a file from another tool land on the rig:
// - facing: the source's rest is turned about +Y so it faces the way the rig faces (its left hip on the rig's left);
// - rest alignment: a limb whose rest points elsewhere (an A-pose file on the T-pose rig) gets the swing that lays the
//   rig's rest bone along the source's, so the arms hang where the file's hang instead of 45 degrees off.
// Sizes: the Hips path is scaled by the ratio of the two hip heights, so a 1.8 m performer walks the rig's stride.
import { qAxisAngle, qConj, qMul, qRotate } from "../lowvis/rig17.js";
import { bvhWorld } from "./bvh.js";
import { mapBones } from "./bone-map.js";
import { qFromUnitVectors, qNormalize, qSlerp, vNormalize, vSub } from "./quat.js";

export const TAKE_FPS = 24;
const CM = 0.01;
// limb -> the joint its bone points at: the pairs whose rest direction is aligned
const ALIGN = { LeftShoulder: "LeftArm", LeftArm: "LeftForeArm", LeftForeArm: "LeftHand", RightShoulder: "RightArm", RightArm: "RightForeArm",
	RightForeArm: "RightHand", LeftUpLeg: "LeftLeg", LeftLeg: "LeftFoot", LeftFoot: "LeftToeBase", RightUpLeg: "RightLeg", RightLeg: "RightFoot",
	RightFoot: "RightToeBase", Neck: "Head" };

const horizontal = (v) => vNormalize([v[0], 0, v[2]]);
/** The way a body faces at rest: across its hips (left minus right) crossed with up. */
const facingOf = (left, right) => { const l = vSub(left, right); return horizontal([-l[2], 0, l[0]]); }; // (left - right) x up
/** The turn about +Y that takes `from` onto `to` (an angle, radians), the sign from (from x to) . up. */
const yawBetween = (from, to) => Math.atan2(from[2] * to[0] - from[0] * to[2], from[0] * to[0] + from[2] * to[2]);

/**
 * @param {ReturnType<import("./bvh.js").parseBvh>} bvh
 * @param {{ model: string, bones: Array<{ name: string, parent: number, localQuat: number[], worldQuat: number[], worldPos: number[] }> }} rig
 * @param {{ preset?: "mixamo"|"heuristic", trim?: [number, number] }} [options]  trim: first and last source frame
 * @returns {{ take: { rig: string, frameCount: number, bones: string[], rot: Float32Array, hips: Float32Array, objects: {} },
 *   report: { preset: string, map: Record<string, number>, missing: string[], sourceFrames: number, sourceFps: number, frames: number, seconds: number, scale: number } }}
 */
export function retargetBvh(bvh, rig, { preset = "heuristic", trim = null } = {}) {
	const { map, missing } = mapBones(bvh.joints, { preset });
	if (missing.length) throw Object.assign(new Error(`The file has no joint for ${missing.join(", ")}`), { code: "UNMAPPED", missing });
	const byName = Object.fromEntries(rig.bones.map((bone, index) => [bone.name, index]));
	const rest = bvhWorld(bvh, null);
	const srcAt = (name) => rest.positions[map[name]];
	// facing: turn the source about +Y so its rest faces the rig's
	const rigPos = (name) => rig.bones[byName[name]].worldPos.map((v) => v * CM);
	const srcFacing = facingOf(srcAt("LeftUpLeg"), srcAt("RightUpLeg")), rigFacing = facingOf(rigPos("LeftUpLeg"), rigPos("RightUpLeg"));
	// the source onto the rig, not the other way round: a quarter-turn source (+X facing) must come back -90, and the
	// 180-degree case alone cannot tell the two signs apart
	const fix = qAxisAngle([0, 1, 0], yawBetween(srcFacing, rigFacing)), fixInv = qConj(fix);
	// size: hip height over the lowest rest joint, the file's against the rig's
	const floor = Math.min(...rest.positions.map((p) => p[1]));
	const rigFloor = Math.min(...rig.bones.map((bone) => bone.worldPos[1] * CM));
	const scale = (rigPos("Hips")[1] - rigFloor) / Math.max(srcAt("Hips")[1] - floor, 1e-6);
	// rest alignment per mapped limb, in the rig's world
	const align = new Map();
	for (const [bone, child] of Object.entries(ALIGN)) {
		if (map[bone] === undefined || map[child] === undefined || byName[bone] === undefined || byName[child] === undefined) continue;
		const src = vNormalize(qRotate(fix, vSub(srcAt(child), srcAt(bone))));
		const dst = vNormalize(vSub(rigPos(child), rigPos(bone)));
		align.set(byName[bone], qFromUnitVectors(dst, src));
	}
	const source = Object.fromEntries(Object.entries(map).map(([name, index]) => [byName[name], index]));
	// frames: the trimmed source range, resampled to 24 fps
	const last = bvh.frames.length - 1, first = Math.max(0, Math.min(last, trim?.[0] ?? 0)), end = Math.max(first, Math.min(last, trim?.[1] ?? last));
	const seconds = (end - first) * bvh.dt, F = Math.max(1, Math.floor(seconds * TAKE_FPS + 1e-6) + 1), B = rig.bones.length;
	const rot = new Float32Array(F * B * 4), hips = new Float32Array(F * 3), cache = new Map();
	const worldAt = (k) => { if (!cache.has(k)) cache.set(k, bvhWorld(bvh, k)); return cache.get(k); };
	const origin = worldAt(first).positions[map.Hips];
	for (let f = 0; f < F; f += 1) {
		const u = first + (f / TAKE_FPS) / bvh.dt, lo = Math.min(end, Math.floor(u)), hi = Math.min(end, lo + 1), t = u - lo;
		const a = worldAt(lo), b = worldAt(hi), world = new Array(B);
		for (let k = 0; k < B; k += 1) {
			const bone = rig.bones[k], j = source[k];
			if (j === undefined) world[k] = bone.parent < 0 ? bone.worldQuat : qMul(world[bone.parent], bone.localQuat);
			else {
				// the joint's turn since rest (rest world rotations are identity in BVH), seen in the rig's facing
				const delta = qMul(qMul(fix, qSlerp(a.quats[j], b.quats[j], t)), fixInv);
				world[k] = qNormalize(qMul(qMul(delta, align.get(k) ?? [0, 0, 0, 1]), bone.worldQuat));
			}
			const local = bone.parent < 0 ? world[k] : qNormalize(qMul(qConj(world[bone.parent]), world[k]));
			rot.set(local, (f * B + k) * 4);
		}
		const pa = a.positions[map.Hips], pb = b.positions[map.Hips];
		const p = [0, 1, 2].map((axis) => pa[axis] + (pb[axis] - pa[axis]) * t);
		const moved = qRotate(fix, [p[0] - origin[0], p[1] - floor, p[2] - origin[2]]);
		hips.set([moved[0] * scale, moved[1] * scale, moved[2] * scale], f * 3);
	}
	return {
		take: { rig: rig.model, frameCount: F, bones: rig.bones.map((bone) => bone.name), rot, hips, objects: {} },
		report: { preset, map, missing, sourceFrames: end - first + 1, sourceFps: Math.round((1 / bvh.dt) * 100) / 100, frames: F, seconds: Math.round(seconds * 100) / 100, scale },
	};
}
