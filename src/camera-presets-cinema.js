// Cinematic camera presets (ROADMAP_FORK.md A2): seven named setups laid onto a shot as camera keys, the way a crew
// states a setup (height, side, glass, then the move). Every preset is built from the shot's subjects, so it frames
// them wherever they stand, and is then plain keys the user can edit like any other. Pure: no three.js, no React.
//
// Each plan says which move it expects (`expect`): the move camera-move.js classifyMove proves from the keys, so a
// preset called "orbit" is an orbit and the Seedance prompt (camera-prompt.js) names it as one.
// Handheld adds no keys of its own: it is a seeded, deterministic drift on top of whatever the shot's camera does
// (camera-handheld.js), applied where every frame is sampled, so preview and export shake alike.

import { aimAngles } from "./camera-follow.js";
import { FRAMING_PIVOT_Y } from "./shot.js";
import { lensPresetResult } from "./lens-presets.js";

const DEG = Math.PI / 180;
const WHIP_FRAMES = 8;
const WHIP_DEG = 70;

/** The presets, in the order the card shows them. name/use carry their own en / ko / zh (the zh: token keeps them
 * out of the locale-zh dictionaries, as lens-presets.js does). */
export const CINEMA_PRESETS = Object.freeze([
	Object.freeze({ id: "lowAngle", name: { en: "Low angle", ko: "로우앵글", zh: "低角度" }, use: { en: "Lens at knee height looking up: the subject towers", ko: "무릎 높이에서 올려다봄: 인물이 크고 강해 보임", zh: "膝盖高度仰拍：人物显得高大" } }),
	Object.freeze({ id: "highAngle", name: { en: "High angle", ko: "하이앵글", zh: "高角度" }, use: { en: "Lens above head height looking down, room above the subject", ko: "머리 위에서 내려다봄, 인물 위 여백 확보", zh: "高于头部俯拍，人物上方留白" } }),
	Object.freeze({ id: "overShoulder", name: { en: "Over the shoulder", ko: "오버더숄더", zh: "过肩" }, use: { en: "Behind the first subject's shoulder, on the second", ko: "첫 인물의 어깨 너머로 두 번째 인물을 봄", zh: "从第一个人物肩后看向第二个人物" }, subjects: 2 }),
	Object.freeze({ id: "dollyZoom", name: { en: "Dolly zoom", ko: "돌리 줌", zh: "滑动变焦" }, use: { en: "Distance and lens move against each other; the subject's size holds, the space warps", ko: "거리와 렌즈가 반대로 움직여 인물 크기는 유지, 공간이 일그러짐", zh: "距离与焦距反向变化：人物大小不变，空间扭曲" } }),
	Object.freeze({ id: "orbit", name: { en: "Orbit", ko: "오빗", zh: "环绕" }, use: { en: "Circle the subject at a fixed radius", ko: "고정 반경으로 인물 주위를 회전", zh: "以固定半径环绕人物" } }),
	Object.freeze({ id: "handheld", name: { en: "Handheld", ko: "핸드헬드", zh: "手持" }, use: { en: "A seeded, repeatable drift on the shot's camera; exports shake the same way", ko: "시드 고정 흔들림을 샷 카메라에 얹음: 내보내기도 똑같이 흔들림", zh: "在镜头摄影机上叠加可复现的种子抖动；导出时同样抖动" } }),
	Object.freeze({ id: "actionPan", name: { en: "Action whip pan", ko: "다이나믹 액션 패닝", zh: "动作甩镜" }, use: { en: "A fast whip onto the subject, then hold; motion blur sells it", ko: "빠르게 휩 팬해 인물에 꽂힌 뒤 홀드, 모션 블러로 속도감", zh: "快速甩镜到人物后定住，用动态模糊表现速度" } }),
]);

export const ORBIT_SWEEPS = Object.freeze([90, 180, 360]);
export const HANDHELD_LEVELS = Object.freeze({ subtle: { rotDeg: 0.3, posM: 0.012 }, medium: { rotDeg: 0.5, posM: 0.02 }, strong: { rotDeg: 0.8, posM: 0.03 } });

