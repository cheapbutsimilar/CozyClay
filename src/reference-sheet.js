// Reference sheets: the user's own reference pictures and a line of style text, bound to a slot. A slot is a cast member
// (`character.sheets`) or a scene object (`object.sheets`). Pure data: no three.js, no React, no DOM and no import of
// scenes.js or scene-objects.js (which import this), so the panels, the commands, the shot pack, the MCP sidecar and the
// node tests read one source. The one import is object-hidden.js (itself free of imports): a shot's default slots use
// the same effective visibility as the renderer, so a prop hidden by its parent group or its carrying character is out
// of the pack with the prop that is not drawn.
//
//   sheet     { images: [{ assetId, tag, role, note? }], styleNote? }
//   assetId   a stored picture id (`img-<32 hex>`, scene-assets.js). The scene document keeps ids, never bytes.
//   tag       the prompt tag typed into a generation prompt, verbatim: `hero`, `hero-outfit`, `chair-oak`
//   role      turnaround | outfit | prop | expression | style
//   styleNote free text for the slot, kept as written: prompt material, not parsed
//
// Absent means no sheet, and an empty sheet is stored as absent: a record saved before the field existed and a record
// with no sheet are the same bytes. A bound id the store does not hold is kept (the picture can arrive later); the panel
// shows it as missing and the pack leaves its file out with a warning.

import { isEffectivelyHidden } from "./object-hidden.js";

/** The roles, in the order the role select lists them. */
export const SHEET_ROLES = Object.freeze(["turnaround", "outfit", "prop", "expression", "style"]);
/** Per role: its name in en / ko / zh. */
export const SHEET_ROLE_LABELS = Object.freeze({
	turnaround: Object.freeze({ en: "Turnaround", ko: "턴어라운드", zh: "转面图" }),
	outfit: Object.freeze({ en: "Outfit", ko: "의상", zh: "服装" }),
	prop: Object.freeze({ en: "Prop", ko: "소품", zh: "道具" }),
	expression: Object.freeze({ en: "Expression", ko: "표정", zh: "表情" }),
	style: Object.freeze({ en: "Style", ko: "스타일", zh: "风格" }),
});
export const SHEET_TAG_MAX = 32;
export const SHEET_IMAGES_MAX = 12;
export const SHEET_NOTE_MAX = 240;
export const SHEET_STYLE_NOTE_MAX = 2000;
export const SHEETS_SCHEMA = "cozyclay.sheets.v1";
/** The longest edge a sheet picture keeps inside a shot pack. */
export const SHEET_PACK_MAX_DIMENSION = 1024;

const TAG = /^[a-z0-9-]+$/;
const ASSET_ID = /^img-[0-9a-f]{32}$/;
const plain = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const words = (value, max) => (typeof value === "string" && value.trim() ? value.slice(0, max) : null);

/** True for a prompt tag as the sheet stores it: `[a-z0-9-]`, 1 to 32 characters. */
export const isSheetTag = (value) => typeof value === "string" && value.length > 0 && value.length <= SHEET_TAG_MAX && TAG.test(value);
/** True for the id of a stored picture (the `img-` ids of scene-assets.js). */
export const isSheetAssetId = (value) => typeof value === "string" && ASSET_ID.test(value);

