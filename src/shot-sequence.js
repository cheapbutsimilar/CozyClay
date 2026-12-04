// A sequence laid out by name and length (#33): the pure half of the agent-callable shot commands. The editor's
// commands (commands/shot-sequence.js) and the MCP server's memory mode (mcp/shot-tools.mjs) both go through these
// functions, so a sequence planned without an editor is the sequence the Studio would have planned.
//   findCinemaPreset   a preset by id, name (en / ko / zh) or its 1-based place on the card
//   findShot           a shot by id, name or its 1-based place on the timeline
//   addSequenceShot    one named shot after the last one, or at a free start frame; the take grows to hold it
//   planSequence       the whole timeline from a shot list, back to back from frame 0; named shots are kept and retimed
//   layCinemaPreset    a cinematic preset onto one shot, as the Cinematic presets card lays it
// Pure: no three.js, no React.

import { CINEMA_PRESETS, cinemaPresetPlan } from "./camera-presets-cinema.js";
import { clampRailRange } from "./camera-rail-schedule.js";
import { createShot, shotAtFrame } from "./cuts.js";
import { TIMELINE_FPS } from "./timeline-defaults.js";

/** A new shot is two seconds unless a length is given. */
export const SEQUENCE_SHOT_FRAMES = 2 * TIMELINE_FPS;
/** The take's longest, as commands/shot.js holds it (20 minutes at 24 fps). */
export const SEQUENCE_MAX_FRAMES = 28800;
/** The shortest timeline shot.setTimeline accepts. */
const SEQUENCE_MIN_TIMELINE = TIMELINE_FPS;
export const SEQUENCE_MAX_SHOTS = 64;

