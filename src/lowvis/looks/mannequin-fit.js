// The mannequin model (mannequin-male.glb) made to stand on the rig's joints, once, when it is read (mannequin-asset.js).
//
// A clip puts the 17 joints where the rig's body has them (rig17.js); the model's own skeleton is a broader body (its
// shoulder and hip joints 1.4 times as far apart as the rig's, its arms 67 mm shorter, its hip joint 94 mm lower). A
// turn written onto bones of other lengths would put its elbows, wrists, knees and ankles elsewhere than the clip's. So
// the model is fitted to the rig at rest: every bone the rig has a joint for moves to that joint's rest place, every
// other bone goes with the part it belongs to, and the skin is moved with its bones (each bone's region by one plain
// map: a limb stretched end to end onto its rig limb, the trunk narrowed to the rig's shoulders and hips, the head made
// a little smaller and set a little lower). The skin is then bound again at that rest. From there a pose only turns
// bones (mannequin-figure.js), and each joint is where the clip puts it.
//
// FIT holds every number of the fit; nothing else here is a size.
import * as THREE from "three";
import { INDEX, REST } from "../rig17.js";

/** The model's bone for each rig joint. */
export const BONE_OF = Object.freeze({
	Hips: "pelvis", Spine: "spine_01", Spine2: "spine_03", Neck: "neck_01", Head: "Head",
	LeftArm: "upperarm_l", LeftForeArm: "lowerarm_l", LeftHand: "hand_l", RightArm: "upperarm_r", RightForeArm: "lowerarm_r", RightHand: "hand_r",
	LeftUpLeg: "thigh_l", LeftLeg: "calf_l", LeftFoot: "foot_l", RightUpLeg: "thigh_r", RightLeg: "calf_r", RightFoot: "foot_r",
});

/**
 * How the skin is fitted (scales are shares of the model's own sizes):
 *   trunk: [x, y, z] scale of the pelvis, the spine and the shoulders (x brings the model's shoulder and hip joints onto
 *     the rig's: 0.152 / 0.212 and 0.082 / 0.114)
 *   neck: [x, y, z] scale of the neck
 *   head: the head's scale about its joint, and how far it is set down (m): they bring the top of the head to 1.7529 m
 *     in the engine's stand pose at the rig's own body (1.766 m at rest), so at the cube look's body (0.943,
 *     studio/figure.js) the look stands the owner's 1.653 m
 *   arm, leg: the scale across an arm (y, z) and across a leg (x, z); along a limb it runs joint to joint
 *   hand, foot: [x, y, z] scale of a hand and of a foot about the wrist and the ankle
 *   fingers: the share of its distance from the middle finger, across the palm, that each other finger keeps (the
 *     model's fingers stand apart, and under the toon finish every gap between them is an ink line: a hand of fingers
 *     apart reads as a black tangle a few metres off; drawn together they touch, as a mannequin's hand)
 *   fingerNormals: how far the fingers' shading normals lean to those of one rounded hand (out from the middle of all
 *     the hand's skin): the finish also inks every crease of the normals, and a curled finger is a few pixels of them
 */
const FIT = Object.freeze({
	trunk: [0.72, 1, 0.88],
	neck: [0.82, 0.9, 0.9],
	head: { scale: 0.88, down: 0.018 },
	arm: [0.86, 0.86],
	leg: [0.8, 0.92],
	hand: [0.92, 0.92, 0.92],
	foot: [0.9, 1, 0.95],
	fingers: 0.7,
	fingerNormals: 0.85,
});

const V = a => new THREE.Vector3().fromArray(a);
/** The map that scales by `s` ([x, y, z], world axes) about `from` and then moves `from` to `to`. */
const about = (from, to, s) => new THREE.Matrix4().makeTranslation(to.x, to.y, to.z).multiply(new THREE.Matrix4().makeScale(...s)).multiply(new THREE.Matrix4().makeTranslation(-from.x, -from.y, -from.z));
/** A limb from a to b laid from a2 to b2: stretched along its length, scaled by `across` ([two shares], the world axes
 *  other than the one it runs along at rest, in x, y, z order), turned onto the new direction. */
