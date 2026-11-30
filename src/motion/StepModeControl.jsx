// The timeline's step-mode control (ROADMAP_FORK.md A5): one button in the transport that plays and exports the cast
// on 1s, 2s, 3s or key-pose hold (stepping.js). It is the only door to the mode (IA R1), it shows only while a take
// exists (nothing to step otherwise, R3), and Pose mode turns stepping off while it is open so IK keys land on the
// frames they are set on. The camera and the output clock (24 fps) stay continuous.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ko } from "../locale.js";
import { useStudioShell } from "../shell/studio-shell-context.js";
import { STEP_MODES } from "../stepping.js";
import { setStepBypass, setStepMode, stepMode, useStepMode } from "../stepping-store.js";
import "./step-mode.css";

const LABELS = {
	1: () => ({ short: ko("1s", "1콤마", "一拍一"), name: ko("On 1s · 24 poses/s", "1콤마 · 초당 24포즈", "一拍一 · 每秒 24 个姿势"), hint: ko("Every frame its own pose (the 3D default)", "매 프레임 다른 포즈 (3D 기본)", "每帧一个姿势（3D 默认）") }),
	2: () => ({ short: ko("2s", "2콤마", "一拍二"), name: ko("On 2s · 12 poses/s", "2콤마 · 초당 12포즈", "一拍二 · 每秒 12 个姿势"), hint: ko("Each pose held 2 frames", "포즈마다 2프레임 홀드", "每个姿势停留 2 帧") }),
	3: () => ({ short: ko("3s", "3콤마", "一拍三"), name: ko("On 3s · 8 poses/s", "3콤마 · 초당 8포즈", "一拍三 · 每秒 8 个姿势"), hint: ko("Each pose held 3 frames", "포즈마다 3프레임 홀드", "每个姿势停留 3 帧") }),
	keys: () => ({ short: ko("Keys", "키 포즈", "关键姿势"), name: ko("Key-pose hold", "키 포즈 홀드", "关键姿势定格"), hint: ko("Each key pose held until the next, no in-betweens", "키 포즈를 다음 키까지 유지, 중간 프레임 없음", "每个关键姿势保持到下一个，不插中间帧") }),
};

export function StepModeControl() {
	const shell = useStudioShell();
	const shown = useStepMode();
	const [open, setOpen] = useState(false);
	const [place, setPlace] = useState(undefined);
	const wrap = useRef(null), menu = useRef(null);
	const posing = shell?.workflowMode === "pose" || Boolean(shell?.ikMode);
	useEffect(() => { setStepBypass(posing); }, [posing]);
	useEffect(() => {
		if (!open) return undefined;
		const away = (event) => { if (!wrap.current?.contains(event.target) && !menu.current?.contains(event.target)) setOpen(false); };
		const escape = (event) => { if (event.key === "Escape") setOpen(false); };
		document.addEventListener("pointerdown", away);
		window.addEventListener("keydown", escape);
		return () => { document.removeEventListener("pointerdown", away); window.removeEventListener("keydown", escape); };
	}, [open]);
	const hasTake = Boolean(shell?.motion) || (shell?.characters ?? []).some((entry) => entry.sessionMotion);
	if (!hasTake) return null;
	const current = stepMode(), label = LABELS[current]();
	const title = posing
		? ko("Stepping is off while Pose mode edits exact frames", "포즈 모드에서는 정확한 프레임을 편집하므로 스텝이 꺼집니다", "姿势模式编辑精确帧时关闭步进")
		: ko(`Pose rhythm: ${label.name}. The camera and the 24 fps output stay continuous; exports follow.`, `포즈 리듬: ${label.name}. 카메라와 24fps 출력은 연속이고, 내보내기에도 적용됩니다.`, `姿势节奏：${label.name}。摄影机和 24fps 输出保持连续；导出同样适用。`);
	return (
		<span className="tl-step-wrap" ref={wrap}>
			<button type="button" className={"tl-btn tl-step" + (current !== "1" && shown !== "off" ? " on" : "")} data-testid="step-mode" data-step={current}
				aria-haspopup="menu" aria-expanded={open} aria-label={ko("Pose rhythm (on 1s / 2s / 3s)", "포즈 리듬 (1·2·3콤마)", "姿势节奏（一拍一/二/三）")} title={title}
				onClick={(event) => { setPlace(menuPlace(event.currentTarget)); setOpen((value) => !value); }}>
				{label.short}
			</button>
			{/* The dock is its own stacking context under the viewport canvas: the menu goes to the body, fixed above the button. */}
			{open && createPortal(
				<span className="tl-step-menu" role="menu" ref={menu} aria-label={ko("Pose rhythm", "포즈 리듬", "姿势节奏")} style={place}>
					{STEP_MODES.map((mode) => {
						const entry = LABELS[mode]();
						return (
							<button type="button" role="menuitemradio" key={mode} data-step-mode={mode} aria-checked={mode === current} title={entry.hint}
								onClick={() => { setStepMode(mode); setOpen(false); }}>
								<span className="tl-step-mark" aria-hidden="true">{mode === current ? "✓" : ""}</span>
								<span>{entry.name}</span>
							</button>
						);
					})}
				</span>,
				document.body,
			)}
		</span>
	);
}

/** Fixed placement just above the button, kept on screen. */
function menuPlace(anchor) {
	const rect = anchor?.getBoundingClientRect();
	if (!rect) return undefined;
	return { left: Math.max(8, Math.min(rect.left, window.innerWidth - 220)), bottom: Math.max(8, window.innerHeight - rect.top + 6) };
}
