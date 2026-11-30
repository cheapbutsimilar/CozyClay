// Export → Camera prompts (txt + json): every shot's Seedance 2.5 camera prompt, text-only and with the shot's
// reference clip, in one text file and one JSON file (fork A7). Its own file so the menu bar stays short.
import { ko } from "../locale.js";
import { saveExport } from "../export-workspace.js";
import { useStudioShell } from "./studio-shell-context.js";
import { cameraPromptFiles } from "./camera-prompt-export.js";

export default function CameraPromptMenuItem({ disabled, onDone }) {
	const shell = useStudioShell();
	async function run() {
		onDone?.();
		const { records, files } = cameraPromptFiles(shell, shell.shots ?? []);
		if (!records.length) return shell.setToast(ko("No shot has a camera to describe yet", "아직 카메라를 설명할 샷이 없어요", "还没有可描述摄影机的镜头"));
		try {
			for (const file of files) await saveExport(file.blob, file.name);
			shell.setToast(ko(`Camera prompts saved · ${records.length} shots`, `카메라 프롬프트 저장됨 · 샷 ${records.length}개`, `摄影机提示词已保存 · ${records.length} 个镜头`));
		} catch (error) {
			shell.setToast(error?.message || String(error));
		}
	}
	return (
		<button type="button" role="menuitem" className="menubar-item" data-testid="export-camera-prompts" disabled={disabled}
			title={ko("Each shot's camera move, lens and frame as an English Seedance 2.5 prompt, with and without its reference clip", "샷마다 카메라 무빙·렌즈·화면비를 시댄스 2.5용 영문 프롬프트로 (레퍼런스 클립 사용/미사용 두 가지)")}
			onClick={() => void run()}>
			<span className="menubar-item-label">{ko("Camera prompts (txt)", "카메라 프롬프트 (txt)")}</span>
		</button>
	);
}
