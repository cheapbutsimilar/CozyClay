// The mannequin look (`mannequin`, the default): a real rigged figure, Quaternius's CC0 base character
// (public/lowvis/models/mannequin-male.glb), fitted to the rig once (mannequin-fit.js) and cloned for every character.
// A matte ivory body (the character's own colour when it has one), graphite brows, near-black eyes; no textures.
//
// Posing (setPose) writes bone turns only: a bone the rig has a joint for is turned in the world by the clip's turn
// of that joint on top of its own rest turn (rig17.js: a clip joint's quaternion is its world turn from rest), every
// other bone keeps its rest turn under its parent (the fingers curl into a fist on a hand that holds something,
// src/lowvis/grip.js), and the pelvis goes to the clip's Hips. The fit put every joint's bone at that joint's rest
// place, so the joints land where the clip has them.
//
// The model is read once per page (mannequin-asset.js). Before it is in, mannequin() answers an empty figure that fills
// in where it stands when it is (look.ready); a model that cannot be read draws the cube look instead.
import * as THREE from "three";
import { ConvexHull } from "three/examples/jsm/math/ConvexHull.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { INDEX, JOINTS, JOINT_COUNT } from "../rig17.js";
import { cube } from "./cube.js";
import { loadMannequin, mannequinAsset } from "./mannequin-asset.js";
import { BONE_OF } from "./mannequin-fit.js";
import { solidsOf } from "./parts.js";

const IVORY = "#e8e3d9", GRAPHITE = "#33363c", EYE = "#0d0e10";
const ROUGHNESS = 0.62;
/** Degrees a finger's three bones curl (thumb: its own three), about the axis across the palm: in a fist, and in an open
 *  hand at ease (the model's flat T-pose hand with its fingers apart drew as a dark tangle of ink lines under the toon
 *  finish at a few metres; fingers a little curled and together draw as one hand). */
const CURL = { fist: { finger: [72, 88, 66], thumb: [24, 38, 34] }, open: { finger: [14, 22, 14], thumb: [8, 10, 10] } };
const FINGER = /^(index|middle|ring|pinky|thumb)_0([123])_([lr])$/;

// One material per colour, for every figure: the brows and the eyes are one each; the body one per colour drawn.
// Marked shared: whoever drops a figure (skin.jsx, rig-model.js) leaves them, and the geometry, to the next.
const shared = object => { object.userData.shared = true; return object; };
const matte = new Map();
const material = (color, roughness = ROUGHNESS) => {
	const key = `${new THREE.Color(color).getHexString()}:${roughness}`;
	if (!matte.has(key)) matte.set(key, shared(new THREE.MeshStandardMaterial({ color, roughness, metalness: 0 })));
	return matte.get(key);
};
const materialOf = (mesh, colour) => (/Eyebrows/i.test(mesh.name) ? material(GRAPHITE) : /Eyes/i.test(mesh.name) ? material(EYE, 0.4) : material(colour ?? IVORY));

/** What the pose reads off the kept model, worked out once: per bone (in parents-first order) its parent's slot, its
 *  rig joint (-1: none), its rest turn in the world and under its parent, and the turn it takes in a fist. */
let plan = null;
function planOf(asset) {
	if (plan?.asset === asset) return plan;
	const bones = [];
	asset.scene.traverse(o => { if (o.isBone) bones.push(o); });
	const slot = new Map(bones.map((b, i) => [b, i])), jointOf = new Map(Object.entries(BONE_OF).map(([j, b]) => [b, INDEX[j]]));
	const world = bones.map(b => b.getWorldQuaternion(new THREE.Quaternion()));
	const curled = shape => bones.map((b, i) => {
		const m = FINGER.exec(b.name);
		if (!m) return null;
		const left = m[3] === "l", thumb = m[1] === "thumb", deg = shape[thumb ? "thumb" : "finger"][m[2] - 1];
		// fingers point out along the arm in the T-pose, the palm down: a curl turns them down about the axis across the palm
		const across = new THREE.Vector3(0, 0, left ? -1 : 1), axis = thumb && m[2] === "1" ? new THREE.Vector3(0, left ? 1 : -1, 0) : across;
		return b.quaternion.clone().multiply(new THREE.Quaternion().setFromAxisAngle(axis.applyQuaternion(world[i].clone().invert()), THREE.MathUtils.degToRad(deg)));
	});
	const open = curled(CURL.open);
	return (plan = { asset, count: bones.length, parent: bones.map(b => slot.get(b.parent) ?? -1), joint: bones.map(b => jointOf.get(b.name) ?? -1), world, local: bones.map((b, i) => open[i] ?? b.quaternion.clone()), fist: curled(CURL.fist), side: bones.map(b => FINGER.exec(b.name)?.[3] ?? null) });
}

