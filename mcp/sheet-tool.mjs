/**
 * set_reference_sheet (#39): the user's own reference pictures and a style note, bound to a cast member or a prop
 * (src/reference-sheet.js). The shot pack then carries the sheets of the slots a shot uses under refs/.
 *
 * With an editor connected the tool is the editor's cast.setReferenceSheet / object.setReferenceSheet command, one undo
 * step there; a picture sent as a data URL is first stored by the editor (the live import_sheet_image command, which
 * runs importImageFile) and bound by the id it answers. Without an editor it writes the same field on the in-memory
 * scene, and a data URL is kept as an asset record that save_project embeds. The scene holds ids, never bytes.
 *
 * tool-handlers.mjs hands in what this needs of its authoring state (`context`), so this module has no state.
 */
import { z } from "zod";

import { characterName } from "../src/character-name.js";
import { ASSET_MAX_DIMENSION, ASSET_MAX_SOURCE_BYTES, assetIdForBytes, normalizeAsset } from "../src/scene-assets.js";
import { SHEET_IMAGES_MAX, SHEET_NOTE_MAX, SHEET_ROLES, SHEET_STYLE_NOTE_MAX, SHEET_TAG_MAX, freshSheetTag, imageHeader, isSheetAssetId, normalizeSheet, sheetLine, sheetProblems, sheetSlotCount, sheetTagFrom, sheetTags } from "../src/reference-sheet.js";

// replaces one optional field of one record; the same sheet again leaves the scene as it is
const ANNOTATIONS = Object.freeze({ readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false });
const DATA_URL = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/;
const failure = (message) => ({ content: [{ type: "text", text: message }], isError: true });

/** The `sheet:` part of a describe_scene row: ` sheet: hero, hero-outfit +style`; nothing for a slot without one. */
export const sheetReportLine = (record) => {
	const sheet = normalizeSheet(record?.sheets);
	return sheet ? `  sheet: ${sheetTags(sheet).join(", ") || "(no images)"}${sheet.styleNote ? " +style" : ""}` : "";
};
/** The asset records the memory scene's sheets brought in, for save_project to embed (project.js keeps the referenced ones). */
export const memoryAssets = (state) => [...(state.sheetAssets?.values() ?? [])];

/** A data URL as an asset record (the store's shape), read without a decoder: its id is the hash of its bytes. */
async function assetFromDataUrl(dataUrl, name) {
	const match = DATA_URL.exec(dataUrl);
	if (!match) throw new Error("dataUrl must be a base64 data URL of a PNG, JPEG, WebP or GIF image.");
	const buffer = Buffer.from(match[2], "base64"), header = imageHeader(new Uint8Array(buffer));
	if (!header || header.type !== match[1]) throw new Error(`dataUrl does not hold a readable ${match[1]} image.`);
	if (buffer.length > ASSET_MAX_SOURCE_BYTES) throw new Error(`The image is larger than ${Math.round(ASSET_MAX_SOURCE_BYTES / (1024 * 1024))} MB.`);
	if (Math.max(header.width, header.height) > ASSET_MAX_DIMENSION) throw new Error(`The image is ${header.width}x${header.height}; without an editor a picture is kept as sent, so its longest edge may be at most ${ASSET_MAX_DIMENSION}. Send a smaller one, or connect the Studio, which resizes on import.`);
	const bytes = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
	return normalizeAsset({ id: await assetIdForBytes(bytes), type: header.type, width: header.width, height: header.height, bytes, name: name ?? "" });
}

/**
 * @param {object} context  tool-handlers.mjs's authoring state and helpers
 * @returns {Array<object>} the tool, in the shape createToolHandlers hands server.mjs
 */
