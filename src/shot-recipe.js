// Shot recipe (cozyclay.recipe.v1): one shot's camera move, lens, frame and
// lights as a portable file, so a setup found once can be laid onto another
// shot or another project. Pure data: no three.js, no React, no DOM.
//
// What travels and how:
// - camera keys are stored relative to the shot start (`offset`) and carry the
//   lens as a focal length in millimetres, not a field of view: a 35 mm move
//   stays a 35 mm move on whatever filmback it is applied to;
// - cast references (shot subjects, the focus target, a rail's aim) are
//   stored by NAME, because ids are local to one project (shot-recipe-apply.js
//   maps them back);
// - motion is a reference only (who had a take, how long): a take has no
//   content hash yet, so nothing is installed from a recipe (ROADMAP_FORK §6-3);
// - fields this build does not know are kept as they were read, so a recipe
//   written by a newer fork build survives a load-and-save here.

import { EASES } from "./camera-move.js";
import { createCameraBlock } from "./camera-block.js";
import { SENSOR_FORMATS, SHOT_ASPECT_RATIOS, fovToFocalMm, shotAspectRatio } from "./shot.js";
import { GUIDE_MODES } from "./shot-guides.js";

export const RECIPE_SCHEMA = "cozyclay.recipe.v1";
const RECIPE_VERSION = 1;
const RECIPE_FILE_SUFFIX = ".recipe.json";
const MAX_FRAMES = 28800;
const MAX_KEYS = 600;
const NAME_MAX = 120;
const finite = Number.isFinite;
const isObject = (value) => !!value && typeof value === "object" && !Array.isArray(value);
const clone = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

/** Where a cast id points, as a name that survives a trip to another project. */
function castRef(id, characters, objects) {
	const character = characters.find((entry) => entry.id === id);
	if (character) return { kind: "character", name: character.name ?? character.id };
	const object = objects.find((entry) => entry.id === id);
	return object ? { kind: "object", name: object.name ?? object.id } : null;
}

/**
 * Capture a recipe from a shot and the stage it plays on.
 * @param {object} input
 * @param {{name?:string,startFrame:number,endFrame:number,cameraKeys?:Array,camera?:object,optics?:object,targetModel?:string,subjectIds?:string[]}} input.shot
 * @param {{shotAspect?:string,sensorId?:string,keyLight?:object,lighting?:object,cameraPresetId?:string|null}} input.stage
 * @param {string} [input.name]       recipe name (default: the shot's)
 * @param {string} [input.guideMode]  composition guide shown with the shot
 * @param {Array<{id:string,name?:string,model?:string}>} [input.characters]
 * @param {Array<{id:string,name?:string}>} [input.objects]
 * @param {(character:object)=>({frameCount?:number,name?:string}|null)} [input.motionOf] the take a character plays
 */
