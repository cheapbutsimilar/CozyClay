#!/usr/bin/env node
// Writes test/fixtures/mocap/walk.fbx (#15): the walk of walk.bvh as a binary FBX 7.4 the way Mixamo exports one.
// "mixamorig:" joint names, centimetres, Y up, facing +Z, keys at 30 fps, one take. Every bone has a rest rotation of its
// own (walk-poses.mjs), written as a PreRotation with a zero Lcl Rotation, and the keys are the Lcl Rotation on top of it
// (Euler XYZ, the FBX default order), so the loader's PreRotation path is what the test reads. The root's Lcl Translation
// is keyed with the root motion. Made up from scratch: no third-party data.
// `node tools/mocap/make-walk-fbx.mjs` rewrites the fixture.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Euler, Quaternion } from "three";
import { SOURCE_FPS, localOf, walkPoses } from "./walk-poses.mjs";

const KTIME = 46186158000; // FBX time units per second
const enc = new TextEncoder();

// a property: [type, value]; arrays are written uncompressed
function prop([type, value]) {
	if (type === "S") { const bytes = enc.encode(value), head = new DataView(new ArrayBuffer(5)); head.setUint8(0, 83); head.setUint32(1, bytes.length, true); return [new Uint8Array(head.buffer), bytes]; }
	const scalar = { I: [4, "setInt32"], D: [8, "setFloat64"], L: [8, "setBigInt64"] }[type];
	if (scalar) { const view = new DataView(new ArrayBuffer(1 + scalar[0])); view.setUint8(0, type.charCodeAt(0)); view[scalar[1]](1, type === "L" ? BigInt(value) : value, true); return [new Uint8Array(view.buffer)]; }
	const [size, set] = { f: [4, "setFloat32"], d: [8, "setFloat64"], i: [4, "setInt32"], l: [8, "setBigInt64"] }[type];
	const view = new DataView(new ArrayBuffer(13 + size * value.length));
	view.setUint8(0, type.charCodeAt(0)); view.setUint32(1, value.length, true); view.setUint32(5, 0, true); view.setUint32(9, size * value.length, true);
	value.forEach((v, k) => view[set](13 + size * k, type === "l" ? BigInt(v) : v, true));
	return [new Uint8Array(view.buffer)];
}

/** A node record { name, props: [[type, value]], children } at a file offset, as bytes. */
function record(node, offset) {
	const name = enc.encode(node.name), props = node.props.flatMap(prop), propLen = props.reduce((sum, b) => sum + b.length, 0);
	let at = offset + 13 + name.length + propLen;
	const kids = [];
	for (const child of node.children ?? []) { const bytes = record(child, at); kids.push(bytes); at += bytes.length; }
	if (kids.length) { kids.push(new Uint8Array(13)); at += 13; }
	const head = new DataView(new ArrayBuffer(13));
	head.setUint32(0, at, true); head.setUint32(4, node.props.length, true); head.setUint32(8, propLen, true); head.setUint8(12, name.length);
	return concat([new Uint8Array(head.buffer), name, ...props, ...kids]);
}

function concat(parts) {
	const out = new Uint8Array(parts.reduce((sum, b) => sum + b.length, 0));
	let at = 0;
	for (const part of parts) { out.set(part, at); at += part.length; }
	return out;
}

const P = (name, type, sub, flag, ...values) => ({ name: "P", props: [["S", name], ["S", type], ["S", sub], ["S", flag], ...values] });
const node = (name, props = [], children = []) => ({ name, props, children });
const DEG = 180 / Math.PI;
const fbxEuler = (q) => { const e = new Euler().setFromQuaternion(new Quaternion(...q), "ZYX"); return [e.x * DEG, e.y * DEG, e.z * DEG]; };
const qInv = ([x, y, z, w]) => [-x, -y, -z, w];
const qMul = (a, b) => new Quaternion(...a).multiply(new Quaternion(...b)).toArray();

