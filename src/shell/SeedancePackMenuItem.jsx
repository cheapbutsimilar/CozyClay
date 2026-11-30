// Export → Seedance shot pack (zip): the shot under the playhead as one ZIP of RGB / depth / normal mp4, first and last
// frames, the Seedance camera prompt and the shot recipe (fork A4, seedance-pack-export.js). Its own file so the menu
// bar stays short.
import { ko } from "../locale.js";
import { useStudioShell } from "./studio-shell-context.js";
import { exportSeedancePack } from "./seedance-pack-export.js";

const STAGES = {
	frames: () => ko("Seedance pack: beauty clip and end frames…", "시댄스 팩: RGB 클립과 첫/끝 프레임…", "Seedance 镜头包：RGB 片段与首尾帧…"),
	depth: () => ko("Seedance pack: depth pass…", "시댄스 팩: 뎁스 패스…", "Seedance 镜头包：深度通道…"),
	normal: () => ko("Seedance pack: normal pass…", "시댄스 팩: 노멀 패스…", "Seedance 镜头包：法线通道…"),
	archive: () => ko("Seedance pack: writing the ZIP…", "시댄스 팩: ZIP 쓰는 중…", "Seedance 镜头包：正在写入 ZIP…"),
};

export default function SeedancePackMenuItem({ disabled, onDone }) {
	const shell = useStudioShell();
	async function run() {
		onDone?.();
		try {
			const result = await exportSeedancePack(shell, (stage) => shell.setToast(STAGES[stage]()));
			if (result) shell.setToast(ko(`${result.name} exported · ${result.files} files`, `${result.name} 내보냄 · 파일 ${result.files}개`, `已导出 ${result.name} · ${result.files} 个文件`));
		} catch (error) {
			if (error?.name !== "AbortError") shell.setToast(error?.message || String(error));
		}
	}
	return (
		<button type="button" role="menuitem" className="menubar-item" data-testid="export-seedance-pack" disabled={disabled}
			title={ko("The shot under the playhead as one ZIP for Seedance 2.5: RGB, depth and normal mp4, first and last frames, the camera prompt and the shot recipe", "재생 헤드의 샷을 시댄스 2.5용 ZIP 하나로: RGB·뎁스·노멀 mp4, 첫/끝 프레임, 카메라 프롬프트, 샷 레시피", "将播放头所在镜头打包为一个 Seedance 2.5 ZIP：RGB、深度、法线 mp4，首尾帧，摄影机提示词和镜头配方")}
			onClick={() => void run()}>
			<span className="menubar-item-label">{ko("Seedance shot pack (zip)", "시댄스 샷 팩 (zip)", "Seedance 镜头包 (zip)")}</span>
		</button>
	);
}
