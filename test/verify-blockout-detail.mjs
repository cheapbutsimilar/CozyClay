// The blockout detail level's pure module (src/blockout-detail.js): the vocabulary, the parse, the default when the
// field is absent, how the stage normalizer stores it (absent at Lv.3, an unknown value dropped), the look per level,
// and that the looks the levels name are looks the rig builder makes.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
	DEFAULT_DETAIL_LEVEL, DETAIL_LABELS, DETAIL_LEVELS, DETAIL_TONES,
	detailLevelLabel, detailLevelNumber, detailLevelOf, lookForLevel, nextDetailLevel, parseDetailLevel, stageDetailLevel,
} from "../src/blockout-detail.js";
import { createSceneDocument, createSceneStage, readSceneDocument, serializeSceneDocument } from "../src/scenes.js";
import { LOOKS } from "../src/lowvis/looks/index.js";
import { elementByPath } from "../src/studio-elements.js";

// --- vocabulary ------------------------------------------------------------------------------------------------
assert.deepEqual(DETAIL_LEVELS, ["mass", "low", "detail"], "three levels, in the order the button cycles them");
assert.ok(Object.isFrozen(DETAIL_LEVELS));
assert.equal(DEFAULT_DETAIL_LEVEL, "detail");
assert.deepEqual(DETAIL_LEVELS.map((level) => DETAIL_LABELS[level].short), ["Lv.1", "Lv.2", "Lv.3"]);
for (const level of DETAIL_LEVELS) for (const key of ["en", "ko", "zh"]) assert.ok(DETAIL_LABELS[level][key], `${level} has a ${key} name`);
assert.deepEqual(DETAIL_LEVELS.map(detailLevelNumber), [1, 2, 3]);
assert.deepEqual(DETAIL_LEVELS.map(detailLevelLabel), ["Lv.1 Mass", "Lv.2 Low", "Lv.3 Detail"]);
assert.deepEqual(DETAIL_LEVELS.map(nextDetailLevel), ["low", "detail", "mass"], "Lv.1 -> Lv.2 -> Lv.3 -> Lv.1");
assert.equal(nextDetailLevel(undefined), "mass", "a scene with no level is at Lv.3, so the next is Lv.1");

// --- parse -----------------------------------------------------------------------------------------------------
for (const [value, level] of [
	[1, "mass"], [2, "low"], [3, "detail"], ["1", "mass"], ["2", "low"], ["3", "detail"],
	["mass", "mass"], ["low", "low"], ["detail", "detail"], [" Mass ", "mass"], ["LOW", "low"],
	["lv1", "mass"], ["lv2", "low"], ["LV3", "detail"], ["Lv.2", "low"], ["lv 1", "mass"], ["level 3", "detail"],
]) assert.equal(parseDetailLevel(value), level, `${JSON.stringify(value)} names ${level}`);
for (const value of [0, 4, -1, 1.5, NaN, "", "0", "4", "lv4", "lv", "high", "massive", "detail2", null, undefined, true, {}, [], ["mass"]])
	assert.equal(parseDetailLevel(value), null, `${JSON.stringify(value) ?? String(value)} names no level`);

// --- default and storage -----------------------------------------------------------------------------------------
assert.equal(detailLevelOf(undefined), "detail");
assert.equal(detailLevelOf(null), "detail");
assert.equal(detailLevelOf({}), "detail", "a stage without the field is at Lv.3");
assert.equal(detailLevelOf({ detailLevel: "low" }), "low");
assert.equal(detailLevelOf({ detailLevel: "huge" }), "detail", "an unknown value reads as Lv.3");
assert.equal(detailLevelOf("mass"), "mass", "a bare level is read too");
assert.deepEqual(stageDetailLevel("mass"), { detailLevel: "mass" });
assert.deepEqual(stageDetailLevel(2), { detailLevel: "low" }, "the stored form is the name");
assert.deepEqual(stageDetailLevel("detail"), {}, "Lv.3 is stored as no field");
assert.deepEqual(stageDetailLevel(undefined), {});
assert.deepEqual(stageDetailLevel("huge"), {}, "an unknown value is dropped");

