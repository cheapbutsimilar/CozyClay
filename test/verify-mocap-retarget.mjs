// Mocap retarget (src/mocap/bone-map.js, src/mocap/retarget-mocap.js; ROADMAP_FORK.md A1 / #12): a BVH clip onto the
// X Bot / Y Bot rigs as the raw take motion.v4.install takes. Every mapped bone points where its source bone points,
// the pelvis follows the source path within 2 cm, and names, facing and units from other tools land the same.
import { readFileSync } from "node:fs";
import { bvhWorld, parseBvh } from "../src/mocap/bvh.js";
import { CORE_JOINTS, guessPreset, mapBones, normalizeBoneName, sideOf } from "../src/mocap/bone-map.js";
import { TAKE_FPS, retargetBvh } from "../src/mocap/retarget-mocap.js";
import { takeWorldPositions } from "../src/mocap/ground-snap.js";
import { decodeRawTrack, encodeRawTrack } from "../src/motion-v4/track/codec.js";
import { skeletonFor } from "../src/motion3/rigs/index.js";
import { qAxisAngle, qRotate } from "../src/lowvis/rig17.js";
import { makeWalkBvh } from "../tools/mocap/make-walk-bvh.mjs";

let failed = 0;
const expect = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok || !detail ? "" : ` — ${detail}`}`); if (!ok) failed += 1; };
const rig = (model) => JSON.parse(readFileSync(new URL(`../src/motion3/rigs/${model}.json`, import.meta.url), "utf8"));
const xBot = rig("x-bot-tpose"), yBot = rig("y-bot-tpose");
const bvh = parseBvh(readFileSync(new URL("./fixtures/mocap/walk.bvh", import.meta.url), "utf8"));

// --- bone names
expect("names: rig prefixes and separators come off", normalizeBoneName("mixamorig:LeftForeArm") === "leftforearm" && normalizeBoneName("Bip01 Pelvis") === "pelvis");
expect("sides: Left/Right words, L_/_R/.L markers, but not the l of leg", sideOf("l_upperarm").side === "Left" && sideOf("upperarm_r").side === "Right" && sideOf("hand.L").side === "Left" && sideOf("LHipJoint").side === "Left" && sideOf("Leg").side === null);
expect("the fixture maps every core joint and its toes (mixamo)", mapBones(bvh.joints, { preset: "mixamo" }).missing.length === 0 && guessPreset(bvh.joints) === "mixamo");
const cmu = parseBvh(makeWalkBvh({ names: "cmu" }));
const cmuMap = mapBones(cmu.joints);
expect("CMU names map through the heuristic, spine spread over three", cmuMap.missing.length === 0 && guessPreset(cmu.joints) === "heuristic" && cmuMap.map.Spine === 1 && cmuMap.map.Spine2 === 3);
const rokoko = [["Root", -1], ["Pelvis", 0], ["L_Thigh", 1], ["L_Calf", 2], ["L_Foot", 3], ["R_Thigh", 1], ["R_Calf", 5], ["R_Foot", 6], ["Spine", 1], ["Chest", 8], ["Neck", 9], ["Head", 10],
	["L_Clavicle", 9], ["L_UpperArm", 12], ["L_Forearm", 13], ["L_Hand", 14], ["R_Clavicle", 9], ["R_UpperArm", 16], ["R_Forearm", 17], ["R_Hand", 18]].map(([name, parent]) => ({ name, parent }));
const rokokoMap = mapBones(rokoko);
expect("Rokoko-style names: Pelvis wins over Root, thigh/calf/clavicle read", rokokoMap.missing.length === 0 && rokokoMap.map.Hips === 1 && rokokoMap.map.LeftUpLeg === 2 && rokokoMap.map.LeftShoulder === 12);
let refused = null;
try { retargetBvh({ ...bvh, joints: bvh.joints.map((joint) => (joint.name === "LeftHand" ? { ...joint, name: "Gizmo" } : joint)) }, xBot); } catch (error) { refused = error; }
expect("a file without a core joint is refused, naming it", refused?.code === "UNMAPPED" && refused.missing.join() === "LeftHand");

// --- the take
const { take, report } = retargetBvh(bvh, xBot);
expect("24 fps: 100 frames at 30 fps (3.3 s) become 80", TAKE_FPS === 24 && take.frameCount === 80 && report.frames === 80 && report.sourceFps === 30);
expect("every rig bone, unit quaternions", take.bones.length === 65 && take.rot.length === 80 * 65 * 4 && [...Array(80 * 65).keys()].every((k) => Math.abs(Math.hypot(...take.rot.slice(k * 4, k * 4 + 4)) - 1) < 1e-5));
expect("units: a 95 cm hip lands on the rig's 1.04 m hip", Math.abs(report.scale - 1.0427 / 95) / report.scale < 0.01 && Math.abs(take.hips[1] - 1.0427) < 0.01);

// bone directions: on frames shared by both clocks (every 4th take frame is a source frame), every mapped limb points
// where its source bone points (the source has the rig's facing and up already)
const byName = Object.fromEntries(xBot.bones.map((bone, i) => [bone.name, i]));
const src = (world, name) => world.positions[report.map[name]];
const dir = (a, b) => { const v = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], n = Math.hypot(...v); return v.map((x) => x / n); };
const LIMBS = [["LeftArm", "LeftForeArm"], ["LeftForeArm", "LeftHand"], ["RightArm", "RightForeArm"], ["LeftUpLeg", "LeftLeg"], ["LeftLeg", "LeftFoot"], ["RightUpLeg", "RightLeg"], ["RightLeg", "RightFoot"], ["LeftFoot", "LeftToeBase"], ["Neck", "Head"]];
let worst = 0, pelvis = 0;
for (let f = 0; f < 80; f += 4) {
	const world = bvhWorld(bvh, f * 1.25), positions = takeWorldPositions(take, xBot, f);
	for (const [a, b] of LIMBS) {
		const d1 = dir(positions[byName[a]], positions[byName[b]]), d2 = dir(src(world, a), src(world, b));
		worst = Math.max(worst, Math.acos(Math.min(1, d1[0] * d2[0] + d1[1] * d2[1] + d1[2] * d2[2])) * 180 / Math.PI);
	}
	const hips = src(world, "Hips"), origin = bvhWorld(bvh, 0).positions[report.map.Hips];
	const want = [(hips[0] - origin[0]) * report.scale, hips[1] * report.scale, (hips[2] - origin[2]) * report.scale];
	pelvis = Math.max(pelvis, Math.hypot(...positions[0].map((v, i) => v - want[i])));
}
expect(`every mapped limb points where the source's does (worst ${worst.toFixed(3)} deg < 1)`, worst < 1);
expect(`pelvis path within 2 cm of the source's, scaled (worst ${(pelvis * 100).toFixed(3)} cm)`, pelvis < 0.02);
const restPose = takeWorldPositions(take, xBot, 0);
const forearm = dir(restPose[byName.LeftArm], restPose[byName.LeftForeArm]);
expect("rest alignment: the A-pose file hangs the T-pose rig's arm 45 degrees down", Math.abs(forearm[1] + Math.SQRT1_2) < 0.01 && Math.abs(forearm[0] - Math.SQRT1_2) < 0.01, forearm.map((v) => v.toFixed(3)).join());
const unmapped = xBot.bones.findIndex((bone) => bone.name === "LeftHandIndex2");
expect("an unmapped bone keeps the rig's rest turn", [0, 1, 2, 3].every((k) => Math.abs(take.rot[(10 * 65 + unmapped) * 4 + k] - xBot.bones[unmapped].localQuat[k]) < 1e-6));

