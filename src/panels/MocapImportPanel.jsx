import { useContext, useMemo, useRef, useState } from "react";
import Foldout from "./Foldout.jsx";
import { AppContext } from "../app-context.js";
import { ko } from "../locale.js";
import { useStudioShell } from "../shell/studio-shell-context.js";
import { whenRigReady } from "../rig-ready.js";
import { mocapTake } from "../mocap/import-take.js";
import { encodeRawTrack } from "../motion-v4/track/codec.js";
import { bodyScale } from "../lowvis/studio/figure.js";
import "./mocap-import.css";

// Motion mode, a character selected: a .bvh file becomes its take (ROADMAP_FORK.md A1 / #12). The file is read here,
// retargeted onto the character's rig and snapped to the floor (src/mocap/import-take.js); a trim keeps part of it.
// It installs like any raw take (motion.v4.install), so Undo brings the old take back. FBX and service presets: §6.
const problemText = (error) => {
	if (error?.code === "UNMAPPED") return ko(`This file has no joint for: ${error.missing.join(", ")}.`, `이 파일에는 다음 관절이 없어요: ${error.missing.join(", ")}.`, `此文件缺少这些关节：${error.missing.join(", ")}。`);
	if (error?.code === "NO_RIG") return ko("Mocap plays on X Bot and Y Bot characters only.", "모캡은 X Bot, Y Bot 인물에만 넣을 수 있어요.", "动捕只能用于 X Bot 和 Y Bot 角色。");
	if (error?.name === "BvhError") return ko(`Not a readable BVH (line ${error.line}): ${error.message}`, `읽을 수 없는 BVH예요 (${error.line}번째 줄): ${error.message}`, `无法读取的 BVH（第 ${error.line} 行）：${error.message}`);
	return error?.message ?? String(error);
};
const cm = (m) => (m * 100).toFixed(1);

