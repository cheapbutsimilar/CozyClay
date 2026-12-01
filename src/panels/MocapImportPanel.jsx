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

// Motion mode, a character selected: a .bvh, .fbx or .glb file becomes its take (ROADMAP_FORK.md A1 / #12, #15). The
// file is picked or dropped on the card, read here (an .fbx / .glb through mocap/anim-file.js, imported on demand with
// its three.js loader), retargeted onto the character's rig and snapped to the floor (src/mocap/import-take.js); a
// file with several clips offers a choice, a trim keeps part of one. It installs like any raw take (motion.v4.install),
// so Undo brings the old take back. Service presets: ROADMAP_FORK.md §6-14.
const FORMATS = ["bvh", "fbx", "glb"];
const formatOf = (name) => FORMATS.find((ext) => String(name).toLowerCase().endsWith(`.${ext}`)) ?? null;
const problemText = (error) => {
	if (error?.code === "FORMAT") return ko("Choose a .bvh, .fbx or .glb file.", ".bvh, .fbx, .glb 파일을 골라 주세요.");
	if (error?.code === "UNMAPPED") return ko(`This file has no joint for: ${error.missing.join(", ")}.`, `이 파일에는 다음 관절이 없어요: ${error.missing.join(", ")}.`, `此文件缺少这些关节：${error.missing.join(", ")}。`);
	if (error?.code === "NO_RIG") return ko("Mocap plays on X Bot and Y Bot characters only.", "모캡은 X Bot, Y Bot 인물에만 넣을 수 있어요.", "动捕只能用于 X Bot 和 Y Bot 角色。");
	if (error?.code === "NO_SKELETON") return ko("This file has no skeleton to take motion from.", "이 파일에는 움직임을 가져올 뼈대가 없어요.");
	if (error?.code === "NO_CLIP") return ko("This file has a skeleton but no animation.", "이 파일에는 뼈대만 있고 애니메이션이 없어요.");
	if (error?.code === "UNREADABLE") { const f = error.format.toUpperCase(); return ko(`Not a readable ${f}: ${error.message}`, `읽을 수 없는 ${f}예요: ${error.message}`, `无法读取的 ${f}：${error.message}`); }
	if (error?.name === "BvhError") return ko(`Not a readable BVH (line ${error.line}): ${error.message}`, `읽을 수 없는 BVH예요 (${error.line}번째 줄): ${error.message}`, `无法读取的 BVH（第 ${error.line} 行）：${error.message}`);
	return error?.message ?? String(error);
};
const cm = (m) => (m * 100).toFixed(1);
const carriesFiles = (event) => Boolean(event.dataTransfer?.types?.includes("Files"));