function limb(a, b, a2, b2, across) {
	const d = b.clone().sub(a), d2 = b2.clone().sub(a2), along = [0, 1, 2].reduce((m, k) => (Math.abs(d.getComponent(k)) > Math.abs(d.getComponent(m)) ? k : m), 0);
	const s = [0, 1, 2].map(k => (k === along ? d2.length() / d.length() : across[k < along ? k : k - 1]));
	const turn = new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(d.clone().normalize(), d2.clone().normalize()));
	return new THREE.Matrix4().makeTranslation(a2.x, a2.y, a2.z).multiply(turn).multiply(new THREE.Matrix4().makeScale(...s)).multiply(new THREE.Matrix4().makeTranslation(-a.x, -a.y, -a.z));
}

/** Each bone's map of its skin region (Matrix4, rest world space), by bone name; a bone not named takes its parent's. */
function regionMaps(at) {
	const rest = name => V(REST[INDEX[name]]), mid = (p, q) => p.clone().add(q).multiplyScalar(0.5), maps = new Map();
	// the trunk: the pelvis about the hip joints' midpoint, the shoulders about the shoulder joints' midpoint, the spine
	// between them by height, so the trunk comes along with both ends
	const hips = mid(at("thigh_l"), at("thigh_r")), hips2 = mid(rest("LeftUpLeg"), rest("RightUpLeg"));
	const top = mid(at("upperarm_l"), at("upperarm_r")), top2 = mid(rest("LeftArm"), rest("RightArm"));
	const low = about(hips, hips2, FIT.trunk), high = about(top, top2, FIT.trunk);
	const between = name => { const f = (at(name).y - hips.y) / (top.y - hips.y), m = low.clone(); for (let i = 12; i < 15; i++) m.elements[i] += (high.elements[i] - low.elements[i]) * f; return m; };
	maps.set("root", low).set("pelvis", low).set("spine_01", between("spine_01")).set("spine_02", between("spine_02")).set("spine_03", high);
	maps.set("neck_01", about(at("neck_01"), rest("Neck"), FIT.neck));
	const head = rest("Head");
	maps.set("Head", about(at("Head"), head.setY(head.y - FIT.head.down), [FIT.head.scale, FIT.head.scale, FIT.head.scale]));
	for (const [side, s] of [["Left", "l"], ["Right", "r"]]) {
		const j = name => rest(`${side}${name}`), b = name => at(`${name}_${s}`);
		maps.set(`upperarm_${s}`, limb(b("upperarm"), b("lowerarm"), j("Arm"), j("ForeArm"), FIT.arm));
		maps.set(`lowerarm_${s}`, limb(b("lowerarm"), b("hand"), j("ForeArm"), j("Hand"), FIT.arm));
		const hand = about(b("hand"), j("Hand"), FIT.hand), middle = b("middle_01");
		maps.set(`hand_${s}`, hand);
		// each finger moved toward the middle finger across the palm (z in the T-pose), its own width kept, then as the hand
		for (const finger of ["index", "ring", "pinky"]) maps.set(`${finger}_01_${s}`, hand.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0, (1 - FIT.fingers) * (middle.z - b(`${finger}_01`).z))));
		maps.set(`thigh_${s}`, limb(b("thigh"), b("calf"), j("UpLeg"), j("Leg"), FIT.leg));
		maps.set(`calf_${s}`, limb(b("calf"), b("foot"), j("Leg"), j("Foot"), FIT.leg));
		maps.set(`foot_${s}`, about(b("foot"), j("Foot"), FIT.foot));
	}
	return maps;
}

