// Stepped animation (ROADMAP_FORK.md A5): "on ones / twos / threes" and key-pose hold, the rhythm hand-drawn
// animation (sakuga) plays at. The output clock stays 24 fps; only the pose a frame shows changes:
//   on 1s  - every frame its own pose (24 poses a second, the 3D default)
//   on 2s  - each pose held 2 frames (12 a second)
//   on 3s  - each pose held 3 frames (8 a second)
//   keys   - each key pose held until the next, no in-betweens at all
// Key poses are found in the take itself, deterministically: the frames where the body is slowest (extremes and
// holds: local minima of joint rotation speed plus hip travel), the first and the last frame, never closer than
// MIN_GAP and never further apart than MAX_GAP. Pure: no three.js, no React; takes are cozyclay.take.v3 records.

export const STEP_MODES = Object.freeze(["1", "2", "3", "keys"]);
const HOLD = Object.freeze({ 1: 1, 2: 2, 3: 3 });
const MIN_GAP = 4;
const MAX_GAP = 12;
// Hip travel in metres counts as this many radians of joint turn: a 5 cm hip shift weighs like a 6 degree turn.
const HIP_WEIGHT = 2;
const PROMINENCE = 0.05;

export function normalizeStepMode(value) {
	return STEP_MODES.includes(String(value)) ? String(value) : "1";
}

/** How many output frames each pose is held for in a fixed mode (1 for "keys", which holds by key). */
export function stepHold(mode) {
	return HOLD[normalizeStepMode(mode)] ?? 1;
}

/**
 * The frame whose pose frame `frame` shows.
 * @param {number} frame       timeline frame (fractions are kept on ones)
 * @param {string} mode        one of STEP_MODES
 * @param {number[]|null} [keyFrames] sorted key-pose frames, for "keys"; without them "keys" holds on 2s
 */
export function steppedFrame(frame, mode, keyFrames = null) {
	if (!Number.isFinite(frame)) return frame;
	const normalized = normalizeStepMode(mode);
	if (normalized === "1") return frame;
	if (normalized === "keys" && keyFrames?.length) {
		let held = keyFrames[0];
		for (const key of keyFrames) {
			if (key > frame) break;
			held = key;
		}
		return held;
	}
	const hold = normalized === "keys" ? 2 : HOLD[normalized];
	return Math.max(0, Math.floor(frame / hold) * hold);
}

/** Per-frame motion speed of a take: summed joint turn (radians) plus weighted hip travel, frame f-1 to f. */
export function takeSpeeds(take) {
	const frames = take.frameCount, bones = take.bones.length, speeds = new Float64Array(frames);
	for (let f = 1; f < frames; f += 1) {
		let turn = 0;
		for (let b = 0; b < bones; b += 1) {
			const i = (f * bones + b) * 4, j = ((f - 1) * bones + b) * 4;
			const dot = Math.abs(take.rot[i] * take.rot[j] + take.rot[i + 1] * take.rot[j + 1] + take.rot[i + 2] * take.rot[j + 2] + take.rot[i + 3] * take.rot[j + 3]);
			turn += 2 * Math.acos(Math.min(1, dot));
		}
		const h = f * 3, g = (f - 1) * 3;
		speeds[f] = turn + HIP_WEIGHT * Math.hypot(take.hips[h] - take.hips[g], take.hips[h + 1] - take.hips[g + 1], take.hips[h + 2] - take.hips[g + 2]);
	}
	if (frames > 1) speeds[0] = speeds[1];
	return speeds;
}

/**
 * The key poses of a take: first and last frame, the slow points between, at least `minGap` and at most `maxGap` apart.
 * @returns {number[]} sorted frames
 */
export function keyPoseFrames(take, { minGap = MIN_GAP, maxGap = MAX_GAP } = {}) {
	const frames = take?.frameCount ?? 0;
	if (frames <= 1) return frames ? [0] : [];
	const raw = takeSpeeds(take);
	// a 3-tap box so a single noisy frame does not make a key
	const speed = Array.from(raw, (_, f) => (raw[Math.max(0, f - 1)] + raw[f] + raw[Math.min(frames - 1, f + 1)]) / 3);
	// A slow point must stand out: the lowest of its +-2 frame window and at least PROMINENCE of the take's peak
	// speed below that window's highest, so float noise in a steady move is not a key.
	const peak = Math.max(...speed), minima = [];
	for (let f = 1; f < frames - 1; f += 1) {
		const window = speed.slice(Math.max(0, f - 2), Math.min(frames, f + 3));
		if (speed[f] <= Math.min(...window) && speed[f] < speed[f + 1] && Math.max(...window) - speed[f] > PROMINENCE * peak) minima.push(f);
	}
	const keys = [0];
	for (const f of minima) if (f - keys.at(-1) >= minGap && frames - 1 - f >= minGap) keys.push(f);
	keys.push(frames - 1);
	// a long stretch without a slow point (a steady glide) still gets poses, evenly spaced
	const filled = [keys[0]];
	for (let i = 1; i < keys.length; i += 1) {
		const gap = keys[i] - keys[i - 1], parts = Math.ceil(gap / maxGap);
		for (let p = 1; p < parts; p += 1) filled.push(keys[i - 1] + Math.round((gap * p) / parts));
		filled.push(keys[i]);
	}
	return filled;
}
