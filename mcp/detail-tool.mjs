/**
 * set_detail_level (#37): the scene's blockout detail level, which decides how densely the Studio draws the cast
 * (src/blockout-detail.js). Lv.1 mass: block figures; Lv.2 low: flat mannequins; Lv.3 detail: each character's own look.
 *
 * With an editor connected the tool is the editor's stage.setDetailLevel command, one undo step there. Without one it
 * writes the same field on the in-memory scene, which save_project then stores (absent at Lv.3, as the Studio stores it).
 *
 * tool-handlers.mjs hands in what this needs of its authoring state (`context`), so this module has no state.
 */
import { z } from "zod";

import { DETAIL_LEVELS, detailLevelLabel, detailLevelOf, parseDetailLevel, stageDetailLevel } from "../src/blockout-detail.js";

// writes one stage field; the same level again leaves the scene as it is
const ANNOTATIONS = Object.freeze({ readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false });
const LEVELS = DETAIL_LEVELS.map((level, index) => `${index + 1} "${level}"`).join(", ");
const failure = (message) => ({ content: [{ type: "text", text: message }], isError: true });

/** The `detailLevel` line of describe_scene's STAGE block for a stage: the stored name and its label. */
export const detailLevelLine = (stage) => `detailLevel: ${detailLevelOf(stage)} (${detailLevelLabel(stage)})`;

/** `value` (a level, or what a live description's stage reports) written on a memory stage as the Studio stores it: no field at Lv.3. */
export function writeDetailLevel(stage, value) {
	delete stage.detailLevel;
	Object.assign(stage, stageDetailLevel(value));
}

/**
 * @param {object} context  tool-handlers.mjs's authoring state and helpers
 * @returns {Array<object>} the tool, in the shape createToolHandlers hands server.mjs
 */
export const createDetailLevelTool = (context) => {
	const { state, scene, text, liveError, sceneReport, executeStudioCommand, studioResult } = context;
	const named = (name) => state.doc.scenes.find((row) => row.name.toLowerCase() === name.toLowerCase() || row.id === name);
	const tool = (name, config, handler) => ({
		name, title: config.title, description: config.description,
		inputSchema: { ...config.inputSchema, ...context.admission }, annotations: ANNOTATIONS, live: true, handler,
	});
	return [tool("set_detail_level", {
		title: "Set the blockout detail level",
		description:
			"Unlike update_object or place_character, set_detail_level changes no placement: it switches how densely every character of the scene is drawn. " +
			`Levels: ${LEVELS}. mass (Lv.1) draws block figures of plain boxes in one grey, a rigged character in its pose and an imported character as a block figure standing at its placement; ` +
			"low (Lv.2) draws the doll mannequin in one flat tone with no part colours, texture or outline; detail (Lv.3, the default) draws each character as the project holds it. " +
			"Set props, cameras, shots and poses stay as they are. capture_frame, export_shot_pack and the video export draw the level the scene is at, so a frame taken at Lv.1 is the mass pass. " +
			"The answer names the level the scene now has; describe_scene reports it as detailLevel.",
		inputSchema: {
			level: z.union([z.string().min(1).max(16), z.number().int().min(1).max(DETAIL_LEVELS.length)]).describe('the level: 1, 2 or 3, a name ("mass", "low", "detail") or a label ("lv2")'),
			scene: z.string().min(1).max(120).optional().describe("scene name or id; the active scene when omitted. With an editor connected it must be the active scene: switch_scene first"),
		},
	}, async ({ level, scene: sceneName, ...admission }) => {
		const next = parseDetailLevel(level);
		if (!next) return failure(`No detail level "${level}". Levels: ${LEVELS}.`);
		if (context.hub()?.connected) {
			try {
				return studioResult(await executeStudioCommand({ ...admission, action: "stage.setDetailLevel", args: async () => {
					if (sceneName === undefined) return { level: next };
					await context.refreshLiveDescription();
					const target = named(sceneName);
					if (!target) throw new Error(`No scene "${sceneName}". Have: ${state.doc.scenes.map((row) => row.name).join(", ")}`);
					if (target.id !== state.doc.activeSceneId) throw new Error(`"${target.name}" is not the scene the editor shows. Call switch_scene, then set_detail_level.`);
					return { level: next };
				} }));
			} catch (error) {
				return liveError(error);
			}
		}
		const target = sceneName === undefined ? scene() : named(sceneName);
		if (!target) return failure(`No scene "${sceneName}". Have: ${state.doc.scenes.map((row) => row.name).join(", ")}`);
		writeDetailLevel(target.stage, next);
		return text(`Detail level of "${target.name}": ${detailLevelLabel(next)}.\n\n${sceneReport()}`);
	})];
};
