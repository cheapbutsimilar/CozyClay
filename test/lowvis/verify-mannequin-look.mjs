#!/usr/bin/env node
// The mannequin look (src/lowvis/looks/mannequin-figure.js), the default figure, drawn from a rigged CC0 model file:
// 1. the file is the one recorded in public/lowvis/models/README.md, read once: a second read answers the same model
// 2. a look made before the file is in is an empty figure that fills in where it stands (look.ready); lookPending and
//    lookIn say whether a look waits for a file
// 3. the fit: every mapped bone stands at its rig joint's rest place, and on clips of the engine (a walk there and back
//    with its turns, a wave, two bodies) every joint the clip moves lands where the clip puts it, every frame
// 4. setPose writes bone turns and the pelvis's place only: no bone's length changes from frame to frame
// 5. a hand that holds something (grip.js) closes: its fingertips come back toward the wrist; an open hand is as at rest
// 6. materials: one per colour for every figure (the body ivory, or the character's own colour), graphite brows,
//    near-black eyes, matte; shadows on; the shared geometry and materials are marked so a dropped figure leaves them
// 7. the rig model made from the look (rig-model.js): its skin is the mannequin's once the file is in, with a body and
//    a dark part; before it is in, node makes it from the cube look
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { LOOKS, lookIn, lookPending } from "../../src/lowvis/looks/index.js";
import { MANNEQUIN_MODEL, loadMannequin, mannequinAsset } from "../../src/lowvis/looks/mannequin-asset.js";
import { BONE_OF } from "../../src/lowvis/looks/mannequin-fit.js";
import { mannequin } from "../../src/lowvis/looks/mannequin-figure.js";
import { INDEX, JOINT_COUNT, REST } from "../../src/lowvis/rig17.js";
import { buildRigModel } from "../../src/rig-model.js";

const REPO = new URL("../../", import.meta.url);
const clipOf = name => JSON.parse(readFileSync(new URL(`public/lowvis/clips/${name}.json`, REPO), "utf8"));
const REST_POS = new Float32Array(REST.flat()), REST_QUAT = new Float32Array(REST.flatMap(() => [0, 0, 0, 1]));

// --- 7 (before the file is read): node makes the rig model from the cube look ---
assert.equal(lookIn("mannequin"), false, "nothing has asked for the file yet");
const early = buildRigModel("x-bot-tpose", "mannequin");
assert.ok(early.getObjectByName("Figure_Surface"), "a rig model all the same, of the cube look");
assert.equal(lookIn("mannequin"), false, "making it asked for nothing");

// --- 1 and 2 ---
{
	const bytes = readFileSync(new URL(`public/${MANNEQUIN_MODEL}`, REPO));
	assert.equal(createHash("sha256").update(bytes).digest("hex"), "750039ca99401dfbb8e1e191f637cd5f98ae003111f1168d2c491fc02889c252", "the model file as recorded (public/lowvis/models/README.md)");
	assert.equal(lookPending("cube"), null, "a look of no file waits for nothing");
	assert.equal(lookIn("cube"), true);
	const before = mannequin({}), pending = lookPending("mannequin");
	assert.ok(pending instanceof Promise && before.object3D.children.length === 0, "a look made before the file is in is empty, and the file is on its way");
	before.setPose(REST_POS, REST_QUAT, 0); // a pose before it fills in is no error
	const asset = await pending;
	assert.ok(asset && asset === mannequinAsset() && asset === await loadMannequin(), "read once: every ask answers the one model");
	assert.equal(lookPending("mannequin"), null);
	assert.equal(lookIn("mannequin"), true);
	await before.ready;
	assert.equal(before.object3D.children.length, 1, "the early look filled in where it stands");
	assert.equal(LOOKS.mannequin, mannequin, "a look of LOOKS");
	let triangles = 0, bones = 0;
	before.object3D.traverse(o => { if (o.isSkinnedMesh) triangles += o.geometry.index.count / 3; if (o.isBone) bones++; });
	assert.deepEqual([triangles, bones], [14318, 65], "the whole model: 14,318 triangles on 65 bones");
	console.log("ok the model: the recorded file, read once; a look made early fills in");
}

// --- 3: the joints land where the clip puts them ---
const bonesOf = look => Object.fromEntries(Object.entries(BONE_OF).map(([joint, name]) => [joint, look.object3D.getObjectByName(name)]));
{
	const look = mannequin({}), bones = bonesOf(look), p = new THREE.Vector3();
	look.setPose(REST_POS, REST_QUAT, 0);
	look.object3D.updateMatrixWorld(true);
	for (const [joint, bone] of Object.entries(bones)) assert.ok(bone.getWorldPosition(p).distanceTo(new THREE.Vector3(...REST[INDEX[joint]])) < 1e-6, `${joint}: its bone at the rig's rest place`);
	let worst = 0, frames = 0, at = "";
	for (const name of ["sample/locomotion", "pi/wave", "sample/duo"]) for (const c of clipOf(name).characters) {
		const n = c.pos.length / (JOINT_COUNT * 3);
		for (let f = 0; f < n; f++, frames++) {
			look.setPose(c.pos, c.quat, f);
			look.object3D.updateMatrixWorld(true);
			for (const [joint, bone] of Object.entries(bones)) {
				const k = (f * JOINT_COUNT + INDEX[joint]) * 3, d = bone.getWorldPosition(p).distanceTo(new THREE.Vector3(c.pos[k], c.pos[k + 1], c.pos[k + 2]));
				if (d > worst) { worst = d; at = `${name} ${c.id} f${f} ${joint}`; }
			}
		}
	}
	assert.ok(worst < 1e-4, `every joint within 0.1 mm of the clip's (worst ${(worst * 1000).toFixed(3)} mm, ${at})`);
	console.log(`ok joints: ${frames} frames of a walk with its turns, a wave and two bodies; the worst joint ${(worst * 1000).toFixed(3)} mm from the clip's`);
}

