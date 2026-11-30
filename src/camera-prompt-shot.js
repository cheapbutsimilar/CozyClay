// A shot of the Studio read as camera-prompt facts (camera-prompt.js). The same reading the AI video reference
// export makes of a shot (ai-reference-export.js shotCameraForPrompt): keyed shots are classified key to key, as the
// Camera card's move slate is; a rail or follow shot is sampled across its span. Neighbouring samples that make the
// same move are joined and classified again end to end, so a straight dolly along a rail reads as one push-in.
// No React, no three.js: the app hands in its own samplers.

import { classifyMove } from "./camera-move.js";
import { SUBJECT_HEIGHT_M, deriveShot, fovToFocalMm } from "./shot.js";
import { subjectsCenter } from "./shot-subjects.js";
import { cameraPromptFacts } from "./camera-prompt.js";

const SAMPLED_SEGMENTS = 4;
const DEG = Math.PI / 180;

/**
 * @param {object} app
 * @param {(shot: object, frame: number) => ({pos,yaw,pitch,fovDeg}|null)} app.shotFramingAtFrame
 * @param {(shot: object, frame: number) => Array} app.cameraSubjectsAt
 * @param {{ sensorId?: string, aspectRatio?: number }} app.filmback
 * @param {number} app.fps
 * @param {string} app.aspect  the output ratio label
 * @param {{ name?: string, startFrame: number, endFrame: number, cameraKeys?: Array, camera?: object }} shot
 * @returns {ReturnType<typeof cameraPromptFacts>|null} null when the shot has no camera to read
 */
export function shotCameraPromptFacts({ shotFramingAtFrame, cameraSubjectsAt, filmback = {}, fps = 24, aspect = "16:9" }, shot) {
	const subjectAt = (frame) => subjectsCenter(cameraSubjectsAt(shot, frame)) ?? { x: 0, z: 0, rot: 0 };
	const keys = shot.cameraKeys ?? [];
	const keyed = (shot.camera?.mode ?? "keys") === "keys" && keys.length >= 2;
	const span = Math.max(0, shot.endFrame - shot.startFrame);
	const frames = keyed ? keys.map((key) => key.frame)
		: [...new Set(Array.from({ length: SAMPLED_SEGMENTS + 1 }, (_, index) => shot.startFrame + Math.round((span * index) / SAMPLED_SEGMENTS)))];
	const framings = keyed ? keys.map((key) => key.framing) : frames.map((frame) => shotFramingAtFrame(shot, frame));
	if (!framings.length || framings.some((framing) => !framing)) return null;
	const classify = (i, j) => classifyMove(framings[i], framings[j], subjectAt(frames[i]), { durationS: (frames[j] - frames[i]) / fps, ...filmback });
	const segments = [];
	for (let i = 0; i < framings.length - 1; i += 1) {
		if (frames[i + 1] <= frames[i]) continue;
		const move = classify(i, i + 1);
		const last = segments.at(-1);
		// a sampled camera is one move until its kind changes: join the run and name it end to end
		if (!keyed && last && last.move.id === move.id) segments[segments.length - 1] = { ...last, endIndex: i + 1, endFrame: frames[i + 1], move: classify(last.startIndex, i + 1) };
		else segments.push({ startIndex: i, endIndex: i + 1, startFrame: frames[i], endFrame: frames[i + 1], move });
	}
	const first = framings[0], lastFraming = framings.at(-1);
	const derive = (framing, frame) => deriveShot(framing.pos, subjectAt(frame), framing.fovDeg * DEG, SUBJECT_HEIGHT_M, filmback);
	return cameraPromptFacts({
		shot, fps, aspect,
		opening: derive(first, frames[0]),
		closing: derive(lastFraming, frames.at(-1)),
		segments,
		focalMm: { start: fovToFocalMm(first.fovDeg * DEG, filmback.sensorId, filmback.aspectRatio), end: fovToFocalMm(lastFraming.fovDeg * DEG, filmback.sensorId, filmback.aspectRatio) },
		handheld: shot.camera?.handheld ?? null,
	});
}