export default function MocapImportPanel({ hidden, activeChar }) {
	const app = useContext(AppContext);
	const { setTlFrame, tlFrameCount } = useStudioShell();
	const input = useRef(null), reads = useRef(0);
	const [file, setFile] = useState(null), [clip, setClip] = useState(0), [trim, setTrim] = useState(null), [snap, setSnap] = useState(true);
	const [busy, setBusy] = useState(false), [reading, setReading] = useState(false), [over, setOver] = useState(false), [status, setStatus] = useState("");
	const model = activeChar?.model;
	const result = useMemo(() => {
		if (!file) return null;
		try { return mocapTake(file.format === "bvh" ? file.text : file.anim.bvh(clip), model, { trim, snap }); } catch (error) { return { error }; }
	}, [file, clip, model, trim, snap]);
	// the picker and a drop take one path; a later file wins over one still being read
	const read = async (picked) => {
		if (!picked) return;
		const format = formatOf(picked.name), ticket = (reads.current += 1);
		setStatus(""); setTrim(null); setClip(0);
		if (!format) { setFile(null); setStatus(problemText({ code: "FORMAT" })); return; }
		setReading(true);
		try {
			let next;
			if (format === "bvh") next = { name: picked.name, format, text: await picked.text() };
			else {
				const { readAnimFile } = await import("../mocap/anim-file.js");
				next = { name: picked.name, format, anim: await readAnimFile(await picked.arrayBuffer(), format) };
			}
			if (ticket === reads.current) setFile(next);
		} catch (error) {
			if (ticket === reads.current) { setFile(null); setStatus(problemText(Object.assign(error, { format }))); }
		} finally { if (ticket === reads.current) setReading(false); }
	};
	const pick = (event) => { const picked = event.target.files?.[0]; event.target.value = ""; void read(picked); };
	const drop = {
		onDragOver: (event) => { if (!carriesFiles(event)) return; event.preventDefault(); event.dataTransfer.dropEffect = "copy"; setOver(true); },
		onDragLeave: (event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOver(false); },
		onDrop: (event) => { if (!carriesFiles(event)) return; event.preventDefault(); event.stopPropagation(); setOver(false); void read(event.dataTransfer.files?.[0]); },
	};
	const report = result?.report, total = report?.totalFrames ?? 0, range = trim ?? [0, Math.max(0, total - 1)];
	const clips = file?.anim?.clips ?? [], keyFps = clips[clip]?.keyFps;
	const setRange = (index, value) => { const next = [...range]; next[index] = Math.max(0, Math.min(total - 1, Math.round(Number(value) || 0))); setTrim(next[0] <= next[1] ? next : [next[1], next[1]]); };
	const install = async () => {
		setBusy(true); setStatus("");
		try {
			await whenRigReady(activeChar.id);
			const raw = encodeRawTrack({ ...result.take, scale: bodyScale(activeChar) });
			const name = clips.length > 1 ? `${file.name} (${clips[clip].name})` : file.name;
			const receipt = await app.bus.run("motion.v4.install", { characterId: activeChar.id, raw, label: `Mocap: ${name}`.slice(0, 80) });
			if (!receipt?.ok) throw new Error(receipt?.message ?? "motion.v4.install failed");
			if (report.frames > tlFrameCount) await app.bus.run("shot.setTimeline", { frameCount: report.frames });
			setTlFrame?.(0);
			const done = ko(`${name} installed: ${report.frames} frames. Press Space to play.`, `${name}을(를) 넣었어요: ${report.frames}프레임. Space로 재생하세요.`, `已添加 ${name}：${report.frames} 帧。按空格播放。`);
			setStatus(done); app?.notify?.(done);
		} catch (error) { setStatus(problemText(error)); } finally { setBusy(false); }
	};
	const slide = report ? Math.max(report.slide.left.max, report.slide.right.max) : 0;
	return (
		<Foldout hidden={hidden} title={ko("Mocap import (.bvh .fbx .glb)", "모캡 가져오기 (.bvh .fbx .glb)")}>
			<div className="mocap-import v2-details-panel" data-fid="mocap_import" data-testid="mocap-drop" data-over={over || undefined} {...drop}>
				<p className="inspector-hint">{ko("Load or drop a BVH, FBX or GLB animation: it is fitted to this character and replaces the current take. Undo brings it back.", "BVH, FBX, GLB 애니메이션을 불러오거나 여기에 끌어놓으면 이 인물에 맞춰 지금 테이크를 바꿔요. 실행 취소로 되돌릴 수 있어요.")}</p>
				<button type="button" className="btn ghost full" data-testid="mocap-pick" disabled={busy || reading} aria-busy={reading} onClick={() => input.current?.click()}>
					{reading ? ko("Reading…", "읽는 중…") : file ? ko("Load another file…", "다른 파일 불러오기…") : ko("Load mocap file…", "모캡 파일 불러오기…")}
				</button>
				<input ref={input} type="file" hidden accept=".bvh,.fbx,.glb" data-testid="mocap-file" onChange={pick} />
				{result?.error && <p className="inspector-hint" role="alert" data-testid="mocap-error">{problemText(result.error)}</p>}
				{clips.length > 1 && <label className="mocap-clip">{ko("Clip", "클립")}
					<select data-testid="mocap-clip" value={clip} onChange={(event) => { setClip(Number(event.target.value)); setTrim(null); }}>
						{clips.map((entry, index) => <option key={index} value={index}>{`${entry.name} · ${entry.seconds} s`}</option>)}
					</select>
				</label>}
				{report && <>
					<dl className="mocap-summary" data-testid="mocap-summary">
						<dt>{ko("File", "파일", "文件")}</dt><dd>{file.name}</dd>
						<dt>{ko("Source", "원본", "源")}</dt><dd>{file.format === "bvh"
							? ko(`${total} frames at ${report.sourceFps} fps`, `${total}프레임, ${report.sourceFps} fps`, `${total} 帧，${report.sourceFps} fps`)
							: ko(`${total} frames sampled at 24 fps${keyFps ? ` (keys at ${keyFps} fps)` : ""}`, `24 fps로 뽑은 ${total}프레임${keyFps ? ` (키 ${keyFps} fps)` : ""}`, `以 24 fps 采样 ${total} 帧${keyFps ? `（关键帧 ${keyFps} fps）` : ""}`)}</dd>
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
