// Map a mocap file's joints onto the Studio rig's core humanoid joints (ROADMAP_FORK.md A1). Pure.
// Names are normalised first (rig prefixes such as "mixamorig:", "mixamorig1:" or "Bip01", also without the colon
// three's loaders drop, "mixamorigHips"; side markers, case and separators), then matched against a synonym table; a
// spine of any length is spread over Spine / Spine1 / Spine2. Fingers and the other bones a file may carry stay
// unmapped: they keep the rig's rest pose.
// Presets: "mixamo" (Mixamo's own names, exact) and "heuristic" (CMU, Rokoko, Unity-humanoid and similar names). The AI
// mocap services (Uthana, Hunyuan Motion, QuickMagic, Plask, DeepMotion) have no preset of their own yet: their real
// export names need sample files to be confirmed (ROADMAP_FORK.md §6-14), so they go through "heuristic".

/** The 20 core joints, in the rig's names (x-bot-tpose.json). */
export const CORE_JOINTS = Object.freeze(["Hips", "Spine", "Spine1", "Spine2", "Neck", "Head",
	"LeftShoulder", "LeftArm", "LeftForeArm", "LeftHand", "RightShoulder", "RightArm", "RightForeArm", "RightHand",
	"LeftUpLeg", "LeftLeg", "LeftFoot", "RightUpLeg", "RightLeg", "RightFoot"]);
/** Toe joints map too when the file has them; they are not required. */
const OPTIONAL = Object.freeze(["LeftToeBase", "RightToeBase"]);

// role -> normalised names (side already removed) that mean it
const SYNONYMS = {
	hips: ["hips", "hip", "pelvis", "root", "cog", "centerofgravity"],
	neck: ["neck", "neck1", "neck01"],
	head: ["head"],
	shoulder: ["shoulder", "clavicle", "collar", "collarbone"],
	arm: ["arm", "upperarm", "uparm", "shldr", "humerus"],
	forearm: ["forearm", "lowerarm", "elbow", "radius", "loarm"],
	hand: ["hand", "wrist"],
	upleg: ["upleg", "upperleg", "thigh", "hip", "femur", "uprleg"],
	leg: ["leg", "lowerleg", "shin", "calf", "knee", "tibia", "lowleg"],
	foot: ["foot", "ankle"],
	toe: ["toebase", "toe", "toes", "ball"],
};
const WEAK_HIPS = new Set(["root", "cog", "centerofgravity"]);
const SIDED = { shoulder: "Shoulder", arm: "Arm", forearm: "ForeArm", hand: "Hand", upleg: "UpLeg", leg: "Leg", foot: "Foot", toe: "ToeBase" };

/** Lowercase letters and digits only, with rig prefixes taken off. */
export function normalizeBoneName(name) {
	return String(name ?? "")
		.replace(/^.*[:|]/, "")
		.replace(/^(mixamorig\d*|bip0?1|cc_base_|j_bip_[clr]_|def[-_]|b_)[_\s.-]?/i, "")
		.toLowerCase()
		.replace(/[^a-z0-9]/g, "");
}

/** { side: "Left"|"Right"|null, rest: the name without its side marker } of a raw joint name. */
export function sideOf(name) {
	const raw = String(name ?? "").replace(/^.*[:|]/, "").replace(/^(mixamorig\d*|bip0?1)[_\s.-]?/i, "");
	// one-letter markers are case-sensitive ("LHip", "l_arm", "arm.L"), or "leg" would read as a left "eg"
	const tests = [[/^left/i, "Left"], [/^right/i, "Right"], [/^[Ll](?=[_.\s-])|^L(?=[A-Z])/, "Left"], [/^[Rr](?=[_.\s-])|^R(?=[A-Z])/, "Right"],
		[/[_.\s-][Ll]$/, "Left"], [/[_.\s-][Rr]$/, "Right"], [/left$/i, "Left"], [/right$/i, "Right"]];
	for (const [pattern, side] of tests) {
		if (pattern.test(raw)) return { side, rest: normalizeBoneName(raw.replace(pattern, "")) };
	}
	return { side: null, rest: normalizeBoneName(raw) };
}

function roleOf(rest) {
	for (const [role, names] of Object.entries(SYNONYMS)) if (names.includes(rest)) return role;
	return null;
}

/**
 * Map joint names onto the rig.
 * @param {Array<{ name: string, parent: number }>} joints  the file's joints (parents before children)
 * @param {{ preset?: "mixamo"|"heuristic" }} [options]
 * @returns {{ map: Record<string, number>, missing: string[], preset: string }}  map: rig joint -> file joint index
 */
export function mapBones(joints, { preset = "heuristic" } = {}) {
	const map = {};
	if (preset === "mixamo") {
		joints.forEach((joint, index) => {
			const name = String(joint.name).replace(/^.*:/, "").replace(/^mixamorig\d*_?/i, "");
			if ((CORE_JOINTS.includes(name) || OPTIONAL.includes(name)) && map[name] === undefined) map[name] = index;
		});
	} else {
		joints.forEach((joint, index) => {
			const { side, rest } = sideOf(joint.name), role = roleOf(rest);
			if (!role || rest.startsWith("spine") || rest.startsWith("chest")) return;
			const name = SIDED[role] ? (side ? `${side}${SIDED[role]}` : null) : role === "hips" ? "Hips" : role === "neck" ? "Neck" : "Head";
			// "hip" alone is the pelvis without a side, a leg's top with one; a root or centre of gravity is the pelvis only
			// when nothing better names it (below)
			if (!name || (role === "hips" && (side || WEAK_HIPS.has(rest))) || map[name] !== undefined) return;
			map[name] = index;
		});
		if (map.Hips === undefined) {
			const weak = joints.findIndex((joint) => WEAK_HIPS.has(sideOf(joint.name).rest));
			if (weak >= 0) map.Hips = weak;
		}
		// a sided "hip" that read as the pelvis: the upper leg is the hip joint of a side
		joints.forEach((joint, index) => {
			const { side, rest } = sideOf(joint.name);
			if (side && rest === "hip" && map[`${side}UpLeg`] === undefined) map[`${side}UpLeg`] = index;
		});
		// the spine: every joint between the hips and the neck, spread over Spine, Spine1, Spine2
		if (map.Hips !== undefined && map.Neck !== undefined) {
			const chain = [];
			for (let at = joints[map.Neck].parent; at >= 0 && at !== map.Hips; at = joints[at].parent) chain.unshift(at);
			if (chain.length === 1) map.Spine = chain[0];
			else if (chain.length === 2) Object.assign(map, { Spine: chain[0], Spine2: chain[1] });
			else if (chain.length >= 3) Object.assign(map, { Spine: chain[0], Spine1: chain[Math.floor((chain.length - 1) / 2)], Spine2: chain.at(-1) });
		}
	}
	const missing = CORE_JOINTS.filter((name) => map[name] === undefined && !/^Spine[12]$/.test(name));
	return { map, missing, preset };
}

/** The preset a file most likely wants: Mixamo when every core joint, the whole spine too, has Mixamo's own name
 *  (a CMU file's Spine and Spine1 alone are not Mixamo's three). */
export function guessPreset(joints) {
	const { map } = mapBones(joints, { preset: "mixamo" });
	return CORE_JOINTS.every((name) => map[name] !== undefined) ? "mixamo" : "heuristic";
}