export function captureRecipe({ shot, stage = {}, name, guideMode, characters = [], objects = [], motionOf = () => null }) {
	const filmback = { sensorId: stage.sensorId, aspectRatio: shotAspectRatio(stage.shotAspect) };
	const keys = (shot.cameraKeys ?? []).map((key) => {
		const { pos, yaw, pitch, fovDeg, rollDeg } = key.framing;
		return {
			offset: key.frame - shot.startFrame,
			...(key.ease ? { ease: key.ease } : {}),
			framing: { pos: { x: pos.x, y: pos.y, z: pos.z }, yaw, pitch, focalMm: fovToFocalMm((fovDeg * Math.PI) / 180, filmback.sensorId, filmback.aspectRatio), ...(rollDeg ? { rollDeg } : {}) },
		};
	});
	const block = clone(createCameraBlock(shot.camera));
	if (block.aim?.ids) {
		const { ids, ...aim } = block.aim;
		block.aim = { ...aim, refs: ids.map((id) => castRef(id, characters, objects)).filter(Boolean) };
	}
	const focus = shot.optics?.focusTargetId ? castRef(shot.optics.focusTargetId, characters, objects) : null;
	const subjects = (shot.subjectIds ?? []).map((id) => castRef(id, characters, objects)).filter(Boolean);
	const motion = characters.map((character) => {
		const take = motionOf(character);
		return take ? { name: character.name ?? character.id, model: character.model ?? null, frames: take.frameCount ?? null, take: take.name ?? null } : null;
	}).filter(Boolean);
	return {
		schema: RECIPE_SCHEMA,
		name: String(name ?? shot.name ?? "Shot recipe").slice(0, NAME_MAX),
		camera: {
			durationFrames: shot.endFrame - shot.startFrame + 1,
			keys,
			block,
			...(keys.length ? { lens: { focalMm: keys[0].framing.focalMm } } : block.focalMm ? { lens: { focalMm: block.focalMm } } : {}),
			...(stage.shotAspect ? { aspect: stage.shotAspect } : {}),
			...(stage.sensorId ? { sensorId: stage.sensorId } : {}),
			...(guideMode ? { guides: guideMode } : {}),
			optics: { shiftX: shot.optics?.shiftX ?? 0, shiftY: shot.optics?.shiftY ?? 0, focus },
			subjects,
			...(shot.targetModel ? { targetModel: shot.targetModel } : {}),
		},
		lights: { keyLight: clone(stage.keyLight ?? null), lighting: clone(stage.lighting ?? null) },
		motion: motion.length ? { kind: "reference", subjects: motion } : null,
		presets: { cameraPreset: stage.cameraPresetId ?? null },
	};
}

/** The recipe as the bytes of a `.recipe.json` file. */
export function serializeRecipe(recipe) {
	return `${JSON.stringify(recipe, null, 2)}\n`;
}