const plain = (value) => String(value ?? "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const byStart = (a, b) => a.startFrame - b.startFrame;

/** A cinematic preset by id ("orbit"), name in any UI language ("Low angle", "로우앵글") or 1-based card index. */
export function findCinemaPreset(ref) {
	if (typeof ref === "number" || /^\d+$/.test(String(ref ?? "").trim())) return CINEMA_PRESETS[Number(ref) - 1] ?? null;
	const key = plain(ref);
	if (!key) return null;
	const labels = (preset) => [preset.id, ...Object.values(preset.name)].map(plain);
	const exact = CINEMA_PRESETS.find((preset) => labels(preset).includes(key));
	if (exact) return exact;
	// "whip pan" names the action whip pan; a word two presets share ("angle") names neither
	const partial = CINEMA_PRESETS.filter((preset) => labels(preset).some((label) => label.includes(key)));
	return partial.length === 1 ? partial[0] : null;
}

/** A shot by id, name or 1-based timeline index. With no ref: the shot at `frame`, else the last one. */
export function findShot(shots, ref, frame = null) {
	const list = Array.isArray(shots) ? shots : [];
	if (ref === undefined || ref === null || ref === "") return (frame === null ? null : shotAtFrame(list, frame)) ?? list.at(-1) ?? null;
	const key = String(ref).trim();
	return list.find((shot) => shot.id === key)
		?? list.find((shot) => shot.name.toLowerCase() === key.toLowerCase())
		?? (/^\d+$/.test(key) ? list[Number(key) - 1] ?? null : null);
}

/**
 * Add one shot of `frames` frames. Without `startFrame` it follows the last shot; a start inside another shot is
 * refused rather than moved. The take grows to hold the shot.
 * @returns {{ shots: object[], frameCount: number, shot: object } | { refusal: "overlap"|"too-long", shot?: object }}
 */
export function addSequenceShot(shots, frameCount, { name, frames = SEQUENCE_SHOT_FRAMES, startFrame, framing = null } = {}) {
	const list = [...(Array.isArray(shots) ? shots : [])].sort(byStart);
	const start = startFrame ?? Math.max(0, ...list.map((shot) => shot.endFrame + 1)), end = start + frames - 1;
	if (end >= SEQUENCE_MAX_FRAMES) return { refusal: "too-long" };
	const hit = list.find((shot) => start <= shot.endFrame && end >= shot.startFrame);
	if (hit) return { refusal: "overlap", shot: hit };
	const label = typeof name === "string" && name.trim() ? name.trim() : `Shot ${list.length + 1}`;
	const shot = createShot(label, start, end, framing ? [{ frame: start, framing }] : []);
	return { shots: [...list, shot].sort(byStart), frameCount: Math.max(Number.isFinite(frameCount) ? frameCount : 0, end + 1), shot };
}

/**
 * A rail shot's clip on the shot's new length. The authored range is in frames from the shot's first (camera-rail-
 * schedule.js), so it is scaled like the keys: a rail ridden over the whole shot is still ridden over the whole shot.
 * Left as stored it would end where the old shot ended, and the frames added after it would have no rail. A shot
 * without an authored range (the whole shot, or off) needs nothing. A recorded aim take is per frame and stays as recorded.
 */
function retimedRail(camera, scale, frames) {
	const follow = camera?.railFollow;
	if (follow?.mode !== "range" || scale === 1) return camera;
	const scaled = { startFrame: Math.round(follow.startFrame * scale), endFrame: Math.round(follow.endFrame * scale) };
	// fitted to the shot and to the clip's shortest length; a shot too short to hold a clip keeps the scaled range
	return { ...camera, railFollow: { mode: "range", ...(clampRailRange(scaled, frames) ?? scaled) } };
}

/** The shot on a new range: its camera keys and its rail clip keep their place in the shot, so a move still spans it. */
function retimed(shot, startFrame, endFrame) {
	if (shot.startFrame === startFrame && shot.endFrame === endFrame) return shot;
	const span = shot.endFrame - shot.startFrame, scale = span > 0 ? (endFrame - startFrame) / span : 0;
	const keys = new Map();
	// two keys squeezed onto one frame: the later one stands, as cuts.js keeps a key written twice
	for (const key of shot.cameraKeys ?? []) keys.set(startFrame + Math.round((key.frame - shot.startFrame) * scale), key);
	return { ...shot, startFrame, endFrame, camera: retimedRail(shot.camera, scale, endFrame - startFrame + 1), cameraKeys: [...keys].sort(([a], [b]) => a - b).map(([frame, key]) => ({ ...key, frame })) };
}

/**
 * Lay the whole timeline out from a shot list: back to back from frame 0, in the order given. An entry whose name (or
 * id) is a shot already on the timeline keeps that shot, with its camera, on the new range; any other entry is a new
 * shot keyed with `framing`. Shots the list does not name are removed, and the timeline becomes the sequence's length.
 * @param {Array<{ name?: string, frames: number }>} entries
 * @returns {{ shots: object[], frameCount: number, kept: string[], created: string[], removed: object[] } | { refusal: "too-long" }}
 */
export function planSequence(shots, entries, { framing = null } = {}) {
	const before = Array.isArray(shots) ? shots : [], used = new Set(), next = [], kept = [], created = [];
	let cursor = 0;
	for (const [index, entry] of entries.entries()) {
		const start = cursor, end = cursor + entry.frames - 1;
		if (end >= SEQUENCE_MAX_FRAMES) return { refusal: "too-long" };
		const label = typeof entry.name === "string" ? entry.name.trim() : "";
		const old = label ? before.find((shot) => !used.has(shot.id) && (shot.id === label || shot.name.toLowerCase() === label.toLowerCase())) : null;
		if (old) {
			used.add(old.id);
			kept.push(old.id);
			next.push(retimed(old, start, end));
		} else {
			const shot = createShot(label || `Shot ${index + 1}`, start, end, framing ? [{ frame: start, framing }] : []);
			created.push(shot.id);
			next.push(shot);
		}
		cursor = end + 1;
	}
	return { shots: next, frameCount: Math.max(SEQUENCE_MIN_TIMELINE, cursor), kept, created, removed: before.filter((shot) => !used.has(shot.id)) };
}

/**
 * Lay a cinematic preset onto one shot, as the Cinematic presets card does: the plan's keys replace the shot's, the
 * camera goes back on keys, handheld is a drift layer that stays on until set to "off", and an over-the-shoulder shot
 * is OF the character it looks at.
 * @param {object} input
 * @param {Array<{ id: string, x: number, z: number, rot?: number, height?: number }>} input.subjects  the shot's subjects
 * @param {Array} [input.pair]     the two characters over-the-shoulder falls back to when the shot names fewer
 * @param {object} [input.current] the shot's framing now, which handheld holds when the shot has no keys
 * @returns {{ shots: object[], shot: object, preset: object, keys: number, clamped: boolean } | { refusal: string }}
 */
export function layCinemaPreset(shots, shotId, presetId, { subjects = [], pair = subjects, filmback = {}, current = null, options = {} } = {}) {
	const shot = shots.find((entry) => entry.id === shotId), preset = CINEMA_PRESETS.find((entry) => entry.id === presetId);
	if (!shot) return { refusal: "no-shot" };
	if (!preset) return { refusal: "unknown-preset" };
	const cast = preset.subjects === 2 && subjects.length < 2 ? pair : subjects;
	const off = preset.id === "handheld" && options.level === "off", keyless = !(shot.cameraKeys ?? []).length;
	const held = preset.id === "handheld" && keyless ? current : null;
	if (preset.id === "handheld" && keyless && !held && !off) return { refusal: "no-framing" };
	const planned = cinemaPresetPlan(preset.id, { shot, subjects: cast, filmback, current: held, options });
	if (planned.refusal) return { refusal: planned.refusal };
	const handheld = preset.id === "handheld" ? (off ? null : planned.handheld) : shot.camera?.handheld ?? null;
	const next = {
		...shot,
		cameraKeys: planned.keys ?? shot.cameraKeys,
		camera: { ...shot.camera, mode: "keys", handheld },
		...(preset.id === "overShoulder" ? { subjectIds: [cast[1].id] } : {}),
	};
	return { shots: shots.map((entry) => (entry === shot ? next : entry)), shot: next, preset, keys: (next.cameraKeys ?? []).length, clamped: Boolean(planned.clamped) };
}

/** What each refusal means, in words an agent can act on. */
export const SEQUENCE_REFUSALS = Object.freeze({
	"overlap": "That range overlaps another shot; give a free startFrame, or omit it to follow the last shot.",
	"too-long": `The take cannot be longer than ${SEQUENCE_MAX_FRAMES} frames (${SEQUENCE_MAX_FRAMES / TIMELINE_FPS / 60} minutes).`,
	"no-shot": "That shot is not on the timeline.",
	"unknown-preset": `Unknown cinematic preset. Use one of: ${CINEMA_PRESETS.map((preset) => preset.id).join(", ")}.`,
	"no-subject": "The preset frames a character: add one to the scene first.",
	"needs-two": "Over the shoulder needs two characters: the shoulder and the one the shot looks at.",
	"too-close": "The two characters stand too close for an over-the-shoulder shot; move them at least 0.3 m apart.",
	"no-framing": "Handheld drifts the shot's own camera: frame the shot first.",
	"shot-too-short": "The shot needs at least two frames to carry a preset.",
});
