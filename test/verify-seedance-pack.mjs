// Seedance shot pack (src/seedance-pack.js; ROADMAP_FORK.md A4 / #10): one ZIP per shot with the RGB / depth / normal
// clips, first and last frames, the A7 camera prompt, the A8 recipe, camera.json, a manifest and a README. The ZIP is
// read back here byte for byte (STORE entries), so what the user unzips is what was handed in.
import { PACK_FRAME_WARN, SEEDANCE_PACK_SCHEMA, buildSeedancePack, seedancePackName } from "../src/seedance-pack.js";
import { aimAngles } from "../src/camera-follow.js";
import { buildCameraPrompt, cameraPromptRecord } from "../src/camera-prompt.js";
import { shotCameraPromptFacts } from "../src/camera-prompt-shot.js";
import { captureRecipe, parseRecipe } from "../src/shot-recipe.js";

let failed = 0;
const expect = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok || !detail ? "" : ` — ${detail}`}`); if (!ok) failed += 1; };

/** Read a STORE-only ZIP: name -> bytes, in order. */
function unzip(bytes) {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), files = [];
	let offset = 0;
	while (view.getUint32(offset, true) === 0x04034b50) {
		const size = view.getUint32(offset + 18, true), nameLength = view.getUint16(offset + 26, true), extra = view.getUint16(offset + 28, true);
		const name = new TextDecoder().decode(bytes.subarray(offset + 30, offset + 30 + nameLength));
		const start = offset + 30 + nameLength + extra;
		files.push([name, bytes.slice(start, start + size)]);
		offset = start + size;
	}
	return files;
}
const text = (data) => new TextDecoder().decode(data);
const same = (a, b) => a.length === b.length && a.every((value, i) => value === b[i]);

const TARGET = { x: 0, y: 1.3, z: 0 };
const aimed = (z, fovDeg = 40) => ({ pos: { x: 0, y: 1.5, z }, ...aimAngles({ x: 0, y: 1.5, z }, TARGET), fovDeg });
const shot = { id: "shot-3", name: "Low push-in", startFrame: 24, endFrame: 95, camera: { mode: "keys" },
	cameraKeys: [{ frame: 24, framing: aimed(5) }, { frame: 95, framing: aimed(2.5) }] };
const app = { shotFramingAtFrame: () => null, cameraSubjectsAt: () => [], filmback: { sensorId: "fullFrame", aspectRatio: 16 / 9 }, fps: 24, aspect: "16:9" };
const promptRecord = cameraPromptRecord(shotCameraPromptFacts(app, shot));
const recipe = captureRecipe({ shot, stage: { shotAspect: "16:9", sensorId: "fullFrame", keyLight: { x: 1, y: 4, z: 2, intensity: 1 }, lighting: { exposure: 1 } }, guideMode: "thirds" });
const blob = (n, seed) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + seed) % 256);
const input = {
	shot, index: 2, fps: 24, aspect: "16:9", size: { width: 1920, height: 1080 },
	rgb: { first: blob(64, 1), last: blob(64, 2), clip: { data: blob(512, 3), ext: "mp4" } },
	depth: { data: blob(400, 4), ext: "mp4" }, normal: { data: blob(420, 5), ext: "mp4" },
	camera: { keys: shot.cameraKeys }, promptRecord, recipe, stepMode: "2",
};
const pack = buildSeedancePack(input);
const files = unzip(pack.bytes), byName = new Map(files);
const folder = "3-low-push-in";

expect("the ZIP is named after the shot and its place", pack.name === "cozyclay-seedance-3-low-push-in.zip" && seedancePackName({ name: "로우" }, 0) === "cozyclay-seedance-1-shot.zip");
expect("one folder, every file in the documented order", files.map(([name]) => name.replace(`${folder}/`, "")).join() ===
	"rgb/clip.mp4,rgb/first.png,rgb/last.png,depth/depth.mp4,normal/normal.mp4,camera_prompt.txt,camera_prompt.json,shot.recipe.json,camera.json,manifest.json,README.md", files.map(([n]) => n).join());
expect("the clips and frames come back byte for byte", same(byName.get(`${folder}/rgb/clip.mp4`), input.rgb.clip.data) && same(byName.get(`${folder}/depth/depth.mp4`), input.depth.data)
	&& same(byName.get(`${folder}/normal/normal.mp4`), input.normal.data) && same(byName.get(`${folder}/rgb/first.png`), input.rgb.first) && same(byName.get(`${folder}/rgb/last.png`), input.rgb.last));

const manifest = JSON.parse(text(byName.get(`${folder}/manifest.json`)));
expect("manifest: schema, target, shot and frames", manifest.schema === SEEDANCE_PACK_SCHEMA && manifest.target === "seedance-2.5" && manifest.shot.index === 3 && manifest.frames.count === 72 && manifest.frames.start === 24 && manifest.frames.end === 95);
expect("manifest: fps, length, ratio, size, pose rhythm", manifest.fps === 24 && manifest.durationS === 3 && manifest.aspect === "16:9" && manifest.size.width === 1920 && manifest.stepMode === "2" && manifest.handheld === false);
expect("manifest: lists every other file", manifest.files.length === files.length - 1 && manifest.files.every((name) => byName.has(`${folder}/${name}`)));

const promptText = text(byName.get(`${folder}/camera_prompt.txt`));
expect("prompt: both modes, the same words as the A7 card", promptText.includes(buildCameraPrompt(shotCameraPromptFacts(app, shot), "text").text) && promptText.includes(promptRecord.prompts.reference));
expect("prompt: the JSON is the A7 record", JSON.parse(text(byName.get(`${folder}/camera_prompt.json`))).prompts.text === promptRecord.prompts.text);
const recipeBack = parseRecipe(text(byName.get(`${folder}/shot.recipe.json`)));
expect("recipe: loads back as a v1 recipe with the shot's keys", recipeBack.ok && recipeBack.recipe.camera.keys.length === 2 && recipeBack.recipe.camera.guides === "thirds");
const camera = JSON.parse(text(byName.get(`${folder}/camera.json`)));
expect("camera.json carries the keys and the frame range", camera.keys.length === 2 && camera.startFrame === 24 && camera.endFrame === 95 && camera.fps === 24);

const readme = text(byName.get(`${folder}/README.md`));
expect("README: every file explained", ["rgb/clip.mp4", "rgb/first.png", "rgb/last.png", "depth/depth.mp4", "normal/normal.mp4", "camera_prompt.txt", "shot.recipe.json", "camera.json", "manifest.json"].every((name) => readme.includes(`\`${name}`)));
expect("README: how to use it with Seedance, and what is unconfirmed", readme.includes("reference clip") && readme.includes("@vid1") && readme.includes("§6-13") && readme.includes("on 2s"));
expect("README: a 3.0 s shot raises no warning", !readme.includes("## Warnings") && manifest.warnings.length === 0);

