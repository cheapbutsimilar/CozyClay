/**
 * The sequence tools (#33): apply_camera_preset, add_shot and plan_sequence, plus export_shot_pack
 * (shot-pack-tool.mjs). Together with the scene and camera tools they take one sentence to a Seedance shot pack
 * without a hand on the Studio: describe_scene, add_character, a preset or frame_shot, shots, export.
 *
 * Like every tool here they own no film logic. The presets are the Studio's Cinematic presets card
 * (src/camera-presets-cinema.js) and the shot layout is src/shot-sequence.js, the same functions the editor's
 * shot.applyPreset, shot.add and shot.planSequence commands run; with an editor connected the tool is that command,
 * and without one it runs the same code on the in-memory scene, whose shots save_project then writes.
 *
 * tool-handlers.mjs hands in what these need of its authoring state (`context`), so this module has no state.
 */
import { createHash } from "node:crypto";

import { z } from "zod";

import { CINEMA_PRESETS, HANDHELD_LEVELS, ORBIT_SWEEPS } from "../src/camera-presets-cinema.js";
import { aimAngles } from "../src/camera-follow.js";
import { bodyScale } from "../src/lowvis/studio/figure.js";
import { FRAMING_PIVOT_Y, focalMmToFov } from "../src/shot.js";
import { createShotAuthoringDocument } from "../src/shot-authoring.js";
import {
	SEQUENCE_MAX_FRAMES, SEQUENCE_MAX_SHOTS, SEQUENCE_REFUSALS, SEQUENCE_SHOT_FRAMES,
	addSequenceShot, findCinemaPreset, findShot, layCinemaPreset, planSequence,
} from "../src/shot-sequence.js";
import { TIMELINE_FPS } from "../src/timeline-defaults.js";
import { STEP_LABELS, createShotPackTool, shotHint, stepSchema } from "./shot-pack-tool.mjs";

const ANNOTATIONS = Object.freeze({
	// replaces the shot's camera keys; the same preset again leaves the same keys
	apply_camera_preset: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
	add_shot: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
	// removes the shots its list does not name; the same list again keeps every shot where it is
	plan_sequence: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
});

const PRESET_LIST = `Presets: ${CINEMA_PRESETS.map((preset, index) => `${index + 1} ${preset.id} (${preset.name.en})`).join(", ")}.`;
const presetRef = z.union([z.string().min(1).max(60), z.number().int().min(1).max(CINEMA_PRESETS.length)]);
const PRESET_OPTIONS = {
	sweep_deg: z.union(ORBIT_SWEEPS.map((degrees) => z.literal(degrees))).optional().describe("orbit: degrees swept, 90 (default), 180 or 360"),
	direction: z.enum(["in", "out"]).optional().describe("dollyZoom: push in (default) or pull out"),
	level: z.enum(["off", ...Object.keys(HANDHELD_LEVELS)]).optional().describe("handheld: drift strength, subtle by default; off removes the drift"),
	side: z.enum(["left", "right"]).optional().describe("overShoulder: which shoulder; actionPan: which way the whip comes from; right by default"),
};
const LENGTH = {
	duration_s: z.number().positive().max(SEQUENCE_MAX_FRAMES / TIMELINE_FPS).optional().describe(`length in seconds at ${TIMELINE_FPS} fps; 2 when neither this nor frames is given`),
	frames: z.number().int().min(1).max(SEQUENCE_MAX_FRAMES).optional().describe("length in frames; wins over duration_s"),
};

const defined = (record) => Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined));
const presetArgs = ({ sweep_deg, direction, level, side }) => defined({ sweepDeg: sweep_deg, direction, level, side: side === undefined ? undefined : side === "left" ? -1 : 1 });
const framesOf = ({ frames, duration_s }) => frames ?? (duration_s === undefined ? SEQUENCE_SHOT_FRAMES : Math.max(1, Math.round(duration_s * TIMELINE_FPS)));
const failure = (message) => ({ content: [{ type: "text", text: message }], isError: true });
const seconds = (frames) => `${(frames / TIMELINE_FPS).toFixed(1)} s`;
const shotLabel = (shot) => `"${shot.name}" (${shot.id}) frames ${shot.startFrame}-${shot.endFrame}, ${seconds(shot.endFrame - shot.startFrame + 1)}`;

