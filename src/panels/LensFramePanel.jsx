// Lens & frame card (ROADMAP_FORK.md A6): one click per prime (18 / 35 / 85 mm) and a rule-of-thirds switch. A prime
// the filmback cannot reach inside the editor lens range is applied at the range's edge; the button keeps the lens it
// asks for and says what it lands on ("85mm → 82mm"). The aspect is not repeated here: the Shot Camera card below
// already switches it in one click (IA R1), and this card names the aspect its results are measured on.
import { useState } from "react";
import Foldout from "./Foldout.jsx";
import { ko } from "../locale.js";
import { useStudioPlaybackFrame, useStudioShell } from "../shell/studio-shell-context.js";
import { LENS_PRESETS, lensPresetResult, lensResultLabel } from "../lens-presets.js";
import { SENSOR_FORMATS } from "../shot.js";
import "./lens-frame.css";

/** "(2.39:1 limit)" after a clamped result, nothing otherwise. */
function limitNote(result, aspect) {
	if (result.clamped === "max") return ko(` (${aspect} limit)`, ` (${aspect} 상한)`, `（${aspect} 上限）`);
	if (result.clamped === "min") return ko(` (${aspect} wide limit)`, ` (${aspect} 하한)`, `（${aspect} 广角下限）`);
	return "";
}

function presetTitle(preset, result, aspect, sensorLabel) {
	const use = ko(preset.useEn, preset.useKo, preset.useZh);
	if (!result.clamped) return `${use} · ${ko(`vertical ${result.fovDeg.toFixed(1)}° on ${sensorLabel} ${aspect}`, `${sensorLabel} ${aspect}에서 수직 ${result.fovDeg.toFixed(1)}°`, `${sensorLabel} ${aspect} 上垂直 ${result.fovDeg.toFixed(1)}°`)}`;
	const asked = Math.round(result.requestedMm), applied = Math.round(result.appliedMm), wanted = result.wantedFovDeg.toFixed(1), edge = result.fovDeg.toFixed(0);
	const clampedLine = ko(`${asked}mm asks for a ${wanted}° vertical view; the editor lens range stops at ${edge}° on ${sensorLabel} ${aspect}, so ${applied}mm is applied.`, `${asked}mm는 수직 ${wanted}°가 필요하지만 ${sensorLabel} ${aspect}에서 에디터 렌즈 범위가 ${edge}°까지라 ${applied}mm로 적용됩니다.`, `${asked}mm 需要 ${wanted}° 垂直视角，但在 ${sensorLabel} ${aspect} 上编辑器镜头范围止于 ${edge}°，因此应用 ${applied}mm。`);
	return `${use} · ${clampedLine}`;
}

export default function LensFramePanel({ isCameraSelection }) {
	const { shotsDomain, shotAspectKey, guideMode, runStudioAction, cameraReadoutAt, shot: sceneShot } = useStudioShell();
	const shot = cameraReadoutAt(useStudioPlaybackFrame()).shot ?? sceneShot;
	const [applied, setApplied] = useState(null);
	// The filmback the shot plays on: its sensor as the readout derives it, its aspect as the stage holds it.
	const filmback = { sensorId: shot?.sensorId, shotAspect: shotAspectKey };
	const sensorLabel = SENSOR_FORMATS[filmback.sensorId]?.label ?? SENSOR_FORMATS.fullFrame.label;
	const results = LENS_PRESETS.map((preset) => ({ preset, result: lensPresetResult(preset.focalMm, filmback) }));
	// exactFocalMm: focalMm is the nearest prime, which reads 82 mm as 85
	const currentMm = Math.round(shot?.exactFocalMm ?? shot?.focalMm ?? 0);
	const thirds = guideMode === "thirds";
	function pick(preset, result) {
		shotsDomain.changeLens(result.fovDeg);
		setApplied({ id: preset.id, label: lensResultLabel(result) + limitNote(result, shotAspectKey) });
	}
	return (
		<Foldout hidden={!isCameraSelection} title={ko("Lens & frame", "렌즈·프레임")}>
			<div className="lens-preset-row" role="group" aria-label={ko("Lens presets", "렌즈 프리셋")}>
				{results.map(({ preset, result }) => (
					<button type="button" key={preset.id} className="btn" data-lens-preset={preset.id} data-applied-mm={Math.round(result.appliedMm)}
						aria-pressed={currentMm === Math.round(result.appliedMm)} aria-label={`${ko(preset.en, preset.ko, preset.zh)}${result.clamped ? ` → ${Math.round(result.appliedMm)}mm` : ""}`} title={presetTitle(preset, result, shotAspectKey, sensorLabel)}
						onClick={() => pick(preset, result)}>
						<strong>{preset.focalMm}mm</strong>
						<small>{result.clamped ? `→ ${Math.round(result.appliedMm)}mm` : ko(...preset.short)}</small>
					</button>
				))}
			</div>
			{applied && <p className="inspector-hint v2-details-hint" data-testid="lens-preset-result">{ko(`Applied: ${applied.label}`, `적용: ${applied.label}`, `已应用：${applied.label}`)}</p>}
			<label className="check details-toggle-row">
				<span>{ko("Rule of thirds", "삼분할 가이드")}</span>
				<input type="checkbox" data-testid="thirds-toggle" checked={thirds} onChange={() => runStudioAction("view.setGuideMode", { mode: thirds ? "off" : "thirds" })} />
			</label>
			<p className="inspector-hint v2-details-hint">{ko(`Measured on ${sensorLabel} ${shotAspectKey}. Change the aspect in the Shot Camera card below.`, `${sensorLabel} ${shotAspectKey} 기준입니다. 비율은 아래 샷 카메라 카드에서 바꿉니다.`, `基于 ${sensorLabel} ${shotAspectKey}。可在下方镜头摄影机卡片中更改画幅。`)}</p>
		</Foldout>
	);
}