/** A framing that puts the lens at `pos` aimed at `target`, with `focalMm` held inside the editor lens range. */
function aimed(pos, target, focalMm, filmback) {
	const lens = lensPresetResult(focalMm, filmback);
	return { framing: { pos: { ...pos }, ...aimAngles(pos, target), fovDeg: lens.fovDeg }, focalMm: lens.appliedMm, clamped: Boolean(lens.clamped) };
}

/** Horizontal distance that fills `fraction` of the frame height with a subject `height` tall (shot.js screenFraction). */
function reachFor(height, fraction, focalMm, lensY, filmback) {
	const vfov = lensPresetResult(focalMm, filmback).fovDeg * DEG;
	const along = height / (2 * fraction * Math.tan(vfov / 2));
	return Math.sqrt(Math.max(along ** 2 - (lensY - FRAMING_PIVOT_Y) ** 2, 0.25));
}

const around = (subject, azimuthDeg, radius, y) => ({ x: subject.x + radius * Math.sin(azimuthDeg * DEG), y, z: subject.z + radius * Math.cos(azimuthDeg * DEG) });
const heightOf = (subject) => (Number.isFinite(subject.height) && subject.height > 0 ? subject.height : 1.75);
const facing = (subject) => (Number.isFinite(subject.rot) ? subject.rot : 0);

function hold(shot, framing) {
	return [{ frame: shot.startFrame, framing }, { frame: shot.endFrame, framing: structuredClone(framing) }];
}

/** A 32-bit seed from a string (a shot id): the same shot shakes the same way on every machine. */
export function seedFrom(text) {
	let hash = 2166136261;
	for (const char of String(text ?? "")) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
	return hash >>> 0;
}

/**
 * Plan a preset for a shot.
 * @param {string} id  one of CINEMA_PRESETS
 * @param {object} input
 * @param {{ id?: string, startFrame: number, endFrame: number }} input.shot
 * @param {Array<{ x: number, z: number, rot?: number, height?: number }>} input.subjects  the shot's subjects (rot in degrees)
 * @param {{ sensorId?: string, aspectRatio?: number }} [input.filmback]
 * @param {object} [input.current]  the shot's framing now, for handheld when the shot has no keys
 * @param {{ sweepDeg?: number, direction?: "in"|"out", level?: string, side?: 1|-1 }} [input.options]
 * @returns {{ keys: Array, handheld: object|null, expect: string[], hints: string[], clamped: boolean } | { refusal: string }}
 */
