// The blockout detail level of one scene: how densely the cast is drawn. It rides the stage envelope as
// `stage.detailLevel` (scenes.js) and is written by its own action (commands/stage.js stage.setDetailLevel). Pure data:
// no three.js, no React, and no import of scenes.js (which imports this), so the MCP sidecar, the toolbar and the node
// tests read one source.
//
//   Lv.1 mass    the block look (lowvis/looks/block.js): plain boxes in the blockout grey, one flat material
//   Lv.2 low     the doll mannequin in one flat tone: no part colours, no texture, no outline
//   Lv.3 detail  what the project holds: an imported character's own mesh, the launch look with its colours
//
// Absent means Lv.3, and Lv.3 is stored as absent: a stage saved before the field existed and a stage at Lv.3 are the
// same bytes. Only the drawn meshes change with the level; placement, poses, cameras and shots read the same records.

/** The levels, in the order the toolbar button cycles them. */
export const DETAIL_LEVELS = Object.freeze(["mass", "low", "detail"]);
export const DEFAULT_DETAIL_LEVEL = "detail";

/** Per level: the short label the toolbar shows, and its name in en / ko / zh. */
export const DETAIL_LABELS = Object.freeze({
	mass: Object.freeze({ short: "Lv.1", en: "Mass", ko: "매스", zh: "体块" }),
	low: Object.freeze({ short: "Lv.2", en: "Low", ko: "로우", zh: "低模" }),
	detail: Object.freeze({ short: "Lv.3", en: "Detail", ko: "디테일", zh: "细节" }),
});

/** The look of src/lowvis/looks a level draws the cast in; null: the look the Studio was launched with. */
const DETAIL_LOOKS = Object.freeze({ mass: "block", low: "doll", detail: null });

/** The one colour a level paints a figure in; null: the figure's own colours. mass: the Studio's blockout grey
 *  (GREY_BOX in object-colors.js, as block.js copies it); low: a neutral clay, a step darker than the pale deck. */
export const DETAIL_TONES = Object.freeze({ mass: "#c2c6c8", low: "#cfc8bc", detail: null });

/**
 * The level a value names, or null: a level name ("mass", "low", "detail"), its number (1, 2, 3, also as "2"), or
 * its label ("lv2", "Lv.2", "level 2"). Case and surrounding space do not matter.
 */
export function parseDetailLevel(value) {
	if (typeof value === "number") return Number.isInteger(value) ? DETAIL_LEVELS[value - 1] ?? null : null;
	if (typeof value !== "string") return null;
	const text = value.trim().toLowerCase();
	if (DETAIL_LEVELS.includes(text)) return text;
	const numbered = /^(?:lv\.?|level)?\s*([1-3])$/.exec(text);
	return numbered ? DETAIL_LEVELS[Number(numbered[1]) - 1] : null;
}

/** The level of a stage (or of a bare value): Lv.3 when the field is absent or names no level. */
export const detailLevelOf = (stage) => parseDetailLevel(stage && typeof stage === "object" ? stage.detailLevel : stage) ?? DEFAULT_DETAIL_LEVEL;

/** The stored form, to spread into a stage: `{ detailLevel }` at Lv.1 and Lv.2, nothing at Lv.3 or for an unknown value. */
export function stageDetailLevel(value) {
	const level = parseDetailLevel(value);
	return level && level !== DEFAULT_DETAIL_LEVEL ? { detailLevel: level } : {};
}

/** 1, 2 or 3. */
export const detailLevelNumber = (level) => DETAIL_LEVELS.indexOf(detailLevelOf(level)) + 1;

/** The level after `level` on the toolbar button: Lv.1 -> Lv.2 -> Lv.3 -> Lv.1. */
export const nextDetailLevel = (level) => DETAIL_LEVELS[detailLevelNumber(level) % DETAIL_LEVELS.length];

/** The look a level draws a rig character in; `launched` is the look the Studio draws at Lv.3 (figure.js FIGURE). */
export const lookForLevel = (level, launched = "doll") => DETAIL_LOOKS[detailLevelOf(level)] ?? launched;

/** "Lv.2 Low": the level as a sentence names it. */
export const detailLevelLabel = (level) => { const label = DETAIL_LABELS[detailLevelOf(level)]; return `${label.short} ${label.en}`; };