/** Any text as a tag: lower case, every other run of characters one hyphen, cut to the limit; "" when nothing is left. */
export function sheetTagFrom(text) {
	return String(text ?? "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, SHEET_TAG_MAX).replace(/-+$/, "");
}

/** `base`, `base-2`, ... : the first one `taken` does not hold, within the tag limit. */
export function freshSheetTag(base, taken = []) {
	const root = sheetTagFrom(base) || "ref", held = new Set(taken);
	for (let n = 1; ; n += 1) {
		const suffix = n === 1 ? "" : `-${n}`, tag = `${root.slice(0, SHEET_TAG_MAX - suffix.length).replace(/-+$/, "")}${suffix}`;
		if (!held.has(tag)) return tag;
	}
}

/**
 * The sheet with pictures that were just imported appended to it, worked out from the sheet as it stands when they
 * arrive rather than from the one the import started with: a tag or note edited, a picture removed or another import
 * that ran meanwhile is kept, and these pictures follow them. The first picture of a character reads as its turnaround
 * and a later one as an outfit; a prop's as the prop. No tag already on the sheet, or taken by an earlier picture of this
 * call, is used twice.
 * @param {object|null} sheet  the slot's sheet as it is now (null without one)
 * @param {string[]} assetIds  stored picture ids, in the order they were imported
 * @param {{ kind?: "character"|"object", name?: string }} [slot]
 * @returns {{ sheet: { images: object[], styleNote?: string }, added: number, dropped: number }}  `dropped`: pictures
 *   that did not fit the sheet or were not stored picture ids
 */
export function appendSheetImages(sheet, assetIds, { kind = "character", name = "" } = {}) {
	const base = normalizeSheet(sheet), images = [...(base?.images ?? [])], taken = images.map((image) => image.tag);
	let added = 0, dropped = 0;
	for (const assetId of assetIds) {
		if (!isSheetAssetId(assetId) || images.length >= SHEET_IMAGES_MAX) { dropped += 1; continue; }
		const role = kind === "object" ? "prop" : images.some((image) => image.role === "turnaround") ? "outfit" : "turnaround";
		const tag = freshSheetTag(sheetTagFrom(name) || kind, taken);
		taken.push(tag);
		images.push({ assetId, tag, role });
		added += 1;
	}
	return { sheet: { images, ...(base?.styleNote ? { styleNote: base.styleNote } : {}) }, added, dropped };
}

/**
 * What a writer must fix before a sheet is stored, in the order found; empty for a sheet that can be written.
 * @returns {Array<{ code: "not-a-sheet"|"too-many"|"asset"|"tag"|"duplicate-tag"|"role"|"note"|"style-note", index?: number, message: string }>}
 */
export function sheetProblems(sheet) {
	if (!plain(sheet)) return [{ code: "not-a-sheet", message: "A reference sheet is { images: [{ assetId, tag, role, note? }], styleNote? }." }];
	const images = sheet.images ?? [], problems = [], seen = new Set();
	if (!Array.isArray(images)) return [{ code: "not-a-sheet", message: "images is a list of { assetId, tag, role, note? }." }];
	if (images.length > SHEET_IMAGES_MAX) problems.push({ code: "too-many", message: `A sheet holds at most ${SHEET_IMAGES_MAX} images; ${images.length} were given.` });
	images.forEach((image, index) => {
		const at = `images[${index}]`;
		if (!isSheetAssetId(image?.assetId)) problems.push({ code: "asset", index, message: `${at}.assetId must be a stored picture id (img-<32 hex>).` });
		if (!isSheetTag(image?.tag)) problems.push({ code: "tag", index, message: `${at}.tag must be 1 to ${SHEET_TAG_MAX} characters of a-z, 0-9 and "-"; got ${JSON.stringify(image?.tag ?? null)}.` });
		else if (seen.has(image.tag)) problems.push({ code: "duplicate-tag", index, message: `${at}.tag "${image.tag}" is already used on this sheet; a tag names one image.` });
		else seen.add(image.tag);
		if (!SHEET_ROLES.includes(image?.role)) problems.push({ code: "role", index, message: `${at}.role must be one of ${SHEET_ROLES.join(", ")}.` });
		if (image?.note != null && (typeof image.note !== "string" || image.note.length > SHEET_NOTE_MAX)) problems.push({ code: "note", index, message: `${at}.note is text of at most ${SHEET_NOTE_MAX} characters.` });
	});
	if (sheet.styleNote != null && (typeof sheet.styleNote !== "string" || sheet.styleNote.length > SHEET_STYLE_NOTE_MAX)) problems.push({ code: "style-note", message: `styleNote is text of at most ${SHEET_STYLE_NOTE_MAX} characters.` });
	return problems;
}

/**
 * A sheet as it is stored, or null for no sheet. A stored value is repaired, never refused: an image without a picture
 * id is dropped, a tag is cleaned and made unique in order, an unknown role reads as the first one.
 */
export function normalizeSheet(value) {
	if (!plain(value)) return null;
	const images = [], taken = [];
	for (const image of Array.isArray(value.images) ? value.images : []) {
		if (images.length >= SHEET_IMAGES_MAX || !isSheetAssetId(image?.assetId)) continue;
		const tag = isSheetTag(image.tag) && !taken.includes(image.tag) ? image.tag : freshSheetTag(image.tag, taken), note = words(image.note, SHEET_NOTE_MAX);
		taken.push(tag);
		images.push({ assetId: image.assetId, tag, role: SHEET_ROLES.includes(image.role) ? image.role : SHEET_ROLES[0], ...(note ? { note } : {}) });
	}
	const styleNote = words(value.styleNote, SHEET_STYLE_NOTE_MAX);
	return images.length || styleNote ? { images, ...(styleNote ? { styleNote } : {}) } : null;
}

/** The `sheets` field of a stored record: absent for no sheet, so a record without one is stored as before. */
export function sheetField(value) {
	const sheet = normalizeSheet(value);
	return sheet ? { sheets: sheet } : {};
}

export const sheetTags = (sheet) => (sheet?.images ?? []).map((image) => image.tag);
/** The picture ids a record's sheet points at, for the store's usage sweep. */
export const sheetAssetIds = (record) => (record?.sheets?.images ?? []).map((image) => image.assetId).filter(isSheetAssetId);

/** `2 images (hero, hero-outfit), style note` / `no sheet`: one sheet in a receipt, a report or a badge title. */
export function sheetLine(sheet) {
	const tags = sheetTags(sheet), parts = [];
	if (tags.length) parts.push(`${tags.length} image${tags.length === 1 ? "" : "s"} (${tags.join(", ")})`);
	if (sheet?.styleNote) parts.push("style note");
	return parts.join(", ") || "no sheet";
}

/** How many of the scene's slots carry a sheet. */
export const sheetSlotCount = (characters = [], objects = []) => [...characters, ...objects].filter((row) => row?.sheets).length;

/** What a scene read answers for a slot's sheet: its tags and whether it has a style note; nothing for no sheet. */
export const sheetReadback = (sheet) => (sheet ? { sheet: { tags: sheetTags(sheet), styleNote: Boolean(sheet.styleNote) } } : {});

/**
 * The slots one shot uses, cast first, each with its sheet (null without one). The shot's `subjectIds` when it names
 * any, with the props a named character carries; otherwise the shown cast and the shown props. A prop carried by a
 * character rides with that character: it is in the shot only while its character is. Shown means effectively shown,
 * as the renderer reads it (object-hidden.js): a record whose parent group or carrying character is hidden is out, so
 * the pack never carries a reference for something its clips do not draw. A slot the shot names is used whether or not
 * it is shown: the shot asked for it.
 * @param {{ shot?: { subjectIds?: string[] }, characters?: object[], objects?: object[], nameOf?: (character: object) => string }} input
 * @returns {Array<{ id: string, kind: "character"|"object", name: string, sheet: object|null }>}
 */
export function shotSheetSlots({ shot = null, characters = [], objects = [], nameOf = (character) => character.subject || character.id }) {
	const named = (shot?.subjectIds ?? []).filter((id) => [...characters, ...objects].some((row) => row.id === id));
	const shown = (row) => !isEffectivelyHidden(row, objects, characters);
	const cast = named.length ? characters.filter((row) => named.includes(row.id)) : characters.filter(shown);
	const castIds = new Set(cast.map((row) => row.id));
	const carried = (row) => (row.attach?.characterId ? castIds.has(row.attach.characterId) : null);
	const props = named.length
		? objects.filter((row) => named.includes(row.id) || carried(row) === true)
		: objects.filter((row) => shown(row) && carried(row) !== false);
	return [
		...cast.map((row) => ({ id: row.id, kind: "character", name: nameOf(row), sheet: normalizeSheet(row.sheets) })),
		...props.map((row) => ({ id: row.id, kind: "object", name: row.name || row.id, sheet: normalizeSheet(row.sheets) })),
	];
}

const EXTENSIONS = Object.freeze({ "image/png": "png", "image/webp": "webp", "image/jpeg": "jpg", "image/gif": "gif" });
/** The file extension of a picture of this MIME type inside a pack; "png" for anything else. */
export const sheetFileExtension = (type) => EXTENSIONS[String(type ?? "").toLowerCase()] ?? "png";

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
const slotLabel = (slot) => `${slot.name} (${slot.kind} ${slot.id})`;

function assembleText(slots, rows, styleNotes) {
	const lines = [
		"# Reference sheets",
		"",
		"The greybox clip carries geometry, timing and the camera. These pictures carry who each character is and what each prop is made of.",
		"Attach a file and write its prompt tag where the prompt speaks of that slot; a tag names one picture. `sheets.json` is the same table, machine-readable.",
	];
	for (const slot of slots) {
		const own = rows.filter((row) => row.slot.id === slot.id), style = styleNotes.find((row) => row.slot.id === slot.id);
		if (!own.length && !style) continue;
		lines.push("", `## ${slot.name} (${slot.kind})`, "");
		for (const row of own) lines.push(`- attach \`${row.file}\` and say \`${row.promptTag}\` for the ${row.role}${row.note ? ` (${row.note})` : ""}`);
		if (style) lines.push(`- style text to paste: ${style.styleNote}`);
	}
	return `${lines.join("\n")}\n`;
}

/**
 * The `refs/` part of one shot's pack: a file per sheet image of the slots the shot uses, the mapping table and the
 * note on how to use them. A picture whose bytes are not handed in is left out and named in `warnings`. Two slots that
 * use one tag would write one file name: the later one is numbered (`hero-2`) and its prompt tag follows the file.
 * @param {object} input
 * @param {Array<{ id: string, kind: string, name: string, sheet: object|null }>} input.slots  shotSheetSlots()
 * @param {Map<string, { data: Uint8Array, type?: string, ext?: string }>} [input.files]  picture bytes by asset id
 * @returns {{ entries: Array<{ name: string, data: Uint8Array|string }>, table: object|null, warnings: object[], count: { files: number, slots: number } }}
 */
export function buildSheetRefs({ slots = [], files = new Map() }) {
	const used = slots.filter((slot) => slot.sheet), rows = [], pictures = [], warnings = [], taken = [];
	const styleNotes = used.filter((slot) => slot.sheet.styleNote).map((slot) => ({ slot: { id: slot.id, kind: slot.kind, name: slot.name }, styleNote: slot.sheet.styleNote }));
	for (const slot of used) {
		for (const image of slot.sheet.images) {
			const file = files.get(image.assetId);
			if (!file?.data?.byteLength) {
				warnings.push({ code: "missing-reference", slot: slot.id, tag: image.tag, assetId: image.assetId, message: `The reference picture "${image.tag}" of ${slotLabel(slot)} is not in this browser's storage (${image.assetId}); its file is left out.` });
				continue;
			}
			const stem = freshSheetTag(image.tag, taken), name = `refs/${stem}.${file.ext ?? sheetFileExtension(file.type)}`;
			taken.push(stem);
			if (stem !== image.tag) warnings.push({ code: "duplicate-tag", slot: slot.id, tag: image.tag, file: name, message: `The tag "${image.tag}" is used by more than one slot of this shot; ${slotLabel(slot)}'s picture is packed as ${name} with the prompt tag @${stem}.` });
			pictures.push({ name, data: file.data });
			rows.push({ slot: { id: slot.id, kind: slot.kind, name: slot.name }, tag: image.tag, promptTag: `@${stem}`, role: image.role, file: name, note: image.note ?? null });
		}
	}
	const count = { files: pictures.length, slots: used.length };
	if (!used.length) return { entries: [], table: null, warnings, count };
	const table = { schema: SHEETS_SCHEMA, sheets: rows, styleNotes };
	return { entries: [...pictures, { name: "refs/sheets.json", data: json(table) }, { name: "refs/assemble.md", data: assembleText(used, rows, styleNotes) }], table, warnings, count };
}

/**
 * Width, height and MIME type read from the first bytes of a PNG, JPEG, GIF or WebP file, with no decoder: what a
 * caller without a canvas (the MCP sidecar) needs to keep a picture as an asset record. null for anything else.
 * @param {Uint8Array} bytes
 * @returns {{ type: string, width: number, height: number }|null}
 */
export function imageHeader(bytes) {
	if (!(bytes instanceof Uint8Array) || bytes.length < 24) return null;
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), ascii = (from, to) => String.fromCharCode(...bytes.subarray(from, to));
	const sized = (type, width, height) => (width > 0 && height > 0 ? { type, width, height } : null);
	if (view.getUint32(0) === 0x89504e47 && ascii(12, 16) === "IHDR") return sized("image/png", view.getUint32(16), view.getUint32(20));
	if (ascii(0, 3) === "GIF") return sized("image/gif", view.getUint16(6, true), view.getUint16(8, true));
	if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP" && bytes.length >= 30) {
		const kind = ascii(12, 16);
		if (kind === "VP8X") return sized("image/webp", 1 + (view.getUint32(24, true) & 0xffffff), 1 + (view.getUint32(27, true) & 0xffffff));
		if (kind === "VP8L") { const bits = view.getUint32(21, true); return sized("image/webp", 1 + (bits & 0x3fff), 1 + ((bits >> 14) & 0x3fff)); }
		if (kind === "VP8 ") return sized("image/webp", view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff);
		return null;
	}
	if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
	// JPEG: walk the segments to the frame header (SOF0-SOF15, without the three markers that are not frames)
	for (let offset = 2; offset + 9 < bytes.length;) {
		if (bytes[offset] !== 0xff) return null;
		const marker = bytes[offset + 1];
		if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return sized("image/jpeg", view.getUint16(offset + 7), view.getUint16(offset + 5));
		offset += 2 + view.getUint16(offset + 2);
	}
	return null;
}
