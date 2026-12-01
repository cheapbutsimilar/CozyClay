// BVH motion capture files (ROADMAP_FORK.md A1): the hierarchy, its channels and the motion, then the world rotation and
// position of every joint at rest and at a frame. Pure: no three.js, no DOM, no node:*; quaternions are [x, y, z, w].
// A BVH rest pose is every rotation channel at zero: the joints stand at their OFFSETs with identity world rotations.
// Rotation channels apply in the order they are listed (ZXY: R = Rz * Rx * Ry), the convention every exporter uses.
import { qAxisAngle, qMul, qRotate } from "../lowvis/rig17.js";

const DEG = Math.PI / 180;
const AXES = { X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1] };
const CHANNEL = /^(X|Y|Z)(position|rotation)$/;

class BvhError extends Error {
	constructor(message, line) {
		super(line ? `BVH line ${line}: ${message}` : `BVH: ${message}`);
		this.name = "BvhError";
		this.line = line ?? null;
	}
}

/**
 * Parse BVH text.
 * @returns {{ joints: Array<{ name: string, parent: number, offset: number[], channels: string[], end: number[]|null }>,
 *   frames: number[][], dt: number, channelCount: number }}
 */
export function parseBvh(text) {
	if (typeof text !== "string" || !text.trim()) throw new BvhError("the file is empty");
	const lines = text.split(/\r?\n/), joints = [], stack = [];
	let i = 0, channelCount = 0;
	while (i < lines.length && !lines[i].trim()) i += 1;
	if (lines[i]?.trim() !== "HIERARCHY") throw new BvhError("expected HIERARCHY", i + 1);
	for (i += 1; i < lines.length; i += 1) {
		const line = lines[i].trim(), at = i + 1;
		if (!line) continue;
		if (line.startsWith("MOTION")) break;
		let match;
		if ((match = /^(ROOT|JOINT)\s+(.+)$/.exec(line))) {
			if (match[1] === "ROOT" && joints.length) throw new BvhError("only one ROOT is supported", at);
			joints.push({ name: match[2].trim(), parent: stack.findLast((entry) => entry >= 0) ?? -1, offset: [0, 0, 0], channels: [], end: null });
			stack.push(joints.length - 1);
		} else if (/^End\s+Site/i.test(line)) stack.push(-2);
		else if (line === "{") continue;
		else if (line === "}") {
			if (!stack.length) throw new BvhError("unbalanced }", at);
			stack.pop();
		} else if ((match = /^OFFSET\s+(.+)$/.exec(line))) {
			const offset = match[1].trim().split(/\s+/).map(Number);
			if (offset.length !== 3 || offset.some((value) => !Number.isFinite(value))) throw new BvhError("OFFSET needs three numbers", at);
			const top = stack.at(-1);
			if (top >= 0) joints[top].offset = offset;
			else if (top === -2) joints[stack.findLast((entry) => entry >= 0)].end = offset;
		} else if ((match = /^CHANNELS\s+(\d+)\s*(.*)$/.exec(line))) {
			const names = match[2].trim().split(/\s+/).filter(Boolean);
			if (names.length !== Number(match[1]) || names.some((name) => !CHANNEL.test(name))) throw new BvhError("CHANNELS count or names do not match", at);
			joints[stack.at(-1)].channels = names;
			channelCount += names.length;
		} else throw new BvhError(`unexpected "${line.slice(0, 40)}"`, at);
	}
	if (!joints.length) throw new BvhError("no ROOT joint");
	if (stack.length) throw new BvhError("the hierarchy is not closed");
	const frameLine = lines[i + 1] ?? "", timeLine = lines[i + 2] ?? "";
	const count = Number(/^\s*Frames:\s*(\d+)/i.exec(frameLine)?.[1]), dt = Number(/^\s*Frame\s+Time:\s*([\d.eE+-]+)/i.exec(timeLine)?.[1]);
	if (!Number.isInteger(count) || count < 1) throw new BvhError("expected Frames: <count>", i + 2);
	if (!(dt > 0)) throw new BvhError("expected Frame Time: <seconds>", i + 3);
	const frames = [];
	for (let k = 0; k < count; k += 1) {
		const at = i + 4 + k, row = (lines[at - 1] ?? "").trim().split(/\s+/).map(Number);
		if (row.length !== channelCount || row.some((value) => !Number.isFinite(value))) throw new BvhError(`frame ${k + 1} has ${row.length} values, expected ${channelCount}`, at);
		frames.push(row);
	}
	return { joints, frames, dt, channelCount };
}

/**
 * World rotations and positions of every joint: at rest (frame = null, every rotation zero) or at a frame.
 * @returns {{ quats: number[][], positions: number[][] }}  in the file's own units and axes
 */
export function bvhWorld(bvh, frame = null) {
	const row = frame === null ? null : bvh.frames[Math.max(0, Math.min(bvh.frames.length - 1, frame))];
	const quats = [], positions = [];
	let k = 0;
	bvh.joints.forEach((joint, index) => {
		let local = [0, 0, 0, 1];
		const offset = [...joint.offset];
		for (const channel of joint.channels) {
			const value = row ? row[k] : 0;
			k += 1;
			if (channel.endsWith("position")) {
				// A translation channel never drops the rest OFFSET. On the root its values are the joint's place itself
				// (Mixamo, CMU and Rokoko all write them so, the rest standing at its OFFSET), so they replace it; on any
				// other joint they are a shift on the OFFSET, so a written zero leaves the joint on its bone vector instead
				// of collapsing it onto its parent.
				const axis = "XYZ".indexOf(channel[0]);
				if (row) offset[axis] = joint.parent < 0 ? value : joint.offset[axis] + value;
			} else local = qMul(local, qAxisAngle(AXES[channel[0]], value * DEG));
		}
		if (joint.parent < 0) {
			quats[index] = local;
			positions[index] = offset;
		} else {
			const parentQuat = quats[joint.parent], moved = qRotate(parentQuat, offset), base = positions[joint.parent];
			quats[index] = qMul(parentQuat, local);
			positions[index] = [base[0] + moved[0], base[1] + moved[1], base[2] + moved[2]];
		}
	});
	return { quats, positions };
}

/** The point a joint's bone points at in the world (its first child, else its End Site), or null for none. */
export function bvhBoneEnd(bvh, world, index) {
	const child = bvh.joints.findIndex((joint) => joint.parent === index);
	if (child >= 0) return world.positions[child];
	const end = bvh.joints[index].end;
	if (!end) return null;
	const moved = qRotate(world.quats[index], end), base = world.positions[index];
	return [base[0] + moved[0], base[1] + moved[1], base[2] + moved[2]];
}
