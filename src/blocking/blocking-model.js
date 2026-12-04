// The blocking document of one scene: its cut cameras and the top view's
// annotations. It rides the stage envelope as `stage.blocking` (scenes.js), so
// it saves, loads, duplicates and undoes with the stage. Pure data: no three.js,
// no React, and no import of scenes.js (which imports this).
//
// A cut camera is a named, placed camera: the same framing a camera key holds
// (camera-move.js captureFraming: pos, yaw and pitch in radians, vertical
// fovDeg, optional rollDeg) plus an id and a name. The frame's aspect and the
// sensor are the stage's filmback, shared by every camera of the scene.
//
// Annotations are a note pin { kind: "note", x, z, text, heightM } or a distance
// measure { kind: "measure", a, b } whose length is computed, never stored.
import { createStableItemId } from "../stable-items.js";
import { focalMmToFov, fovToFocalMm } from "../shot.js";
import { WORLD } from "../world-scale.js";
import { horizontalFov } from "./camera-fov.js";

export const BLOCKING_LIMITS = Object.freeze({ cameras: 32, notes: 64, name: 40, text: 120, fovMin: 14, fovMax: 90, minHeight: 0.12 });
const DEG = Math.PI / 180;
const PITCH_LIMIT = Math.PI / 2;

const plain = (value) => !!value && typeof value === "object" && !Array.isArray(value);
const finite = (value, fallback) => (Number.isFinite(value) ? value : fallback);
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const ground = (value) => clamp(finite(value, 0), -WORLD.position, WORLD.position);
const round = (value, digits = 4) => { const k = 10 ** digits; return Math.round(value * k) / k + 0; };
const wrapYaw = (yaw) => { const turn = Math.PI * 2, wrapped = ((yaw + Math.PI) % turn + turn) % turn - Math.PI; return wrapped === -Math.PI ? Math.PI : wrapped; };
const label = (value, limit, fallback) => (typeof value === "string" && value.trim() ? value.trim().slice(0, limit) : fallback);

/** "Cam 3": the first free number among the names already taken. */
export function nextCameraName(cameras) {
	const taken = new Set(cameras.map((camera) => camera.name.toLowerCase()));
	for (let number = cameras.length + 1; ; number += 1) if (!taken.has(`cam ${number}`)) return `Cam ${number}`;
}

function repairCamera(source, index, ids) {
	if (!plain(source)) return null;
	const pos = plain(source.pos) ? source.pos : {};
	let id = typeof source.id === "string" && source.id ? source.id : `cut-camera-${index + 1}`;
	while (ids.has(id)) id = `${id}-${ids.size + 1}`;
	ids.add(id);
	const rollDeg = round(clamp(finite(source.rollDeg, 0), -180, 180), 2);
	return {
		id,
		name: label(source.name, BLOCKING_LIMITS.name, `Cam ${index + 1}`),
		pos: { x: round(ground(pos.x)), y: round(clamp(finite(pos.y, 1.6), BLOCKING_LIMITS.minHeight, WORLD.position)), z: round(ground(pos.z)) },
		yaw: round(wrapYaw(finite(source.yaw, 0)), 5),
		pitch: round(clamp(finite(source.pitch, 0), -PITCH_LIMIT, PITCH_LIMIT), 5),
		fovDeg: round(clamp(finite(source.fovDeg, 40), BLOCKING_LIMITS.fovMin, BLOCKING_LIMITS.fovMax), 3),
		...(rollDeg ? { rollDeg } : {}),
	};
}

function repairNote(source, index, ids) {
	if (!plain(source)) return null;
	let id = typeof source.id === "string" && source.id ? source.id : `blocking-note-${index + 1}`;
	while (ids.has(id)) id = `${id}-${ids.size + 1}`;
	const point = (value) => ({ x: round(ground(value?.x)), z: round(ground(value?.z)) });
	if (source.kind === "measure") {
		if (!plain(source.a) || !plain(source.b)) return null;
		ids.add(id);
		return { id, kind: "measure", a: point(source.a), b: point(source.b) };
	}
	ids.add(id);
	const heightM = Number.isFinite(source.heightM) ? round(clamp(source.heightM, 0, WORLD.position), 3) : null;
	return { id, kind: "note", ...point(source), text: label(source.text, BLOCKING_LIMITS.text, ""), heightM };
}

/**
 * The stored shape, from anything: a saved body, a partial, or nothing. A scene
 * saved before blocking existed has no such field and gets the empty document.
 */
export function createBlocking(source = null) {
	const body = plain(source) ? source : {};
	const cameraIds = new Set(), noteIds = new Set();
	const cameras = (Array.isArray(body.cameras) ? body.cameras : []).slice(0, BLOCKING_LIMITS.cameras)
		.map((entry, index) => repairCamera(entry, index, cameraIds)).filter(Boolean);
	const notes = (Array.isArray(body.notes) ? body.notes : []).slice(0, BLOCKING_LIMITS.notes)
		.map((entry, index) => repairNote(entry, index, noteIds)).filter(Boolean);
	return { cameras, notes };
}

