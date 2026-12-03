// The proportion table of the doll look (doll.js): the stock game-engine mannequin. Everything is in rest world space:
// metres, T-pose, facing +Z, +X on the figure's left. Rows are loft.js rows, [t, offsetSide, offsetFront, shape], in
// the mannequin tables' idiom (mannequin-shapes.js): `oval` and `slab` rows for the columns of the head and the torso,
// `egg` sections for the rest.
//
// The design is the doll every engine ships: smooth rounded plates over dark ball joints. A plate is a soft mass, not a
// muscle: the head an egg with a flatter face, the chest a tapered plate with a gentle flat front, a narrower abdomen
// that pinches at the waist, a rounded pelvis; arms and legs round tapered capsules; mitten hands; rounded boots. A ball
// joint sits on every limb joint and fills it: each plate's rounded end overlaps its ball by a few millimetres, so no
// gap shows through at any angle.
import { egg, oval, slab } from "./mannequin-shapes.js";

const RAD = Math.PI / 180;
/** Angles (degrees) of the rows on a rounded end, from near its tip to near its equator. */
const CAP_FINE = [84, 72, 58, 43, 28, 14];
export const CAP_COARSE = [64, 32];

/**
 * A round limb as loft rows along its axis: a rounded end of radius r0 about t0, a straight taper, a rounded end of
 * radius r1 about t1 (t in metres from the part's origin). kd: the depth (front to back) over the width. caps: the
 * angles of the end rows (CAP_FINE as drawn, CAP_COARSE for the solid the measures read).
 */
export function capsule({ t0, r0, t1, r1, kd = 1 }, caps = CAP_FINE) {
	const row = (t, r) => [+t.toFixed(5), 0, 0, egg(r, r * kd, r * kd, 2)];
	const end = (t, r, sign, list) => list.map(d => row(t + sign * r * Math.sin(d * RAD), r * Math.cos(d * RAD)));
	return [...end(t0, r0, -1, caps), row(t0, r0), row(t1, r1), ...end(t1, r1, 1, [...caps].reverse())];
}

/** Rows of a part whose section is `egg` with half width w / 2, depth d / 2 (round, a little square): [t, w, d, os, of]. */
const round = rows => rows.map(([t, w, d, os = 0, of = 0]) => [t, os, of, egg(w / 2, d / 2, d / 2, 2.4)]);

/** Boot rows [t, width, height, lift]: the sole flat on the floor (the section's back, nearly straight), the top
 *  rounded; lift raises the sole toward the toe (the part's front is up). */
const boot = rows => rows.map(([t, w, h, lift = 0]) => [t, 0, h * 0.4 + lift, egg(w / 2, h * 0.6, h * 0.4, 2.6, 8)]);

// A smooth egg, widest at the crown, the chin a little forward, no ears and no features. Its front is a flatter face
// plane at eye height (a squarer section, exponent 4), where the visor lies. The rows are drawn at HEAD_K of their
// size about the crown, so the top stays where it is (STANDS.doll) and the chin comes down: 0.246 m high, 0.170 wide,
// 0.214 deep, a figure of about 7.1 heads.
const HEAD_TOP = 1.758, HEAD_Z = -0.008, HEAD_K = 1.05;
const HEAD = [
	oval(1.5245, 0.026, 0.05, -0.006, 2.2),
	oval(1.5405, 0.054, 0.072, -0.046, 2.4),
	oval(1.5685, 0.068, 0.086, -0.082, 2.8, 2.2),
	oval(1.6125, 0.075, 0.092, -0.102, 4, 2.2),
	oval(1.6585, 0.079, 0.094, -0.11, 4, 2.2),
	oval(1.7025, 0.081, 0.09, -0.11, 3.2, 2.2),
	oval(1.7305, 0.074, 0.078, -0.098, 2.5, 2.1),
	oval(1.7485, 0.054, 0.054, -0.072, 2.2),
	oval(HEAD_TOP, 0.026, 0.022, -0.036, 2),
].map(([y, os, z, shape]) => [+(HEAD_TOP - (HEAD_TOP - y) * HEAD_K).toFixed(5), os, +(HEAD_Z + (z - HEAD_Z) * HEAD_K).toFixed(5), shape.map(r => +(r * HEAD_K).toFixed(5))]);

