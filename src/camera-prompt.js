// Seedance 2.5 camera prompt for one shot (ROADMAP_FORK.md A7). Pure string building: no three.js, no DOM.
//
// It states only what the geometry proves. Every move phrase comes from camera-move.js classifyMove (a push-in is
// named only when the camera pushes in), the lens is the shot's own focal length in whole millimetres, and the
// frame is the stage's output ratio. The wording follows the two references this repository already keeps:
// - src/ai-reference-prompt.js, written on the 2026-11-21..23 Seedance 2.5 tests: a shot head with its span in
//   seconds and its lens ("Shot 1 (0-2.5 s), 35mm"), then "one continuous move: <phrase>" for a moving camera;
// - seedance-camera-control/index.html: words are a nudge, a reference clip is the specification. With a clip
//   attached the camera is NOT described again ("Do not describe the camera again in words; the clip already
//   did"), one generation is one shot (no cut inside it), and a reference runs 3 to 5 seconds.
// So there are two prompts: "text" describes the camera for a text-only generation; "reference" hands the camera
// to the attached clip (@vid1) and says nothing about it that could fight the clip.

import { lensWordFromFocalMm } from "./shot-prompt.js";

export const CAMERA_PROMPT_SCHEMA = "cozyclay.camera-prompt.v1";
const REFERENCE_MIN_S = 3;
const REFERENCE_MAX_S = 5;

const round1 = (value) => Math.round(value * 10) / 10;
const mm = (value) => (Number.isFinite(value) ? Math.round(value) : null);
const secs = (value) => round1(value).toFixed(1);
const article = (word) => (/^[aeiou]/i.test(word) ? `an ${word}` : `a ${word}`);

/**
 * The facts of one shot's camera, in the order a prompt states them.
 * @param {object} input
 * @param {{ name?: string, startFrame: number, endFrame: number }} input.shot
 * @param {number} [input.fps]
 * @param {string} [input.aspect]  the output ratio label ("16:9", "2.39:1", "9:16", ...)
 * @param {object} input.opening   deriveShot() of the first framing (sizeLabel, levelLabel, viewShort, viewPhrase)
 * @param {object} [input.closing] deriveShot() of the last framing (default: the opening)
 * @param {Array<{ startFrame: number, endFrame: number, move: object }>} [input.segments] classifyMove results in time order
 * @param {{ start: number, end?: number }} input.focalMm  exact focal lengths at the first and last framing
 */
export function cameraPromptFacts({ shot, fps = 24, aspect = "16:9", opening, closing = opening, segments = [], focalMm, handheld = null }) {
	const startMm = mm(focalMm?.start);
	const endMm = mm(focalMm?.end ?? focalMm?.start);
	const moves = segments
		.filter((segment) => segment.move && segment.move.id !== "static" && segment.endFrame > segment.startFrame)
		.map((segment) => ({
			id: segment.move.id,
			label: segment.move.label,
			phrase: segment.move.phrase,
			tempo: segment.move.tempo || null,
			startS: round1((segment.startFrame - shot.startFrame) / fps),
			endS: round1((segment.endFrame - shot.startFrame) / fps),
			...whip(segment, fps),
		}));
	return {
		shot: typeof shot.name === "string" && shot.name.trim() ? shot.name.trim() : "Shot",
		durationS: round1((shot.endFrame - shot.startFrame + 1) / fps),
		aspect,
		lens: { startMm, endMm, word: startMm ? lensWordFromFocalMm(startMm) : null },
		opening: { size: opening.sizeLabel, level: opening.levelLabel, view: opening.viewShort, viewPhrase: opening.viewPhrase },
		closing: { size: closing.sizeLabel },
		moves,
		...(handheld?.rotDeg || handheld?.posM ? { handheld: { rotDeg: handheld.rotDeg ?? 0, posM: handheld.posM ?? 0 } } : {}),
	};
}