export const createSheetTool = (context) => {
	const { state, scene, text, liveError, sceneReport, executeStudioCommand, studioResult } = context;
	const named = (name) => state.doc.scenes.find((row) => row.name.toLowerCase() === name.toLowerCase() || row.id === name);
	const slotOf = (target, kind, id) => (kind === "character" ? target.stage.characters : target.objects).find((row) => row.id === id);
	const tool = (name, config, handler) => ({
		name, title: config.title, description: config.description,
		inputSchema: { ...config.inputSchema, ...context.admission }, annotations: ANNOTATIONS, live: true, handler,
	});
	// The sheet the call asks for, over the one the slot has: an omitted images or styleNote keeps what is there.
	// `store` turns a data URL into the id of the picture it stored.
	const sheetFor = async ({ kind, row, images, styleNote }, store) => {
		const before = normalizeSheet(row.sheets), next = [];
		const base = sheetTagFrom(kind === "character" ? characterName(row) : row.name) || kind;
		for (const [index, image] of (images ?? []).entries()) {
			if ((image.assetId === undefined) === (image.dataUrl === undefined)) throw new Error(`images[${index}] needs exactly one of assetId (a stored picture id) or dataUrl.`);
			const assetId = image.assetId ?? await store(image.dataUrl, image.name);
			const taken = [...next.map((entry) => entry.tag), ...(images ?? []).slice(index + 1).map((entry) => entry.tag).filter(Boolean)];
			const role = image.role ?? (kind === "object" ? "prop" : next.some((entry) => entry.role === "turnaround") ? "outfit" : "turnaround");
			next.push({ assetId, tag: image.tag ?? freshSheetTag(base, taken), role, ...(image.note ? { note: image.note } : {}) });
		}
		const sheet = { images: images === undefined ? before?.images ?? [] : next, styleNote: styleNote === undefined ? before?.styleNote ?? null : styleNote };
		const problems = sheetProblems(sheet);
		if (problems.length) throw new Error(problems.slice(0, 3).map((problem) => problem.message).join(" "));
		return sheet;
	};
	return [tool("set_reference_sheet", {
		title: "Bind a reference sheet to a character or a prop",
		description:
			"Unlike update_object or place_character, set_reference_sheet changes nothing the viewport draws: it binds the user's own reference pictures (a character turnaround, an outfit, a prop detail) and a style note to a cast member or a scene object, for the generation step after the greybox. " +
			`target names the slot: { kind: "character" | "object", id }. images is the sheet's pictures in order, each { assetId or dataUrl, tag?, role?, note? }: assetId is a picture the Studio already stores (img-<32 hex>), dataUrl a base64 PNG, JPEG, WebP or GIF that is stored for you and answered by its id; tag is the prompt tag written into a generation prompt (a-z, 0-9 and "-", at most ${SHEET_TAG_MAX} characters, one per image; made from the slot's name when omitted); role is one of ${SHEET_ROLES.join(", ")}. ` +
			"styleNote is free prompt text for the slot (\"flat cel shading, warm key, no rim light\"). An omitted images or styleNote keeps what the slot has; images: [] and styleNote: null remove them, and a sheet with neither is removed. A character's identity image is a separate field and is not touched. " +
			"export_shot_pack then packs the sheets of the slots each shot uses under refs/ (the pictures, refs/sheets.json with slot, prompt tag and file, and refs/assemble.md). The answer is the sheet the slot now has; describe_scene lists each slot's tags.",
		inputSchema: {
			target: z.object({ kind: z.enum(["character", "object"]), id: z.string().min(1).max(120) }).describe("the slot: a character id or a scene object id, as describe_scene lists them"),
			images: z.array(z.object({
				assetId: z.string().max(40).optional().describe("id of a picture the Studio already stores (img-<32 hex>)"),
				dataUrl: z.string().max(Math.ceil(ASSET_MAX_SOURCE_BYTES * 1.4)).optional().describe("a data:image/png|jpeg|webp|gif;base64 URL; stored and bound by its id"),
				name: z.string().max(120).optional().describe("file name kept with a stored dataUrl"),
				tag: z.string().min(1).max(SHEET_TAG_MAX).optional().describe('prompt tag, e.g. "hero-outfit"'),
				role: z.enum(SHEET_ROLES).optional(),
				note: z.string().max(SHEET_NOTE_MAX).optional().describe('about this picture, e.g. "back view only, hair tied"'),
			}).strict()).max(SHEET_IMAGES_MAX).optional().describe("the sheet's pictures, in order; the slot's current pictures when omitted"),
			styleNote: z.string().max(SHEET_STYLE_NOTE_MAX).nullable().optional().describe("style text for the slot; null removes it"),
			scene: z.string().min(1).max(120).optional().describe("scene name or id; the active scene when omitted. With an editor connected it must be the active scene: switch_scene first"),
		},
	}, async ({ target, images, styleNote, scene: sceneName, ...admission }) => {
		const live = Boolean(context.hub()?.connected);
		try {
			if (live) await context.refreshLiveDescription();
			const where = sceneName === undefined ? scene() : named(sceneName);
			if (!where) return failure(`No scene "${sceneName}". Have: ${state.doc.scenes.map((row) => row.name).join(", ")}`);
			if (live && where.id !== state.doc.activeSceneId) return failure(`"${where.name}" is not the scene the editor shows. Call switch_scene, then set_reference_sheet.`);
			const row = slotOf(where, target.kind, target.id);
			if (!row) return failure(`No ${target.kind} "${target.id}" in "${where.name}". ${target.kind === "character" ? "Characters" : "Objects"}: ${(target.kind === "character" ? where.stage.characters : where.objects).map((entry) => entry.id).join(", ") || "none"}.`);
			if (live) {
				const workspaceHandle = context.liveWorkspace.getStore();
				const sheet = await sheetFor({ kind: target.kind, row, images, styleNote }, async (dataUrl, name) => {
					const stored = await context.hub().command("import_sheet_image", { dataUrl, ...(name ? { name } : {}) }, workspaceHandle);
					if (!isSheetAssetId(stored?.assetId)) throw new Error("The editor did not answer the id of the picture it stored.");
					return stored.assetId;
				});
				const receipt = await executeStudioCommand({ ...admission, ...(target.kind === "character"
					? { action: "cast.setReferenceSheet", args: { characterId: row.id, sheet } }
					: { action: "object.setReferenceSheet", args: { objectId: row.id, sheet } }) });
				return studioResult(receipt.ok ? { ...receipt, sheet: normalizeSheet(sheet) } : receipt);
			}
			const sheet = normalizeSheet(await sheetFor({ kind: target.kind, row, images, styleNote }, async (dataUrl, name) => {
				const asset = await assetFromDataUrl(dataUrl, name);
				(state.sheetAssets ??= new Map()).set(asset.id, asset);
				return asset.id;
			}));
			delete row.sheets;
			if (sheet) row.sheets = sheet;
			const carrying = sheetSlotCount(where.stage.characters, where.objects);
			return text(`Reference sheet of ${target.kind} ${row.id} in "${where.name}": ${sheetLine(sheet)}. ${carrying} slot${carrying === 1 ? "" : "s"} of the scene carr${carrying === 1 ? "ies" : "y"} a sheet.\n${JSON.stringify({ target: { kind: target.kind, id: row.id }, sheet })}\n\n${sceneReport()}`);
		} catch (error) {
			return live ? liveError(error) : failure(error.message);
		}
	})];
};