/** `<slug>.recipe.json` for a recipe name. */
export function recipeFileName(name) {
	const slug = String(name ?? "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
	return `${slug || "shot"}${RECIPE_FILE_SUFFIX}`;
}

// One step per older version, oldest first: MIGRATIONS[n] lifts a vN body to v(N+1).
// v1 is the first published version, so the table is empty; the hook is the contract.
const MIGRATIONS = Object.freeze({});

function schemaVersion(schema) {
	const match = typeof schema === "string" ? /^cozyclay\.recipe\.v(\d+)$/.exec(schema) : null;
	return match ? Number(match[1]) : null;
}

/** Lift an older body to v1. A newer one is refused rather than guessed at. */
export function migrateRecipe(value) {
	let version = schemaVersion(value?.schema);
	if (version === null) return { error: { path: "schema", code: "schema", message: `schema must be "${RECIPE_SCHEMA}"` } };
	if (version > RECIPE_VERSION) return { error: { path: "schema", code: "future", message: `${value.schema} was written by a newer CozyClay` } };
	let body = value;
	while (version < RECIPE_VERSION) {
		const step = MIGRATIONS[version];
		if (!step) return { error: { path: "schema", code: "schema", message: `${value.schema} cannot be migrated` } };
		body = step(body);
		version += 1;
	}
	return { recipe: body };
}

function checkFraming(framing, path, errors) {
	if (!isObject(framing)) return void errors.push({ path, message: "must be an object" });
	if (!isObject(framing.pos) || !["x", "y", "z"].every((axis) => finite(framing.pos[axis]))) errors.push({ path: `${path}.pos`, message: "needs finite x, y, z" });
	for (const field of ["yaw", "pitch"]) if (!finite(framing[field])) errors.push({ path: `${path}.${field}`, message: "must be a finite number" });
	if (!finite(framing.focalMm) || framing.focalMm <= 0 || framing.focalMm > 2000) errors.push({ path: `${path}.focalMm`, message: "must be a focal length in mm (0, 2000]" });
	if (framing.rollDeg !== undefined && !finite(framing.rollDeg)) errors.push({ path: `${path}.rollDeg`, message: "must be a finite number" });
}

function checkCamera(camera, errors) {
	if (!isObject(camera)) return void errors.push({ path: "camera", message: "is required" });
	const duration = camera.durationFrames;
	if (!Number.isInteger(duration) || duration < 1 || duration > MAX_FRAMES) errors.push({ path: "camera.durationFrames", message: `must be an integer 1..${MAX_FRAMES}` });
	if (!Array.isArray(camera.keys) || camera.keys.length > MAX_KEYS) errors.push({ path: "camera.keys", message: `must be an array of at most ${MAX_KEYS} keys` });
	else camera.keys.forEach((key, index) => {
		const path = `camera.keys[${index}]`;
		if (!isObject(key)) return void errors.push({ path, message: "must be an object" });
		if (!Number.isInteger(key.offset) || key.offset < 0 || (Number.isInteger(duration) && key.offset >= duration)) errors.push({ path: `${path}.offset`, message: "must be an integer frame inside the recipe" });
		if (key.ease !== undefined && !(typeof key.ease === "string" && Object.hasOwn(EASES, key.ease))) errors.push({ path: `${path}.ease`, message: `must be one of ${Object.keys(EASES).join(", ")}` });
		checkFraming(key.framing, `${path}.framing`, errors);
	});
	if (camera.block !== undefined && !isObject(camera.block)) errors.push({ path: "camera.block", message: "must be an object" });
	if (camera.aspect !== undefined && !Object.hasOwn(SHOT_ASPECT_RATIOS, camera.aspect)) errors.push({ path: "camera.aspect", message: `must be one of ${Object.keys(SHOT_ASPECT_RATIOS).join(", ")}` });
	if (camera.sensorId !== undefined && !Object.hasOwn(SENSOR_FORMATS, camera.sensorId)) errors.push({ path: "camera.sensorId", message: `must be one of ${Object.keys(SENSOR_FORMATS).join(", ")}` });
	if (camera.guides !== undefined && !GUIDE_MODES.includes(camera.guides)) errors.push({ path: "camera.guides", message: `must be one of ${GUIDE_MODES.join(", ")}` });
	if (camera.subjects !== undefined && !(Array.isArray(camera.subjects) && camera.subjects.every((ref) => isObject(ref) && typeof ref.name === "string"))) errors.push({ path: "camera.subjects", message: "must be a list of { kind, name }" });
}

function checkLights(lights, errors) {
	if (lights === undefined || lights === null) return;
	if (!isObject(lights)) return void errors.push({ path: "lights", message: "must be an object" });
	for (const field of ["keyLight", "lighting"]) {
		const value = lights[field];
		if (value === undefined || value === null) continue;
		if (!isObject(value)) { errors.push({ path: `lights.${field}`, message: "must be an object" }); continue; }
		for (const [key, entry] of Object.entries(value)) {
			// a light is flat: numbers, colours, ids and switches
			if (!(entry === null || typeof entry === "boolean" || typeof entry === "string" || finite(entry))) errors.push({ path: `lights.${field}.${key}`, message: "must be a number, string, boolean or null" });
		}
	}
}

/**
 * Read a recipe from parsed JSON or file text.
 * @returns {{ ok: true, recipe: object } | { ok: false, errors: Array<{path:string,message:string,code?:string}> }}
 */
export function parseRecipe(input) {
	let value = input;
	if (typeof input === "string") {
		try { value = JSON.parse(input); } catch { return { ok: false, errors: [{ path: "$", code: "json", message: "is not JSON" }] }; }
	}
	if (!isObject(value)) return { ok: false, errors: [{ path: "$", message: "must be a JSON object" }] };
	const migrated = migrateRecipe(value);
	if (migrated.error) return { ok: false, errors: [migrated.error] };
	const recipe = clone(migrated.recipe), errors = [];
	if (recipe.name !== undefined && (typeof recipe.name !== "string" || recipe.name.length > NAME_MAX)) errors.push({ path: "name", message: `must be text of at most ${NAME_MAX} characters` });
	checkCamera(recipe.camera, errors);
	checkLights(recipe.lights, errors);
	if (recipe.motion !== undefined && recipe.motion !== null && !(isObject(recipe.motion) && Array.isArray(recipe.motion.subjects))) errors.push({ path: "motion", message: "must be null or { kind, subjects: [] }" });
	return errors.length ? { ok: false, errors } : { ok: true, recipe };
}
