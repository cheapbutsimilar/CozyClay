// Cut cameras and their persistence (src/blocking/blocking-model.js,
// src/blocking/cut-sequence.js): the cut board's operations, the lens a card
// shows, switching the viewport between cameras, cuts laid into the shot
// sequence, and the saved shape: round trip, repair, and files from before the
// field existed.
import { readFileSync } from "node:fs";
import { BLOCKING_LIMITS, addCutCamera, addNote, createBlocking, cutCameraFraming, cutCameraLens, cutCameraPlacement, duplicateCutCamera, fovDegOfFocal,
	framingOfTransform, nextCameraName, removeCutCamera, removeNote, stageBlocking, updateCutCamera, updateNote } from "../src/blocking/blocking-model.js";
import { CUT_SHOT_FRAMES, layCutShots, shotOfCutCamera } from "../src/blocking/cut-sequence.js";
import { horizontalFov } from "../src/blocking/camera-fov.js";
import { SCENES_VERSION, createScene, createSceneStage, duplicateScene, migrateScenesDocument, readSceneDocument, serializeSceneDocument } from "../src/scenes.js";
import { PROJECT_VERSION, createProjectDocument, readProjectDocument } from "../src/project.js";
import { createShotAuthoringDocument } from "../src/shot-authoring.js";
import { cameraAtFrame, duplicateShot } from "../src/cuts.js";
import { focalMmToFov, fovToFocalMm, shotAspectRatio } from "../src/shot.js";

