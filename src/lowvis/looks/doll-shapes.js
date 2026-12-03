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

// A smooth egg, 0.234 m high, 0.162 wide and 0.204 deep, widest at the crown, the front flatter than the back (the
// face plane), the chin a little forward. No ears, no features: the visor (doll.js) tells where it faces.
const HEAD = [
	oval(1.5245, 0.026, 0.05, -0.006, 2.2),
	oval(1.5405, 0.054, 0.072, -0.046, 2.4),
	oval(1.5685, 0.068, 0.086, -0.082, 2.8, 2.2),
	oval(1.6125, 0.075, 0.092, -0.102, 3, 2.2),
	oval(1.6585, 0.079, 0.094, -0.11, 3, 2.2),
	oval(1.7025, 0.081, 0.091, -0.11, 2.8, 2.2),
	oval(1.7305, 0.074, 0.078, -0.098, 2.5, 2.1),
	oval(1.7485, 0.054, 0.054, -0.072, 2.2),
	oval(1.7585, 0.026, 0.022, -0.036, 2),
];

export const DOLL = Object.freeze({
	head: { rows: HEAD, start: "flat", end: "flat" },
	// The dark face plate: a rounded rectangle laid on the face at eye height, `proud` in front of it.
	visor: { y: 1.6505, w: 0.105, h: 0.06, r: 0.024, proud: 0.0015 },
	// A short post from inside the chest top to inside the head (z: its axis), about 35 mm of it showing.
	neck: { z: -0.026, t0: 1.47, r0: 0.037, t1: 1.565, r1: 0.034 },
	// The chest plate: widest at the shoulder line, a gentle flat front, tapering to the lower rib edge, which tucks
	// into the abdomen. The shoulder balls carry the shoulder line out to about 0.42 m. Its front stays behind the block
	// look's chest (engine-simple/load.js CHEST: where the engine holds a load against the body).
	chest: {
		rows: [slab(1.205, 0.112, 0.072, -0.08, 0.05), slab(1.25, 0.124, 0.088, -0.094, 0.055), slab(1.32, 0.142, 0.099, -0.102, 0.06),
			slab(1.39, 0.158, 0.099, -0.106, 0.064), slab(1.44, 0.162, 0.086, -0.106, 0.066), slab(1.475, 0.138, 0.062, -0.1, 0.06), slab(1.5, 0.082, 0.03, -0.08, 0.04)],
		start: "flat", end: "flat",
	},
	// The abdomen: narrower than both, pinched at the waist, its ends inside the chest and the pelvis.
	abdomen: {
		rows: [oval(1.07, 0.098, 0.07, -0.072, 2.6), oval(1.12, 0.108, 0.078, -0.078, 2.6), oval(1.17, 0.104, 0.08, -0.076, 2.6), oval(1.22, 0.112, 0.086, -0.082, 2.6), oval(1.26, 0.108, 0.084, -0.082, 2.6)],
		start: "flat", end: "flat",
	},
	// The pelvis: a rounded block about 0.3 wide and 0.2 tall, narrowing to the crotch like briefs, so the hip balls show
	// at its lower corners.
	pelvis: {
		rows: [oval(0.905, 0.03, 0.06, -0.05, 2.4), oval(0.935, 0.085, 0.084, -0.08, 2.6), oval(0.975, 0.125, 0.096, -0.098, 2.8), oval(1.025, 0.146, 0.096, -0.1, 3),
			oval(1.07, 0.144, 0.094, -0.098, 3), oval(1.1, 0.13, 0.088, -0.09, 2.8), oval(1.118, 0.108, 0.076, -0.078, 2.4)],
		start: "flat", end: "flat",
	},
	// Ball joints: a sphere of this radius centred on each joint, on that joint (the child), so it turns about its centre.
	balls: { Arm: 0.058, ForeArm: 0.046, Hand: 0.032, UpLeg: 0.062, Leg: 0.052, Foot: 0.037 },
	// Limbs as capsules: t0 from the limb's own joint, t1 back from the next joint (the part ends there), radii r0 and r1.
	upperArm: { t0: 0.046, r0: 0.051, t1: 0.05, r1: 0.044 },
	foreArm: { t0: 0.05, r0: 0.045, t1: 0.044, r1: 0.034 },
	thigh: { t0: 0.1, r0: 0.077, t1: 0.078, r1: 0.058, kd: 1.06 },
	shin: { t0: 0.07, r0: 0.056, t1: 0.064, r1: 0.038, kd: 1.04 },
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