// --- 4: turns only ---
{
	const look = mannequin({}), walk = clipOf("sample/locomotion").characters[0], lengths = () => { const out = []; look.object3D.traverse(o => { if (o.isBone && o.name !== "pelvis") out.push(o.position.length()); }); return out; };
	look.setPose(REST_POS, REST_QUAT, 0);
	const rest = lengths();
	for (const f of [0, 60, 140, 200, 300]) {
		look.setPose(walk.pos, walk.quat, f);
		assert.deepEqual(lengths(), rest, `frame ${f}: every bone's length as at rest`);
	}
	console.log("ok turns only: the bones keep their lengths; only the pelvis moves");
}

// --- 5: the fist ---
{
	const tip = (grip, side) => { const look = mannequin({}); look.setPose(REST_POS, REST_QUAT, 0, grip); look.object3D.updateMatrixWorld(true); const s = side === "Left" ? "l" : "r"; return [`middle_04_leaf_${s}`, `hand_${s}`].map(n => look.object3D.getObjectByName(n).getWorldPosition(new THREE.Vector3())); };
	for (const side of ["Left", "Right"]) {
		const [open, wrist] = tip(undefined, side), [closed] = tip({ [side]: 1 }, side), [other] = tip({ [side === "Left" ? "Right" : "Left"]: 1 }, side);
		assert.ok(closed.distanceTo(wrist) < open.distanceTo(wrist) - 0.08, `${side}: a held hand's fingertips come back toward the wrist (${open.distanceTo(wrist).toFixed(3)} -> ${closed.distanceTo(wrist).toFixed(3)} m)`);
		assert.ok(closed.y < wrist.y, `${side}: and under the palm`);
		assert.ok(other.distanceTo(open) < 1e-9, `${side}: the other hand's grip leaves it open`);
	}
	console.log("ok grip: a hand that holds something is a fist, the other stays open");
}

// --- 6: materials ---
{
	const materials = look => { const out = {}; look.object3D.traverse(o => { if (o.isSkinnedMesh) out[o.name] = o; }); return out; };
	const a = materials(mannequin({})), b = materials(mannequin({ tint: "#123456" })), red = materials(mannequin({ colour: "#aa3311" }));
	assert.deepEqual(Object.keys(a).sort(), ["Eyebrows", "Eyes", "SuperHero_Male"]);
	for (const name of Object.keys(a)) {
		assert.equal(a[name].material, b[name].material, `${name}: one material for every figure of the same colour`);
		assert.equal(a[name].geometry, b[name].geometry, `${name}: one geometry for every figure`);
		assert.ok(a[name].material.userData.shared && a[name].geometry.userData.shared, `${name}: marked shared`);
		assert.ok(a[name].castShadow && a[name].receiveShadow, `${name}: casts and takes shadows`);
		assert.equal(a[name].material.metalness, 0);
		assert.equal(a[name].material.map, null, "no textures");
	}
	assert.equal(a.SuperHero_Male.material.color.getHexString(), new THREE.Color("#e8e3d9").getHexString(), "an ivory body (a tint alone leaves it ivory)");
	assert.equal(a.SuperHero_Male.material.roughness, 0.62);
	assert.equal(red.SuperHero_Male.material.color.getHexString(), new THREE.Color("#aa3311").getHexString(), "a character's own colour is the body's");
	assert.equal(red.Eyes.material, a.Eyes.material, "the eyes stay near-black");
	assert.equal(a.Eyebrows.material.color.getHexString(), new THREE.Color("#33363c").getHexString(), "graphite brows");
	console.log("ok materials: one per colour, shared by every figure; ivory, graphite and near-black, matte, with shadows");
}

// --- 7 (after): the rig model's skin is the mannequin's ---
{
	const rig = buildRigModel("x-bot-tpose", "mannequin"), surface = rig.getObjectByName("Figure_Surface"), joints = rig.getObjectByName("Figure_Joints");
	assert.ok(surface?.isSkinnedMesh && joints?.isSkinnedMesh, "a body and a dark part (the brows and eyes)");
	const box = new THREE.Box3().setFromBufferAttribute(surface.geometry.attributes.position);
	assert.ok(Math.abs(box.max.y - 176.6) < 0.5 && Math.abs(box.min.y) < 1.5, `the mannequin's body at rest, in centimetres (${box.min.y.toFixed(1)} to ${box.max.y.toFixed(1)})`);
	assert.ok(early.getObjectByName("Figure_Surface").geometry.attributes.position.count !== surface.geometry.attributes.position.count, "another skin than the cube look's");
	console.log("ok rig model: made from the mannequin once its file is in, from the cube look before");
}
console.log("PASS verify-mannequin-look");
