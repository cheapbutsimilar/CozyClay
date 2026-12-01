// A .bvh file as a take for a Studio character (ROADMAP_FORK.md A1 / #12): parse, map the bones (the preset is
// guessed from the names), retarget onto the character's rig, and snap the clip to the floor once. Pure: the panel
// (panels/MocapImportPanel.jsx) reads the file and installs the take with motion.v4.install.
import xBot from "../motion3/rigs/x-bot-tpose.json" with { type: "json" };
import yBot from "../motion3/rigs/y-bot-tpose.json" with { type: "json" };
import { parseBvh } from "./bvh.js";
import { guessPreset } from "./bone-map.js";
import { retargetBvh } from "./retarget-mocap.js";
import { footSlide, groundSnap } from "./ground-snap.js";

const RIGS = { "x-bot-tpose": xBot, "y-bot-tpose": yBot };

/**
 * @param {string} text  the .bvh file
 * @param {string} model  the character's model (x-bot-tpose / y-bot-tpose)
 * @param {{ trim?: [number, number] | null, snap?: boolean }} [options]  trim: first and last source frame
 * @returns {{ take: object, report: object }}  take: the raw take (schema cozyclay.take.v3, 24 fps) of the unit skeleton;
 *   report: retargetBvh's, plus totalFrames (the whole file), offset (m the snap moved it up) and slide
 */
export function mocapTake(text, model, { trim = null, snap = true } = {}) {
	const rig = RIGS[model];
	if (!rig) throw Object.assign(new Error(`A ${model} body has no rig a mocap file can drive`), { code: "NO_RIG" });
	const bvh = parseBvh(text);
	const { take, report } = retargetBvh(bvh, rig, { preset: guessPreset(bvh.joints), trim });
	const snapped = snap ? groundSnap(take, rig) : { take, offset: 0, slide: footSlide(take, rig) };
	return {
		take: { schema: "cozyclay.take.v3", fps: 24, ...snapped.take },
		report: { ...report, totalFrames: bvh.frames.length, offset: snapped.offset, slide: snapped.slide },
	};
}
