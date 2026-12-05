// Reference sheet commands (src/reference-sheet.js): the pictures and the style note bound to a cast member or a prop.
// Each action replaces the slot's whole sheet in one undo entry; an empty sheet removes it and leaves no field on the
// record. The sheet names stored picture ids only: no bytes enter the scene document, no asset is deleted from the
// store, and an id the store does not hold yet is accepted (the panel and the shot pack report it as missing).
import { fail } from './shared.js';
import { characterName } from '../character-name.js';
import { StudioSchemas } from '../studio-agent-protocol.js';
import { SHEET_IMAGES_MAX, SHEET_ROLES, SHEET_STYLE_NOTE_MAX, SHEET_TAG_MAX, normalizeSheet, sheetLine, sheetProblems, sheetSlotCount } from '../reference-sheet.js';

const id = StudioSchemas.TargetGuard.properties.targetId;
const sheet = { type: 'object', required: [], additionalProperties: false, properties: {
	images: { type: 'array', minItems: 0, maxItems: SHEET_IMAGES_MAX, items: { type: 'object', properties: {}, required: [], additionalProperties: true } },
	styleNote: { oneOf: [{ const: '' }, { type: 'string', maxLength: SHEET_STYLE_NOTE_MAX }, { type: 'null' }] },
} };
const SHEET_NOTE = `sheet is { images: [{ assetId, tag, role, note? }], styleNote? }: assetId a stored picture id (img-<32 hex>; it need not be in the store yet), tag the prompt tag (a-z, 0-9 and "-", at most ${SHEET_TAG_MAX} characters, one per image of the sheet), role one of ${SHEET_ROLES.join(', ')}, note and styleNote free text. The whole sheet is replaced, in the order given; { images: [], styleNote: null } removes it. character.identityImage is not touched, and no picture is deleted from the store. The shot pack carries the sheets of the slots a shot uses under refs/. One undo step; the sheet the slot already has changes nothing.`;
const declaration = (actionId, label, key, undoDomain, slot) => ({ id: actionId, label, kind: 'mutation', undoDomain,
	description: `Bind a reference sheet to a ${slot}: the user's own reference pictures and a style note for the generation step. ${SHEET_NOTE}`,
	input: { type: 'object', properties: { [key]: id, sheet }, required: [key, 'sheet'], additionalProperties: false } });
const castSheet = declaration('cast.setReferenceSheet', 'Set character reference sheet', 'characterId', 'cast', 'cast member');
const objectSheet = declaration('object.setReferenceSheet', 'Set object reference sheet', 'objectId', 'objects', 'scene object');
export const declarations = Object.freeze([castSheet, objectSheet]);

/** `row` with `sheet` as its reference sheet; the field is left out for no sheet. */
function withSheet(row, value) {
	const { sheets: _before, ...rest } = row;
	return value ? { ...rest, sheets: value } : rest;
}

export function register(registry, ports) {
	const rowsOf = domain => ports.storeDomain?.(domain)?.read() ?? [];
	const action = (entry, domain, key, kind, nameOf) => registry.register({ ...entry,
		available: () => Boolean(ports.storeDomain?.(domain)) || `The ${domain} document owner is not mounted.`,
		run(args) {
			const owner = ports.storeDomain(domain), target = owner.read().find(row => row.id === args[key]);
			if (!target) fail('STALE_TARGET', `${kind} ${args[key]} is not in this scene.`);
			const problems = sheetProblems(args.sheet);
			if (problems.length) fail('INVALID_ARGUMENT', problems.slice(0, 3).map(problem => problem.message).join(' '));
			const next = normalizeSheet(args.sheet);
			// the owners compare the document they would write with the one they hold: the sheet the slot has is no new entry
			owner.write(rows => rows.map(row => row.id === target.id ? withSheet(row, next) : row));
			const carrying = sheetSlotCount(rowsOf('cast'), rowsOf('objects'));
			const head = `Reference sheet of "${nameOf(target)}": `, tail = `. ${carrying} slot${carrying === 1 ? '' : 's'} of this scene carr${carrying === 1 ? 'ies' : 'y'} a sheet.`;
			const line = sheetLine(next), room = 240 - head.length - tail.length;
			return { affectedIds: [target.id], summary: `${head}${line.length > room ? `${line.slice(0, Math.max(0, room - 1))}…` : line}${tail}` };
		} });
	action(castSheet, 'cast', 'characterId', 'Character', characterName);
	action(objectSheet, 'objects', 'objectId', 'Object', row => row.name || row.id);
}