/** A figure cloned from the kept model into `root`; answers its setPose. */
function fill(root, asset, colour) {
	const figure = cloneSkinned(asset.scene), bones = [], P = planOf(asset);
	figure.traverse(o => {
		if (o.isBone) bones.push(o);
		if (!o.isSkinnedMesh) return;
		shared(o.geometry);
		o.material = materialOf(o, colour);
		o.castShadow = o.receiveShadow = true;
		o.frustumCulled = false; // its bounds are those of the rest pose; the figure walks off them
	});
	const meshes = [];
	figure.traverse(o => { if (o.isSkinnedMesh) meshes.push(o); });
	root.add(figure);
	const W = bones.map(() => new THREE.Quaternion()), turn = new THREE.Quaternion(), hips = bones[P.joint.indexOf(INDEX.Hips)];
	const up = new THREE.Quaternion(), at = new THREE.Vector3(), held = { l: false, r: false };
	return function setPose(pos, quat, frame = 0, grip) {
		const p = frame * JOINT_COUNT * 3, q = frame * JOINT_COUNT * 4;
		held.l = Boolean(grip?.Left); held.r = Boolean(grip?.Right);
		for (let i = 0; i < P.count; i++) {
			const j = P.joint[i], parent = P.parent[i];
			up.identity();
			if (parent >= 0) up.copy(W[parent]);
			if (j >= 0) {
				turn.set(quat[q + j * 4], quat[q + j * 4 + 1], quat[q + j * 4 + 2], quat[q + j * 4 + 3]);
				W[i].multiplyQuaternions(turn, P.world[i]);
				bones[i].quaternion.copy(up).invert().multiply(W[i]);
			} else {
				bones[i].quaternion.copy(P.fist[i] && held[P.side[i]] ? P.fist[i] : P.local[i]);
				W[i].multiplyQuaternions(up, bones[i].quaternion);
			}
		}
		// the pelvis on the clip's Hips (its rest place is the Hips joint's): its place under its parent bone
		at.set(pos[p + INDEX.Hips * 3], pos[p + INDEX.Hips * 3 + 1], pos[p + INDEX.Hips * 3 + 2]).sub(hips.parent.position);
		hips.position.copy(at.applyQuaternion(up.copy(W[P.parent[P.joint.indexOf(INDEX.Hips)]]).invert()));
		for (const mesh of meshes) mesh.boundingBox = mesh.boundingSphere = null; // measured again from the pose when asked (picking, bounds)
	};
}

/** The mannequin look. colour (optional): the character's own colour, for the body. */
export function mannequin({ colour = null } = {}) {
	const asset = mannequinAsset();
	if (asset === null) return cube();
	const object3D = new THREE.Group();
	object3D.name = "mannequin";
	let pose = null;
	const ready = asset ? Promise.resolve() : loadMannequin().then(a => { if (a) pose = fill(object3D, a, colour); });
	if (asset) pose = fill(object3D, asset, colour);
	return {
		object3D, ready,
		setPose(pos, quat, frame, grip) { pose?.(pos, quat, frame, grip); },
		/** The body at rest cut into its rig joints, for a model made from the look (rig-model.js): a group of one group
		 *  per joint, each holding that joint's share of the skin as plain meshes in rest world space. */
		bake: () => (mannequinAsset() ? bakeRest(mannequinAsset()) : object3D),
	};
}
/** null once the model is in (or could not be read), else the promise of its read (index.js lookPending). */
mannequin.pending = () => (mannequinAsset() === undefined ? loadMannequin() : null);
/** Whether the model's read is done (index.js lookIn); starts nothing. */
mannequin.loaded = () => mannequinAsset() !== undefined;

