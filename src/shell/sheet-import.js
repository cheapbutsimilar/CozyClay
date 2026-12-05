// The pictures picked or dropped on the Reference sheet card (panels/ReferenceSheetPanel.jsx), imported one by one and
// then appended to the sheet the slot holds at that moment (reference-sheet.js appendSheetImages). Decoding a picture
// takes a while, and the user keeps editing meanwhile: a tag or note typed, a picture removed or a second import that
// finished first is read here at commit time, so the import never writes back the sheet it started from.
import { importImageFile } from "../scene-assets.js";
import { rememberAsset } from "../scene-asset-cache.js";
import { appendSheetImages, SHEET_IMAGES_MAX } from "../reference-sheet.js";

/**
 * @param {Blob[]} files  the pictures picked or dropped, in the order they were chosen
 * @param {{ sheet: () => object|null, slot: { kind: "character"|"object", name: string },
 *   importImage?: typeof importImageFile, remember?: typeof rememberAsset }} inputs
 *   `sheet()` reads the slot's sheet as it stands now, and is called when the import commits, not when it starts
 * @returns {Promise<{ sheet: object|null, added: number, dropped: number, failures: Array<{ message: string }>,
 *   room: number }>}  `sheet`: the sheet to commit (null when nothing was added); `room`: how many pictures the sheet
 *   had space for when the import started
 */
export async function importSheetPictures(files, { sheet, slot, importImage = importImageFile, remember = rememberAsset }) {
	const started = sheet(), room = Math.max(0, SHEET_IMAGES_MAX - (started?.images?.length ?? 0));
	const picked = files.slice(0, room), assets = [], failures = [];
	for (const file of picked) {
		try {
			assets.push(await remember(await importImage(file)));
		} catch (failure) {
			failures.push({ message: failure?.message ?? String(failure) });
		}
	}
	if (!assets.length) return { sheet: null, added: 0, dropped: 0, failures, room };
	const merged = appendSheetImages(sheet(), assets.map((asset) => asset.id), { kind: slot.kind, name: slot.name });
	return { sheet: merged.added ? merged.sheet : null, added: merged.added, dropped: merged.dropped, failures, room };
}
