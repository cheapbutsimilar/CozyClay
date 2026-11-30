// Cinematic presets card (ROADMAP_FORK.md A2): seven named setups laid onto the selected shot as ordinary camera keys
// (camera-presets-cinema.js), one undo step each. They frame the shot's own subjects where they stand; the keys stay
// editable afterwards. Handheld is a drift layer on the shot camera (camera-handheld.js) and survives the other presets.
import { useState } from "react";
import Foldout from "./Foldout.jsx";
import { ko } from "../locale.js";
import { Field } from "../ui.jsx";
import { useStudioShell } from "../shell/studio-shell-context.js";
import { bodyScale } from "../lowvis/studio/figure.js";
import { CINEMA_PRESETS, HANDHELD_LEVELS, ORBIT_SWEEPS, cinemaPresetPlan } from "../camera-presets-cinema.js";
import "./cinema-presets.css";

const name = (preset) => say(preset.name);
const REFUSALS = {
	"needs-two": () => ko("Needs two characters: the shoulder and the one we look at", "인물 두 명이 필요해요: 어깨를 빌릴 인물과 바라볼 인물", "需要两个人物：借肩的人物和被看的人物"),
	"too-close": () => ko("The two characters stand too close for an over-the-shoulder", "두 인물이 너무 가까워 오버더숄더를 만들 수 없어요", "两个人物距离太近，无法过肩"),
	"no-subject": () => ko("Add a character for the shot to frame", "샷이 잡을 인물을 추가하세요", "请添加镜头要拍的人物"),
	"no-framing": () => ko("Frame the shot first; handheld drifts the shot's own camera", "먼저 샷을 프레이밍하세요. 핸드헬드는 샷 카메라에 흔들림을 얹습니다", "请先为镜头取景；手持会在镜头摄影机上叠加抖动"),
	"shot-too-short": () => ko("The shot needs at least two frames", "샷이 최소 2프레임이어야 해요", "镜头至少需要两帧"),
};
const LEVEL_LABELS = { off: { en: "Off", ko: "끔", zh: "关" }, subtle: { en: "Subtle", ko: "약하게", zh: "轻微" }, medium: { en: "Medium", ko: "보통", zh: "中等" }, strong: { en: "Strong", ko: "강하게", zh: "强烈" } };
/** A { en, ko, zh } label in the UI language. */
const say = (label) => ko(label.en, label.ko, label.zh);

