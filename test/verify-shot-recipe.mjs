// Shot recipes (src/shot-recipe.js, src/shot-recipe-apply.js): a shot's camera move, lens, frame and lights saved as one
// file and laid back onto a shot. Round trip, corrupt files, name remapping and the version hook (ROADMAP_FORK.md A8).
import { RECIPE_SCHEMA, captureRecipe, migrateRecipe, parseRecipe, recipeFileName, serializeRecipe } from "../src/shot-recipe.js";
import { planRecipeApply, shotsWithRecipe } from "../src/shot-recipe-apply.js";
import { createShotAuthoringDocument } from "../src/shot-authoring.js";
import { fovToFocalMm, shotAspectRatio } from "../src/shot.js";

let failed = 0;
const expect = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok || !detail ? "" : ` — ${detail}`}`); if (!ok) failed += 1; };
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

const characters = [{ id: "char-a", name: "Mina", model: "x-bot-tpose" }, { id: "char-b", name: "Joon", model: "x-bot-tpose" }];
const objects = [{ id: "obj-car", name: "Car" }];
const framing = (x, fovDeg, extra = {}) => ({ pos: { x, y: 0.7, z: 3 }, yaw: 0.2, pitch: 0.15, fovDeg, ...extra });
const shot = {
	id: "shot-1", name: "Low push-in", startFrame: 48, endFrame: 119,
	cameraKeys: [{ id: "k1", frame: 48, ease: "easeOut", framing: framing(0, 40) }, { id: "k2", frame: 119, framing: framing(0.5, 30, { rollDeg: 4 }) }],
	camera: { mode: "keys" }, optics: { shiftX: 0.1, shiftY: -0.05, focusTargetId: "char-b" }, subjectIds: ["char-a", "obj-car"], targetModel: undefined,
};
const stage = { shotAspect: "2.39:1", sensorId: "super35", cameraPresetId: null,
	keyLight: { x: 2, y: 5, z: 1, intensity: 1.4, warmth: 0.7, color: null },
	lighting: { preset: "golden", sky: "#ffb070", skyTop: null, ambient: 0.8, hemiSky: "#ffffff", hemiGround: "#6e5136", fill: 0.6, fog: 0.1, exposure: 1.1, shadowSoftness: 0.2, envLight: 1, ao: 0.8, hdr: null, hdrRotation: 0, hdrIntensity: 1, hdrBackground: true } };
const motionOf = (entry) => (entry.id === "char-a" ? { frameCount: 144, name: "walk" } : null);

// --- capture -> file -> parse -> apply onto the same shot: the shot comes back as it was
const recipe = captureRecipe({ shot, stage, guideMode: "thirds", characters, objects, motionOf });
expect("captures the v1 schema", recipe.schema === RECIPE_SCHEMA && recipe.name === "Low push-in");
expect("stores key frames relative to the shot start", recipe.camera.keys.map((key) => key.offset).join() === "0,71" && recipe.camera.durationFrames === 72);
const focal = fovToFocalMm((40 * Math.PI) / 180, "super35", shotAspectRatio("2.39:1"));
expect("stores the lens as millimetres on the shot's filmback", near(recipe.camera.keys[0].framing.focalMm, focal) && near(recipe.camera.lens.focalMm, focal));
expect("stores cast references by name", recipe.camera.subjects.map((ref) => `${ref.kind}:${ref.name}`).join() === "character:Mina,object:Car" && recipe.camera.optics.focus.name === "Joon");
expect("records motion as a reference only", recipe.motion.kind === "reference" && recipe.motion.subjects.length === 1 && recipe.motion.subjects[0].frames === 144);
expect("names the file after the recipe", recipeFileName(recipe.name) === "low-push-in.recipe.json" && recipeFileName("로우앵글") === "shot.recipe.json");

const parsed = parseRecipe(serializeRecipe(recipe));
expect("its own file parses", parsed.ok, JSON.stringify(parsed.errors));
const plan = planRecipeApply(parsed.recipe, { shot, stage, characters, objects, motionOf });
expect("same project, same shot: no notes but the motion check", plan.notes.map((note) => note.code).join() === "motion-matches", JSON.stringify(plan.notes));
const keysBack = plan.shot.cameraKeys;
expect("round trip keeps every key frame and ease", keysBack.map((key) => `${key.frame}/${key.ease ?? "-"}`).join() === "48/easeOut,119/-");
expect("round trip keeps the field of view", keysBack.every((key, index) => near(key.framing.fovDeg, shot.cameraKeys[index].framing.fovDeg)));
expect("round trip keeps position, aim and roll", JSON.stringify(keysBack.map((key) => [key.framing.pos, key.framing.yaw, key.framing.pitch, key.framing.rollDeg ?? 0]))
	=== JSON.stringify(shot.cameraKeys.map((key) => [key.framing.pos, key.framing.yaw, key.framing.pitch, key.framing.rollDeg ?? 0])));
expect("round trip keeps optics and subjects", plan.shot.optics.focusTargetId === "char-b" && plan.shot.optics.shiftX === 0.1 && plan.shot.subjectIds.join() === "char-a,obj-car");
expect("an unchanged frame writes no frame fields", plan.stage && !("shotAspect" in plan.stage) && !("sensorId" in plan.stage) && plan.guideMode === "thirds");
expect("lights travel without the read-only preset label", plan.stage.lighting.sky === "#ffb070" && !("preset" in plan.stage.lighting) && plan.stage.keyLight.intensity === 1.4);
const written = createShotAuthoringDocument({ shots: shotsWithRecipe([shot], "shot-1", plan.shot), frameCount: 240 }).shots[0];
expect("the written shot passes the shot document's own repair", written.cameraKeys.length === 2 && written.cameraKeys[0].frame === 48 && written.optics?.focusTargetId === "char-b");

// --- another project: other ids, another filmback, a shorter shot
const elsewhere = [{ id: "c7", name: "Joon" }, { id: "c9", name: "Mina" }];
const target = { id: "s9", startFrame: 0, endFrame: 35 };
const moved = planRecipeApply(parsed.recipe, { shot: target, stage: { shotAspect: "16:9", sensorId: "fullFrame" }, characters: elsewhere, objects: [], motionOf: () => null });
expect("ids are remapped by name", moved.shot.subjectIds.join() === "c9" && moved.shot.optics.focusTargetId === "c7");
expect("a cast member that is not here is named in a note", moved.notes.some((note) => note.code === "cast-missing" && note.name === "Car" && note.role === "subject"));
expect("the recipe's frame comes with it", moved.stage.shotAspect === "2.39:1" && moved.stage.sensorId === "super35");
expect("keys are spread over the shorter shot", moved.shot.cameraKeys.map((key) => key.frame).join() === "0,35" && moved.notes.some((note) => note.code === "retimed" && note.from === 72 && note.to === 36));
expect("a missing take is reported, not installed", moved.notes.some((note) => note.code === "motion-missing" && note.name === "Mina"));
const keepFrame = planRecipeApply(parsed.recipe, { shot: target, stage: { shotAspect: "9:16", sensorId: "fullFrame" }, parts: ["camera"] });
const wantFov = 2 * Math.atan(Math.min(24, 36 / (9 / 16)) / (2 * focal)) * 180 / Math.PI;
expect("camera only: the lens stays millimetres on the filmback that stays", !keepFrame.stage && keepFrame.guideMode === null && near(keepFrame.shot.cameraKeys[0].framing.fovDeg, wantFov, 1e-9));
const tele = { ...parsed.recipe, camera: { ...parsed.recipe.camera, keys: [{ offset: 0, framing: { pos: { x: 0, y: 1, z: 3 }, yaw: 0, pitch: 0, focalMm: 85 } }] } };
const clamped = planRecipeApply(tele, { shot: target, stage: { shotAspect: "16:9", sensorId: "fullFrame" }, parts: ["camera"] });
expect("a lens past the editor range is held at its edge and named", clamped.shot.cameraKeys[0].framing.fovDeg === 14 && clamped.notes.some((note) => note.code === "lens-clamped" && note.focalMm === 85));
const hdr = planRecipeApply({ ...parsed.recipe, lights: { lighting: { hdr: "hdr-0123456789abcdef0123456789abcdef", envLight: 1 } } }, { shot: target, parts: ["lights"] });
expect("a loaded HDR file stays behind; built-ins travel", hdr.stage.lighting.hdr === null && hdr.notes.some((note) => note.code === "hdr-dropped"));
const railRecipe = captureRecipe({ shot: { ...shot, cameraKeys: [], camera: { mode: "rail", cameraRail: [{ x: 0, z: 0 }, { x: 3, z: 0 }], aim: { ids: ["char-a"] }, focalMm: 50 } }, stage, characters, objects });
const railPlan = planRecipeApply(parseRecipe(serializeRecipe(railRecipe)).recipe, { shot: target, stage, characters: elsewhere, parts: ["camera"] });
expect("a rail's aim travels by name", railRecipe.camera.block.aim.refs[0].name === "Mina" && railPlan.shot.camera.aim.ids.join() === "c9" && railPlan.shot.camera.focalMm === 50);

// --- corrupt and foreign files are refused with the field that is wrong
const refused = (input) => parseRecipe(input);
expect("not JSON", refused("{oops").errors[0].code === "json");
expect("not an object", refused("[1,2]").errors[0].path === "$");
expect("another schema", refused({ schema: "cozyclay.take.v3" }).errors[0].path === "schema");
const broken = JSON.parse(serializeRecipe(recipe));
broken.camera.keys[1].offset = 500;
broken.camera.keys[0].framing.focalMm = -3;
broken.camera.aspect = "3:2";
broken.lights.lighting.fog = { nested: true };
const report = refused(broken);
const paths = report.ok ? [] : report.errors.map((error) => error.path);
expect("bad fields are refused with their paths", !report.ok && ["camera.keys[1].offset", "camera.keys[0].framing.focalMm", "camera.aspect", "lights.lighting.fog"].every((path) => paths.includes(path)), paths.join());
expect("a recipe without a camera is refused", refused({ schema: RECIPE_SCHEMA, name: "x" }).errors.some((error) => error.path === "camera"));

// --- versions: unknown fields kept, a newer schema refused, the migration hook passes v1 through
const extended = { ...JSON.parse(serializeRecipe(recipe)), futureField: { keep: 1 }, camera: { ...recipe.camera, lensNotes: "anamorphic" } };
const kept = parseRecipe(extended);
expect("unknown fields survive a load", kept.ok && kept.recipe.futureField.keep === 1 && kept.recipe.camera.lensNotes === "anamorphic");
expect("a newer schema is refused, not guessed at", refused({ ...extended, schema: "cozyclay.recipe.v2" }).errors[0].code === "future");
expect("the migration hook passes v1 through", migrateRecipe(extended).recipe === extended);

if (failed) { console.error(`${failed} failed`); process.exit(1); }
