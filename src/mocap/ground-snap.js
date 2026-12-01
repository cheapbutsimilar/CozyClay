// Ground snap and foot-slide measure for a retargeted take (ROADMAP_FORK.md A1). Pure.
// FK of the rig (x-bot-tpose.json's shape: local positions in cm, local rotations) at a frame gives every bone in the
// world. A foot touches the floor where its ankle, ball or toe tip comes down to the height it has at rest (the rig's rest
// stands flat on y = 0), so the clearance of a foot is the least of those three over their rest heights.
// Snap is global: the whole take moves up or down once, so the lowest foot of the clip lands on the floor and a jump
// stays a jump. Slide: while a foot stays within CONTACT_M of the floor on two frames in a row, how far its ball moved
// along the floor between them, in metres per frame (0 for a planted foot).
import { qMul, qRotate } from "../lowvis/rig17.js";

const CM = 0.01;
export const CONTACT_M = 0.02;
const FEET = { left: ["LeftFoot", "LeftToeBase", "LeftToe_End"], right: ["RightFoot", "RightToeBase", "RightToe_End"] };

/** World positions (m) of every bone of `take` at frame f. */
export function takeWorldPositions(take, rig, f) {
	const B = rig.bones.length, quats = new Array(B), positions = new Array(B);
	rig.bones.forEach((bone, k) => {
		const i = (f * B + k) * 4, local = [take.rot[i], take.rot[i + 1], take.rot[i + 2], take.rot[i + 3]];
		if (bone.parent < 0) {
			quats[k] = local;
			positions[k] = [take.hips[f * 3], take.hips[f * 3 + 1], take.hips[f * 3 + 2]];
		} else {
			const moved = qRotate(quats[bone.parent], bone.localPos.map((v) => v * CM)), base = positions[bone.parent];
			quats[k] = qMul(quats[bone.parent], local);
			positions[k] = [base[0] + moved[0], base[1] + moved[1], base[2] + moved[2]];
		}
	});
	return positions;
}

function footIndices(rig) {
	const byName = Object.fromEntries(rig.bones.map((bone, index) => [bone.name, index]));
	return Object.fromEntries(Object.entries(FEET).map(([side, names]) => [side, names.map((name) => byName[name]).filter((index) => index !== undefined)]));
}

/** How high each foot is over the floor at every frame (m), and where its ball is. */
export function footTracks(take, rig) {
	const feet = footIndices(rig), restHeight = (k) => rig.bones[k].worldPos[1] * CM;
	const tracks = { left: [], right: [] };
	for (let f = 0; f < take.frameCount; f += 1) {
		const positions = takeWorldPositions(take, rig, f);
		for (const side of ["left", "right"]) {
			const joints = feet[side];
			tracks[side].push({ clearance: Math.min(...joints.map((k) => positions[k][1] - restHeight(k))), ball: positions[joints[1] ?? joints[0]] });
		}
	}
	return tracks;
}

/** Slide of each foot while planted: { left, right: { max, mean, planted } } in metres per frame. */
export function footSlide(take, rig, tracks = footTracks(take, rig)) {
	const out = {};
	for (const side of ["left", "right"]) {
		const steps = [];
		const track = tracks[side];
		for (let f = 1; f < track.length; f += 1) {
			if (track[f].clearance > CONTACT_M || track[f - 1].clearance > CONTACT_M) continue;
			steps.push(Math.hypot(track[f].ball[0] - track[f - 1].ball[0], track[f].ball[2] - track[f - 1].ball[2]));
		}
		out[side] = { max: steps.length ? Math.max(...steps) : 0, mean: steps.length ? steps.reduce((a, b) => a + b, 0) / steps.length : 0, planted: steps.length };
	}
	return out;
}

/**
 * Move the whole take so its lowest foot touches the floor; answer the snapped take and how it moved.
 * @returns {{ take: object, offset: number, lowest: number, slide: ReturnType<typeof footSlide> }}  offset: metres added to the Hips' height
 */
export function groundSnap(take, rig) {
	const before = footTracks(take, rig);
	const lowest = Math.min(...[...before.left, ...before.right].map((entry) => entry.clearance));
	const offset = Number.isFinite(lowest) ? -lowest : 0;
	const hips = Float32Array.from(take.hips);
	for (let f = 0; f < take.frameCount; f += 1) hips[f * 3 + 1] += offset;
	const snapped = { ...take, hips };
	const shift = (entry) => ({ ...entry, clearance: entry.clearance + offset, ball: [entry.ball[0], entry.ball[1] + offset, entry.ball[2]] });
	return { take: snapped, offset, lowest, slide: footSlide(snapped, rig, { left: before.left.map(shift), right: before.right.map(shift) }) };
}