export default function CinemaPresetsPanel({ isCameraSelection, activeShot }) {
	const { characters, cameraSubjectsAt, shotFramingAtFrame, filmback, runStudioAction, appContext, setToast } = useStudioShell();
	const [options, setOptions] = useState({ sweepDeg: 180, direction: "in", level: "subtle", side: 1 });
	const [result, setResult] = useState(null);
	const set = (patch) => setOptions((current) => ({ ...current, ...patch }));
	const subjectsOf = (shot) => (typeof cameraSubjectsAt === "function" ? cameraSubjectsAt(shot, shot.startFrame) : [])
		.map((entry) => ({ id: entry.id, x: entry.x, z: entry.z, rot: entry.rot ?? 0, height: 1.75 * bodyScale(entry) }));
	// over the shoulder frames a pair: the shot's two subjects, else the first two characters on the stage
	const subjectsFor = (preset) => {
		const subjects = subjectsOf(activeShot);
		return preset.subjects === 2 && subjects.length < 2 ? subjectsOf({ ...activeShot, subjectIds: characters.slice(0, 2).map((entry) => entry.id) }) : subjects;
	};
	function plan(preset) {
		if (!activeShot) return null;
		const subjects = subjectsFor(preset);
		const hasKeys = (activeShot.cameraKeys ?? []).length > 0;
		const current = preset.id === "handheld" && !hasKeys ? shotFramingAtFrame?.(activeShot, activeShot.startFrame) ?? null : null;
		if (preset.id === "handheld" && !hasKeys && !current && options.level !== "off") return { refusal: "no-framing" };
		return cinemaPresetPlan(preset.id, { shot: activeShot, subjects, filmback, current, options });
	}
	function apply(preset) {
		const planned = plan(preset);
		if (!planned || planned.refusal) return;
		const shots = appContext.storeDomain("shot").read();
		const handheld = preset.id === "handheld" ? (options.level === "off" ? null : planned.handheld) : activeShot.camera?.handheld ?? null;
		const next = shots.map((entry) => entry.id !== activeShot.id ? entry : {
			...entry,
			cameraKeys: planned.keys ?? entry.cameraKeys,
			camera: { ...entry.camera, mode: "keys", handheld },
			// the shot is OF the one we look at over the shoulder: its prompt and follow read that character
			...(preset.id === "overShoulder" ? { subjectIds: [subjectsFor(preset)[1].id] } : {}),
		});
		if (!runStudioAction("shot.replace", { shots: next })) return;
		const keys = (planned.keys ?? activeShot.cameraKeys ?? []).length;
		const label = preset.id === "orbit" ? `${name(preset)} ${options.sweepDeg}°` : preset.id === "handheld" ? `${name(preset)} · ${say(LEVEL_LABELS[options.level])}` : name(preset);
		setResult({ label, keys, clamped: planned.clamped });
		setToast(ko(`${label} applied to ${activeShot.name}`, `${activeShot.name}에 ${label} 적용`, `已将${label}应用到 ${activeShot.name}`));
	}
	return (
		<Foldout hidden={!isCameraSelection} title={ko("Cinematic presets", "시네마틱 프리셋", "电影感预设")}>
			{!activeShot ? (
				<p className="inspector-hint v2-details-hint">{ko("Select a Shot block to lay a preset onto it.", "샷 블록을 선택하면 프리셋을 적용할 수 있어요.", "选择一个镜头块即可应用预设。")}</p>
			) : (<>
				<div className="cinema-preset-grid" role="group" aria-label={ko("Cinematic presets", "시네마틱 프리셋", "电影感预设")}>
					{CINEMA_PRESETS.map((preset) => {
						const refusal = plan(preset)?.refusal;
						const why = refusal ? REFUSALS[refusal]?.() ?? refusal : null;
						return (
							<button type="button" key={preset.id} className="btn" data-cinema-preset={preset.id} aria-disabled={why ? true : undefined}
								data-disabled-reason={why ?? undefined} title={why ?? say(preset.use)} onClick={() => !why && apply(preset)}>
								{name(preset)}
							</button>
						);
					})}
				</div>
				<div className="cinema-preset-options">
					<Field label={ko("Orbit", "오빗", "环绕")}>
						<select data-testid="cinema-orbit-sweep" value={options.sweepDeg} onChange={(event) => set({ sweepDeg: Number(event.target.value) })}>
							{ORBIT_SWEEPS.map((deg) => <option key={deg} value={deg}>{deg}°</option>)}
						</select>
					</Field>
					<Field label={ko("Dolly zoom", "돌리 줌", "滑动变焦")}>
						<select data-testid="cinema-dolly-direction" value={options.direction} onChange={(event) => set({ direction: event.target.value })}>
							<option value="in">{ko("Push in", "밀어 들어가기", "推近")}</option>
							<option value="out">{ko("Pull out", "빠져나오기", "拉远")}</option>
						</select>
					</Field>
					<Field label={ko("Handheld", "핸드헬드", "手持")}>
						<select data-testid="cinema-handheld-level" value={options.level} onChange={(event) => set({ level: event.target.value })}>
							{["off", ...Object.keys(HANDHELD_LEVELS)].map((level) => <option key={level} value={level}>{say(LEVEL_LABELS[level])}</option>)}
						</select>
					</Field>
					<Field label={ko("Shoulder / whip", "어깨·휩 방향", "肩侧 / 甩向")}>
						<select data-testid="cinema-side" value={options.side} onChange={(event) => set({ side: Number(event.target.value) })}>
							<option value={1}>{ko("Right", "오른쪽", "右")}</option>
							<option value={-1}>{ko("Left", "왼쪽", "左")}</option>
						</select>
					</Field>
				</div>
				{result && <p className="inspector-hint v2-details-hint" data-testid="cinema-preset-result">
					{ko(`Applied: ${result.label} · ${result.keys} keys`, `적용: ${result.label} · 키 ${result.keys}개`, `已应用：${result.label} · ${result.keys} 个关键帧`)}
					{result.clamped ? ko(" · lens held at the editor range", " · 렌즈는 에디터 범위 끝으로 맞춤", " · 镜头已限制在编辑器范围内") : ""}
				</p>}
				<p className="inspector-hint v2-details-hint">{ko("A preset replaces the shot's camera keys (one undo). Handheld drifts whatever the camera does and stays on until set to Off.", "프리셋은 샷의 카메라 키를 바꿉니다(실행 취소 한 번). 핸드헬드는 카메라 움직임 위에 흔들림을 얹고, 끔으로 둘 때까지 유지돼요.", "预设会替换镜头的摄影机关键帧（可一次撤销）。手持会在任何摄影机运动上叠加抖动，直到设为关。")}</p>
			</>)}
		</Foldout>
	);
}
