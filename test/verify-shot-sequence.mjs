// The sequence layout the MCP tools and the editor's shot commands share (src/shot-sequence.js, #33): presets and
// shots found by name or index, one shot added, a whole sequence planned, a cinematic preset laid onto a shot.
import assert from "node:assert/strict";
import { CINEMA_PRESETS, cinemaPresetPlan } from "../src/camera-presets-cinema.js";
import { activeAt, resolveRailSchedule } from "../src/camera-rail-schedule.js";
import { createShot } from "../src/cuts.js";
import { SEQUENCE_MAX_FRAMES, SEQUENCE_REFUSALS, SEQUENCE_SHOT_FRAMES, addSequenceShot, findCinemaPreset, findShot, layCinemaPreset, planSequence } from "../src/shot-sequence.js";

const framing = (z = 5) => ({ pos: { x: 0, y: 1.6, z }, yaw: 0, pitch: 0, fovDeg: 40 });
const shot = (name, start, end, keys = []) => ({ ...createShot(name, start, end, keys), id: `shot-${name.toLowerCase()}` });
const filmback = { sensorId: "fullFrame", aspectRatio: 16 / 9 };
const courier = { id: "courier", x: 0, z: 0, rot: 0, height: 1.75 }, detective = { id: "detective", x: 1.5, z: 0.2, rot: -90, height: 1.75 };

/* presets by id, name or place on the card */
for (const [index, preset] of CINEMA_PRESETS.entries()) {
	for (const ref of [preset.id, preset.name.en, preset.name.ko, preset.name.zh, preset.name.en.toUpperCase(), index + 1, String(index + 1)]) assert.equal(findCinemaPreset(ref), preset, `preset ${JSON.stringify(ref)}`);
}
assert.equal(findCinemaPreset("low-angle").id, "lowAngle");
assert.equal(findCinemaPreset("whip pan").id, "actionPan", "a part of one name finds it");
assert.equal(findCinemaPreset("angle"), null, "a word two presets share names neither");
for (const ref of ["crane", "", 0, 8, "0", null, undefined]) assert.equal(findCinemaPreset(ref), null, `no preset for ${JSON.stringify(ref)}`);
console.log("PASS presets are found by id, by name in en / ko / zh and by 1-based index, never by a guess");

/* shots by id, name or place on the timeline */
const timeline = [shot("Wide", 0, 47), shot("Orbit", 48, 119), shot("2", 130, 140)];
assert.equal(findShot(timeline, "shot-orbit").name, "Orbit");
assert.equal(findShot(timeline, "orbit").name, "Orbit");
assert.equal(findShot(timeline, "1").name, "Wide");
assert.equal(findShot(timeline, "2").name, "2", "a shot's own name wins over a timeline index");
assert.equal(findShot(timeline, "9"), null);
assert.equal(findShot(timeline, undefined, 60).name, "Orbit", "no ref: the shot under the playhead");
assert.equal(findShot(timeline, undefined, 125).name, "2", "no ref in a gap: the last shot");
assert.equal(findShot([], undefined, 0), null);
console.log("PASS shots are found by id, name or 1-based index; with no ref the playhead's, else the last");

/* one shot added */
const first = addSequenceShot([], 360, { framing: framing() });
assert.deepEqual([first.shot.name, first.shot.startFrame, first.shot.endFrame, first.frameCount], ["Shot 1", 0, SEQUENCE_SHOT_FRAMES - 1, 360]);
assert.deepEqual(first.shot.cameraKeys.map((key) => [key.frame, key.framing]), [[0, framing()]], "the new shot is keyed with the framing it was given");
const second = addSequenceShot(first.shots, 48, { name: "  Hero  ", frames: 30 });
assert.deepEqual([second.shot.name, second.shot.startFrame, second.shot.endFrame, second.frameCount, second.shot.cameraKeys.length], ["Hero", 48, 77, 78, 0], "after the last shot; the take grows");
assert.deepEqual(addSequenceShot(second.shots, 78, { frames: 10, startFrame: 100 }).shots.map((entry) => entry.startFrame), [0, 48, 100], "a free start frame is taken as given");
const clash = addSequenceShot(second.shots, 78, { frames: 10, startFrame: 70 });
assert.deepEqual([clash.refusal, clash.shot.name], ["overlap", "Hero"], "an overlap is refused and names the shot in the way");
assert.equal(addSequenceShot([], 24, { frames: 2, startFrame: SEQUENCE_MAX_FRAMES - 1 }).refusal, "too-long");
assert.equal(second.shots.length, 2, "a refused add leaves the list as it was");
console.log("PASS add: after the last shot or at a free start, the take grows, an overlap or an over-long take is refused");