// --- the same motion from another tool lands the same
const same = (a, b) => a.rot.every((v, i) => Math.abs(v - b.rot[i]) < 1e-4) && a.hips.every((v, i) => Math.abs(v - b.hips[i]) < 1e-4);
expect("CMU names give the same take", same(retargetBvh(cmu, xBot).take, take));
expect("a file facing -Z gives the same take (turned to the rig's facing)", same(retargetBvh(parseBvh(makeWalkBvh({ facing: -1 })), xBot).take, take));
// a quarter turn tells the two signs of the facing correction apart: -Z alone is 180 degrees, where both agree
expect("a quarter-turn source (90 degrees about Y) gives the same take", same(retargetBvh(parseBvh(makeWalkBvh({ turn: 90 })), xBot).take, take));
expect("a source turned 270 degrees gives the same take", same(retargetBvh(parseBvh(makeWalkBvh({ turn: 270 })), xBot).take, take));
const metres = parseBvh(makeWalkBvh().replace(/OFFSET ([-\d. ]+)/g, (all, v) => `OFFSET ${v.trim().split(" ").map((x) => +(x / 100).toFixed(6)).join(" ")}`).replace(/\nMOTION[\s\S]*$/, (motion) => motion.replace(/^(-?[\d.]+) (-?[\d.]+) (-?[\d.]+) /gm, (all, x, y, z) => `${x / 100} ${y / 100} ${z / 100} `)));
expect("a file in metres gives the same take", same(retargetBvh(metres, xBot).take, take));
expect("the jump moves the rig forward along its own facing (+Z)", take.hips[79 * 3 + 2] > 0.4 && Math.abs(take.hips[79 * 3]) < 1e-6);

// --- trim, Y Bot, and the install format
const cut = retargetBvh(bvh, xBot, { trim: [60, 89] });
expect("trim: frames 60-89 (29 frames at 30 fps) become 24 take frames, starting at their own origin", cut.take.frameCount === 24 && Math.abs(cut.take.hips[2]) < 1e-9 && cut.report.sourceFrames === 30);
const yTake = retargetBvh(bvh, yBot).take;
expect("Y Bot: its own rig and bones", yTake.rig === "y-bot-tpose" && yTake.bones.join() === yBot.bones.map((bone) => bone.name).join());
const decoded = decodeRawTrack(encodeRawTrack({ ...take, scale: 1 }), skeletonFor("x-bot-tpose"));
expect("the take passes motion.v4.install's decoder for the X Bot", decoded.frameCount === 80 && decoded.rot.length === take.rot.length);
expect("rig17 helpers agree (sanity)", Math.abs(qRotate(qAxisAngle([0, 1, 0], Math.PI / 2), [0, 0, 1])[0] - 1) < 1e-9);
expect("core joints listed once", new Set(CORE_JOINTS).size === 20);

if (failed) { console.error(`${failed} failed`); process.exit(1); }