// A pan that turns faster than this reads as a whip: the head is flung, not panned, and the frame blurs (A2 action pan).
const WHIP_DEG_PER_S = 150;
function whip(segment, fps) {
	const { id, deltas } = segment.move;
	if (!/^pan-/.test(id) || !deltas) return {};
	const seconds = (segment.endFrame - segment.startFrame) / fps;
	if (!(seconds > 0) || Math.abs(deltas.dYawDeg) / seconds < WHIP_DEG_PER_S) return {};
	const side = id.slice(4);
	return { whip: true, label: "Whip pan", phrase: `a whip pan to the ${side}, fast enough to motion-blur the frame` };
}

/** The handheld sentence: how much the operator's hands move the frame, in words and numbers. */
function handheldSentence(handheld) {
	if (!handheld) return "";
	const feel = handheld.rotDeg <= 0.35 ? "a subtle" : handheld.rotDeg <= 0.6 ? "a noticeable" : "a strong";
	return ` Handheld: ${feel} handheld drift (about ${handheld.rotDeg.toFixed(1)} degrees and ${Math.round(handheld.posM * 100)} cm), no stabiliser.`;
}

function cameraSentence(facts) {
	if (!facts.moves.length) return "Camera: static, locked-off shot, no camera movement.";
	if (facts.moves.length === 1 && facts.moves[0].startS === 0 && facts.moves[0].endS >= facts.durationS - 0.1) {
		return `Camera: one continuous move: ${facts.moves[0].phrase}.`;
	}
	const steps = facts.moves.map((move) => `${secs(move.startS)}-${secs(move.endS)} s ${move.phrase}`);
	return `Camera: one continuous move: ${steps.join(", then ")}.`;
}

/**
 * The prompt for a mode, and what to watch for with it.
 * @param {ReturnType<typeof cameraPromptFacts>} facts
 * @param {"text"|"reference"} [mode]
 * @returns {{ text: string, warnings: Array<{ code: string }> }}
 */
export function buildCameraPrompt(facts, mode = "text") {
	const warnings = [];
	const frame = `${facts.aspect} frame, ${secs(facts.durationS)} s, one continuous take with no cuts.`;
	if (mode === "reference") {
		if (facts.durationS < REFERENCE_MIN_S || facts.durationS > REFERENCE_MAX_S) warnings.push({ code: "reference-length", durationS: facts.durationS, min: REFERENCE_MIN_S, max: REFERENCE_MAX_S });
		return {
			text: `@vid1 is the camera reference for this shot: follow its camera move, framing, lens and timing exactly, and do not add a camera move of your own. ${frame}`,
			warnings,
		};
	}
	const { startMm, endMm, word } = facts.lens;
	const lens = startMm ? `, ${startMm}mm ${word} lens` : "";
	const opening = `Opens on ${article(facts.opening.size)} at ${facts.opening.level}, ${facts.opening.viewPhrase}${lens}.`;
	const ends = facts.moves.length && (facts.closing.size !== facts.opening.size || (endMm && endMm !== startMm))
		? ` Ends on ${article(facts.closing.size)}${endMm ? `, ${endMm}mm` : ""}.`
		: "";
	return { text: `${frame} ${opening} ${cameraSentence(facts)}${ends}${handheldSentence(facts.handheld)}`, warnings };
}

/** Both prompts and the facts as one record (the .json a person or a pipeline can read back). */
export function cameraPromptRecord(facts) {
	const text = buildCameraPrompt(facts, "text");
	const reference = buildCameraPrompt(facts, "reference");
	return { schema: CAMERA_PROMPT_SCHEMA, target: "seedance-2.5", ...facts, prompts: { text: text.text, reference: reference.text }, warnings: [...text.warnings, ...reference.warnings] };
}

/** Every shot's prompts as one text file: a block per shot, both modes. */
export function cameraPromptsText(records) {
	return `${records.map((record, index) => [
		`# ${index + 1}. ${record.shot} (${secs(record.durationS)} s, ${record.aspect}${record.lens.startMm ? `, ${record.lens.startMm}mm` : ""})`,
		"",
		"Text-only prompt (no reference clip):",
		record.prompts.text,
		"",
		"With the shot's reference clip attached as @vid1 (the clip carries the camera):",
		record.prompts.reference,
	].join("\n")).join("\n\n")}\n`;
}