export const DOLL = Object.freeze({
	head: { rows: HEAD, start: "flat", end: "flat" },
	// The visor: a dark band with round ends across the face at eye level, given in shares of the head (doll.js measures
	// the head from the chin up): its centre `at` of the head's height above the chin, `w` of its width wide, `h` of its
	// height tall, `proud` metres off the face plane.
	visor: { at: 0.58, w: 0.66, h: 0.14, proud: 0.001 },
	// A short post from inside the chest top to inside the head (z: its axis), about 20 mm of it showing under the chin.
	neck: { z: -0.026, t0: 1.47, r0: 0.037, t1: 1.555, r1: 0.034 },
	// The chest plate: widest at the shoulder line, a gentle flat front, its lower end rounded off so it meets the
	// abdomen in one clean crease. The shoulder balls carry the shoulder line out to about 0.42 m. Its front stays behind the block
	// look's chest (engine-simple/load.js CHEST: where the engine holds a load against the body).
	chest: {
		rows: [slab(1.185, 0.07, 0.046, -0.054, 0.034), slab(1.2, 0.1, 0.07, -0.076, 0.048), slab(1.225, 0.118, 0.082, -0.088, 0.054), slab(1.26, 0.13, 0.09, -0.096, 0.058), slab(1.32, 0.148, 0.099, -0.102, 0.062),
			slab(1.39, 0.166, 0.099, -0.106, 0.066), slab(1.44, 0.172, 0.086, -0.106, 0.068), slab(1.475, 0.146, 0.062, -0.1, 0.062), slab(1.5, 0.086, 0.03, -0.08, 0.042)],
		start: "flat", end: "flat",
	},
	// The waist band: a dark ring on the chest's lower end (it turns with the chest), proud of the chest and the abdomen
	// where they meet, so the joint of the torso reads as one, like the limbs' balls.
	waist: {
		rows: [oval(1.168, 0.096, 0.07, -0.072, 2.6), oval(1.18, 0.112, 0.081, -0.085, 2.6), oval(1.216, 0.119, 0.086, -0.091, 2.6), oval(1.234, 0.104, 0.074, -0.08, 2.6)],
		start: "flat", end: "flat",
	},
	// The abdomen: narrower than both, pinched at the waist, each end well inside the chest and the pelvis.
	abdomen: {
		rows: [oval(1.06, 0.1, 0.07, -0.072, 2.6), oval(1.12, 0.106, 0.078, -0.078, 2.6), oval(1.16, 0.1, 0.076, -0.074, 2.6), oval(1.2, 0.104, 0.078, -0.078, 2.6), oval(1.25, 0.11, 0.082, -0.082, 2.6)],
		start: "flat", end: "flat",
	},
	// The pelvis: a rounded block about 0.3 wide and 0.2 tall, its sides coming down over the thigh tops (which run up
	// inside it), narrowing to the crotch like briefs; its top rounded off into the abdomen.
	pelvis: {
		rows: [oval(0.9, 0.034, 0.06, -0.05, 2.4), oval(0.925, 0.1, 0.086, -0.082, 2.8), oval(0.96, 0.135, 0.096, -0.098, 3), oval(1.01, 0.15, 0.098, -0.102, 3),
			oval(1.06, 0.146, 0.094, -0.098, 3), oval(1.09, 0.13, 0.087, -0.089, 2.8), oval(1.11, 0.112, 0.078, -0.08, 2.6), oval(1.125, 0.074, 0.054, -0.056, 2.2)],
		start: "flat", end: "flat",
	},
	// Ball joints: a sphere of this radius centred on each joint and hung on it, so it turns about its own centre. At the
	// shoulder, elbow, wrist, knee and ankle it is 1.15 to 1.2 times the limb's radius there, so it shows as a ball between
	// both limb ends in any rotation; the hip ball sits mostly inside the pelvis and shows at its lower corners.
	balls: { Arm: 0.06, ForeArm: 0.053, Hand: 0.041, UpLeg: 0.07, Leg: 0.066, Foot: 0.046 },
	// Limbs as round tapered capsules, radius r0 at the limb's own joint and r1 at the next (kd: depth over width). Each
	// rounded end butts against its joint's ball, dipping a few millimetres into it (doll.js DIP), so the two touch across
	// a ring and the ball keeps its round outline; t0 instead fixes where a limb starts (the thigh, up inside the pelvis).
	upperArm: { r0: 0.052, r1: 0.044 },
	foreArm: { r0: 0.044, r1: 0.034 },
	thigh: { t0: 0.055, r0: 0.077, r1: 0.058, kd: 1.06 },
	shin: { r0: 0.056, r1: 0.038, kd: 1.04 },
	// Hands along the arm from the wrist: the side axis is up in the T-pose (the palm faces down, the thumb forward).
	// Rows [t, thickness, breadth, offset toward the back of the hand]. The open hand is a flat mitten; the fist is a
	// shorter, thicker mass, its fingers curled under. thumb: [from, to] as [along, up, forward] from the wrist, radius.
	hand: {
		open: round([[0.016, 0.026, 0.042], [0.03, 0.036, 0.064], [0.06, 0.042, 0.076, -0.002], [0.094, 0.038, 0.073, -0.006], [0.114, 0.028, 0.06, -0.01], [0.126, 0.012, 0.032, -0.013]]),
		openThumb: [[0.034, -0.006, 0.03], [0.07, -0.013, 0.047], 0.0125],
		fist: round([[0.016, 0.03, 0.046], [0.03, 0.046, 0.07, -0.004], [0.055, 0.058, 0.08, -0.008], [0.08, 0.054, 0.078, -0.01], [0.094, 0.036, 0.062, -0.01], [0.101, 0.014, 0.03, -0.01]]),
		fistThumb: [[0.044, -0.018, 0.036], [0.076, -0.034, 0.014], 0.0125],
	},
	// A rounded boot along +Z from the back of the heel, `heel` behind the ankle: tallest under the ankle, the toe
	// rounded and turned up a little.
	foot: {
		heel: 0.068,
		rows: boot([[0, 0.05, 0.04, 0.003], [0.016, 0.08, 0.064], [0.045, 0.096, 0.077], [0.09, 0.1, 0.074], [0.14, 0.1, 0.06], [0.19, 0.098, 0.048, 0.001], [0.228, 0.088, 0.04, 0.004], [0.25, 0.068, 0.031, 0.008], [0.262, 0.03, 0.016, 0.012]]),
	},
});
