// The doll look: the standard humanoid mannequin of a game engine, the figure every new project draws. Smooth ivory
// plates over graphite ball joints: an egg head with a dark face plate (the visor) at eye height, a short neck post, a
// chest plate, a pinched abdomen and a rounded pelvis that read as one body; round tapered arms and legs; a ball on the
// shoulder, the elbow, the wrist, the hip, the knee and the ankle; mitten hands (an open one, and a fist for a hand
// that holds something, as the block look's hands); rounded boots on a flat sole. The proportions are doll-shapes.js;
// the joints are the rig's and never move.
//
// Every part is built in rest world space and hangs on its joint (parts.js createJointRig), so it follows that joint
// rigidly. A ball is centred on its joint and hangs on the child, so it turns about its own centre and never leaves the
// joint; each plate's rounded end overlaps its ball, so no gap shows through at any angle. The geometry is built once
// and shared by all figures; only the two materials are per figure, leaning toward the figure's tint.
//
// Plain stock materials, matte to satin and untextured: the plates and the joints differ in value enough that the
// balls still read when the stage's toon finish (src/stage-finish.js) steps the light to two bands, and the finish
// draws the outline, so the look draws no edge lines of its own.
import * as THREE from "three";
import { TIPS } from "../rig17.js";
import { POINTS, loft } from "./loft.js";
import { CAP_COARSE, DOLL, capsule } from "./doll-shapes.js";
import { DEFAULT_TINT, createJointRig, restOf, solidsOf } from "./parts.js";

const UP = [0, 1, 0], FRONT = [0, 0, 1], ORIGIN = [0, 0, 0];
const COLUMN = { origin: ORIGIN, axis: UP, side: [1, 0, 0], front: FRONT };
const IVORY = "#e9e7e2", GRAPHITE = "#3b3f45";
// How far a colour leans toward the character's tint, so two characters in a clip differ (as the mannequin looks).
const LEAN = 0.12, DARK_LEAN = 0.06;
// A ball's segments around and from pole to pole: as drawn, and for the solid the measures read.
const SPHERE = { drawn: [40, 24], solid: [8, 6] };
// How far a limb's rounded end dips into its joint's ball (m): the two touch across a ring, so no gap shows, and the
// ball keeps its round outline between the limb ends.
const DIP = 0.004;
/** Where a limb end of radius r is centred, from a joint whose ball has radius `ball`: its rounded tip DIP inside the ball. */
const into = (ball, r) => ball + r - DIP;

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const along = (a, k) => a.map(v => v * k);
const unit = a => along(a, 1 / (Math.hypot(...a) || 1));

/** The corners of a loft spec's table rows, placed in its frame as loft.js places them, as a geometry of points: the
 *  coarse form of a part, whose convex solid lies a little inside the drawn part (which rounds between the corners). */
function corners({ origin, axis, side, front, rows }) {
	const a = unit(axis), s = unit(sub(side, along(a, dot(side, a)))), f0 = sub(front, along(a, dot(front, a))), f = unit(sub(f0, along(s, dot(f0, s))));
	const out = [];
	for (const [t, os, of, shape] of rows) for (let k = 0; k < POINTS; k++) {
		const ang = (2 * Math.PI * k) / POINTS, [u, v] = Array.isArray(shape[k]) ? shape[k] : [shape[k] * Math.cos(ang), shape[k] * Math.sin(ang)];
		for (let i = 0; i < 3; i++) out.push(origin[i] + a[i] * t + s[i] * (os + v) + f[i] * (of + u));
	}
	return new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(out, 3));
}

/** The visor: a band with round ends, placed in shares of the head as drawn (doll-shapes.js visor: measured from the
 *  chin up, never from the crown), laid on the face (each point cast onto the head from the front) and lifted `proud`
 *  off it along the surface normal. */