// the stage normalizer: where `blocking` is normalized, the same rule
const plain = createSceneStage(null);
assert.equal("detailLevel" in plain, false, "a new stage carries no detail level");
assert.equal(createSceneStage({ detailLevel: "mass" }).detailLevel, "mass");
assert.equal(createSceneStage({ detailLevel: "lv2" }).detailLevel, "low", "normalized to the name");
for (const value of ["detail", 3, "huge", 7, null, {}])
	assert.deepEqual(createSceneStage({ detailLevel: value }), plain, `detailLevel ${JSON.stringify(value)} leaves the stage as one without the field`);
assert.equal(JSON.stringify(createSceneStage({ ...plain, detailLevel: "detail" })), JSON.stringify(plain), "a stage at Lv.3 is byte for byte a stage saved before the field existed");

// a saved scene document: the level survives the round trip, and Lv.3 leaves the bytes as they were
{
	const before = createSceneDocument();
	const saved = serializeSceneDocument(before);
	const at = (level) => ({ ...before, scenes: before.scenes.map((scene) => ({ ...scene, stage: { ...scene.stage, detailLevel: level } })) });
	// what a file holds is normalized when it is read (the stage owner normalizes every write the same way)
	const reread = (level) => serializeSceneDocument(readSceneDocument(serializeSceneDocument(at(level))).document);
	assert.equal(reread(undefined), saved, "the fixture round-trips as it is");
	assert.equal(readSceneDocument(serializeSceneDocument(at("low"))).document.scenes[0].stage.detailLevel, "low", "the saved scene carries the level");
	assert.notEqual(reread("low"), saved);
	assert.equal(reread("detail"), saved, "back at Lv.3 the document is the one saved before");
	assert.equal(reread("nonsense"), saved, "an unknown level is not stored");
	const old = readSceneDocument(saved).document;
	assert.equal(detailLevelOf(old.scenes[0].stage), "detail", "a scene saved before the field existed opens at Lv.3");
}

// --- look and tone per level -------------------------------------------------------------------------------------
assert.equal(lookForLevel("mass"), "block");
assert.equal(lookForLevel("low"), "doll");
assert.equal(lookForLevel("detail"), "doll", "Lv.3 draws the launch look: the doll by default");
assert.equal(lookForLevel("detail", "cube"), "cube", "Lv.3 draws whatever look the Studio was launched with");
assert.equal(lookForLevel("mass", "cube"), "block", "Lv.1 is the block look whatever the launch look");
assert.equal(lookForLevel("low", "block"), "doll", "Lv.2 is the doll whatever the launch look");
assert.equal(lookForLevel(undefined, "cube"), "cube");
assert.equal(lookForLevel("huge", "cube"), "cube", "an unknown level draws as Lv.3");
for (const level of DETAIL_LEVELS) assert.equal(typeof LOOKS[lookForLevel(level)], "function", `the look of ${level} is one the rig builder makes`);
assert.match(DETAIL_TONES.mass, /^#[0-9a-f]{6}$/);
assert.match(DETAIL_TONES.low, /^#[0-9a-f]{6}$/);
assert.equal(DETAIL_TONES.detail, null, "Lv.3 keeps each figure's own colours");
assert.match(readFileSync(new URL("../src/lowvis/looks/block.js", import.meta.url), "utf8"), new RegExp(`GREY_BOX = "${DETAIL_TONES.mass}"`), "Lv.1's grey is the block look's blockout grey");

// --- the element table and the module's own imports ----------------------------------------------------------------
const element = elementByPath("stage.detailLevel");
assert.ok(element, "stage.detailLevel is a Studio element");
assert.deepEqual(element.enum, DETAIL_LEVELS.filter((level) => level !== DEFAULT_DETAIL_LEVEL), "the stored values are the levels other than the default");
assert.equal(element.readOnly, true, "written by stage.setDetailLevel, not the generic set");
const source = readFileSync(new URL("../src/blockout-detail.js", import.meta.url), "utf8");
assert.equal(/^\s*import\s/m.test(source), false, "the module imports nothing: no three.js, no React, no scenes.js");

console.log("PASS blockout detail: vocabulary, parse, default, storage, look per level");
