// The walk of test/fixtures/mocap/walk.bvh (make-walk-bvh.mjs) as a rigged skeleton would carry it, for the .fbx and
// .glb fixture writers (#15). A modelling tool's bones do not stand at the identity like a BVH's: here each bone's rest
// world rotation turns +Y onto the bone (toward its first child, or its End Site) with a twist of its own, the way
// Blender and Maya orient bones. Every frame's world pose is the BVH's: world(f) = bvhDelta(f) * rest, and the joints
// stand where the BVH puts them. So the three files hold one motion and must import to one take.
import { parseBvh, bvhWorld } from "../../src/mocap/bvh.js";
import { qAxisAngle, qConj, qMul, qRotate } from "../../src/lowvis/rig17.js";
import { qFromUnitVectors, vNormalize, vSub } from "../../src/mocap/quat.js";
import { makeWalkBvh } from "./make-walk-bvh.mjs";

export const SOURCE_FPS = 30;

/**
 * @returns {{ names: string[], parents: number[], rest: { quats: number[][], positions: number[][] },
 *   frames: Array<{ quats: number[][], positions: number[][] }> }}  world poses in cm, Y up, facing +Z
 */
export function walkPoses() {
	const bvh = parseBvh(makeWalkBvh()), base = bvhWorld(bvh, null);
	const restQuats = bvh.joints.map((joint, k) => {
		const child = bvh.joints.findIndex((other) => other.parent === k);
		const dir = child >= 0 ? vSub(base.positions[child], base.positions[k]) : joint.end ?? [0, 1, 0];
		// a bone's own twist: 17 degrees times its index about its length, so no two bones share axes
		return qMul(qFromUnitVectors([0, 1, 0], vNormalize(dir)), qAxisAngle([0, 1, 0], (17 * k * Math.PI) / 180));
	});
	const frames = bvh.frames.map((_, f) => {
		const world = bvhWorld(bvh, f);
		return { quats: world.quats.map((delta, k) => qMul(delta, restQuats[k])), positions: world.positions };
	});
	return { names: bvh.joints.map((joint) => joint.name), parents: bvh.joints.map((joint) => joint.parent), rest: { quats: restQuats, positions: base.positions }, frames };
}

/** A joint's local rotation and position under its parent (the root: under the skeleton's container) in a world pose. */
export function localOf(pose, parents, k) {
	const p = parents[k];
	if (p < 0) return { quat: pose.quats[k], position: pose.positions[k] };
	const inv = qConj(pose.quats[p]);
	return { quat: qMul(inv, pose.quats[k]), position: qRotate(inv, vSub(pose.positions[k], pose.positions[p])) };
}
