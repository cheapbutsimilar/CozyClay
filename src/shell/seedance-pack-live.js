// The live export_shot_pack command (mcp/LIVE-PROTOCOL.md, #33): one shot's Seedance pack rendered through the same
// pipeline as Export > Seedance shot pack (seedance-pack-export.js) and answered as base64, so the MCP server that asked
// writes the ZIP to disk. Nothing is saved or downloaded here, and the scene is not edited.
import { renderSeedancePack } from "./seedance-pack-export.js";

const REFUSALS = {
	"no-shots": ["TARGET_NOT_READY", "The timeline has no shot to pack; add one with add_shot or plan_sequence."],
	"no-shot": ["STALE_TARGET", "That shot is not on this scene's timeline."],
	"no-camera": ["TARGET_NOT_READY", "The shot's camera cannot be read yet (the pack's prompt describes it); frame the shot or lay a preset onto it first."],
	"no-render": ["TARGET_NOT_READY", "The pack render did not finish: another export is running or the shot renderer is not ready. Wait and ask again."],
};

function base64(bytes) {
	let binary = "";
	// in slices: one String.fromCharCode call cannot take a megabyte of arguments
	for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode.apply(null, bytes.subarray(offset, offset + 0x8000));
	return btoa(binary);
}

/**
 * @param {object|null} shell  this render's studio shell snapshot
 * @param {{ shotId?: string }} [args]  the shot to pack; the shot under the playhead when omitted
 */
export async function liveSeedancePack(shell, args = {}) {
	if (!shell) throw Object.assign(new Error("The Studio is still starting; ask again in a moment."), { code: "TARGET_NOT_READY" });
	if (args.shotId !== undefined && typeof args.shotId !== "string") throw Object.assign(new Error("shotId must be a shot id."), { code: "INVALID_ARGUMENT" });
	const pack = await renderSeedancePack(shell, { shotId: args.shotId ?? null });
	if (pack.refusal) throw Object.assign(new Error(REFUSALS[pack.refusal][1]), { code: REFUSALS[pack.refusal][0] });
	return { name: pack.name, mimeType: "application/zip", encoding: "base64", byteSize: pack.bytes.byteLength, data: base64(pack.bytes), files: pack.entries.map((entry) => entry.name), manifest: pack.manifest };
}
