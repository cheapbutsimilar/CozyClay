// An .fbx or .glb animation file as mocap (ROADMAP_FORK.md A1, #15): the thin three.js side of the import. three's
// FBXLoader / GLTFLoader parse the file; this reads its bones and clips, plays a chosen clip with an AnimationMixer and
// samples every bone in the world at 24 fps; anim-skeleton.js turns that into the BVH shape the rest of src/mocap/ reads.
// The panel imports this module dynamically, and it imports the loaders dynamically, so neither weighs on the first load.
//
// Choices (the BVH path's defaults, or why not):
// - World space: a bone's pose includes every node above it (an armature turned or scaled 0.01, FBXLoader's Z-up turn),
//   so the file lands Y-up in metres or centimetres alike; retargetBvh scales by hip height and turns the body to face
//   the rig, as it does for a BVH, so cm vs m and a +Z vs -Z front need nothing more here.
// - Rest is the pose the file's nodes stand in before a clip plays (FBX Lcl transforms with PreRotation, glTF node TRS):
//   the bind pose the exporter wrote. A BVH's rest is its OFFSETs, the same idea.
// - 24 fps: the clip is sampled at the take's own rate, so retargetBvh's resampling is exact; `keyFps` keeps the file's
//   key rate for the summary.
// - Joints: the bones (isBone) of the largest bone tree; a mesh-less glTF without a skin has no bones, then every node
//   a clip animates and the nodes between them count. FBXLoader's copy of a bone shared by two skinned meshes (a bone
//   under a bone of its own name, at its place) is not a joint (as character-import.js reads it).
// - Root motion: the root's world path, as the BVH root channels: retargetBvh keeps it, from the first frame on.
import { AnimationMixer, LoopOnce, Quaternion, Vector3 } from "three";
import { bvhFromPoses } from "./anim-skeleton.js";

const SAMPLE_FPS = 24;
const IDENTITY = 1e-9;

/** A problem with the file, with a code the panel words (NO_SKELETON, NO_CLIP, UNREADABLE). */
const fail = (code, message) => Object.assign(new Error(message), { code });

async function parseScene(buffer, format) {
	try {
		if (format === "fbx") {
			const { FBXLoader } = await import("three/examples/jsm/loaders/FBXLoader.js");
			const scene = new FBXLoader().parse(buffer, "");
			return { scene, clips: scene.animations ?? [] };
		}
		// a Draco- or meshopt-compressed mesh beside the skeleton must not stop the read (scene-mesh-cache.js sets the same)
		const [{ GLTFLoader }, { DRACOLoader }, { MeshoptDecoder }] = await Promise.all([import("three/examples/jsm/loaders/GLTFLoader.js"),
			import("three/examples/jsm/loaders/DRACOLoader.js"), import("three/examples/jsm/libs/meshopt_decoder.module.js")]);
		const draco = new DRACOLoader();
		try {
			const gltf = await new GLTFLoader().setDRACOLoader(draco).setMeshoptDecoder(MeshoptDecoder).parseAsync(buffer, "");
			return { scene: gltf.scene, clips: gltf.animations ?? [] };
		} finally { draco.dispose(); }
	} catch (error) {
		throw Object.assign(fail("UNREADABLE", error?.message ?? String(error)), { cause: error });
	}
}

const sharedBoneCopy = (o) => o.parent?.isBone && o.parent.name === o.name && o.position.lengthSq() < IDENTITY
	&& Math.abs(Math.abs(o.quaternion.w) - 1) < IDENTITY;