const FINGER = /^(index|middle|ring|pinky|thumb)_/;
/** The fingers' normals (and the palm's, half as far) leaned toward those of one rounded hand per side (FIT.fingerNormals), in place. */
function roundHands(mesh) {
	const { position: pos, normal: nor, skinIndex: si, skinWeight: sw } = mesh.geometry.attributes, bones = mesh.skeleton.bones;
	const strongest = i => { let k = 0; for (let n = 1; n < 4; n++) if (sw.getComponent(i, n) > sw.getComponent(i, k)) k = n; return bones[si.getComponent(i, k)].name; };
	const side = name => (FINGER.test(name) || /^hand_/.test(name) ? name.at(-1) : null), centre = { l: new THREE.Vector3(), r: new THREE.Vector3() }, count = { l: 0, r: 0 };
	const v = new THREE.Vector3(), n = new THREE.Vector3();
	for (let i = 0; i < pos.count; i++) { const s = side(strongest(i)); if (s) { centre[s].add(v.fromBufferAttribute(pos, i)); count[s]++; } }
	for (const s of ["l", "r"]) centre[s].divideScalar(count[s] || 1);
	for (let i = 0; i < pos.count; i++) {
		const name = strongest(i), s = side(name);
		if (!s) continue;
		const out = v.fromBufferAttribute(pos, i).sub(centre[s]).normalize();
		n.fromBufferAttribute(nor, i).lerp(out, FINGER.test(name) ? FIT.fingerNormals : FIT.fingerNormals / 2).normalize(); // the palm half as far: no step at the knuckles
		nor.setXYZ(i, n.x, n.y, n.z);
	}
}

/**
 * Fits the parsed model (`scene`, GLTFLoader's) to the rig in place and answers what the look reads: { scene, bones
 * (by name), meshes, joints (per rig joint: its bone's index in `bones`, in rig order) }.
 */
export function fitToRig(scene) {
	scene.updateMatrixWorld(true);
	const meshes = [], bones = [];
	scene.traverse(o => { if (o.isSkinnedMesh) meshes.push(o); else if (o.isBone) bones.push(o); });
	const byName = new Map(bones.map(b => [b.name, b])), at = name => byName.get(name).getWorldPosition(new THREE.Vector3());
	const own = regionMaps(at), map = new Map();
	for (const bone of bones) { let b = bone; while (!own.has(b.name)) b = b.parent; map.set(bone, own.get(b.name)); }
	// the skin, moved with its bones: each vertex by its bones' maps, as skinning blends them
	const m = new THREE.Matrix4(), n = new THREE.Matrix3(), p = new THREE.Vector3(), q = new THREE.Vector3();
	for (const mesh of meshes) {
		const g = mesh.geometry, pos = g.attributes.position, nor = g.attributes.normal, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
		for (let i = 0; i < pos.count; i++) {
			m.elements.fill(0);
			for (let k = 0; k < 4; k++) {
				const w = sw.getComponent(i, k);
				if (w) m.elements.forEach((_, e) => { m.elements[e] += w * map.get(mesh.skeleton.bones[si.getComponent(i, k)]).elements[e]; });
			}
			pos.setXYZ(i, ...p.fromBufferAttribute(pos, i).applyMatrix4(m).toArray());
			nor.setXYZ(i, ...q.fromBufferAttribute(nor, i).applyMatrix3(n.getNormalMatrix(m)).normalize().toArray());
		}
		roundHands(mesh);
		pos.needsUpdate = nor.needsUpdate = true;
		g.computeBoundingBox();
		g.computeBoundingSphere();
	}
	// the bones at their new rest places: a joint's at the rig's, any other where its part's map takes it; turns kept
	const place = new Map(bones.map(b => [b, b.getWorldPosition(new THREE.Vector3()).applyMatrix4(map.get(b))]));
	for (const [joint, name] of Object.entries(BONE_OF)) place.set(byName.get(name), V(REST[INDEX[joint]]));
	const turn = new Map(bones.map(b => [b, b.getWorldQuaternion(new THREE.Quaternion())]));
	for (const bone of bones) {
		const up = bone.parent?.isBone ? bone.parent : null, from = up ? place.get(up) : new THREE.Vector3();
		bone.position.copy(place.get(bone)).sub(from).applyQuaternion(up ? turn.get(up).clone().invert() : bone.parent.getWorldQuaternion(new THREE.Quaternion()).invert());
	}
	scene.updateMatrixWorld(true);
	for (const mesh of meshes) mesh.skeleton.calculateInverses();
	return { scene, bones: byName, meshes, joints: Object.keys(BONE_OF) };
}