function visor(head, { at: share, w: sw, h: sh, proud }) {
	head.computeBoundingBox();
	const { min, max } = head.boundingBox, H = max.y - min.y, y = min.y + share * H, w = sw * (max.x - min.x), h = sh * H, r = h / 2;
	const mesh = new THREE.Mesh(head), ray = new THREE.Raycaster(), ARC = 6, RINGS = 6, STEP = 0.005, corner = [];
	for (const [cx, cy, from] of [[1, 1, 0], [-1, 1, 90], [-1, -1, 180], [1, -1, 270]]) for (let i = 0; i <= ARC; i++) {
		const ang = ((from + (90 * i) / ARC) * Math.PI) / 180;
		corner.push([cx * (w / 2 - r) + r * Math.cos(ang), cy * (h / 2 - r) + r * Math.sin(ang)]);
	}
	// points no further apart than STEP, so the plate bends with the face between them and never sinks into it
	const edge = corner.flatMap((p, i) => {
		const q = corner[(i + 1) % corner.length], n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / STEP));
		return Array.from({ length: n }, (_, j) => [p[0] + ((q[0] - p[0]) * j) / n, p[1] + ((q[1] - p[1]) * j) / n]);
	});
	const place = ([x, dy]) => {
		ray.set(new THREE.Vector3(x, y + dy, 1), new THREE.Vector3(0, 0, -1));
		const hit = ray.intersectObject(mesh)[0], n = hit.face.normal; // a loft's facets may wind either way: lift toward the front
		return hit.point.addScaledVector(n, n.z < 0 ? -proud : proud).toArray();
	};
	const position = [...place([0, 0])], index = [], N = edge.length;
	for (let ring = 1; ring <= RINGS; ring++) for (const [x, dy] of edge) position.push(...place([(x * ring) / RINGS, (dy * ring) / RINGS]));
	const at = (ring, i) => (ring === 0 ? 0 : 1 + (ring - 1) * N + (i % N));
	for (let i = 0; i < N; i++) index.push(0, at(1, i), at(1, i + 1));
	for (let ring = 1; ring < RINGS; ring++) for (let i = 0; i < N; i++) index.push(at(ring, i), at(ring + 1, i), at(ring + 1, i + 1), at(ring, i), at(ring + 1, i + 1), at(ring, i + 1));
	const geometry = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
	geometry.setIndex(index);
	geometry.computeVertexNormals();
	return geometry;
}

/** The parts of the doll with proportions `S` as { joint, geometry, dark, hand }, in rest world space. dark: "joint"
 *  for a ball, "face" for the visor; hand: [side, "open" | "fist"] for a hand shape (block.js). solid: the coarse form
 *  of every part (corners, CAP_COARSE, few-sided balls) and no visor, for the solids the measures read. */
