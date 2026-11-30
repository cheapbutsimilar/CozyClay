// One-click lens presets (ROADMAP_FORK.md A6): a named prime turned into the vertical field of view it gives on
// the current filmback. The editor lens range is a vertical FOV of 14–90° (domains/shots.js cameraPatch,
// shot.setLens), so a long lens on a wide crop can ask for less than 14°: 85 mm on Full Frame 16:9 asks for 13.6°.
// Such a preset is not refused: it is applied at the range's edge, and the answer says which focal length that is
// (85 mm → 82 mm), so the button keeps its name while the result tells the truth. Pure: no three.js, no React.

import { focalMmToFov, fovToFocalMm, shotAspectRatio } from "./shot.js";

export const EDITOR_FOV_MIN = 14;
export const EDITOR_FOV_MAX = 90;
const DEG = 180 / Math.PI;

/** The presets, widest first. `short` is the button's second line (en, ko, zh); `use` is the tooltip's "what it is for". */
export const LENS_PRESETS = Object.freeze([
	Object.freeze({ id: "wide18", focalMm: 18, short: ["wide", "광각", "广角"], en: "18mm wide action", ko: "18mm 광각 액션", zh: "18mm 广角动作", useEn: "Wide action: space around the body, fast moves read big", useKo: "광각 액션: 몸 주변 공간이 넓고 빠른 움직임이 크게 읽힘", useZh: "广角动作：人物周围空间大，快速动作显得更有冲击力" }),
	Object.freeze({ id: "standard35", focalMm: 35, short: ["standard", "표준", "标准"], en: "35mm standard", ko: "35mm 스탠다드", zh: "35mm 标准", useEn: "Standard: close to how the eye sees a room", useKo: "스탠다드: 눈으로 보는 공간감에 가까움", useZh: "标准：接近人眼看到的空间感" }),
	Object.freeze({ id: "portrait85", focalMm: 85, short: ["portrait", "인물", "人像"], en: "85mm portrait tele", ko: "85mm 인물 망원", zh: "85mm 人像长焦", useEn: "Portrait tele: compressed background, flattering faces", useKo: "인물 망원: 배경이 압축되고 인물이 돋보임", useZh: "人像长焦：背景压缩，人物更突出" }),
]);

/**
 * What a requested focal length becomes on a filmback.
 * @param {number} focalMm  the lens asked for
 * @param {{ sensorId?: string, aspectRatio?: number, shotAspect?: string }} [filmback]
 *   aspectRatio wins over shotAspect (a SHOT_ASPECT_RATIOS key)
 * @returns {{ requestedMm: number, wantedFovDeg: number, fovDeg: number, appliedMm: number, clamped: null|"max"|"min" }}
 *   fovDeg is the vertical FOV to apply (inside the editor range); appliedMm is the focal length it is.
 *   clamped "max" = the longest lens this filmback allows, "min" = the widest.
 */
export function lensPresetResult(focalMm, filmback = {}) {
	const aspectRatio = Number.isFinite(filmback.aspectRatio) ? filmback.aspectRatio : shotAspectRatio(filmback.shotAspect);
	const wantedFovDeg = focalMmToFov(focalMm, filmback.sensorId, aspectRatio) * DEG;
	const fovDeg = Math.min(EDITOR_FOV_MAX, Math.max(EDITOR_FOV_MIN, wantedFovDeg));
	const clamped = wantedFovDeg < EDITOR_FOV_MIN ? "max" : wantedFovDeg > EDITOR_FOV_MAX ? "min" : null;
	const appliedMm = clamped ? fovToFocalMm(fovDeg / DEG, filmback.sensorId, aspectRatio) : focalMm;
	return { requestedMm: focalMm, wantedFovDeg, fovDeg, appliedMm, clamped };
}

/** "85mm → 82mm" for a clamped result, "35mm" otherwise (whole millimetres, as the lens readouts show them). */
export function lensResultLabel(result) {
	const asked = `${Math.round(result.requestedMm)}mm`;
	return result.clamped ? `${asked} → ${Math.round(result.appliedMm)}mm` : asked;
}