/** The stage envelope's field: present only when there is something in it, so a stage with no cut cameras and no notes is stored byte for byte as it was before the field existed. */
export function stageBlocking(source) {
	const blocking = createBlocking(source);
	return blocking.cameras.length || blocking.notes.length ? { blocking } : {};
}

const withCameras = (blocking, cameras) => createBlocking({ ...blocking, cameras });
const withNotes = (blocking, notes) => createBlocking({ ...blocking, notes });

/** Add a camera at `framing` ({ pos, yaw, pitch, fovDeg, rollDeg }). Answers { blocking, id }; id is null at the camera limit. */
export function addCutCamera(blocking, framing, name) {
	if (blocking.cameras.length >= BLOCKING_LIMITS.cameras) return { blocking, id: null };
	const id = createStableItemId("cut-camera");
	return { blocking: withCameras(blocking, [...blocking.cameras, { ...framing, id, name: label(name, BLOCKING_LIMITS.name, nextCameraName(blocking.cameras)) }]), id };
}

/** A copy standing half a metre to the camera's right, so both markers can be picked. */
export function duplicateCutCamera(blocking, cameraId) {
	const source = blocking.cameras.find((camera) => camera.id === cameraId);
	if (!source || blocking.cameras.length >= BLOCKING_LIMITS.cameras) return { blocking, id: null };
	const id = createStableItemId("cut-camera"), index = blocking.cameras.indexOf(source);
	const copy = { ...source, id, name: nextCameraName(blocking.cameras), pos: { ...source.pos, x: source.pos.x + Math.cos(source.yaw) * 0.5, z: source.pos.z - Math.sin(source.yaw) * 0.5 } };
	return { blocking: withCameras(blocking, [...blocking.cameras.slice(0, index + 1), copy, ...blocking.cameras.slice(index + 1)]), id };
}

export function removeCutCamera(blocking, cameraId) {
	return withCameras(blocking, blocking.cameras.filter((camera) => camera.id !== cameraId));
}

/** Patch a camera's pos / yaw / pitch / fovDeg / rollDeg / name; an empty name keeps the old one. */
export function updateCutCamera(blocking, cameraId, patch) {
	return withCameras(blocking, blocking.cameras.map((camera) => (camera.id === cameraId
		? { ...camera, ...patch, pos: { ...camera.pos, ...patch.pos }, name: label(patch.name, BLOCKING_LIMITS.name, camera.name) }
		: camera)));
}

export function addNote(blocking, note) {
	if (blocking.notes.length >= BLOCKING_LIMITS.notes) return { blocking, id: null };
	const id = createStableItemId("blocking-note");
	return { blocking: withNotes(blocking, [...blocking.notes, { ...note, id }]), id };
}

export function updateNote(blocking, noteId, patch) {
	return withNotes(blocking, blocking.notes.map((note) => (note.id === noteId ? { ...note, ...patch } : note)));
}

export function removeNote(blocking, noteId) {
	return withNotes(blocking, blocking.notes.filter((note) => note.id !== noteId));
}

/** The lens a cut camera wears on a filmback: focal length and both fields of view. */
export function cutCameraLens(camera, { sensorId, aspectRatio }) {
	const vertical = camera.fovDeg * DEG;
	return {
		focalMm: round(fovToFocalMm(vertical, sensorId, aspectRatio), 1),
		verticalFovDeg: round(camera.fovDeg, 1),
		horizontalFovDeg: round(horizontalFov(vertical, aspectRatio) / DEG, 1),
	};
}

/** The vertical fovDeg of a `focalMm` lens on a filmback, inside the editor's lens range. */
export function fovDegOfFocal(focalMm, { sensorId, aspectRatio }) {
	return round(clamp(focalMmToFov(focalMm, sensorId, aspectRatio) / DEG, BLOCKING_LIMITS.fovMin, BLOCKING_LIMITS.fovMax), 3);
}

/** A camera key framing of the cut camera (what a shot's camera key stores). */
export function cutCameraFraming(camera) {
	return { pos: { ...camera.pos }, yaw: camera.yaw, pitch: camera.pitch, fovDeg: camera.fovDeg, ...(camera.rollDeg ? { rollDeg: camera.rollDeg } : {}) };
}

/**
 * Where the viewport's shot camera stands to look through a cut camera: the
 * position, a point one metre down its optical axis and the lens, in the shape
 * the `shot.placeCamera` command takes.
 */
export function cutCameraPlacement(camera, filmback) {
	const cp = Math.cos(camera.pitch), { x, y, z } = camera.pos;
	return {
		x, y, z,
		lookAtX: round(x - Math.sin(camera.yaw) * cp, 6), lookAtY: round(y + Math.sin(camera.pitch), 6), lookAtZ: round(z - Math.cos(camera.yaw) * cp, 6),
		focalMm: fovToFocalMm(camera.fovDeg * DEG, filmback.sensorId, filmback.aspectRatio),
	};
}

/** A framing from the viewport's shot camera transform (x, y, z, yaw and pitch in degrees) and its vertical fovDeg. */
export function framingOfTransform(transform, fovDeg) {
	return { pos: { x: transform.x, y: transform.y, z: transform.z }, yaw: transform.yaw * DEG, pitch: transform.pitch * DEG, fovDeg, rollDeg: transform.roll ?? 0 };
}
