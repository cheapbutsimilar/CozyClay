// Ground snap and foot slide (src/mocap/ground-snap.js; ROADMAP_FORK.md A1 / #12): the retargeted fixture's lowest foot
// lands on the floor once for the whole clip (a jump stays a jump), and a planted foot slides at most 0.05 m a frame.
import { readFileSync } from "node:fs";
import { parseBvh } from "../src/mocap/bvh.js";
import { retargetBvh } from "../src/mocap/retarget-mocap.js";
import { CONTACT_M, footSlide, footTracks, groundSnap, takeWorldPositions } from "../src/mocap/ground-snap.js";
import { mocapTake } from "../src/mocap/import-take.js";
import { decodeRawTrack, encodeRawTrack } from "../src/motion-v4/track/codec.js";
import { skeletonFor } from "../src/motion3/rigs/index.js";

let failed = 0;
const expect = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok || !detail ? "" : ` — ${detail}`}`); if (!ok) failed += 1; };
const xBot = JSON.parse(readFileSync(new URL("../src/motion3/rigs/x-bot-tpose.json", import.meta.url), "utf8"));
const bvh = parseBvh(readFileSync(new URL("./fixtures/mocap/walk.bvh", import.meta.url), "utf8"));
const { take } = retargetBvh(bvh, xBot);

// FK sanity: the rig's rest pose stands on y = 0 with its feet where the rig file puts them
const rest = { frameCount: 1, rot: Float32Array.from(xBot.bones.flatMap((bone) => bone.localQuat)), hips: Float32Array.from(xBot.bones[0].worldPos.map((v) => v / 100)) };
const restPositions = takeWorldPositions(rest, xBot, 0);
expect("FK of the rest pose gives the rig file's world positions", xBot.bones.every((bone, k) => bone.worldPos.every((v, axis) => Math.abs(v / 100 - restPositions[k][axis]) < 1e-4)));
const restTracks = footTracks(rest, xBot);
expect("at rest both feet are on the floor (clearance 0)", Math.abs(restTracks.left[0].clearance) < 1e-6 && Math.abs(restTracks.right[0].clearance) < 1e-6);

// --- snap: once, for the whole clip
const snap = groundSnap(take, xBot);
const tracks = footTracks(snap.take, xBot);
const lowest = Math.min(...[...tracks.left, ...tracks.right].map((entry) => entry.clearance));
expect(`the lowest foot of the clip lands on the floor (lowest ${(lowest * 100).toFixed(3)} cm, moved ${(snap.offset * 100).toFixed(2)} cm)`, Math.abs(lowest) < 1e-4);
expect("the whole take moved by one offset (only the Hips' height changed)", snap.take.hips.every((v, i) => (i % 3 === 1 ? Math.abs(v - take.hips[i] - snap.offset) < 1e-6 : v === take.hips[i])) && snap.take.rot === take.rot);
const air = Math.min(tracks.left[60].clearance, tracks.right[60].clearance);
expect(`a jump stays a jump: mid-air both feet are ${(air * 100).toFixed(1)} cm up`, air > 0.25, String(air));
const standing = [73, 76, 79].every((f) => Math.min(tracks.left[f].clearance, tracks.right[f].clearance) < CONTACT_M);
expect("after the landing (source frame 90 = take frame 72) the feet are back on the floor", standing);
const march = tracks.left.slice(0, 48).filter((entry) => entry.clearance > 0.1).length;
expect("while marching each foot leaves the floor in turn", march > 5 && tracks.right.slice(0, 48).filter((entry) => entry.clearance > 0.1).length > 5);

// --- slide while planted
const slide = snap.slide;
expect(`left foot slide ${slide.left.max.toFixed(4)} m/frame <= 0.05 over ${slide.left.planted} planted steps`, slide.left.max <= 0.05 && slide.left.planted > 20);
expect(`right foot slide ${slide.right.max.toFixed(4)} m/frame <= 0.05 over ${slide.right.planted} planted steps`, slide.right.max <= 0.05 && slide.right.planted > 20);
expect("the snap's slide report is the one footSlide measures", JSON.stringify(footSlide(snap.take, xBot)) === JSON.stringify(slide));

// a clip that slides: the same motion with the hips dragged 3 cm a frame while standing is caught
const dragged = { ...snap.take, hips: Float32Array.from(snap.take.hips, (v, i) => (i % 3 === 0 && Math.floor(i / 3) >= 64 ? v + (Math.floor(i / 3) - 64) * 0.06 : v)) };
expect("a dragged foot is reported over 0.05 m/frame", footSlide(dragged, xBot).left.max > 0.05);
const sunk = groundSnap({ ...take, hips: Float32Array.from(take.hips, (v, i) => (i % 3 === 1 ? v - 0.2 : v)) }, xBot);
expect("a clip 20 cm under the floor comes up 20 cm", Math.abs(sunk.offset - snap.offset - 0.2) < 1e-6);

// --- the panel's pipeline (src/mocap/import-take.js): guess the preset, retarget, snap
const text = readFileSync(new URL("./fixtures/mocap/walk.bvh", import.meta.url), "utf8");
const imported = mocapTake(text, "x-bot-tpose");
expect("import: snapped take of the X Bot, the whole file reported", imported.take.schema === "cozyclay.take.v3" && imported.take.fps === 24 && imported.report.totalFrames === 100 && imported.report.preset === "mixamo" && Math.abs(imported.report.offset - snap.offset) < 1e-9 && imported.take.hips.every((v, i) => v === snap.take.hips[i]));
expect("import: snap off leaves the take where retarget put it", mocapTake(text, "x-bot-tpose", { snap: false }).take.hips.every((v, i) => v === take.hips[i]));
expect("import: a trim is passed through", mocapTake(text, "x-bot-tpose", { trim: [60, 89] }).report.frames === 24);
let noRig = null;
try { mocapTake(text, "cube-bot"); } catch (error) { noRig = error; }
expect("import: a body with no rig is refused", noRig?.code === "NO_RIG");
const scaled = decodeRawTrack(encodeRawTrack({ ...imported.take, scale: 0.943 }), skeletonFor("x-bot-tpose"));
expect("import: the take installs at a look's body scale (motion.v4.install's decoder)", scaled.frameCount === 80 && scaled.scale === 0.943);
expect("import: the Y Bot gets its own take", mocapTake(text, "y-bot-tpose").take.rig === "y-bot-tpose");

if (failed) { console.error(`${failed} failed`); process.exit(1); }
