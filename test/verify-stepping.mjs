// Stepped animation (src/stepping.js, src/stepping-store.js; ROADMAP_FORK.md A5 / #5): on 1s / 2s / 3s and key-pose
// hold map an output frame to the pose it shows; key poses come from the take itself, deterministically.
import { STEP_MODES, keyPoseFrames, normalizeStepMode, stepHold, steppedFrame, takeSpeeds } from "../src/stepping.js";
import { setStepBypass, setStepMode, heldFrame, stepMode, takeKeyPoses } from "../src/stepping-store.js";

let failed = 0;
const expect = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok || !detail ? "" : ` — ${detail}`}`); if (!ok) failed += 1; };
const range = (n) => Array.from({ length: n }, (_, i) => i);

// --- modes and the frame map
expect("modes: 1, 2, 3, keys", STEP_MODES.join() === "1,2,3,keys" && normalizeStepMode("bogus") === "1" && normalizeStepMode(2) === "2");
expect("holds: 1 / 2 / 3 frames", stepHold("1") === 1 && stepHold("2") === 2 && stepHold("3") === 3);
expect("on 1s every frame is its own pose", range(12).every((f) => steppedFrame(f, "1") === f) && steppedFrame(4.5, "1") === 4.5);
expect("on 2s: 0 0 2 2 4 4", range(6).map((f) => steppedFrame(f, "2")).join(" ") === "0 0 2 2 4 4");
expect("on 3s: 0 0 0 3 3 3 6", range(7).map((f) => steppedFrame(f, "3")).join(" ") === "0 0 0 3 3 3 6");
expect("48 frames on 2s show 24 poses, on 3s 16", new Set(range(48).map((f) => steppedFrame(f, "2"))).size === 24 && new Set(range(48).map((f) => steppedFrame(f, "3"))).size === 16);
expect("the output keeps every frame: 48 in, 48 out", range(48).map((f) => steppedFrame(f, "2")).length === 48);
expect("a held pose never comes from the future", range(48).every((f) => steppedFrame(f, "2") <= f && steppedFrame(f, "3") <= f));
expect("each hold starts on a multiple of its step", range(48).every((f) => steppedFrame(f, "3") % 3 === 0));
expect("non-finite frames pass through", Number.isNaN(steppedFrame(Number.NaN, "2")));
const keys = [0, 6, 18, 30];
expect("keys: each key held until the next", [0, 3, 5, 6, 10, 17, 18, 29, 30, 40].map((f) => steppedFrame(f, "keys", keys)).join(" ") === "0 0 0 6 6 6 18 18 30 30");
expect("keys without key frames fall back to 2s", steppedFrame(5, "keys") === 4 && steppedFrame(5, "keys", []) === 4);

// --- key poses from a take: a swing has its extremes as keys
const take = (frames, angleAt, hipAt = () => [0, 1, 0]) => {
	const bones = ["Hips", "Spine"], rot = new Float32Array(frames * bones.length * 4), hips = new Float32Array(frames * 3);
	for (let f = 0; f < frames; f += 1) {
		const half = angleAt(f) / 2;
		for (let b = 0; b < bones.length; b += 1) rot.set([0, Math.sin(half), 0, Math.cos(half)], (f * bones.length + b) * 4);
		hips.set(hipAt(f), f * 3);
	}
	return { schema: "cozyclay.take.v3", fps: 24, frameCount: frames, bones, rot, hips };
};
const swing = take(48, (f) => 0.8 * Math.sin((2 * Math.PI * f) / 24));
const swingKeys = keyPoseFrames(swing);
expect("swing: first and last frame are keys", swingKeys[0] === 0 && swingKeys.at(-1) === 47);
expect("swing: the extremes (6, 18, 30, 42) are keys", [6, 18, 30, 42].every((f) => swingKeys.some((k) => Math.abs(k - f) <= 1)), swingKeys.join());
expect("swing: keys at least 4 frames apart", swingKeys.slice(1).every((k, i) => k - swingKeys[i] >= 4));
expect("swing: no hold longer than 12 frames", swingKeys.slice(1).every((k, i) => k - swingKeys[i] <= 12), swingKeys.join());
const speeds = takeSpeeds(swing);
expect("speed is lowest at an extreme, highest mid-swing", speeds[6] < speeds[12] && speeds[18] < speeds[12]);
const glide = take(48, () => 0, (f) => [f * 0.05, 1, 0]);
expect("a steady glide (no slow point) still gets evenly spaced poses", keyPoseFrames(glide).join() === "0,12,24,35,47", keyPoseFrames(glide).join());
expect("hips count: a still body with a moving hip is not one pose", keyPoseFrames(glide).length > 2);
expect("key poses are deterministic", keyPoseFrames(swing).join() === swingKeys.join() && keyPoseFrames(take(48, (f) => 0.8 * Math.sin((2 * Math.PI * f) / 24))).join() === swingKeys.join());
expect("tiny takes: 1 frame -> [0], none -> []", keyPoseFrames(take(1, () => 0)).join() === "0" && keyPoseFrames({ frameCount: 0 }).length === 0);

// --- the store every sampler asks
expect("the store starts on 1s (no saved choice in Node)", stepMode() === "1" && heldFrame(5, swing) === 5);
setStepMode("2");
expect("on 2s the store holds frame 5 at 4", stepMode() === "2" && heldFrame(5, swing) === 4);
setStepMode("keys");
expect("keys: the store uses the take's own key poses", heldFrame(10, swing) === steppedFrame(10, "keys", swingKeys) && takeKeyPoses(swing) === takeKeyPoses(swing));
setStepBypass(true);
expect("Pose mode bypasses stepping", heldFrame(10, swing) === 10);
setStepBypass(false);
setStepMode("nonsense");
expect("a bad mode normalizes to 1s", stepMode() === "1");

if (failed) { console.error(`${failed} failed`); process.exit(1); }