/* a sequence planned */
const orbit = shot("Orbit", 48, 119, [{ frame: 48, framing: framing(5) }, { frame: 56, framing: framing(4) }, { frame: 119, framing: framing(3) }]);
const before = [shot("Wide", 0, 47, [{ frame: 0, framing: framing() }]), orbit, shot("Spare", 120, 130)];
const plan = planSequence(before, [{ name: "orbit", frames: 36 }, { name: "Close", frames: 24 }, { name: "shot-wide", frames: 48 }], { framing: framing(2) });
assert.deepEqual(plan.shots.map((entry) => [entry.name, entry.startFrame, entry.endFrame]), [["Orbit", 0, 35], ["Close", 36, 59], ["Wide", 60, 107]]);
assert.deepEqual([plan.frameCount, plan.kept, plan.created.length, plan.removed.map((entry) => entry.name)], [108, ["shot-orbit", "shot-wide"], 1, ["Spare"]]);
assert.deepEqual(plan.shots[0].cameraKeys.map((key) => key.frame), [0, 4, 35], "a kept shot's keys keep their place in the shot: 8/71 of the way is frame 4 of 35");
assert.deepEqual(plan.shots[0].cameraKeys.map((key) => key.framing.pos.z), [5, 4, 3], "and their framings");
assert.deepEqual(plan.shots[1].cameraKeys.map((key) => [key.frame, key.framing.pos.z]), [[36, 2]], "a new shot is keyed at its first frame");
assert.deepEqual(plan.shots[2].cameraKeys.map((key) => key.frame), [60], "a kept shot moved without a new length keeps its keys' offsets");
assert.equal(planSequence(before, [{ name: "Wide", frames: 48 }]).shots[0], before[0], "a shot already where the plan puts it is the same record");
assert.deepEqual(planSequence(before, [{ name: "Orbit", frames: 2 }]).shots[0].cameraKeys.map((key) => [key.frame, key.framing.pos.z]), [[0, 4], [1, 3]], "keys squeezed onto one frame: the later stands");
assert.deepEqual(planSequence([], [{ frames: 6 }, { frames: 6 }]).shots.map((entry) => entry.name), ["Shot 1", "Shot 2"]);
assert.equal(planSequence([], [{ frames: 6 }]).frameCount, 24, "the timeline is never shorter than shot.setTimeline allows");
assert.deepEqual(planSequence(before, [{ name: "Wide", frames: 10 }, { name: "Wide", frames: 10 }]).created.length, 1, "a name is one shot: the second entry is a new shot");
assert.equal(planSequence([], [{ frames: SEQUENCE_MAX_FRAMES }, { frames: 1 }]).refusal, "too-long");
console.log("PASS plan: back to back from frame 0, named shots kept and retimed with their keys, the rest new, unnamed shots removed");

/* a kept rail shot: its clip (frames from the shot's first) is scaled with the shot */
const railShot = (railFollow) => ({ ...createShot("Dolly", 24, 71, [], { mode: "rail", cameraRail: [{ x: -2, z: 4 }, { x: 2, z: 4 }], railFollow }), id: "shot-dolly" });
const onRail = (entry, local) => activeAt(resolveRailSchedule({ ...entry.camera, frameCount: entry.endFrame - entry.startFrame + 1 }), local);
const whole = railShot({ mode: "range", startFrame: 0, endFrame: 47 });
const longer = planSequence([whole], [{ name: "Dolly", frames: 96 }]).shots[0];
assert.deepEqual(longer.camera.railFollow, { mode: "range", startFrame: 0, endFrame: 95 }, "a rail ridden over the whole shot is ridden over the whole longer shot");
assert.deepEqual([onRail(longer, 48), onRail(longer, 95)], [true, true], "the frames added after the old end are on the rail");
assert.deepEqual([onRail({ ...longer, camera: whole.camera }, 48), onRail({ ...longer, camera: whole.camera }, 95)], [false, false], "left as stored, the clip would end where the old shot ended");
assert.deepEqual(planSequence([whole], [{ name: "Dolly", frames: 24 }]).shots[0].camera.railFollow, { mode: "range", startFrame: 0, endFrame: 23 }, "and over the whole shorter one");
const middle = railShot({ mode: "range", startFrame: 12, endFrame: 35 });
assert.deepEqual(planSequence([middle], [{ name: "Dolly", frames: 96 }]).shots[0].camera.railFollow, { mode: "range", startFrame: 24, endFrame: 71 }, "a clip over part of the shot keeps its place in it");
assert.deepEqual(planSequence([middle], [{ name: "Dolly", frames: 12 }]).shots[0].camera.railFollow, { mode: "range", startFrame: 2, endFrame: 11 }, "a clip squeezed under ten frames is held at the shortest clip, inside the shot");
const moved = planSequence([middle], [{ frames: 10 }, { name: "Dolly", frames: 48 }]).shots[1];
assert.deepEqual([moved.startFrame, moved.camera], [10, middle.camera], "a shot moved at its own length keeps its camera record: the clip is counted from the shot's first frame");
for (const railFollow of [null, { mode: "off" }]) {
	const kept = planSequence([railShot(railFollow)], [{ name: "Dolly", frames: 96 }]).shots[0];
	assert.deepEqual(kept.camera.railFollow, railFollow, "a rail with no authored range (the whole shot, or off) is left as it is");
}
assert.deepEqual(whole.camera.railFollow, { mode: "range", startFrame: 0, endFrame: 47 }, "the shot handed in is not changed");
console.log("PASS plan: a kept rail shot's clip is scaled with the shot, so a longer shot rides its rail to the end");