// --- a one-frame shot: no last frame; a long shot: warned
const still = buildSeedancePack({ ...input, shot: { ...shot, endFrame: 24 }, rgb: { ...input.rgb, last: null } });
const stillNames = unzip(still.bytes).map(([name]) => name);
expect("a one-frame shot packs no last.png and says why", !stillNames.some((name) => name.endsWith("last.png")) && text(new Map(unzip(still.bytes)).get(`${folder}/README.md`)).includes("not included"));
const long = buildSeedancePack({ ...input, shot: { ...shot, endFrame: 24 + PACK_FRAME_WARN + 10 }, promptRecord: { ...promptRecord, warnings: [{ code: "reference-length", durationS: 10.4, min: 3, max: 5 }] } });
expect("a long shot is warned about size and reference length", long.manifest.warnings.map((w) => w.code).join() === "long-shot,reference-length" && text(new Map(unzip(long.bytes)).get(`${folder}/README.md`)).includes("## Warnings"));
const handheld = buildSeedancePack({ ...input, shot: { ...shot, camera: { mode: "keys", handheld: { seed: 1, rotDeg: 0.5, posM: 0.02 } } } });
expect("a handheld shot says so in the manifest and README", handheld.manifest.handheld && text(new Map(unzip(handheld.bytes)).get(`${folder}/README.md`)).includes("handheld drift"));

if (failed) { console.error(`${failed} failed`); process.exit(1); }
