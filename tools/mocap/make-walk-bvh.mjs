#!/usr/bin/env node
// Writes test/fixtures/mocap/walk.bvh (ROADMAP_FORK.md A1): a small, made-up mocap clip the mocap tests read. An A-pose
// body (arms 45 degrees down, so rest alignment is exercised), cm, Y up, facing +Z, 30 fps, 100 frames:
//   0-59  marching in place: one thigh lifts at a time, the standing leg stays still (its foot does not slide);
//   60-89 a jump 40 cm forward: the hips rise 30 cm and both feet leave the floor;
//   90-99 standing still where it landed.
// names "mixamo" (the default, Mixamo's own joint names) or "cmu" (CMU-style names: LHipJoint, LowerBack, ...);
// facing +1 (+Z) or -1 (-Z, the whole body turned round). `node tools/mocap/make-walk-bvh.mjs` rewrites the fixture.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const NAMES = {
	mixamo: { Hips: "Hips", Spine: "Spine", Spine1: "Spine1", Spine2: "Spine2", Neck: "Neck", Head: "Head", LS: "LeftShoulder", LA: "LeftArm", LF: "LeftForeArm", LH: "LeftHand",
		RS: "RightShoulder", RA: "RightArm", RF: "RightForeArm", RH: "RightHand", LU: "LeftUpLeg", LL: "LeftLeg", LFt: "LeftFoot", LT: "LeftToeBase", RU: "RightUpLeg", RL: "RightLeg", RFt: "RightFoot", RT: "RightToeBase" },
	cmu: { Hips: "Hips", Spine: "LowerBack", Spine1: "Spine", Spine2: "Spine1", Neck: "Neck", Head: "Head", LS: "LeftShoulder", LA: "LeftArm", LF: "LeftForeArm", LH: "LeftHand",
		RS: "RightShoulder", RA: "RightArm", RF: "RightForeArm", RH: "RightHand", LU: "LeftUpLeg", LL: "LeftLeg", LFt: "LeftFoot", LT: "LeftToeBase", RU: "RightUpLeg", RL: "RightLeg", RFt: "RightFoot", RT: "RightToeBase" },
};
const A = 18.38; // 26 cm at 45 degrees
// [key, parent key, offset (x left, y up, z forward), end site]
const BONES = [
	["Hips", null, [0, 95, 0]], ["Spine", "Hips", [0, 10, 0]], ["Spine1", "Spine", [0, 10, 0]], ["Spine2", "Spine1", [0, 10, 0]],
	["Neck", "Spine2", [0, 15, 0]], ["Head", "Neck", [0, 10, 0], [0, 15, 0]],
	["LS", "Spine2", [6, 12, 0]], ["LA", "LS", [12, 0, 0]], ["LF", "LA", [A, -A, 0]], ["LH", "LF", [17.7, -17.7, 0], [6, -6, 0]],
	["RS", "Spine2", [-6, 12, 0]], ["RA", "RS", [-12, 0, 0]], ["RF", "RA", [-A, -A, 0]], ["RH", "RF", [-17.7, -17.7, 0], [-6, -6, 0]],
	["LU", "Hips", [9, -5, 0]], ["LL", "LU", [0, -42, 0]], ["LFt", "LL", [0, -40, 0]], ["LT", "LFt", [0, -8, 12], [0, 0, 6]],
	["RU", "Hips", [-9, -5, 0]], ["RL", "RU", [0, -42, 0]], ["RFt", "RL", [0, -40, 0]], ["RT", "RFt", [0, -8, 12], [0, 0, 6]],
];
const FRAMES = 100, ROOT = ["Xposition", "Yposition", "Zposition", "Zrotation", "Xrotation", "Yrotation"], JOINT = ["Zrotation", "Xrotation", "Yrotation"];

/** Joint rotations (degrees, [z, x, y]) and the root position at frame f, for a body facing +Z. */
function pose(f) {
	const rot = Object.fromEntries(BONES.map(([key]) => [key, [0, 0, 0]])), root = [0, 95, 0];
	if (f < 60) {
		const phase = (2 * Math.PI * f) / 30, left = Math.max(0, Math.sin(phase)), right = Math.max(0, -Math.sin(phase));
		// a thigh flexes forward (negative X), its knee folds back (positive X); the standing leg does not move
		rot.LU[1] = -45 * left; rot.LL[1] = 80 * left; rot.RU[1] = -45 * right; rot.RL[1] = 80 * right;
		rot.LA[1] = 20 * Math.sin(phase); rot.RA[1] = -20 * Math.sin(phase); rot.Spine1[2] = 5 * Math.sin(phase);
	} else if (f < 90) {
		const s = (f - 60) / 29, lift = Math.sin(Math.PI * s);
		root[1] = 95 + 30 * lift; root[2] = 40 * s;
		rot.LU[1] = rot.RU[1] = -25 * lift; rot.LL[1] = rot.RL[1] = 40 * lift; rot.LS[0] = 30 * lift; rot.RS[0] = -30 * lift;
	} else root[2] = 40;
	return { rot, root };
}

/** The clip as BVH text. */
export function makeWalkBvh({ names = "mixamo", facing = 1 } = {}) {
	const name = NAMES[names], flip = (v) => (facing < 0 ? [-v[0], v[1], -v[2]] : v), fmt = (v) => v.map((x) => +x.toFixed(4)).join(" ");
	const lines = ["HIERARCHY"];
	const children = (key) => BONES.filter(([, parent]) => parent === key);
	const write = ([key, parent, offset, end], depth) => {
		const pad = "\t".repeat(depth);
		lines.push(`${pad}${parent ? "JOINT" : "ROOT"} ${name[key]}`, `${pad}{`, `${pad}\tOFFSET ${fmt(flip(offset))}`, `${pad}\tCHANNELS ${parent ? 3 : 6} ${(parent ? JOINT : ROOT).join(" ")}`);
		for (const child of children(key)) write(child, depth + 1);
		if (end) lines.push(`${pad}\tEnd Site`, `${pad}\t{`, `${pad}\t\tOFFSET ${fmt(flip(end))}`, `${pad}\t}`);
		lines.push(`${pad}}`);
	};
	write(BONES[0], 0);
	lines.push("MOTION", `Frames: ${FRAMES}`, "Frame Time: 0.0333333");
	// the write order of the joints is the order of their channels in a frame
	const order = [];
	const walk = (key) => { order.push(key); for (const [child] of children(key)) walk(child); };
	walk("Hips");
	for (let f = 0; f < FRAMES; f += 1) {
		const { rot, root } = pose(f), values = [];
		// turned round: X and Z flip, so rotations about X and Z flip sign, rotations about Y do not
		const turn = ([z, x, y]) => (facing < 0 ? [-z, -x, y] : [z, x, y]);
		for (const key of order) values.push(...(key === "Hips" ? [...flip(root), ...turn(rot.Hips)] : turn(rot[key])));
		lines.push(fmt(values));
	}
	return `${lines.join("\n")}\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	writeFileSync(new URL("../../test/fixtures/mocap/walk.bvh", import.meta.url), makeWalkBvh());
	console.log("wrote test/fixtures/mocap/walk.bvh");
}
