// Lay a parsed shot recipe (shot-recipe.js) onto a shot of THIS project.
// Pure planning: it answers the shot fields, the stage fields and the guide
// mode to write, plus a list of notes for what could not travel as it was.
// The caller writes them through the command bus (shot.replace, stage.set,
// view.setGuideMode), so every write is validated and undoable like any edit.
//
// Notes are codes with data, not sentences: the panel words them in the UI
// language (ShotRecipePanel.jsx), tests read the codes.

import { createCameraBlock } from "./camera-block.js";
import { focalMmToFov, shotAspectRatio } from "./shot.js";
import { STUDIO_ELEMENTS, isSettableElement } from "./studio-elements.js";
// The editor lens range (domains/shots.js cameraPatch, shot.setLens).
import { EDITOR_FOV_MAX, EDITOR_FOV_MIN } from "./lens-presets.js";

const DEG = 180 / Math.PI;
const LIGHTING_KEYS = new Set(STUDIO_ELEMENTS.filter((row) => row.path.startsWith("stage.lighting.") && isSettableElement(row)).map((row) => row.path.slice("stage.lighting.".length)));
const KEY_LIGHT_KEYS = new Set(STUDIO_ELEMENTS.filter((row) => row.path.startsWith("stage.keyLight.") && isSettableElement(row)).map((row) => row.path.slice("stage.keyLight.".length)));
/** The parts of a recipe a person can choose to apply. */
export const RECIPE_PARTS = Object.freeze(["camera", "frame", "lights"]);

/** The cast member a stored { kind, name } names here, by exact name, characters first for a character. */
function resolveRef(ref, characters, objects) {
	if (!ref) return null;
	const pools = ref.kind === "object" ? [objects, characters] : [characters, objects];
	for (const pool of pools) {
		const found = pool.find((entry) => (entry.name ?? entry.id) === ref.name);
		if (found) return found.id;
	}
	return null;
}

/** Spread recipe key offsets over a shot of `length` frames (same length: unchanged). */
function retime(offset, recipeLength, length) {
	if (recipeLength === length || recipeLength <= 1) return Math.min(offset, length - 1);
	return Math.round((offset * (length - 1)) / (recipeLength - 1));
}

/**
 * @param {object} recipe          a recipe parseRecipe accepted
 * @param {object} target
 * @param {{id:string,startFrame:number,endFrame:number,camera?:object,optics?:object}} target.shot  the shot to write
 * @param {{shotAspect?:string,sensorId?:string,keyLight?:object,lighting?:object}} target.stage    the stage as it is now
 * @param {Array<{id:string,name?:string}>} [target.characters]
 * @param {Array<{id:string,name?:string}>} [target.objects]
 * @param {(character:object)=>({frameCount?:number}|null)} [target.motionOf]
 * @param {string[]} [target.parts]  which of RECIPE_PARTS to apply (default all)
 * @returns {{ shot: object|null, stage: object|null, guideMode: string|null, notes: Array<{code:string}> }}
 */