/**
 * @param {object} context  tool-handlers.mjs's authoring state and helpers
 * @returns {Array<object>} the four tools, in the shape createToolHandlers hands server.mjs
 */
export const createShotTools = (context) => {
	const { state, scene, cast, text, liveError, sceneReport, executeStudioCommand, studioResult } = context;
	const tool = (name, config, handler) => ({
		name, title: config.title, description: config.description,
		inputSchema: { ...config.inputSchema, ...context.admission }, annotations: ANNOTATIONS[name], live: true, handler,
	});
	const memoryShots = () => scene().shotDocument?.shots ?? [];
	// Through the shot document's own repair, so what memory mode holds is what the Studio would load.
	const writeShots = (shots, frameCount) => {
		const active = scene();
		active.shotDocument = createShotAuthoringDocument({ shots, waypoints: active.shotDocument?.waypoints ?? [], frameCount });
		state.timeline.frameCount = active.shotDocument.frameCount ?? frameCount;
	};
	/** The memory camera as a camera key: where it stands, aimed at the framed subject's chest. */
	const memoryFraming = () => {
		const pos = { x: state.camera.x, y: state.camera.y, z: state.camera.z }, target = context.subject(), { sensorId, aspectRatio } = context.filmback();
		return { pos, ...aimAngles(pos, { x: target.x, y: FRAMING_PIVOT_Y, z: target.z }), fovDeg: (focalMmToFov(state.camera.focalMm, sensorId, aspectRatio) * 180) / Math.PI };
	};
	// The shot's subjects as the Cinematic presets card reads them: the ones it names, else the framed character.
	const layInMemory = (shots, shotId, presetId, options) => {
		const visible = cast().filter((character) => !character.hidden), target = shots.find((shot) => shot.id === shotId);
		const named = visible.filter((character) => target?.subjectIds?.includes(character.id)), framed = context.findCharacter(state.focus);
		const subject = (character) => ({ id: character.id, x: character.x, z: character.z, rot: character.rot ?? 0, height: 1.75 * bodyScale(character) });
		return layCinemaPreset(shots, shotId, presetId, {
			subjects: (named.length ? named : [visible.includes(framed) ? framed : visible[0]].filter(Boolean)).map(subject),
			pair: visible.slice(0, 2).map(subject), filmback: context.filmback(), current: memoryFraming(), options,
		});
	};
	const said = (laid) => `the ${laid.preset.name.en} preset (${laid.keys} camera key${laid.keys === 1 ? "" : "s"}${laid.clamped ? ", lens held at the editor range" : ""})`;
	const live = async (work) => {
		try { return await work(); } catch (error) { return liveError(error); }
	};

	return [
		tool(
			"apply_camera_preset",
			{
				title: "Apply a cinematic camera preset",
				description:
					"Unlike frame_shot, apply_camera_preset lays one of the Studio's cinematic presets onto a shot as camera keys instead of deriving one framing from size and angle. " +
					"Name the preset by id, by its name (English, Korean or Chinese) or by its 1-based index. " + PRESET_LIST + " " +
					"It frames the shot's subjects where they stand and replaces that shot's camera keys; orbit, dollyZoom and actionPan are moves that span the shot, and handheld is a seeded drift on top of whatever the camera does. " +
					"Without shot it takes the shot under the playhead, else the last one; on a timeline with no shot it adds a first two-second shot to carry the preset.",
				inputSchema: {
					preset: presetRef.describe("preset id, name or 1-based index, e.g. \"orbit\", \"Low angle\", \"로우앵글\" or 4"),
					shot: z.string().min(1).max(120).optional().describe("shot id, name or 1-based timeline index; the shot under the playhead when omitted"),
					...PRESET_OPTIONS,
				},
			},
			async ({ preset, shot, sweep_deg, direction, level, side, ...admission }) => {
				const found = findCinemaPreset(preset), options = presetArgs({ sweep_deg, direction, level, side });
				if (!found) return failure(`No cinematic preset "${preset}". ${PRESET_LIST}`);
				if (context.hub()?.connected) {
					return live(async () => studioResult(await executeStudioCommand({ ...admission, action: "shot.applyPreset", args: async () => {
						if (shot === undefined) return { preset: found.id, ...options };
						await context.refreshLiveDescription();
						const target = findShot(memoryShots(), shot);
						if (!target) throw new Error(`No shot "${shot}". ${shotHint(memoryShots())}`);
						return { shotId: target.id, preset: found.id, ...options };
					} })));
				}
				const first = memoryShots().length ? null : addSequenceShot([], state.timeline.frameCount, { framing: memoryFraming() });
				const shots = first?.shots ?? memoryShots(), target = findShot(shots, shot, state.timeline.currentFrame);
				if (!target) return text(`No shot "${shot}". ${shotHint(shots)}`);
				const laid = layInMemory(shots, target.id, found.id, options);
				if (laid.refusal) return failure(SEQUENCE_REFUSALS[laid.refusal]);
				writeShots(laid.shots, first?.frameCount ?? state.timeline.frameCount);
				return text(`Laid ${said(laid)} onto ${shotLabel(findShot(memoryShots(), target.id))}.${first ? " The timeline had no shot, so this one was added to carry it." : ""}\n\n${sceneReport()}`);
			},
		),

		tool(
			"add_shot",
			{
				title: "Add a shot to the timeline",
				description:
					"Unlike plan_sequence, add_shot adds one shot and leaves every other shot where it is. " +
					"The shot gets a name and a length (2 seconds unless duration_s or frames says otherwise) and follows the last shot, or starts at start_frame when that range is free; an overlap is refused, never moved. " +
					"The timeline grows to hold it, the playhead moves to its first frame, and it is keyed with the camera as it stands now, so set_camera or frame_shot before add_shot sets its look. " +
					"preset lays a cinematic preset onto the new shot in the same step (see apply_camera_preset).",
				inputSchema: {
					name: z.string().min(1).max(80).optional().describe('shot name, e.g. "Wide establishing"; "Shot N" when omitted'),
					...LENGTH,
					start_frame: z.number().int().min(0).max(SEQUENCE_MAX_FRAMES - 1).optional().describe("first frame; after the last shot when omitted"),
					preset: presetRef.optional().describe("cinematic preset to lay onto the new shot: id, name or 1-based index"),
					...PRESET_OPTIONS,
				},
			},
			async ({ name, duration_s, frames, start_frame, preset, sweep_deg, direction, level, side, ...admission }) => {
				const found = preset === undefined ? null : findCinemaPreset(preset), options = presetArgs({ sweep_deg, direction, level, side });
				if (preset !== undefined && !found) return failure(`No cinematic preset "${preset}". ${PRESET_LIST}`);
				const length = framesOf({ frames, duration_s });
				if (context.hub()?.connected) {
					return live(async () => studioResult(await executeStudioCommand({ ...admission, action: "shot.add",
						args: defined({ name, frames: length, startFrame: start_frame, ...(found ? { preset: found.id, ...options } : {}) }) })));
				}
				const added = addSequenceShot(memoryShots(), state.timeline.frameCount, { name, frames: length, startFrame: start_frame, framing: memoryFraming() });
				if (added.refusal) return failure(`${SEQUENCE_REFUSALS[added.refusal]}${added.shot ? ` It would overlap ${shotLabel(added.shot)}.` : ""}`);
				const laid = found ? layInMemory(added.shots, added.shot.id, found.id, options) : null;
				if (laid?.refusal) return failure(SEQUENCE_REFUSALS[laid.refusal]);
				writeShots(laid?.shots ?? added.shots, added.frameCount);
				state.timeline.currentFrame = added.shot.startFrame;
				return text(`Added shot ${shotLabel(findShot(memoryShots(), added.shot.id))}${laid ? ` with ${said(laid)}` : ""}.\n\n${sceneReport()}`);
			},
		),

		tool(
			"plan_sequence",
			{
				title: "Plan the shot sequence",
				description:
					"Unlike add_shot, plan_sequence lays out the whole timeline from a shot list instead of adding one shot. " +
					"The shots run back to back from frame 0 in the order given, each with a name, a length and optionally a cinematic preset. " +
					"An entry named like a shot already on the timeline (or by its id) keeps that shot and its camera on the new range; any other entry is a new shot keyed with the camera as it stands now. " +
					"Shots the list does not name are removed, and the timeline becomes the sequence's length. " +
					'step sets the pose rhythm the cast plays and exports on: "1" every frame, "2" on twos, "3" on threes, "keys" key-pose hold. ' +
					"With a connected editor it answers the shot.planSequence receipt, then the view.setStepMode receipt when step is given.",
				inputSchema: {
					shots: z.array(z.object({
						name: z.string().min(1).max(80).optional().describe("shot name; an existing shot's name or id keeps that shot"),
						...LENGTH,
						preset: presetRef.optional().describe("cinematic preset to lay onto this shot: id, name or 1-based index"),
						...PRESET_OPTIONS,
					})).min(1).max(SEQUENCE_MAX_SHOTS).describe("the sequence in order; reference clips hold best at 3-5 s a shot"),
					step: stepSchema.optional().describe('pose step: "1", "2", "3" or "keys" ("2s" and 2 are read as "2"); unchanged when omitted'),
				},
			},
			async ({ shots: entries, step, ...admission }) => {
				const plan = [];
				for (const [index, entry] of entries.entries()) {
					const found = entry.preset === undefined ? null : findCinemaPreset(entry.preset);
					if (entry.preset !== undefined && !found) return failure(`shots[${index}]: no cinematic preset "${entry.preset}". ${PRESET_LIST}`);
					plan.push(defined({ name: entry.name, frames: framesOf(entry), ...(found ? { preset: found.id, ...presetArgs(entry) } : {}) }));
				}
				if (context.hub()?.connected) {
					let planned;
					try {
						planned = await executeStudioCommand({ ...admission, action: "shot.planSequence", args: { shots: plan } });
						if (!planned.ok || step === undefined) return studioResult(planned);
						// The step is a viewer setting: a second command, admitted at the revision the plan left.
						const stepped = await executeStudioCommand({ action: "view.setStepMode", args: { mode: step }, timeoutMs: admission.timeoutMs,
							commandId: admission.commandId ? createHash("sha256").update(`${admission.commandId}:step`).digest("hex") : undefined });
						return studioResult(planned, stepped);
					} catch (error) {
						const refused = liveError(error);
						if (planned) refused.content.unshift(...studioResult(planned).content);
						return refused;
					}
				}
				const planned = planSequence(memoryShots(), plan, { framing: memoryFraming() });
				if (planned.refusal) return failure(SEQUENCE_REFUSALS[planned.refusal]);
				let shots = planned.shots;
				for (const [index, entry] of plan.entries()) {
					if (!entry.preset) continue;
					const laid = layInMemory(shots, planned.shots[index].id, entry.preset, entry);
					if (laid.refusal) return failure(`shots[${index}] "${planned.shots[index].name}": ${SEQUENCE_REFUSALS[laid.refusal]}`);
					shots = laid.shots;
				}
				writeShots(shots, planned.frameCount);
				state.timeline.currentFrame = 0;
				const total = plan.reduce((sum, entry) => sum + entry.frames, 0), gone = planned.removed.length;
				return text(
					`Planned ${shots.length} shot${shots.length === 1 ? "" : "s"} over ${total} frames (${seconds(total)}): ${planned.kept.length} kept, ${planned.created.length} new` +
					`${gone ? `, ${gone} removed (${planned.removed.map((shot) => shot.name).join(", ")})` : ""}.` +
					`${step === undefined ? "" : ` Pose step ${STEP_LABELS[step]} is a viewer setting of the editor, not part of the project: pass step to export_shot_pack when a Studio is connected.`}\n\n${sceneReport()}`,
				);
			},
		),

		createShotPackTool(context),
	];
};