/* a cinematic preset laid onto a shot: what the Cinematic presets card writes */
const target = shot("Hero", 24, 95, [{ frame: 24, framing: framing() }]), others = [shot("Wide", 0, 23), target];
for (const preset of CINEMA_PRESETS) {
	const subjects = [courier, detective], laid = layCinemaPreset(others, target.id, preset.id, { subjects, filmback, current: framing() });
	const planned = cinemaPresetPlan(preset.id, { shot: target, subjects, filmback, current: null, options: {} });
	assert.equal(laid.refusal, undefined, `${preset.id}: ${laid.refusal}`);
	assert.deepEqual(laid.shot.cameraKeys, planned.keys ?? target.cameraKeys, `${preset.id} lays the plan's keys`);
	assert.equal(laid.shot.camera.mode, "keys");
	assert.deepEqual(laid.shot.camera.handheld ?? null, preset.id === "handheld" ? planned.handheld : null);
	assert.deepEqual(laid.shot.subjectIds, preset.id === "overShoulder" ? ["detective"] : undefined, "an over-the-shoulder shot is of the one it looks at");
	assert.equal(laid.shots[0], others[0], "the other shots are untouched");
	assert.equal(laid.keys, laid.shot.cameraKeys.length);
}
const keyless = [shot("Bare", 0, 47)];
assert.equal(layCinemaPreset(keyless, "shot-bare", "handheld", { subjects: [courier], filmback }).refusal, "no-framing");
const held = layCinemaPreset(keyless, "shot-bare", "handheld", { subjects: [courier], filmback, current: framing(3), options: { level: "strong" } });
assert.deepEqual([held.shot.cameraKeys.map((key) => key.frame), held.shot.camera.handheld.rotDeg], [[0, 47], 0.8], "handheld on a keyless shot holds the framing it has now");
const calm = layCinemaPreset(held.shots, "shot-bare", "handheld", { subjects: [courier], filmback, options: { level: "off" } });
assert.deepEqual([calm.shot.camera.handheld, calm.shot.cameraKeys.length], [null, 2], "level off removes the drift and keeps the keys");
const drifting = layCinemaPreset(held.shots, "shot-bare", "orbit", { subjects: [courier], filmback, options: { sweepDeg: 360 } });
assert.deepEqual([drifting.shot.camera.handheld.rotDeg, drifting.keys], [0.8, 5], "another preset keeps the handheld layer");
assert.deepEqual(layCinemaPreset(others, target.id, "overShoulder", { subjects: [courier], pair: [courier, detective], filmback }).shot.subjectIds, ["detective"], "over the shoulder falls back to the stage's first two");
for (const [refusal, args] of [["needs-two", ["overShoulder", { subjects: [courier] }]], ["too-close", ["overShoulder", { subjects: [courier, { ...courier, id: "twin", x: 0.1 }] }]],
	["no-subject", ["orbit", {}]], ["unknown-preset", ["crane", { subjects: [courier] }]]]) {
	assert.equal(layCinemaPreset(others, target.id, args[0], { filmback, ...args[1] }).refusal, refusal);
	assert.ok(SEQUENCE_REFUSALS[refusal].length > 20, `${refusal} has words`);
}
assert.equal(layCinemaPreset(others, "shot-gone", "orbit", { subjects: [courier] }).refusal, "no-shot");
assert.equal(layCinemaPreset([shot("One", 5, 5)], "shot-one", "orbit", { subjects: [courier] }).refusal, "shot-too-short");
console.log(`PASS preset: all ${CINEMA_PRESETS.length} laid as the card lays them (keys, handheld layer, over-the-shoulder subject), each refusal named`);