let failed = 0;
const expect = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok || !detail ? "" : ` — ${detail}`}`); if (!ok) failed += 1; };
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const DEG = Math.PI / 180;
const filmback = { sensorId: "fullFrame", aspectRatio: shotAspectRatio("16:9") };
const framing = (x, extra = {}) => ({ pos: { x, y: 1.6, z: 5 }, yaw: 0.25, pitch: -0.1, fovDeg: 40, ...extra });

// --- the empty document and repair
const empty = createBlocking();
expect("a new scene has no cut cameras and no notes", same(empty, { cameras: [], notes: [] }));
expect("anything that is not a blocking body reads as empty", [null, undefined, 7, "x", [], { cameras: "no", notes: 3 }].every((value) => same(createBlocking(value), empty)));
const repaired = createBlocking({ cameras: [
	{ id: "a", name: "  Wide  ", pos: { x: 9999, y: -4, z: "q" }, yaw: 7, pitch: 9, fovDeg: 200, rollDeg: 400 },
	{ id: "a", pos: { x: 1, y: 1, z: 1 }, yaw: 0, pitch: 0, fovDeg: 2 },
	null, "camera", { name: "", yaw: NaN },
] });
expect("non-objects are dropped and the rest are kept", repaired.cameras.length === 3);
expect("names are trimmed and a missing one is numbered", repaired.cameras[0].name === "Wide" && repaired.cameras[2].name === "Cam 5");
expect("ids are unique", new Set(repaired.cameras.map((camera) => camera.id)).size === 3 && repaired.cameras[0].id === "a");
expect("position, pitch, lens and roll are clamped to the editor's ranges", repaired.cameras[0].pos.x === 240 && repaired.cameras[0].pos.y === BLOCKING_LIMITS.minHeight && repaired.cameras[0].pos.z === 0
	&& near(repaired.cameras[0].pitch, Math.PI / 2, 1e-4) && repaired.cameras[0].fovDeg === 90 && repaired.cameras[1].fovDeg === 14 && repaired.cameras[0].rollDeg === 180);
expect("yaw wraps to one turn", Math.abs(repaired.cameras[0].yaw) <= Math.PI && near(Math.sin(repaired.cameras[0].yaw), Math.sin(7), 1e-4));
expect("missing numbers get the defaults", same(repaired.cameras[2].pos, { x: 0, y: 1.6, z: 0 }) && repaired.cameras[2].yaw === 0 && repaired.cameras[2].fovDeg === 40 && !("rollDeg" in repaired.cameras[2]));
expect("repair is stable (a second pass changes nothing)", same(createBlocking(repaired), repaired));
expect("the board holds at most the camera limit", createBlocking({ cameras: Array.from({ length: 50 }, (_, index) => ({ id: `c${index}` })) }).cameras.length === BLOCKING_LIMITS.cameras);
const notes = createBlocking({ notes: [
	{ id: "n", kind: "note", x: 1, z: 2, text: "  eyeline  ", heightM: 1.5 }, { kind: "note", x: 1, z: 2 }, { kind: "measure", a: { x: 0, z: 0 }, b: { x: 3, z: 4 } }, { kind: "measure", a: { x: 0, z: 0 } }, 4,
] }).notes;
expect("note pins keep words and height; a measure needs both ends", notes.length === 3 && notes[0].text === "eyeline" && notes[0].heightM === 1.5 && notes[1].text === "" && notes[1].heightM === null && notes[2].kind === "measure" && !("distanceM" in notes[2]));

// --- the cut board: add, duplicate, rename, delete
let board = createBlocking();
const first = addCutCamera(board, framing(0));
board = first.blocking;
const second = addCutCamera(board, framing(2), "Close up");
board = second.blocking;
expect("a camera is added with the next free name, or the name given", board.cameras.map((camera) => camera.name).join() === "Cam 1,Close up" && first.id !== second.id);
expect("the added camera stands at the framing it was given", same(cutCameraFraming(board.cameras[0]), framing(0)));
const copy = duplicateCutCamera(board, first.id);
board = copy.blocking;
expect("a duplicate follows its source on the board with a new name and id", board.cameras.map((camera) => camera.name).join() === "Cam 1,Cam 3,Close up" && copy.id !== first.id);
expect("a duplicate keeps the lens and the aim and stands half a metre to the right", board.cameras[1].fovDeg === 40 && board.cameras[1].yaw === 0.25
	&& near(Math.hypot(board.cameras[1].pos.x - board.cameras[0].pos.x, board.cameras[1].pos.z - board.cameras[0].pos.z), 0.5, 1e-3));
expect("the next name skips names in use", nextCameraName([{ name: "Cam 1" }, { name: "cam 2" }, { name: "Hero" }]) === "Cam 4" && nextCameraName([]) === "Cam 1");
board = updateCutCamera(board, second.id, { name: "  Insert  " });
expect("rename trims", board.cameras[2].name === "Insert");
expect("an empty rename keeps the old name", updateCutCamera(board, second.id, { name: "   " }).cameras[2].name === "Insert");
board = updateCutCamera(board, second.id, { pos: { x: -3 }, yaw: 1, fovDeg: 28 });
expect("a patch moves, turns and re-lenses one camera and leaves the rest", same(board.cameras[2].pos, { x: -3, y: 1.6, z: 5 }) && board.cameras[2].yaw === 1 && board.cameras[2].fovDeg === 28 && board.cameras[2].name === "Insert" && board.cameras[0].pos.x === 0);
expect("an unknown id changes nothing", same(updateCutCamera(board, "nope", { yaw: 2 }), board) && same(removeCutCamera(board, "nope"), board) && duplicateCutCamera(board, "nope").id === null);
board = removeCutCamera(board, copy.id);
expect("delete removes exactly that camera", board.cameras.map((camera) => camera.id).join() === [first.id, second.id].join());
let full = createBlocking();
for (let index = 0; index < BLOCKING_LIMITS.cameras; index += 1) full = addCutCamera(full, framing(index)).blocking;
expect("a full board refuses another camera", addCutCamera(full, framing(0)).id === null && duplicateCutCamera(full, full.cameras[0].id).id === null);
const pinned = addNote(board, { kind: "note", x: 1, z: 1, text: "mark", heightM: null });
expect("notes are added, edited and removed", pinned.blocking.notes.length === 1 && updateNote(pinned.blocking, pinned.id, { text: "new mark", heightM: 0.9 }).notes[0].heightM === 0.9
	&& removeNote(pinned.blocking, pinned.id).notes.length === 0 && same(pinned.blocking.cameras, board.cameras));

// --- the lens a card shows
const lens = cutCameraLens({ fovDeg: 40 }, filmback);
expect("the card's focal length is the lens of that vertical FOV on the filmback", near(lens.focalMm, fovToFocalMm(40 * DEG, "fullFrame", 16 / 9), 0.05) && lens.verticalFovDeg === 40);
expect("the card's horizontal FOV follows the aspect", near(lens.horizontalFovDeg, horizontalFov(40 * DEG, 16 / 9) / DEG, 0.05)
	&& near(cutCameraLens({ fovDeg: 40 }, { sensorId: "fullFrame", aspectRatio: shotAspectRatio("9:16") }).horizontalFovDeg, horizontalFov(40 * DEG, 9 / 16) / DEG, 0.05));
expect("a focal length typed on the card becomes that lens's FOV", near(fovDegOfFocal(35, filmback), focalMmToFov(35, "fullFrame", 16 / 9) / DEG, 1e-3));
expect("a lens outside the editor's range is clamped to it", fovDegOfFocal(400, filmback) === BLOCKING_LIMITS.fovMin && fovDegOfFocal(4, filmback) === BLOCKING_LIMITS.fovMax);

// --- switching the viewport between cameras: each placement is that camera's own angle and lens
const cams = createBlocking({ cameras: [
	{ id: "front", name: "Front", pos: { x: 0, y: 1.6, z: 6 }, yaw: 0, pitch: 0, fovDeg: 40 },
	{ id: "side", name: "Side", pos: { x: 5, y: 1.2, z: 0 }, yaw: Math.PI / 2, pitch: -0.2, fovDeg: 24 },
	{ id: "high", name: "High", pos: { x: -2, y: 4, z: -3 }, yaw: -2.4, pitch: -0.9, fovDeg: 60 },
] }).cameras;
for (const camera of cams) {
	const placed = cutCameraPlacement(camera, filmback);
	const aim = { x: placed.lookAtX - placed.x, y: placed.lookAtY - placed.y, z: placed.lookAtZ - placed.z };
	// the editor's own read of a placed camera (controls.jsx aimAt): yaw and pitch from position -> lookAt
	const yaw = Math.atan2(-aim.x, -aim.z), pitch = Math.atan2(aim.y, Math.hypot(aim.x, aim.z));
	expect(`switching to ${camera.name} puts the viewport at its position`, placed.x === camera.pos.x && placed.y === camera.pos.y && placed.z === camera.pos.z);
	expect(`switching to ${camera.name} aims the viewport along its yaw and pitch`, near(Math.hypot(aim.x, aim.y, aim.z), 1, 1e-5) && near(Math.sin(yaw), Math.sin(camera.yaw), 1e-4) && near(Math.cos(yaw), Math.cos(camera.yaw), 1e-4) && near(pitch, camera.pitch, 1e-4));
	expect(`switching to ${camera.name} gives the viewport its lens`, near(focalMmToFov(placed.focalMm, filmback.sensorId, filmback.aspectRatio) / DEG, camera.fovDeg, 1e-6));
}
expect("three cameras give three different viewports", new Set(cams.map((camera) => JSON.stringify(cutCameraPlacement(camera, filmback)))).size === 3);
const captured = framingOfTransform({ x: 1, y: 2, z: 3, yaw: 90, pitch: -30, roll: 0 }, 33);
expect("a camera captured from the viewport holds the viewport's pose", same(captured.pos, { x: 1, y: 2, z: 3 }) && near(captured.yaw, Math.PI / 2) && near(captured.pitch, -Math.PI / 6) && captured.fovDeg === 33);
const back = cutCameraPlacement(addCutCamera(createBlocking(), captured).blocking.cameras[0], filmback);
expect("capture -> switch returns the viewport to where it was", back.x === 1 && back.y === 2 && back.z === 3 && near(back.lookAtX - back.x, -Math.cos(Math.PI / 6), 1e-4) && near(back.lookAtY - back.y, -0.5, 1e-4));

// --- cut cameras into the shot sequence
const cuts = cams.map((camera) => ({ cutCameraId: camera.id, name: camera.name, framing: cutCameraFraming(camera) }));
const laid = layCutShots([], 144, cuts);
expect("every cut camera becomes a shot, in board order, end to end", laid.added.length === 3 && laid.shots.map((shot) => `${shot.name}:${shot.startFrame}-${shot.endFrame}`).join() === `Front:0-39,Side:40-79,High:80-119`);
expect("a cut shot is CUT_SHOT_FRAMES long and holds its camera on one key", laid.shots.every((shot) => shot.endFrame - shot.startFrame + 1 === CUT_SHOT_FRAMES && shot.cameraKeys.length === 1 && shot.cameraKeys[0].frame === shot.startFrame));
expect("the take is not grown while the shots fit", laid.frameCount === 144);
expect("each shot links back to its camera", cams.every((camera) => shotOfCutCamera(laid.shots, camera.id)?.name === camera.name) && shotOfCutCamera(laid.shots, "nope") === null);
const document = createShotAuthoringDocument({ shots: laid.shots, frameCount: laid.frameCount });
expect("the shot document keeps the link and the framing through its repair", document.shots.map((shot) => shot.cutCameraId).join() === "front,side,high" && same(document.shots[1].cameraKeys[0].framing, cutCameraFraming(cams[1])));
expect("a shot without a link gains no field", !("cutCameraId" in createShotAuthoringDocument({ shots: [{ id: "s", name: "Plain", startFrame: 0, endFrame: 23, cameraKeys: [] }], frameCount: 48 }).shots[0]));
const played = cameraAtFrame(document.shots, { x: 0, y: 1.3, z: 0 }, 60, filmback);
expect("playback at a cut shot's frame is its camera", played && near(played.pos.x, 5) && near(played.fovDeg, 24));
const again = layCutShots(document.shots, document.frameCount, cuts);
expect("laying the same cameras again adds nothing and changes nothing", again.added.length === 0 && again.updated.length === 0 && same(again.shots, document.shots));
const moved = cuts.map((cut) => (cut.cutCameraId === "side" ? { ...cut, name: "Side B", framing: { ...cut.framing, fovDeg: 30 } } : cut));
const refreshed = layCutShots(document.shots, document.frameCount, moved);
expect("a camera edited since brings its held shot up to date", refreshed.updated.join() === document.shots[1].id && refreshed.shots[1].name === "Side B" && refreshed.shots[1].cameraKeys[0].framing.fovDeg === 30 && refreshed.shots[1].cameraKeys[0].id === document.shots[1].cameraKeys[0].id);
const keyed = document.shots.map((shot) => (shot.cutCameraId === "side" ? { ...shot, cameraKeys: [...shot.cameraKeys, { id: "k2", frame: shot.endFrame, framing: cutCameraFraming(cams[2]) }] } : shot));
const kept = layCutShots(keyed, document.frameCount, moved);
expect("a shot the author keyed a move onto is left alone", kept.skipped.join() === keyed[1].id && same(kept.shots[1], keyed[1]));
const grown = layCutShots(document.shots, document.frameCount, [{ cutCameraId: "extra", name: "Extra", framing: cutCameraFraming(cams[0]) }]);
expect("a shot past the take's end grows the take to hold it", grown.frameCount === 160 && grown.shots.at(-1).startFrame === 120 && grown.shots.at(-1).endFrame === 159);
expect("nothing is added past the longest take", layCutShots(document.shots, document.frameCount, [{ cutCameraId: "extra", name: "Extra", framing: cutCameraFraming(cams[0]) }], 150).skipped.join() === "extra");
expect("existing shots are never moved", same(grown.shots.slice(0, 3), document.shots));
expect("a duplicated shot is a shot of its own, not a second link", !("cutCameraId" in duplicateShot(grown.shots, grown.shots[0].id, 400).find((shot) => shot.name === "Front copy")));

// --- persistence: the stage envelope, the scene document, the project file
const authored = createBlocking({ cameras: cams, notes: [{ id: "n1", kind: "note", x: 1, z: -1, text: "door", heightM: 2.1 }, { id: "n2", kind: "measure", a: { x: 0, z: 0 }, b: { x: 3, z: 4 } }] });
const stage = createSceneStage({ blocking: authored, shotAspect: "2.39:1" });
expect("the stage carries the blocking document", same(stage.blocking, authored) && stage.shotAspect === "2.39:1");
expect("a stage is repaired on the way in", createSceneStage({ blocking: { cameras: [{ fovDeg: 999 }] } }).blocking.cameras[0].fovDeg === 90);
const scene = { ...createScene("SCENE 01"), stage, shotDocument: document };
const serialized = serializeSceneDocument({ version: SCENES_VERSION, activeSceneId: scene.id, scenes: [scene] });
const reread = readSceneDocument(serialized);
expect("scene document: write -> read returns the blocking unchanged", reread.status === "valid" && same(reread.document.scenes[0].stage.blocking, authored));
expect("scene document: a second round trip is byte-identical", serializeSceneDocument(reread.document) === serializeSceneDocument(readSceneDocument(serializeSceneDocument(reread.document)).document));
expect("the shot link survives the scene document", createShotAuthoringDocument(reread.document.scenes[0].shotDocument).shots.map((shot) => shot.cutCameraId).join() === "front,side,high");
const twin = duplicateScene(reread.document.scenes, 0)[1];
expect("a duplicated scene owns a copy of its cut cameras", same(twin.stage.blocking, authored) && twin.stage.blocking !== reread.document.scenes[0].stage.blocking);
const project = createProjectDocument({ scenesDocument: reread.document, name: "Blocking", workspaceLayout: null });
const opened = readProjectDocument(JSON.stringify(project));
expect("project file: save -> open returns the blocking unchanged", opened.ok && project.version === PROJECT_VERSION && same(readSceneDocument(JSON.stringify(opened.project.scenesDocument)).document.scenes[0].stage.blocking, authored));

// --- backward compatibility: bodies and files written before the field existed
const { blocking: _dropped, ...oldStage } = stage;
const oldBody = JSON.stringify({ version: SCENES_VERSION, activeSceneId: scene.id, scenes: [{ ...scene, stage: oldStage }] });
const oldRead = readSceneDocument(oldBody);
expect("a v5 scene saved without the field opens without one", oldRead.status === "valid" && !("blocking" in oldRead.document.scenes[0].stage));
expect("and is written back byte for byte", serializeSceneDocument(oldRead.document) === serializeSceneDocument(readSceneDocument(oldBody).document) && !serializeSceneDocument(oldRead.document).includes("blocking"));
expect("and nothing else in its stage changes", same({ ...oldRead.document.scenes[0].stage, blocking: undefined }, { ...readSceneDocument(serialized).document.scenes[0].stage, blocking: undefined }));
expect("the scene version did not move", SCENES_VERSION === 5 && PROJECT_VERSION === 5);
for (const file of ["previs-v5.cclayproject", "cast-pair-v2.cclayproject"]) {
	const raw = readFileSync(new URL(`./fixtures/${file}`, import.meta.url), "utf8"), read = readProjectDocument(raw);
	const migrated = read.ok ? readSceneDocument(JSON.stringify(migrateScenesDocument(read.project.scenesDocument))) : null;
	expect(`${file} opens as before`, read.ok && ["valid", "migrated"].includes(migrated.status) && migrated.document.scenes.length === read.project.scenesDocument.scenes.length, migrated?.status);
	expect(`${file} gains no blocking field in any scene`, migrated?.document.scenes.every((entry) => !("blocking" in entry.stage)));
	expect(`${file} keeps its cast and objects`, migrated?.document.scenes.every((entry, index) => entry.objects.length === read.project.scenesDocument.scenes[index].objects.length && entry.stage.characters.length > 0));
	const resaved = readSceneDocument(serializeSceneDocument(migrated.document));
	expect(`${file} saved by this build opens again unchanged`, same(resaved.document, migrated.document));
}
const legacy = readSceneDocument(JSON.stringify({ version: 2, activeSceneId: "s1", scenes: [{ id: "s1", name: "Old", objects: [] }], stage: { charA: { x: 1, z: 2 }, showB: false } }));
expect("a v2 body with the fixed cast migrates and gains no blocking field", !("blocking" in legacy.document.scenes[0].stage) && legacy.document.scenes[0].stage.characters.length === 1);
expect("an emptied board is stored as no field", !("blocking" in createSceneStage({ blocking: { cameras: [], notes: [] } })) && same(stageBlocking(null), {}) && same(stageBlocking(authored), { blocking: authored }));
expect("a body from a newer build is left for that build", readSceneDocument(JSON.stringify({ version: SCENES_VERSION + 1, scenes: [] })).status === "future");

if (failed) { console.error(`${failed} failed`); process.exit(1); }
console.log("verify-blocking-cuts: all passed");
