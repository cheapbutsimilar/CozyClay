// Seedance 2.5 camera prompts (src/camera-prompt.js, src/camera-prompt-shot.js; ROADMAP_FORK.md A7). Eight moves
// built from real geometry and named by classifyMove; a prompt never names a move the camera did not make; the
// reference-clip prompt leaves the camera to the clip (seedance-camera-control/index.html).
import { aimAngles } from "../src/camera-follow.js";
import { CAMERA_PROMPT_SCHEMA, buildCameraPrompt, cameraPromptRecord, cameraPromptsText } from "../src/camera-prompt.js";
import { shotCameraPromptFacts } from "../src/camera-prompt-shot.js";

let failed = 0;
const expect = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok || !detail ? "" : ` — ${detail}`}`); if (!ok) failed += 1; };

const FILMBACK = { sensorId: "fullFrame", aspectRatio: 16 / 9 };
const TARGET = { x: 0, y: 1.3, z: 0 };
const aimed = (x, y, z, fovDeg = 40) => ({ pos: { x, y, z }, ...aimAngles({ x, y, z }, TARGET), fovDeg });
const turned = (framing, dYaw = 0, dPitch = 0) => ({ ...framing, yaw: framing.yaw + dYaw, pitch: framing.pitch + dPitch });
const orbitAt = (deg, r = 4) => aimed(r * Math.sin((deg * Math.PI) / 180), 1.5, r * Math.cos((deg * Math.PI) / 180));
const app = { shotFramingAtFrame: () => null, cameraSubjectsAt: () => [], filmback: FILMBACK, fps: 24, aspect: "16:9" };
const keyedShot = (a, b, frames = 72) => ({ name: "Shot 1", startFrame: 0, endFrame: frames - 1, camera: { mode: "keys" },
	cameraKeys: [{ frame: 0, framing: a }, { frame: frames - 1, framing: b }] });

// Words that name a move, and the moves allowed to say each one.
const WORDS = { "push-in": ["push-in"], "pull-out": ["pull-out"], "dolly": ["push-in", "pull-out", "dolly-zoom"], " pan ": ["pan-left", "pan-right"],
	"tilt": ["tilt-up", "tilt-down"], "orbit": ["orbit"], "zoom": ["zoom-in", "zoom-out", "dolly-zoom"], "crane": ["crane-up", "crane-down"], "tracking": ["tracking"] };
const cases = [
	["static", keyedShot(aimed(0, 1.5, 4), aimed(0, 1.5, 4))],
	["push-in", keyedShot(aimed(0, 1.5, 5), aimed(0, 1.5, 2.5))],
	["pull-out", keyedShot(aimed(0, 1.5, 2.5), aimed(0, 1.5, 5))],
	["pan-left", keyedShot(aimed(0, 1.5, 4), turned(aimed(0, 1.5, 4), 0.5))],
	["tilt-down", keyedShot(aimed(0, 1.5, 4), turned(aimed(0, 1.5, 4), 0, -0.4))],
	["orbit", keyedShot(orbitAt(0), orbitAt(60))],
	["tracking", keyedShot(aimed(0, 1.5, 6), { ...aimed(0, 1.5, 6), pos: { x: 0.5, y: 1.5, z: 6 } })],
	["dolly-zoom", keyedShot(aimed(0, 1.5, 6, 20), aimed(0, 1.5, 3, 2 * Math.atan(Math.tan((10 * Math.PI) / 180) * 2) * 180 / Math.PI))],
];
for (const [id, shot] of cases) {
	const facts = shotCameraPromptFacts(app, shot);
	const { text } = buildCameraPrompt(facts, "text");
	const named = facts.moves.map((move) => move.id);
	expect(`${id}: classified as ${id}`, id === "static" ? named.length === 0 : named.join() === id, named.join());
	if (id !== "static") expect(`${id}: the text carries the proven phrase`, text.includes(facts.moves[0].phrase));
	const lower = ` ${text.toLowerCase()} `;
	const wrong = Object.entries(WORDS).filter(([word, owners]) => lower.includes(word) && !owners.includes(id)).map(([word]) => word.trim());
	expect(`${id}: names no move it did not make`, wrong.length === 0, wrong.join(", "));
}

// --- the format, pinned on two cases
const still = shotCameraPromptFacts(app, cases[0][1]);
expect("static: the full text", buildCameraPrompt(still).text
	=== "16:9 frame, 3.0 s, one continuous take with no cuts. Opens on a medium-wide shot at eye level, seen from the front, the face toward the camera, 28mm wide lens. Camera: static, locked-off shot, no camera movement.",
buildCameraPrompt(still).text);
const push = shotCameraPromptFacts(app, cases[1][1]);
expect("push-in: the full text", buildCameraPrompt(push).text
	=== "16:9 frame, 3.0 s, one continuous take with no cuts. Opens on a wide shot at eye level, seen from the front, the face toward the camera, 28mm wide lens. Camera: one continuous move: a push-in (dolly in) from a wide shot to a medium shot. Ends on a medium shot, 28mm.",
buildCameraPrompt(push).text);
expect("numbers are rounded: whole mm, 0.1 s", push.lens.startMm === 28 && Number.isInteger(push.lens.startMm) && push.durationS === 3);

// --- two keyed segments name their times; a lens change names the end lens
const twoStep = { name: "A", startFrame: 24, endFrame: 95, camera: { mode: "keys" }, cameraKeys: [
	{ frame: 24, framing: aimed(0, 1.5, 5) }, { frame: 60, framing: aimed(0, 1.5, 2.5) }, { frame: 95, framing: orbitAt(70, 2.5) }] };
const twoFacts = shotCameraPromptFacts(app, twoStep);
const twoText = buildCameraPrompt(twoFacts).text;
expect("two segments: timed from the shot start", twoFacts.moves.map((move) => `${move.id}@${move.startS}-${move.endS}`).join() === "push-in@0-1.5,orbit@1.5-3", twoFacts.moves.map((move) => `${move.id}@${move.startS}-${move.endS}`).join());
expect("two segments: chained with \"then\"", twoText.includes("0.0-1.5 s ") && twoText.includes(", then 1.5-3.0 s "));

// --- a rail is sampled and a straight dolly reads as one move
const railFraming = (frame) => aimed(0, 1.5, 5 - (2.5 * frame) / 95);
const rail = shotCameraPromptFacts({ ...app, shotFramingAtFrame: (shot, frame) => railFraming(frame) }, { name: "Rail", startFrame: 0, endFrame: 95, camera: { mode: "rail" }, cameraKeys: [] });
expect("rail: sampled, joined into one push-in over the whole shot", rail.moves.length === 1 && rail.moves[0].id === "push-in" && rail.moves[0].startS === 0 && rail.moves[0].endS === 4, JSON.stringify(rail.moves));
expect("a shot whose camera cannot be read gives no facts", shotCameraPromptFacts(app, { name: "x", startFrame: 0, endFrame: 10, camera: { mode: "rail" }, cameraKeys: [] }) === null);

// --- reference mode: the clip carries the camera
const refShort = buildCameraPrompt(push, "reference");
const lower = refShort.text.toLowerCase();
expect("reference: names @vid1 as the camera reference", refShort.text.startsWith("@vid1 is the camera reference"));
expect("reference: describes no camera move or lens of its own", !["push", "dolly", "orbit", "pan ", "tilt", "zoom", "mm"].some((word) => lower.includes(word)));
expect("reference: a 3.0 s clip is inside 3-5 s", refShort.warnings.length === 0);
const longShot = shotCameraPromptFacts(app, keyedShot(aimed(0, 1.5, 5), aimed(0, 1.5, 2.5), 240));
expect("reference: a 10 s clip is flagged outside 3-5 s", buildCameraPrompt(longShot, "reference").warnings[0]?.code === "reference-length");
expect("reference: the frame and length are still stated", refShort.text.includes("16:9 frame, 3.0 s, one continuous take with no cuts."));

// --- aspect and the export records
const scope = shotCameraPromptFacts({ ...app, aspect: "2.39:1", filmback: { sensorId: "fullFrame", aspectRatio: 2.39 } }, cases[1][1]);
expect("the output ratio is the stage's", buildCameraPrompt(scope).text.startsWith("2.39:1 frame,") && scope.lens.startMm !== push.lens.startMm);
const record = cameraPromptRecord(push);
expect("record: schema, target, both prompts", record.schema === CAMERA_PROMPT_SCHEMA && record.target === "seedance-2.5" && record.prompts.text && record.prompts.reference.startsWith("@vid1"));
const file = cameraPromptsText([record, cameraPromptRecord(still)]);
expect("text file: one block per shot with both prompts", (file.match(/^# \d+\. /gm) ?? []).length === 2 && (file.match(/Text-only prompt/g) ?? []).length === 2 && file.endsWith("\n"));

if (failed) { console.error(`${failed} failed`); process.exit(1); }
