// BVH parsing (src/mocap/bvh.js; ROADMAP_FORK.md A1 / #12): hierarchy, channels, motion, rest and per-frame world FK,
// and errors that name the line. The fixture is test/fixtures/mocap/walk.bvh, written by tools/mocap/make-walk-bvh.mjs.
import { readFileSync } from "node:fs";
import { bvhBoneEnd, bvhWorld, parseBvh } from "../src/mocap/bvh.js";
import { makeWalkBvh } from "../tools/mocap/make-walk-bvh.mjs";
import { parseBvh as toolParseBvh } from "../tools/motionbricks/bvh.mjs";

let failed = 0;
const expect = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok || !detail ? "" : ` — ${detail}`}`); if (!ok) failed += 1; };
const near = (a, b, eps = 1e-6) => a.every((v, i) => Math.abs(v - b[i]) <= eps);

const text = readFileSync(new URL("./fixtures/mocap/walk.bvh", import.meta.url), "utf8");
expect("the committed fixture is what its generator writes", text === makeWalkBvh());
const bvh = parseBvh(text);
expect("22 joints, root first, parents before children", bvh.joints.length === 22 && bvh.joints[0].parent === -1 && bvh.joints.every((joint, i) => joint.parent < i));
expect("channels: 6 on the root, 3 on every other joint", bvh.joints[0].channels.length === 6 && bvh.joints.slice(1).every((joint) => joint.channels.join() === "Zrotation,Xrotation,Yrotation") && bvh.channelCount === 6 + 21 * 3);
expect("100 frames at 30 fps, every frame complete", bvh.frames.length === 100 && Math.abs(1 / bvh.dt - 30) < 0.01 && bvh.frames.every((row) => row.length === bvh.channelCount));
expect("End Sites are kept on their joint", bvh.joints.find((joint) => joint.name === "Head").end.join() === "0,15,0" && bvh.joints.find((joint) => joint.name === "Spine").end === null);
expect("the tool reader re-exports the app parser", toolParseBvh === parseBvh);

// --- FK
const rest = bvhWorld(bvh);
const at = (world, name) => world.positions[bvh.joints.findIndex((joint) => joint.name === name)];
expect("rest: identity rotations everywhere", rest.quats.every((q) => near(q, [0, 0, 0, 1])));
expect("rest: offsets add up (toe at the floor, head 145 cm up)", near(at(rest, "LeftToeBase"), [9, 0, 12]) && near(at(rest, "Head"), [0, 150, 0]));
expect("rest: the A-pose hand hangs 45 degrees down", near(at(rest, "LeftHand"), [6 + 12 + 18.38 + 17.7, 125 + 12 - 18.38 - 17.7, 0], 1e-3));
const tip = bvhBoneEnd(bvh, rest, bvh.joints.findIndex((joint) => joint.name === "LeftHand"));
expect("a leaf bone points at its End Site", near(tip, [6 + 12 + 18.38 + 17.7 + 6, 125 + 12 - 18.38 - 17.7 - 6, 0], 1e-3));
const lift = bvhWorld(bvh, 7); // left thigh up at frame 7 (phase ~ 90 degrees)
const knee = at(lift, "LeftLeg"), hip = at(lift, "LeftUpLeg");
expect("a frame: the flexed thigh swings forward (+Z)", knee[2] - hip[2] > 25 && knee[1] - hip[1] > -35, knee.map((v, i) => (v - hip[i]).toFixed(1)).join());
expect("a frame: the standing foot stays where it was", near(at(lift, "RightToeBase"), at(rest, "RightToeBase"), 1e-6));
const air = bvhWorld(bvh, 75);
expect("root position channels move the whole body (the jump)", at(air, "Hips")[1] > 115 && at(air, "Hips")[2] > 15);
expect("frames clamp to the clip", near(bvhWorld(bvh, 500).positions[0], bvhWorld(bvh, 99).positions[0]));
// translation channels on a joint below the root: its values shift the joint's OFFSET, so a written zero leaves the joint
// on its bone vector. The fixture cannot show this, its only root translates and its root values repeat the OFFSET.
const shin = parseBvh(`HIERARCHY
ROOT Hips
{
	OFFSET 0 95 0
	CHANNELS 6 Xposition Yposition Zposition Zrotation Xrotation Yrotation
	JOINT LeftLeg
	{
		OFFSET 0 -40 0
		CHANNELS 6 Xposition Yposition Zposition Zrotation Xrotation Yrotation
	}
}
MOTION
Frames: 2
Frame Time: 0.0333333
0 95 0 0 0 0 0 0 0 0 0 0
0 95 0 0 0 0 0 5 0 0 0 0
`);
const below = (world) => world.positions[1].map((v, i) => +(v - world.positions[0][i]).toFixed(6));
expect("a child's position channels of zero keep its OFFSET", below(bvhWorld(shin, 0)).join() === "0,-40,0", below(bvhWorld(shin, 0)).join());
expect("a child's written position moves it by that much from its OFFSET", below(bvhWorld(shin, 1)).join() === "0,-35,0", below(bvhWorld(shin, 1)).join());
expect("the root's position values are its place itself, not a shift on its OFFSET", near(bvhWorld(shin, 0).positions[0], [0, 95, 0]));

// --- errors name the line
const error = (source) => { try { parseBvh(source); return null; } catch (e) { return e; } };
expect("empty text is refused", error("")?.name === "BvhError");
expect("no HIERARCHY: line 1", error("ROOT Hips")?.line === 1);
const short = text.replace(/\n([^\n]+)\n$/, (all, row) => `\n${row.split(" ").slice(1).join(" ")}\n`);
expect("a short frame row names its line", error(short)?.message.includes("frame 100 has") && error(short).line === text.trim().split("\n").length);
expect("a bad channel name is refused", error(text.replace("Zrotation Xrotation Yrotation", "Zrotation Xrotate Yrotation"))?.message.includes("CHANNELS"));
expect("an unclosed hierarchy is refused", error(text.replace(/\}\nMOTION/, "MOTION"))?.message.includes("not closed"));

if (failed) { console.error(`${failed} failed`); process.exit(1); }