/** Per skin (and per vertex of it) the rig joint it hangs on: the joint of its strongest bone, or of the nearest bone
 *  above that has one (a finger's is the hand's, a toe's the foot's, the shoulder blade's the chest's). */
function jointsOfSkin(asset) {
	const jointOf = bone => { for (let b = bone; b?.isBone; b = b.parent) { const j = Object.entries(BONE_OF).find(([, name]) => name === b.name); if (j) return INDEX[j[0]]; } return INDEX.Hips; };
	return asset.meshes.map(mesh => {
		const { skinIndex: si, skinWeight: sw } = mesh.geometry.attributes, out = new Int8Array(si.count), of = mesh.skeleton.bones.map(jointOf);
		for (let i = 0; i < si.count; i++) { let k = 0; for (let n = 1; n < 4; n++) if (sw.getComponent(i, n) > sw.getComponent(i, k)) k = n; out[i] = of[si.getComponent(i, k)]; }
		return out;
	});
}

function bakeRest(asset) {
	const root = new THREE.Group(), groups = Array.from({ length: JOINT_COUNT }, () => root.add(new THREE.Group()) && root.children.at(-1)), owners = jointsOfSkin(asset);
	asset.meshes.forEach((mesh, m) => {
		const g = mesh.geometry, index = g.index.array, mat = materialOf(mesh, null);
		for (let j = 0; j < JOINT_COUNT; j++) {
			const tris = [];
			for (let t = 0; t < index.length; t += 3) if (owners[m][index[t]] === j) tris.push(index[t], index[t + 1], index[t + 2]);
			if (!tris.length) continue;
			const part = new THREE.BufferGeometry();
			for (const name of ["position", "normal"]) part.setAttribute(name, g.attributes[name].clone());
			part.setIndex(tris);
			groups[j].add(new THREE.Mesh(part, mat));
		}
	});
	return root;
}

/** Directions a solid is taken along (mannequinSolids): the 642 corners of a finely cut icosahedron. */
const AROUND = (() => { const a = new THREE.IcosahedronGeometry(1, 7).attributes.position, seen = new Map(); for (let i = 0; i < a.count; i++) { const v = new THREE.Vector3().fromBufferAttribute(a, i); seen.set(v.toArray().map(x => x.toFixed(4)).join(), v); } return [...seen.values()]; })();

/** The look's solids (parts.js solidsOf), for the measures (drawn-solids.js): per rig joint but the hands, the convex
 *  solid around the skin that joint carries at rest, taken through the skin's farthest point along each of AROUND's
 *  directions (about 1100 corners for the whole body rather than the hull of every vertex of the skin: no vertex lies
 *  more than 4.1 mm outside its solid, the thigh's; most within 2 mm). Needs the model read (loadMannequin). */
export function mannequinSolids() {
	const asset = mannequinAsset(), owners = jointsOfSkin(asset), points = Array.from({ length: JOINT_COUNT }, () => []);
	asset.meshes.forEach((mesh, m) => { const a = mesh.geometry.attributes.position; for (let i = 0; i < a.count; i++) points[owners[m][i]].push(new THREE.Vector3().fromBufferAttribute(a, i)); });
	const parts = [];
	points.forEach((all, j) => {
		if (!all.length) return;
		const hull = new ConvexHull().setFromPoints(all), corners = new Set();
		for (const face of hull.faces) { let h = face.edge; do { corners.add(h.head().point); h = h.next; } while (h !== face.edge); }
		const list = [...corners], picked = new Set(AROUND.map(d => list.reduce((best, p) => (p.dot(d) > best.dot(d) ? p : best))));
		const position = new THREE.BufferAttribute(new Float32Array([...picked].flatMap(p => p.toArray())), 3);
		parts.push({ joint: JOINTS[j], geometry: new THREE.BufferGeometry().setAttribute("position", position) });
	});
	return solidsOf(parts);
}