export default function MocapImportPanel({ hidden, activeChar }) {
	const app = useContext(AppContext);
	const { setTlFrame, tlFrameCount } = useStudioShell();
	const input = useRef(null);
	const [file, setFile] = useState(null), [trim, setTrim] = useState(null), [snap, setSnap] = useState(true);
	const [busy, setBusy] = useState(false), [status, setStatus] = useState("");
	const model = activeChar?.model;
	const result = useMemo(() => {
		if (!file) return null;
		try { return mocapTake(file.text, model, { trim, snap }); } catch (error) { return { error }; }
	}, [file, model, trim, snap]);
	const load = async (event) => {
		const picked = event.target.files?.[0];
		event.target.value = "";
		if (!picked) return;
		setFile({ name: picked.name, text: await picked.text() }); setTrim(null); setStatus("");
	};
	const report = result?.report, total = report?.totalFrames ?? 0, range = trim ?? [0, Math.max(0, total - 1)];
	const setRange = (index, value) => { const next = [...range]; next[index] = Math.max(0, Math.min(total - 1, Math.round(Number(value) || 0))); setTrim(next[0] <= next[1] ? next : [next[1], next[1]]); };
	const install = async () => {
		setBusy(true); setStatus("");
		try {
			await whenRigReady(activeChar.id);
			const raw = encodeRawTrack({ ...result.take, scale: bodyScale(activeChar) });
			const receipt = await app.bus.run("motion.v4.install", { characterId: activeChar.id, raw, label: `Mocap: ${file.name}`.slice(0, 80) });
			if (!receipt?.ok) throw new Error(receipt?.message ?? "motion.v4.install failed");
			if (report.frames > tlFrameCount) await app.bus.run("shot.setTimeline", { frameCount: report.frames });
			setTlFrame?.(0);
			const done = ko(`${file.name} installed: ${report.frames} frames. Press Space to play.`, `${file.name}을(를) 넣었어요: ${report.frames}프레임. Space로 재생하세요.`, `已添加 ${file.name}：${report.frames} 帧。按空格播放。`);
			setStatus(done); app?.notify?.(done);
		} catch (error) { setStatus(problemText(error)); } finally { setBusy(false); }
	};
	const slide = report ? Math.max(report.slide.left.max, report.slide.right.max) : 0;
	return (
		<Foldout hidden={hidden} title={ko("Mocap import (.bvh)", "모캡 가져오기 (.bvh)", "导入动捕 (.bvh)")}>
			<div className="mocap-import v2-details-panel" data-fid="mocap_import">
				<p className="inspector-hint">{ko("Load a BVH file: it is fitted to this character and replaces the current take. Undo brings it back.", "BVH 파일을 불러오면 이 인물에 맞춰 지금 테이크를 바꿔요. 실행 취소로 되돌릴 수 있어요.", "载入 BVH 文件：它会适配到此角色并替换当前动作。撤销可以恢复。")}</p>
				<button type="button" className="btn ghost full" data-testid="mocap-pick" disabled={busy} onClick={() => input.current?.click()}>{file ? ko("Load another BVH…", "다른 BVH 불러오기…", "载入其他 BVH…") : ko("Load BVH…", "BVH 불러오기…", "载入 BVH…")}</button>
				<input ref={input} type="file" hidden accept=".bvh" data-testid="mocap-file" onChange={load} />
				{result?.error && <p className="inspector-hint" role="alert" data-testid="mocap-error">{problemText(result.error)}</p>}
				{report && <>
					<dl className="mocap-summary" data-testid="mocap-summary">
						<dt>{ko("File", "파일", "文件")}</dt><dd>{file.name}</dd>
						<dt>{ko("Source", "원본", "源")}</dt><dd>{ko(`${total} frames at ${report.sourceFps} fps`, `${total}프레임, ${report.sourceFps} fps`, `${total} 帧，${report.sourceFps} fps`)}</dd>
						<dt>{ko("Take", "테이크", "动作")}</dt><dd>{ko(`${report.frames} frames at 24 fps (${report.seconds} s)`, `${report.frames}프레임, 24 fps (${report.seconds}초)`, `${report.frames} 帧，24 fps（${report.seconds} 秒）`)}</dd>
						<dt>{ko("Bones", "뼈대", "骨骼")}</dt><dd>{ko(`${Object.keys(report.map).length} mapped (${report.preset})`, `${Object.keys(report.map).length}개 연결 (${report.preset})`, `已映射 ${Object.keys(report.map).length} 个（${report.preset}）`)}</dd>
						<dt>{ko("Floor", "바닥", "地面")}</dt><dd>{snap ? ko(`moved ${cm(report.offset)} cm to the floor`, `바닥에 맞춰 ${cm(report.offset)} cm 이동`, `贴地移动 ${cm(report.offset)} cm`) : ko("as in the file", "파일 그대로", "保持文件原样")}</dd>
						<dt>{ko("Foot slide", "발 미끄러짐", "脚步滑动")}</dt><dd data-slide-ok={slide <= 0.05}>{ko(`${cm(slide)} cm/frame at most`, `프레임당 최대 ${cm(slide)} cm`, `每帧最多 ${cm(slide)} cm`)}</dd>
					</dl>
					<div className="mocap-trim">
						<label>{ko("From frame", "시작 프레임", "起始帧")} <input type="number" data-testid="mocap-trim-start" min={0} max={total - 1} value={range[0]} onChange={(event) => setRange(0, event.target.value)} /></label>
						<label>{ko("to", "끝", "至")} <input type="number" data-testid="mocap-trim-end" min={0} max={total - 1} value={range[1]} onChange={(event) => setRange(1, event.target.value)} /></label>
					</div>
					<label className="check details-toggle-row">
						<span>{ko("Snap feet to the floor", "발을 바닥에 맞추기", "脚贴地面")}</span>
						<input type="checkbox" data-testid="mocap-snap" checked={snap} onChange={(event) => setSnap(event.target.checked)} />
					</label>
					<button type="button" className="btn primary full" data-testid="mocap-install" disabled={busy} aria-busy={busy} onClick={install}>{busy ? ko("Installing…", "넣는 중…", "添加中…") : ko("Install on this character", "이 인물에 넣기", "添加到此角色")}</button>
				</>}
				{status && <p className="inspector-hint" role="status">{status}</p>}
			</div>
		</Foldout>
	);
}