export function cinemaPresetPlan(id, { shot, subjects = [], filmback = {}, current = null, options = {} }) {
	const span = shot.endFrame - shot.startFrame;
	if (!(span > 0)) return { refusal: "shot-too-short" };
	if (id === "handheld") {
		const level = HANDHELD_LEVELS[options.level] ?? HANDHELD_LEVELS.subtle;
		const keys = current ? hold(shot, current) : null;
		return { keys, handheld: { seed: seedFrom(shot.id), ...level }, expect: ["static"], hints: ["handheld"], clamped: false };
	}
	const subject = subjects[0];
	if (!subject) return { refusal: "no-subject" };
	const h = heightOf(subject), rot = facing(subject);
	switch (id) {
		case "lowAngle": {
			const lensY = 0.6, focal = 28, r = reachFor(h, 0.75, focal, lensY, filmback);
			const shotA = aimed(around(subject, rot + 25, r, lensY), { x: subject.x, y: h * 0.62, z: subject.z }, focal, filmback);
			return { keys: hold(shot, shotA.framing), handheld: null, expect: ["static"], hints: ["low angle"], clamped: shotA.clamped };
		}
		case "highAngle": {
			const lensY = 2.4, focal = 35, r = reachFor(h, 0.55, focal, lensY, filmback);
			const shotA = aimed(around(subject, rot + 20, r, lensY), { x: subject.x, y: h * 0.5, z: subject.z }, focal, filmback);
			return { keys: hold(shot, shotA.framing), handheld: null, expect: ["static"], hints: ["high angle"], clamped: shotA.clamped };
		}
		case "overShoulder": {
			const other = subjects[1];
			if (!other) return { refusal: "needs-two" };
			const dx = other.x - subject.x, dz = other.z - subject.z, apart = Math.hypot(dx, dz);
			if (apart < 0.3) return { refusal: "too-close" };
			const dir = { x: dx / apart, z: dz / apart }, right = { x: -dir.z, z: dir.x }, side = options.side === -1 ? -1 : 1;
			const pos = { x: subject.x - dir.x * 0.75 + right.x * 0.35 * side, y: h * 0.84, z: subject.z - dir.z * 0.75 + right.z * 0.35 * side };
			const shotA = aimed(pos, { x: other.x, y: heightOf(other) * 0.9, z: other.z }, apart > 3 ? 85 : 50, filmback);
			return { keys: hold(shot, shotA.framing), handheld: null, expect: ["static"], hints: ["over the shoulder"], clamped: shotA.clamped };
		}
		case "dollyZoom": {
			// size = focal / distance: shrink both by the same ratio and the subject holds its size (camera at the pivot
			// height keeps the 3D distance the horizontal one, which is what the keys interpolate)
			const long = Math.min(70, lensPresetResult(70, filmback).appliedMm), wide = long * 0.45;
			const far = reachFor(h, 0.45, long, FRAMING_PIVOT_Y, filmback), near = far * (wide / long);
			const target = { x: subject.x, y: FRAMING_PIVOT_Y, z: subject.z };
			const farKey = aimed(around(subject, rot, far, FRAMING_PIVOT_Y), target, long, filmback);
			const nearKey = aimed(around(subject, rot, near, FRAMING_PIVOT_Y), target, wide, filmback);
			const [a, b] = options.direction === "out" ? [nearKey, farKey] : [farKey, nearKey];
			return { keys: [{ frame: shot.startFrame, ease: "easeInOut", framing: a.framing }, { frame: shot.endFrame, framing: b.framing }], handheld: null, expect: ["dolly-zoom"], hints: ["dolly zoom"], clamped: a.clamped || b.clamped };
		}
		case "orbit": {
			const sweep = ORBIT_SWEEPS.includes(options.sweepDeg) ? options.sweepDeg : 90;
			const focal = 35, lensY = 1.6, r = reachFor(h, 0.5, focal, lensY, filmback), steps = sweep / 90;
			const start = sweep === 360 ? rot : rot - sweep / 2;
			const target = { x: subject.x, y: h * 0.55, z: subject.z };
			const keys = Array.from({ length: steps + 1 }, (_, i) => {
				const frame = shot.startFrame + Math.round((span * i) / steps);
				const ease = i === steps ? undefined : steps === 1 ? "easeInOut" : i === 0 ? "easeIn" : i === steps - 1 ? "easeOut" : "linear";
				return { frame, ...(ease ? { ease } : {}), framing: aimed(around(subject, start + 90 * i, r, lensY), target, focal, filmback).framing };
			});
			return { keys, handheld: null, expect: Array(steps).fill("orbit"), hints: [`orbit ${sweep}`], clamped: false };
		}
		case "actionPan": {
			const focal = 35, lensY = 1.5, side = options.side === -1 ? -1 : 1, r = reachFor(h, 0.5, focal, lensY, filmback);
			const on = aimed(around(subject, rot + 15, r, lensY), { x: subject.x, y: h * 0.6, z: subject.z }, focal, filmback).framing;
			const off = { ...structuredClone(on), yaw: on.yaw + side * WHIP_DEG * DEG };
			const land = shot.startFrame + Math.min(WHIP_FRAMES, span);
			const keys = [{ frame: shot.startFrame, ease: "easeIn", framing: off }, { frame: land, framing: on }];
			if (land < shot.endFrame) keys.push({ frame: shot.endFrame, framing: structuredClone(on) });
			return { keys, handheld: null, expect: [side > 0 ? "pan-right" : "pan-left", ...(land < shot.endFrame ? ["static"] : [])], hints: ["whip pan", "motion blur"], clamped: false };
		}
		default:
			return { refusal: "unknown-preset" };
	}
}
