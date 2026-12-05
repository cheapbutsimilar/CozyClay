// Seedance shot pack (ROADMAP_FORK.md A4): one ZIP per shot holding everything a Seedance 2.5 generation and a
// ControlNet-style tool need, all drawn through the same offscreen capture rig so the files register frame for frame.
// Pure: the caller renders the clips and frames (App's keyframe pack and runShotExport) and hands the bytes in.
//
//   <n>-<shot>/rgb/clip.mp4, rgb/first.png, rgb/last.png   beauty pass and its end frames
//   <n>-<shot>/depth/depth.mp4, normal/normal.mp4          conditioning passes of the same frames
//   <n>-<shot>/camera_prompt.txt + .json                   the A7 prompt, text-only and reference-clip modes
//   <n>-<shot>/shot.recipe.json                            the A8 recipe: camera keys, lens, frame, lights
//   <n>-<shot>/camera.json, manifest.json, README.md
//   <n>-<shot>/refs/<tag>.<ext>, refs/sheets.json, refs/assemble.md   the reference sheets of the slots the shot uses
//                                                         (reference-sheet.js), after the entries above; none without a sheet

import { buildZip } from "./zip-store.js";
import { cameraPromptsText } from "./camera-prompt.js";
import { serializeRecipe } from "./shot-recipe.js";
import { buildSheetRefs } from "./reference-sheet.js";

export const SEEDANCE_PACK_SCHEMA = "cozyclay.seedance-pack.v1";
// Past this many frames a pack is heavy to upload and a reference clip drifts (seedance-camera-control/index.html).
export const PACK_FRAME_WARN = 240;