/** The fixture as bytes. */
export function makeWalkFbx() {
	const { names, parents, rest, frames } = walkPoses(), objects = [], links = [];
	let id = 1000;
	const modelIds = names.map(() => (id += 1));
	names.forEach((name, k) => {
		const local = localOf(rest, parents, k), pre = fbxEuler(local.quat);
		objects.push(node("Model", [["L", modelIds[k]], ["S", `mixamorig:${name}`], ["S", "LimbNode"]], [
			node("Version", [["I", 232]]),
			node("Properties70", [], [
				P("RotationActive", "bool", "", "", ["I", 1]),
				P("PreRotation", "Vector3D", "Vector", "", ...pre.map((v) => ["D", v])),
				P("Lcl Translation", "Lcl Translation", "", "A", ...local.position.map((v) => ["D", v])),
				P("Lcl Rotation", "Lcl Rotation", "", "A", ["D", 0], ["D", 0], ["D", 0]),
			]),
		]));
		links.push(["OO", modelIds[k], parents[k] < 0 ? 0 : modelIds[parents[k]]]);
	});
	const stack = (id += 1), layer = (id += 1), times = frames.map((_, f) => Math.round((f * KTIME) / SOURCE_FPS));
	objects.push(node("AnimationStack", [["L", stack], ["S", "mixamo.com"], ["S", ""]]), node("AnimationLayer", [["L", layer], ["S", "BaseLayer"], ["S", ""]]));
	links.push(["OO", layer, stack]);
	const curves = (k, attr, values) => {
		const curveNode = (id += 1);
		objects.push(node("AnimationCurveNode", [["L", curveNode], ["S", attr], ["S", ""]]));
		links.push(["OO", curveNode, layer], ["OP", curveNode, modelIds[k], attr === "T" ? "Lcl Translation" : "Lcl Rotation"]);
		["X", "Y", "Z"].forEach((axis, a) => {
			const curve = (id += 1);
			objects.push(node("AnimationCurve", [["L", curve], ["S", ""], ["S", ""]], [
				node("Default", [["D", 0]]), node("KeyVer", [["I", 4008]]),
				node("KeyTime", [["l", times]]), node("KeyValueFloat", [["f", values.map((v) => v[a])]]),
			]));
			links.push(["OP", curve, curveNode, `d|${axis}`]);
		});
	};
	names.forEach((_, k) => {
		const pre = localOf(rest, parents, k).quat;
		curves(k, "R", frames.map((frame) => fbxEuler(qMul(qInv(pre), localOf(frame, parents, k).quat))));
		if (parents[k] < 0) curves(k, "T", frames.map((frame) => localOf(frame, parents, k).position));
	});
	const tree = [
		node("FBXHeaderExtension", [], [node("FBXHeaderVersion", [["I", 1003]]), node("FBXVersion", [["I", 7400]]), node("Creator", [["S", "CozyClay2-Director tools/mocap/make-walk-fbx.mjs"]])]),
		node("GlobalSettings", [], [node("Version", [["I", 1000]]), node("Properties70", [], [
			P("UpAxis", "int", "Integer", "", ["I", 1]), P("UpAxisSign", "int", "Integer", "", ["I", 1]),
			P("FrontAxis", "int", "Integer", "", ["I", 2]), P("FrontAxisSign", "int", "Integer", "", ["I", 1]),
			P("UnitScaleFactor", "double", "Number", "", ["D", 1]),
		])]),
		node("Objects", [], objects),
		node("Connections", [], links.map(([kind, child, parent, rel]) => node("C", [["S", kind], ["L", child], ["L", parent], ...(rel ? [["S", rel]] : [])]))),
	];
	const header = concat([enc.encode("Kaydara FBX Binary  \0"), new Uint8Array([0x1a, 0x00]), new Uint8Array(new Uint32Array([7400]).buffer)]);
	const parts = [header];
	let at = header.length;
	for (const top of tree) { const bytes = record(top, at); parts.push(bytes); at += bytes.length; }
	// the end: a null record, then the footer room the reader expects (160 bytes and 16 of alignment), left zero
	parts.push(new Uint8Array(13), new Uint8Array(176));
	return concat(parts);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	writeFileSync(new URL("../../test/fixtures/mocap/walk.fbx", import.meta.url), makeWalkFbx());
	console.log("wrote test/fixtures/mocap/walk.fbx");
}