export function planRecipeApply(recipe, { shot, stage = {}, characters = [], objects = [], motionOf = () => null, parts = RECIPE_PARTS }) {
	const notes = [];
	const want = new Set(parts);
	const camera = recipe.camera;
	const stagePatch = {};
	if (want.has("frame")) {
		if (camera.aspect && camera.aspect !== stage.shotAspect) stagePatch.shotAspect = camera.aspect;
		if (camera.sensorId && camera.sensorId !== stage.sensorId) stagePatch.sensorId = camera.sensorId;
	}
	// The lens is millimetres: it becomes a field of view on the filmback the shot will have once this applies.
	const filmback = { sensorId: stagePatch.sensorId ?? stage.sensorId, aspectRatio: shotAspectRatio(stagePatch.shotAspect ?? stage.shotAspect) };
	let shotPatch = null;
	if (want.has("camera")) {
		const length = shot.endFrame - shot.startFrame + 1;
		if (length !== camera.durationFrames && camera.keys.length) notes.push({ code: "retimed", from: camera.durationFrames, to: length });
		const byFrame = new Map();
		for (const key of camera.keys) {
			const frame = shot.startFrame + retime(key.offset, camera.durationFrames, length);
			const wanted = focalMmToFov(key.framing.focalMm, filmback.sensorId, filmback.aspectRatio) * DEG;
			const fovDeg = Math.min(EDITOR_FOV_MAX, Math.max(EDITOR_FOV_MIN, wanted));
			if (fovDeg !== wanted) notes.push({ code: "lens-clamped", focalMm: key.framing.focalMm, fovDeg: wanted });
			const { pos, yaw, pitch, rollDeg } = key.framing;
			if (byFrame.has(frame)) notes.push({ code: "keys-merged", frame });
			byFrame.set(frame, { frame, ...(key.ease ? { ease: key.ease } : {}), framing: { pos: { ...pos }, yaw, pitch, fovDeg, ...(rollDeg ? { rollDeg } : {}) } });
		}
		const block = { ...(camera.block ?? {}) };
		if (block.aim?.refs) {
			const { refs, ...aim } = block.aim;
			const ids = refs.map((ref) => resolveRef(ref, characters, objects));
			refs.forEach((ref, index) => { if (!ids[index]) notes.push({ code: "cast-missing", role: "aim", name: ref.name }); });
			block.aim = ids.some(Boolean) ? { ...aim, ids: ids.filter(Boolean) } : null;
		}
		const subjectIds = (camera.subjects ?? []).map((ref) => {
			const id = resolveRef(ref, characters, objects);
			if (!id) notes.push({ code: "cast-missing", role: "subject", name: ref.name });
			return id;
		}).filter(Boolean);
		const focusRef = camera.optics?.focus ?? null;
		const focusTargetId = focusRef ? resolveRef(focusRef, characters, objects) : null;
		if (focusRef && !focusTargetId) notes.push({ code: "cast-missing", role: "focus", name: focusRef.name });
		shotPatch = {
			cameraKeys: [...byFrame.values()].sort((a, b) => a.frame - b.frame),
			camera: createCameraBlock(block),
			optics: { shiftX: camera.optics?.shiftX ?? 0, shiftY: camera.optics?.shiftY ?? 0, focusTargetId },
			subjectIds,
			targetModel: camera.targetModel ?? null,
		};
	}
	if (want.has("lights") && recipe.lights) {
		const pick = (value, allowed, field) => {
			if (!value) return null;
			const kept = Object.fromEntries(Object.entries(value).filter(([key]) => allowed.has(key)));
			// a loaded HDR file lives in the project that loaded it; the built-in maps travel
			if (field === "lighting" && typeof kept.hdr === "string" && !kept.hdr.startsWith("builtin:")) { notes.push({ code: "hdr-dropped", hdr: kept.hdr }); kept.hdr = null; }
			return Object.keys(kept).length ? kept : null;
		};
		const keyLight = pick(recipe.lights.keyLight, KEY_LIGHT_KEYS, "keyLight");
		const lighting = pick(recipe.lights.lighting, LIGHTING_KEYS, "lighting");
		if (keyLight) stagePatch.keyLight = keyLight;
		if (lighting) stagePatch.lighting = lighting;
	}
	for (const ref of recipe.motion?.subjects ?? []) {
		const character = characters.find((entry) => (entry.name ?? entry.id) === ref.name);
		const take = character ? motionOf(character) : null;
		notes.push({ code: !character ? "motion-cast-missing" : !take ? "motion-missing" : take.frameCount === ref.frames ? "motion-matches" : "motion-differs", name: ref.name });
	}
	return {
		shot: shotPatch,
		stage: Object.keys(stagePatch).length ? stagePatch : null,
		guideMode: want.has("frame") && camera.guides ? camera.guides : null,
		notes,
	};
}

/** The shot document with `patch` written onto the shot `shotId` (for shot.replace). */
export function shotsWithRecipe(shots, shotId, patch) {
	return shots.map((entry) => {
		if (entry.id !== shotId) return entry;
		const next = { ...entry, ...patch };
		if (!patch.targetModel) delete next.targetModel;
		if (!patch.subjectIds?.length) delete next.subjectIds;
		return next;
	});
}
