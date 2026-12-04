// The reference sheets of one shot, ready for its pack (seedance-pack.js): the slots the shot uses and the bytes of
// their pictures, read from the asset store and re-encoded to the pack's own limit. The stored picture is not changed.
// A picture the store does not hold, or one this browser cannot decode, is left out of `files`; the pack then skips its
// file and names it in the manifest's warnings (reference-sheet.js buildSheetRefs), and the export goes on.
import { characterName } from "../character-name.js";
import { downscaleTarget, getAsset, openAssetDb } from "../scene-assets.js";
import { SHEET_PACK_MAX_DIMENSION, sheetFileExtension, shotSheetSlots } from "../reference-sheet.js";

// kept as stored when they already fit: a re-encode would only cost time and, for WebP, quality
const KEPT_TYPES = ["image/png", "image/webp"];

/**
 * One stored picture as the pack carries it: longest edge within `max`, PNG or WebP.
 * @param {{ type: string, width: number, height: number, bytes: ArrayBuffer }} asset  a record of the asset store
 * @returns {Promise<{ data: Uint8Array, type: string, ext: string }>}
 */
export async function packSheetPicture(asset, { createBitmap = globalThis.createImageBitmap, makeCanvas = (width, height) => new globalThis.OffscreenCanvas(width, height), max = SHEET_PACK_MAX_DIMENSION } = {}) {
	const target = downscaleTarget(asset.width, asset.height, max);
	if (target && !target.scaled && KEPT_TYPES.includes(asset.type)) return { data: new Uint8Array(asset.bytes), type: asset.type, ext: sheetFileExtension(asset.type) };
	const bitmap = await createBitmap(new Blob([asset.bytes], { type: asset.type }));
	try {
		const size = downscaleTarget(bitmap.width, bitmap.height, max), canvas = makeCanvas(size.width, size.height);
		canvas.getContext("2d").drawImage(bitmap, 0, 0, size.width, size.height);
		// a photograph stays lossy (WebP); anything that may carry alpha becomes PNG. A browser without a WebP encoder answers PNG.
		const blob = await canvas.convertToBlob(asset.type === "image/jpeg" ? { type: "image/webp", quality: 0.9 } : { type: "image/png" });
		const type = KEPT_TYPES.includes(blob.type) ? blob.type : "image/png";
		return { data: new Uint8Array(await blob.arrayBuffer()), type, ext: sheetFileExtension(type) };
	} finally {
		bitmap.close?.();
	}
}

/**
 * @param {{ shot: object, characters: object[], objects: object[] }} scene  the shot and the cast and props it plays among
 * @param {{ readAsset?: (id: string) => Promise<object|null>, encode?: typeof packSheetPicture }} [ports]  for tests
 * @returns {Promise<{ slots: object[], files: Map<string, { data: Uint8Array, type: string, ext: string }> }>}
 */
export async function shotSheetFiles({ shot, characters = [], objects = [] }, { readAsset = null, encode = packSheetPicture } = {}) {
	const slots = shotSheetSlots({ shot, characters, objects, nameOf: characterName }), files = new Map();
	const ids = [...new Set(slots.flatMap((slot) => (slot.sheet?.images ?? []).map((image) => image.assetId)))];
	if (!ids.length) return { slots, files };
	const db = readAsset ? null : await openAssetDb().catch(() => null);
	try {
		for (const id of ids) {
			const asset = await (readAsset ? readAsset(id) : db ? getAsset(db, id) : null);
			const file = asset ? await encode(asset).catch(() => null) : null;
			if (file) files.set(id, file);
		}
	} finally {
		db?.close?.();
	}
	return { slots, files };
}