/** The joints: the largest bone tree in parent-before-child order, each with its nearest joint above. */
function jointsOf(scene, clips) {
	const pick = [];
	scene.traverse((o) => { if (o.isBone && !sharedBoneCopy(o)) pick.push(o); });
	if (!pick.length) {
		// no skin: the nodes the clips animate and the nodes above them (an armature becomes the root joint)
		const names = new Set(clips.flatMap((clip) => clip.tracks.map((track) => track.name.replace(/\.[^.]+$/, ""))));
		const keep = new Set();
		scene.traverse((o) => { if (o !== scene && names.has(o.name)) for (let up = o; up && up !== scene; up = up.parent) keep.add(up); });
		scene.traverse((o) => { if (keep.has(o)) pick.push(o); });
	}
	const set = new Set(pick), parentOf = (o) => { for (let up = o.parent; up; up = up.parent) if (set.has(up)) return up; return null; };
	const tops = pick.filter((o) => !parentOf(o));
	const size = (o) => pick.filter((p) => { for (let up = p; up; up = parentOf(up)) if (up === o) return true; return false; }).length;
	const top = tops.reduce((best, o) => (!best || size(o) > size(best) ? o : best), null);
	if (!top) return [];
	const joints = [], index = new Map();
	scene.traverse((o) => {
		if (!set.has(o)) return;
		const parent = parentOf(o);
		if (o !== top && !index.has(parent)) return;
		index.set(o, joints.length);
		joints.push({ node: o, parent: o === top ? -1 : index.get(parent) });
	});
	return joints;
}

/** The key rate of a clip (keys per second of its densest track), for the summary. */
function keyFps(clip) {
	let best = 0;
	for (const track of clip.tracks) {
		const span = track.times.at(-1) - track.times[0];
		if (track.times.length > 1 && span > 0) best = Math.max(best, (track.times.length - 1) / span);
	}
	return Math.round(best * 100) / 100 || null;
}

function sample(scene, joints) {
	scene.updateMatrixWorld(true);
	const p = new Vector3(), q = new Quaternion(), s = new Vector3(), quats = [], positions = [];
	for (const { node } of joints) {
		node.matrixWorld.decompose(p, q, s);
		quats.push([q.x, q.y, q.z, q.w]);
		positions.push([p.x, p.y, p.z]);
	}
	return { quats, positions };
}

/**
 * Read an animation file.
 * @param {ArrayBuffer} buffer
 * @param {"fbx"|"glb"} format
 * @returns {Promise<{ format: string, joints: number, clips: Array<{ name: string, seconds: number, keyFps: number|null }>,
 *   bvh: (clip: number) => ReturnType<import("./bvh.js").parseBvh> }>}  bvh(k): clip k sampled at 24 fps, BVH-shaped
 */
export async function readAnimFile(buffer, format) {
	const { scene, clips } = await parseScene(buffer, format);
	const joints = jointsOf(scene, clips);
	if (joints.length < 2) throw fail("NO_SKELETON", "the file has no skeleton");
	if (!clips.length) throw fail("NO_CLIP", "the file has no animation");
	// every node's own transform as the file left it: a clip only moves the nodes it has tracks for, so the rest goes
	// back before each clip is sampled (and after, for the caller)
	const saved = [];
	scene.traverse((o) => saved.push([o, o.position.clone(), o.quaternion.clone(), o.scale.clone()]));
	const restore = () => saved.forEach(([o, p, q, s]) => { o.position.copy(p); o.quaternion.copy(q); o.scale.copy(s); });
	const rest = sample(scene, joints);
	const named = joints.map(({ node, parent }) => ({ name: node.name, parent }));
	const cache = new Map();
	const bvh = (k) => {
		const clip = clips[k];
		if (!clip) throw fail("NO_CLIP", `the file has no clip ${k}`);
		if (cache.has(k)) return cache.get(k);
		restore();
		const mixer = new AnimationMixer(scene), action = mixer.clipAction(clip);
		action.setLoop(LoopOnce, 1).clampWhenFinished = true;
		action.play();
		const count = Math.max(1, Math.floor(clip.duration * SAMPLE_FPS + 1e-6) + 1), frames = [];
		for (let f = 0; f < count; f += 1) {
			mixer.setTime(Math.min(clip.duration, f / SAMPLE_FPS));
			frames.push(sample(scene, joints));
		}
		mixer.stopAllAction();
		mixer.uncacheRoot(scene);
		restore();
		const out = bvhFromPoses({ joints: named, rest, frames, fps: SAMPLE_FPS });
		cache.set(k, out);
		return out;
	};
	return { format, joints: joints.length, clips: clips.map((clip) => ({ name: clip.name || "clip", seconds: Math.round(clip.duration * 100) / 100, keyFps: keyFps(clip) })), bvh };
}