function slug(title) {
	const text = String(title ?? "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
	return text || "shot";
}

/** `cozyclay-seedance-<n>-<slug>.zip` for a shot at timeline position `index` (0-based). */
export function seedancePackName(shot, index) {
	return `cozyclay-seedance-${index + 1}-${slug(shot.name)}.zip`;
}

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

function readme({ manifest, promptRecord, hasLast, refs }) {
	const frames = manifest.frames;
	const lines = [
		`# CozyClay Seedance shot pack — ${manifest.shot.name}`,
		"",
		`${frames.count} frames (${frames.start}-${frames.end}) at ${manifest.fps} fps = ${manifest.durationS.toFixed(1)} s, ${manifest.aspect} at ${manifest.size.width}x${manifest.size.height}.`,
		`Pose rhythm: ${manifest.stepMode === "1" ? "on 1s (every frame)" : manifest.stepMode === "keys" ? "key-pose hold" : `on ${manifest.stepMode}s`}.${manifest.handheld ? " The camera carries a seeded handheld drift." : ""}`,
		"Every file below was drawn through the same camera on the same frames, so they line up pixel for pixel.",
		"",
		"## Files",
		"",
		"- `rgb/clip.mp4`: the shot as greybox video. With Seedance 2.5 attach it as the reference clip (@vid1): it carries the camera move, framing and timing.",
		"- `rgb/first.png`: the first frame. Use it as the first frame (image-to-video) for a locked-off shot, or as a reference image.",
		hasLast ? "- `rgb/last.png`: the last frame, where the move lands." : "- `rgb/last.png`: not included (the shot is one frame long).",
		"- `depth/depth.mp4`: depth pass, near is white and far is black (log ramp). A conditioning input for ControlNet-style tools.",
		"- `normal/normal.mp4`: surface normal pass of the same frames. A conditioning input for ControlNet-style tools.",
		"- `camera_prompt.txt` / `camera_prompt.json`: the camera as an English Seedance 2.5 prompt, in two modes (below).",
		"- `shot.recipe.json`: this shot's camera keys, lens, frame and lights; File > Load recipe in CozyClay lays it onto another shot.",
		"- `camera.json`: camera keys and the framing at the first and last frame.",
		"- `manifest.json`: what is in this pack, machine-readable.",
		"",
		"## Using it with Seedance 2.5",
		"",
		"1. Attach `rgb/clip.mp4` as the reference clip and use the **reference-clip** prompt: the clip carries the camera, so the words do not describe it again.",
		"2. Without a reference clip, use the **text-only** prompt; add `rgb/first.png` as the first frame to pin the composition.",
		"3. Prompt only for what the greybox does not carry: materials, wardrobe, weather, mood. One generation is one shot; reference clips hold best at 3-5 s.",
		"",
		"Seedance's own support for depth or normal conditioning is not confirmed (ROADMAP_FORK.md §6-13); the passes are for tools that take them.",
		"",
		"## Camera prompt",
		"",
		"Text-only:",
		"",
		promptRecord.prompts.text,
		"",
		"With the reference clip as @vid1:",
		"",
		promptRecord.prompts.reference,
	];
	if (refs.table) {
		lines.push("", "## Reference sheets", "",
			`\`refs/\` holds ${refs.count.files} reference picture${refs.count.files === 1 ? "" : "s"} for ${refs.count.slots} of this shot's slots (cast members and props), longest edge 1024.`,
			"- `refs/sheets.json`: which file and which prompt tag belong to which slot, and each slot's style note.",
			"- `refs/assemble.md`: the same as one line per picture: the file to attach, the tag to write, the style text to paste.",
			...refs.table.sheets.map((row) => `- \`${row.file}\`: ${row.slot.name}, ${row.role}, prompt tag \`${row.promptTag}\`.`));
	}
	if (manifest.warnings.length) lines.push("", "## Warnings", "", ...manifest.warnings.map((warning) => `- ${warning.message}`));
	return `${lines.join("\n")}\n`;
}

/**
 * The ZIP entries of one shot's pack.
 * @param {object} input
 * @param {{ id: string, name: string, startFrame: number, endFrame: number, camera?: object }} input.shot
 * @param {number} input.index            the shot's place on the timeline (0-based)
 * @param {number} [input.fps]
 * @param {string} input.aspect           the output ratio label
 * @param {{ width: number, height: number }} input.size
 * @param {{ first: Uint8Array, last: Uint8Array|null, clip: { data: Uint8Array, ext: string } }} input.rgb
 * @param {{ data: Uint8Array, ext: string }} input.depth
 * @param {{ data: Uint8Array, ext: string }} input.normal
 * @param {object} input.camera           camera.json content
 * @param {object} input.promptRecord     cameraPromptRecord() of the shot (camera-prompt.js)
 * @param {object} input.recipe           captureRecipe() of the shot (shot-recipe.js)
 * @param {string} [input.stepMode]       the A5 pose rhythm the clips were made on
 * @param {{ slots: object[], files?: Map<string, object> }} [input.sheets]  the slots the shot uses and their picture bytes (reference-sheet.js buildSheetRefs)
 * @returns {{ entries: Array<{ name: string, data: Uint8Array|string }>, manifest: object }}
 */
function seedancePackEntries({ shot, index, fps = 24, aspect, size, rgb, depth, normal, camera, promptRecord, recipe, stepMode = "1", sheets = null }) {
	const folder = `${index + 1}-${slug(shot.name)}`;
	const count = shot.endFrame - shot.startFrame + 1;
	const files = [
		["rgb/clip." + rgb.clip.ext, rgb.clip.data],
		["rgb/first.png", rgb.first],
		...(rgb.last ? [["rgb/last.png", rgb.last]] : []),
		["depth/depth." + depth.ext, depth.data],
		["normal/normal." + normal.ext, normal.data],
	];
	const warnings = [];
	if (count > PACK_FRAME_WARN) warnings.push({ code: "long-shot", frames: count, limit: PACK_FRAME_WARN, message: `The shot is ${count} frames, over ${PACK_FRAME_WARN}: the pack is large and a long reference clip drifts toward its end.` });
	for (const warning of promptRecord.warnings ?? []) {
		if (warning.code === "reference-length") warnings.push({ ...warning, message: `As a reference clip ${warning.durationS.toFixed(1)} s is outside the ${warning.min}-${warning.max} s that hold best.` });
	}
	const refs = buildSheetRefs(sheets ?? {});
	warnings.push(...refs.warnings);
	const manifest = {
		schema: SEEDANCE_PACK_SCHEMA,
		target: "seedance-2.5",
		shot: { id: shot.id, name: shot.name, index: index + 1 },
		frames: { start: shot.startFrame, end: shot.endFrame, count },
		fps,
		durationS: Math.round((count / fps) * 10) / 10,
		aspect,
		size: { width: size.width, height: size.height },
		stepMode,
		handheld: Boolean(shot.camera?.handheld),
		files: [...files.map(([name]) => name), "camera_prompt.txt", "camera_prompt.json", "shot.recipe.json", "camera.json", "README.md", ...refs.entries.map((entry) => entry.name)],
		refs: refs.count,
		warnings: warnings.map(({ message, ...rest }) => ({ ...rest, message })),
	};
	const entries = [
		...files.map(([name, data]) => ({ name: `${folder}/${name}`, data })),
		{ name: `${folder}/camera_prompt.txt`, data: cameraPromptsText([promptRecord]) },
		{ name: `${folder}/camera_prompt.json`, data: json(promptRecord) },
		{ name: `${folder}/shot.recipe.json`, data: serializeRecipe(recipe) },
		{ name: `${folder}/camera.json`, data: json({ ...camera, fps, startFrame: shot.startFrame, endFrame: shot.endFrame }) },
		{ name: `${folder}/manifest.json`, data: json(manifest) },
		{ name: `${folder}/README.md`, data: readme({ manifest, promptRecord, hasLast: Boolean(rgb.last), refs }) },
		...refs.entries.map((entry) => ({ name: `${folder}/${entry.name}`, data: entry.data })),
	];
	return { entries, manifest };
}

/** The pack as ZIP bytes, its entries and its manifest. */
export function buildSeedancePack(input) {
	const { entries, manifest } = seedancePackEntries(input);
	return { bytes: buildZip(entries), entries, manifest, name: seedancePackName(input.shot, input.index) };
}
