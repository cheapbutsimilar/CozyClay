// Handheld drift for a shot camera (ROADMAP_FORK.md A2, decision §6-12): a seeded, deterministic offset laid on the
// sampled camera at every frame (sample-at.js), so the viewport, preview and every export shake the same way and the
// keys stay clean (no hundreds of jitter keys, nothing for classifyMove to misread). Each channel is three slow sines
// whose frequencies (0.25-1.2 Hz) and phases come from the seed: a smooth operator's sway, not white noise. Pure: no three.js.

const FPS = 24;
const CHANNELS = ["x", "y", "z", "yawDeg", "pitchDeg", "rollDeg"];
const ROT_MAX = 3;
const POS_MAX = 0.1;
const WEIGHTS = [1, 0.5, 0.25];
const WEIGHT_SUM = WEIGHTS.reduce((sum, weight) => sum + weight, 0);
const DEG = Math.PI / 180;

/** The handheld field of a camera block, or null for none (also for a zero drift). */
export function normalizeHandheld(value) {
	if (!value || typeof value !== "object" || Array.isArray(value)) return null;
	const rotDeg = Number.isFinite(value.rotDeg) ? Math.max(0, Math.min(ROT_MAX, value.rotDeg)) : 0;
	const posM = Number.isFinite(value.posM) ? Math.max(0, Math.min(POS_MAX, value.posM)) : 0;
	if (!rotDeg && !posM) return null;
	return { seed: Number.isFinite(value.seed) ? Math.trunc(value.seed) >>> 0 : 0, rotDeg, posM };
}

// mulberry32: a tiny seeded generator, the same numbers on every machine
function random(seed) {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

const waveCache = new Map();
function wavesFor(seed) {
	if (!waveCache.has(seed)) {
		const next = random(seed);
		waveCache.set(seed, CHANNELS.map(() => WEIGHTS.map((weight) => ({ weight, hz: 0.25 + next() * 0.95, phase: next() * Math.PI * 2 }))));
		if (waveCache.size > 64) waveCache.delete(waveCache.keys().next().value);
	}
	return waveCache.get(seed);
}

/**
 * The offset at a frame: position in metres (|each| <= posM), angles in degrees (|each| <= rotDeg).
 * @param {{ seed: number, rotDeg: number, posM: number }|null} handheld
 * @param {number} frame  frames from the shot's start (the same shot shakes the same way wherever it sits)
 */
export function handheldOffset(handheld, frame, fps = FPS) {
	const value = normalizeHandheld(handheld);
	const offset = { x: 0, y: 0, z: 0, yawDeg: 0, pitchDeg: 0, rollDeg: 0 };
	if (!value || !Number.isFinite(frame)) return offset;
	const t = frame / fps;
	wavesFor(value.seed).forEach((waves, index) => {
		const amount = waves.reduce((sum, wave) => sum + wave.weight * Math.sin(2 * Math.PI * wave.hz * t + wave.phase), 0) / WEIGHT_SUM;
		offset[CHANNELS[index]] = amount * (index < 3 ? value.posM : value.rotDeg);
	});
	return offset;
}

/** A sampled camera (sample-at.js shape: pos, yaw/pitch in radians, rollDeg) with the drift of `frame` laid on it. */
export function withHandheld(camera, handheld, frame) {
	if (!camera?.pos || !normalizeHandheld(handheld)) return camera;
	const offset = handheldOffset(handheld, frame);
	const rollDeg = (camera.rollDeg ?? 0) + offset.rollDeg;
	return {
		...camera,
		pos: { x: camera.pos.x + offset.x, y: camera.pos.y + offset.y, z: camera.pos.z + offset.z },
		yaw: camera.yaw + offset.yawDeg * DEG,
		pitch: camera.pitch + offset.pitchDeg * DEG,
		...(rollDeg ? { rollDeg } : {}),
	};
}
