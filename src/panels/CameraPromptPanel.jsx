// Camera prompt card (ROADMAP_FORK.md A7): the selected shot's camera move, lens and frame as an English Seedance 2.5
// prompt, rebuilt whenever the shot, its keys, the lens or the ratio change. Two modes: "text" describes the camera
// for a text-only generation; "reference" leaves the camera to the shot's reference clip (seedance-camera-control).
// The prompt stays English (it is model input); the card around it follows the UI language.
import { useState } from "react";
import Foldout from "./Foldout.jsx";
import { ko } from "../locale.js";
import { useStudioShell } from "../shell/studio-shell-context.js";
import { saveExport } from "../export-workspace.js";
import { buildCameraPrompt } from "../camera-prompt.js";
import { copyText, shotCameraPromptRecord } from "../shell/camera-prompt-export.js";
import { cameraMoveLabelKo } from "../stage-labels-ko.js";
import "./camera-prompt.css";

const slug = (name) => String(name ?? "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "shot";

export default function CameraPromptPanel({ isCameraSelection, activeShot }) {
	const shell = useStudioShell();
	const [mode, setMode] = useState("text");
	const { setToast } = shell;
	// Read on every render: a new key, lens, ratio, shot or subject position is a new prompt (a handful of samples).
	const record = shotCameraPromptRecord(shell, activeShot);
	const prompt = record ? buildCameraPrompt(record, mode) : null;
	async function copy() {
		const done = await copyText(prompt.text);
		setToast(done ? ko("Camera prompt copied", "카메라 프롬프트를 복사했어요", "已复制摄影机提示词") : ko("Could not reach the clipboard; select the text and copy it", "클립보드에 접근하지 못했어요. 텍스트를 선택해 복사하세요", "无法访问剪贴板；请选中文本后复制"));
	}
	async function save() {
		try {
			await saveExport(new Blob([`${prompt.text}\n`], { type: "text/plain" }), `${slug(record.shot)}-camera-prompt-${mode}.txt`);
			setToast(ko("Camera prompt saved", "카메라 프롬프트 저장됨", "摄影机提示词已保存"));
		} catch (error) {
			setToast(error?.message || String(error));
		}
	}
	const warning = prompt?.warnings.find((entry) => entry.code === "reference-length");
	return (
		<Foldout hidden={!isCameraSelection} title={ko("Camera prompt", "카메라 프롬프트")}>
			{!record ? (
				<p className="inspector-hint v2-details-hint">{ko("Select a Shot block to write its camera as a Seedance prompt.", "샷 블록을 선택하면 카메라를 시댄스 프롬프트로 적어 줍니다.")}</p>
			) : (<>
				<div className="camera-prompt-modes" role="radiogroup" aria-label={ko("Prompt mode", "프롬프트 모드")}>
					<button type="button" role="radio" className="btn" data-prompt-mode="text" aria-checked={mode === "text"} onClick={() => setMode("text")}
						title={ko("Describe the camera in words, for a generation without a reference clip", "레퍼런스 클립 없이 생성할 때: 카메라를 글로 설명")}>{ko("Text only", "텍스트만")}</button>
					<button type="button" role="radio" className="btn" data-prompt-mode="reference" aria-checked={mode === "reference"} onClick={() => setMode("reference")}
						title={ko("With the shot's reference clip as @vid1: the clip carries the camera, so the words do not describe it again", "샷의 레퍼런스 클립을 @vid1로 붙일 때: 카메라는 클립이 전달하므로 글로 다시 설명하지 않음")}>{ko("With reference clip", "레퍼런스 클립")}</button>
				</div>
				<textarea className="camera-prompt-text" data-testid="camera-prompt-text" readOnly rows={8} value={prompt.text} aria-label={ko("Seedance 2.5 camera prompt", "시댄스 2.5 카메라 프롬프트")} />
				<p className="inspector-hint v2-details-hint" data-testid="camera-prompt-facts">
					{record.moves.length ? record.moves.map((move) => cameraMoveLabelKo(move.label)).join(" → ") : ko("Static", "고정")} · {record.lens.startMm ? `${record.lens.startMm}mm` : "—"} · {record.aspect} · {record.durationS.toFixed(1)}s
				</p>
				{warning && <p className="inspector-hint" role="note" data-testid="camera-prompt-warning">{ko(`Reference clips hold best at ${warning.min}-${warning.max} s; this shot is ${warning.durationS.toFixed(1)} s`, `레퍼런스 클립은 ${warning.min}-${warning.max}초가 가장 안정적이에요. 이 샷은 ${warning.durationS.toFixed(1)}초입니다`, `参考片段在 ${warning.min}-${warning.max} 秒最稳定；此镜头为 ${warning.durationS.toFixed(1)} 秒`)}</p>}
				<div className="v2-details-grid-2">
					<button type="button" className="btn" data-testid="camera-prompt-copy" onClick={() => void copy()}>{ko("Copy", "복사")}</button>
					<button type="button" className="btn" data-testid="camera-prompt-save" onClick={() => void save()}>{ko("Save .txt", ".txt 저장")}</button>
				</div>
				<p className="inspector-hint v2-details-hint">{ko("The prompt stays in English for the model. Every shot at once: File › Export › Camera prompts.", "프롬프트는 모델 입력이라 영어로 둡니다. 모든 샷을 한 번에: 파일 › 내보내기 › 카메라 프롬프트.")}</p>
			</>)}
		</Foldout>
	);
}
