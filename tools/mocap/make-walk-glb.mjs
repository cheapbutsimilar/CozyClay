#!/usr/bin/env node
// Writes test/fixtures/mocap/walk.glb (#15): the walk of walk.bvh as a skinned glTF 2.0 binary, the way Blender exports a
// Mixamo character. An "Armature" node scaled 0.01 holds bones in centimetres (so the world is in metres) and is turned
// 180 degrees about +Y (the body faces -Z); "mixamorig:" joint names (three's GLTFLoader drops the colon); a
// one-triangle mesh skinned to the bones makes them a skin's joints. Two clips: "walk" (keys at 30 fps, root motion)
// and "idle" (the first walk frame held for 1 s), so the clip picker has a choice. Made up from scratch: no
// third-party data. `node tools/mocap/make-walk-glb.mjs` rewrites the fixture.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { SOURCE_FPS, localOf, walkPoses } from "./walk-poses.mjs";

const FLOAT = 5126, USHORT = 5123;
const COUNT = { SCALAR: 1, VEC3: 3, VEC4: 4 };

/** The fixture as bytes. */
export function makeWalkGlb() {
	const { names, parents, rest, frames } = walkPoses(), chunks = [], accessors = [], views = [];
	let length = 0;
	const accessor = (type, values, componentType = FLOAT, bounds = false) => {
		const array = componentType === FLOAT ? Float32Array.from(values) : Uint16Array.from(values);
		const bytes = new Uint8Array(array.buffer), pad = (4 - (bytes.length % 4)) % 4;
		views.push({ buffer: 0, byteOffset: length, byteLength: bytes.length });
		chunks.push(bytes, new Uint8Array(pad));
		length += bytes.length + pad;
		const n = COUNT[type], count = values.length / n, entry = { bufferView: views.length - 1, componentType, count, type };
		if (bounds) Object.assign(entry, { min: [...Array(n)].map((_, a) => Math.min(...values.filter((_, k) => k % n === a))), max: [...Array(n)].map((_, a) => Math.max(...values.filter((_, k) => k % n === a))) });
		accessors.push(entry);
		return accessors.length - 1;
	};
	// nodes: 0 the armature, 1..J the bones, J+1 the mesh
	const J = names.length, bone = (k) => 1 + k;
	const nodes = [{ name: "Armature", rotation: [0, 1, 0, 0], scale: [0.01, 0.01, 0.01], children: [bone(0), J + 1] }];
	names.forEach((name, k) => {
		const local = localOf(rest, parents, k), children = names.map((_, c) => c).filter((c) => parents[c] === k).map(bone);
		nodes.push({ name: `mixamorig:${name}`, translation: local.position, rotation: local.quat, ...(children.length ? { children } : {}) });
	});
	nodes.push({ name: "Body", mesh: 0, skin: 0 });
	const hips = rest.positions[0];
	const mesh = { name: "Body", primitives: [{ attributes: {
		POSITION: accessor("VEC3", [hips[0] - 10, hips[1], hips[2], hips[0] + 10, hips[1], hips[2], hips[0], hips[1] + 20, hips[2]], FLOAT, true),
		JOINTS_0: accessor("VEC4", [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], USHORT),
		WEIGHTS_0: accessor("VEC4", [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]),
	} }] };
	const clip = (name, poses, times) => {
		const input = accessor("SCALAR", times, FLOAT, true), samplers = [], channels = [];
		const track = (k, path, values) => {
			samplers.push({ input, output: accessor(path === "rotation" ? "VEC4" : "VEC3", values), interpolation: "LINEAR" });
			channels.push({ sampler: samplers.length - 1, target: { node: bone(k), path } });
		};
		names.forEach((_, k) => {
			track(k, "rotation", poses.flatMap((pose) => localOf(pose, parents, k).quat));
			if (parents[k] < 0) track(k, "translation", poses.flatMap((pose) => localOf(pose, parents, k).position));
		});
		return { name, samplers, channels };
	};
	const animations = [
		clip("walk", frames, frames.map((_, f) => f / SOURCE_FPS)),
		clip("idle", [frames[0], frames[0]], [0, 1]),
	];
	const json = {
		asset: { version: "2.0", generator: "CozyClay2-Director tools/mocap/make-walk-glb.mjs" },
		scene: 0, scenes: [{ nodes: [0] }], nodes, meshes: [mesh],
		skins: [{ joints: names.map((_, k) => bone(k)), skeleton: bone(0) }],
		animations, accessors, bufferViews: views, buffers: [{ byteLength: length }],
	};
	const text = new TextEncoder().encode(JSON.stringify(json)), jsonPad = (4 - (text.length % 4)) % 4;
	const total = 12 + 8 + text.length + jsonPad + 8 + length, out = new Uint8Array(total), view = new DataView(out.buffer);
	view.setUint32(0, 0x46546c67, true); view.setUint32(4, 2, true); view.setUint32(8, total, true);
	view.setUint32(12, text.length + jsonPad, true); view.setUint32(16, 0x4e4f534a, true);
	out.set(text, 20); out.fill(0x20, 20 + text.length, 20 + text.length + jsonPad);
	let at = 20 + text.length + jsonPad;
	view.setUint32(at, length, true); view.setUint32(at + 4, 0x004e4942, true);
	at += 8;
	for (const chunk of chunks) { out.set(chunk, at); at += chunk.length; }
	return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	writeFileSync(new URL("../../test/fixtures/mocap/walk.glb", import.meta.url), makeWalkGlb());
	console.log("wrote test/fixtures/mocap/walk.glb");
}