function layout(S, solid = false) {
	const parts = [], put = (joint, geometry, dark = false, hand = null) => parts.push({ joint, geometry, dark, hand });
	const piece = spec => (solid ? corners(spec) : loft({ start: "flat", end: "flat", ...spec }));
	const tube = (frame, c) => piece({ ...frame, rows: capsule(c, solid ? CAP_COARSE : undefined) });
	const ball = (centre, r) => new THREE.SphereGeometry(r, ...SPHERE[solid ? "solid" : "drawn"]).translate(...centre);
	const head = piece({ ...COLUMN, ...S.head });
	put("Head", head);
	if (!solid) put("Head", visor(head, S.visor), "face");
	put("Neck", tube({ ...COLUMN, origin: [0, 0, S.neck.z] }, S.neck));
	put("Spine2", piece({ ...COLUMN, ...S.chest }));
	put("Spine2", piece({ ...COLUMN, ...S.waist }), "joint");
	put("Spine", piece({ ...COLUMN, ...S.abdomen }));
	put("Hips", piece({ ...COLUMN, ...S.pelvis }));
	for (const side of ["Left", "Right"]) {
		const k = side === "Left" ? 1 : -1, out = [k, 0, 0], J = name => restOf(`${side}${name}`);
		for (const [joint, r] of Object.entries(S.balls)) put(`${side}${joint}`, ball(J(joint), r), "joint");
		// a limb from its joint toward the next, each end run into the ball there (or starting at the table's t0)
		const limb = (joint, next, c, sideways) => {
			const axis = sub(J(next), J(joint)), t0 = c.t0 ?? into(S.balls[joint], c.r0), t1 = Math.hypot(...axis) - into(S.balls[next], c.r1);
			put(`${side}${joint}`, tube({ origin: J(joint), axis, side: sideways, front: FRONT }, { ...c, t0, t1 }));
		};
		limb("Arm", "ForeArm", S.upperArm, UP);
		limb("ForeArm", "Hand", S.foreArm, UP);
		limb("UpLeg", "Leg", S.thigh, out);
		limb("Leg", "Foot", S.shin, out);
		const ankle = J("Foot");
		const boot = piece({ origin: [ankle[0], 0, ankle[2] - S.foot.heel], axis: FRONT, side: out, front: UP, rows: S.foot.rows });
		// the sole on the floor: the drawn curve through the section's corners dips a little under its lowest corner
		if (!solid) boot.computeBoundingBox(), boot.translate(0, -boot.boundingBox.min.y, 0);
		put(`${side}Foot`, boot);
		const wrist = J("Hand"), at = ([u, t, z]) => [wrist[0] + k * u, wrist[1] + t, wrist[2] + z];
		for (const shape of ["open", "fist"]) {
			const hand = [side, shape], [from, to, r] = S.hand[`${shape}Thumb`], a = at(from), thumb = sub(at(to), a);
			put(`${side}Hand`, piece({ origin: wrist, axis: sub(TIPS[`${side}Hand`], wrist), side: UP, front: FRONT, rows: S.hand[shape] }), false, hand);
			put(`${side}Hand`, tube({ origin: a, axis: thumb, side: UP, front: FRONT }, { t0: 0, r0: r, t1: Math.hypot(...thumb), r1: r * 0.9 }), false, hand);
		}
	}
	return parts;
}

/** Parts merged per joint, in the order the joints first come: one point set per joint. */
function perJoint(parts) {
	const by = new Map();
	for (const { joint, geometry } of parts) by.set(joint, [...(by.get(joint) ?? []), ...geometry.attributes.position.array]);
	return [...by].map(([joint, points]) => ({ joint, geometry: new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(points, 3)) }));
}

/** The doll's solids for the measures (parts.js solidsOf, the hands left out): per joint, the convex solid around the
 *  coarse form of what the doll draws there, a little inside the drawn surface. */
export const dollSolids = () => solidsOf(perJoint(layout(DOLL, true)));

let built = null; // the drawn parts, built once for every figure

/** The doll figure. tint: the character's tint, which the plates and the joints lean toward. */
export function doll({ tint = DEFAULT_TINT } = {}) {
	const rig = createJointRig(), lean = new THREE.Color(tint);
	const satin = (base, k, extra = {}) => new THREE.MeshStandardMaterial({ color: new THREE.Color(base).lerp(lean, k), roughness: 0.6, metalness: 0, ...extra });
	// the visor lies just over the face: drawn a little nearer in depth, so the face does not show through it
	const materials = { plate: satin(IVORY, LEAN), joint: satin(GRAPHITE, DARK_LEAN), face: satin(GRAPHITE, DARK_LEAN, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }) };
	const hands = { Left: { open: [], fist: [] }, Right: { open: [], fist: [] } };
	for (const { joint, geometry, dark, hand } of (built ??= layout(DOLL))) {
		const mesh = rig.attach(joint, new THREE.Mesh(geometry, materials[dark || "plate"]), ORIGIN);
		if (dark === "face") mesh.castShadow = false;
		if (hand) { hands[hand[0]][hand[1]].push(mesh); mesh.userData.hand = hand.join(":"); } // the tag: which hand and shape a part is (QA reads what is drawn)
	}
	/** `grip` ({ Left, Right }, optional, from src/lowvis/grip.js) shows a fist on each hand that holds something. */
	function setPose(pos, quat, frame, grip) {
		rig.setPose(pos, quat, frame);
		for (const side of ["Left", "Right"]) {
			const closed = Boolean(grip?.[side]);
			for (const o of hands[side].open) o.visible = !closed;
			for (const o of hands[side].fist) o.visible = closed;
		}
	}
	return { object3D: rig.object3D, setPose };
}
