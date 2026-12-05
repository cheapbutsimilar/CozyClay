// Export > Seedance shot pack (ROADMAP_FORK.md A4): render the shot under the playhead three ways through the existing
// export pipeline and save one ZIP (seedance-pack.js); the live export_shot_pack command renders a named shot the same
// way and hands the ZIP to the MCP server instead (seedance-pack-live.js, #33). Nothing here renders on its own:
// - the keyframe pack (App buildShotKeyframePack) gives the beauty clip, the first and last frames and camera.json;
// - exportShotVideo (runShotExport) with passKind "depth" / "normal" gives the passes, frame for frame through the same rig;
// - the A7 prompt record and the A8 recipe come from the shot as it is;
// - the reference sheets of the slots the shot uses come from the asset store (sheet-pack-files.js), as refs/.
// Each render takes the shared export lock and shows its own progress in the status bar; the A5 pose rhythm and the A2
// handheld drift apply to all three, because they live where every frame is sampled.
import { ko } from "../locale.js";
import { saveExport } from "../export-workspace.js";
import { SHOT_ASPECT_PRESETS } from "../stage-startup-defaults.js";
import { buildSeedancePack } from "../seedance-pack.js";
import { captureRecipe } from "../shot-recipe.js";
import { stepMode } from "../stepping-store.js";
import { shotCameraPromptRecord } from "./camera-prompt-export.js";
import { shotSheetFiles } from "./sheet-pack-files.js";

const bytesOf = async (blob) => new Uint8Array(await blob.arrayBuffer());
const extOf = (mimeType) => (mimeType === "video/webm" ? "webm" : "mp4");
const named = (entries, suffix) => entries.find((entry) => entry.name.endsWith(suffix)) ?? null;

/**
 * Render one shot's pack through the export pipeline, without saving it: the shot under the playhead, or `shotId`.
 * @param {object} shell  the studio shell snapshot (studio-shell-context.js)
 * @param {{ shotId?: string|null, onStage?: (stage: string) => void }} [options]  stages: "frames" | "depth" | "normal" | "archive"
 * @returns {Promise<object|{ refusal: "no-shots"|"no-shot"|"no-camera"|"no-render" }>} buildSeedancePack's pack, or why there is none
 */
export async function renderSeedancePack(shell, { shotId = null, onStage = () => {} } = {}) {
	const live = shell.appContext.live.state;
	if (!live.shots?.length) return { refusal: "no-shots" };
	if (shotId !== null && !live.shots.some((entry) => entry.id === shotId)) return { refusal: "no-shot" };
	const index = live.shotIndexForPack(shotId), shot = live.shots[index];
	// the prompt needs a camera to read: refuse before anything renders
	const promptRecord = shotCameraPromptRecord(shell, shot);
	if (!promptRecord) return { refusal: "no-camera" };
	// exportShotVideo with a shotId renders exactly that shot's frames (domains/shots.js), behind the shared export lock
	const pass = (passKind) => live.exportShotVideo({ shotId: shot.id, download: false, passKind, ...(passKind === "depth" ? { depthCurve: "log" } : {}) });
	onStage("frames");
	const keyframe = await live.buildShotKeyframePack(shot, index);
	if (!keyframe) return { refusal: "no-render" };
	onStage("depth");
	const depth = await pass("depth");
	onStage("normal");
	const normal = await pass("normal");
	if (!depth?.blob || !normal?.blob) return { refusal: "no-render" };
	onStage("archive");
	const clip = named(keyframe.entries, "/clip.mp4") ?? named(keyframe.entries, "/clip.webm");
	const cameraEntry = named(keyframe.entries, "/camera.json");
	const output = SHOT_ASPECT_PRESETS[shell.shotAspectKey] ?? SHOT_ASPECT_PRESETS["16:9"];
	const motionOf = (entry) => (entry.id === shell.activeChar?.id ? shell.motion : entry.sessionMotion) ?? null;
	const recipe = captureRecipe({
		shot, name: shot.name, guideMode: shell.guideMode, characters: shell.characters, objects: shell.sceneObjects, motionOf,
		stage: { shotAspect: shell.shotAspectKey, sensorId: shell.shot?.sensorId, keyLight: shell.keyLight, lighting: shell.lighting, cameraPresetId: shell.cameraPresetId },
	});
	return buildSeedancePack({
		shot, index, fps: shell.tlFps || 24, aspect: shell.shotAspectKey ?? "16:9",
		size: { width: Math.floor(output.width / 2) * 2, height: Math.floor(output.height / 2) * 2 },
		rgb: {
			first: named(keyframe.entries, "/first.png").data,
			last: named(keyframe.entries, "/last.png")?.data ?? null,
			clip: { data: clip.data, ext: clip.name.endsWith(".webm") ? "webm" : "mp4" },
		},
		depth: { data: await bytesOf(depth.blob), ext: extOf(depth.mimeType) },
		normal: { data: await bytesOf(normal.blob), ext: extOf(normal.mimeType) },
		camera: cameraEntry ? JSON.parse(typeof cameraEntry.data === "string" ? cameraEntry.data : new TextDecoder().decode(cameraEntry.data)) : {},
		promptRecord, recipe, stepMode: stepMode(),
		sheets: await shotSheetFiles({ shot, characters: shell.characters, objects: shell.sceneObjects }),
	});
}

/**
 * Build and save the pack of the shot under the playhead.
 * @param {object} shell  the studio shell snapshot (studio-shell-context.js)
 * @param {(stage: string) => void} [onStage]  "frames" | "depth" | "normal" | "archive"
 * @returns {Promise<{ name: string, files: number, manifest: object }|null>} null when there is nothing to pack
 */
export async function exportSeedancePack(shell, onStage = () => {}) {
	const pack = await renderSeedancePack(shell, { onStage });
	if (pack.refusal === "no-shots") shell.setToast(ko("Add a shot before exporting a Seedance shot pack", "시댄스 샷 팩을 내보내려면 샷을 추가하세요", "导出 Seedance 镜头包前请先添加镜头"));
	if (pack.refusal === "no-camera") shell.setToast(ko("Key the shot's camera first (the pack's prompt describes it)", "먼저 샷 카메라에 키를 넣으세요 (팩의 프롬프트가 카메라를 설명합니다)", "请先为镜头摄影机设置关键帧（镜头包的提示词会描述它）"));
	if (pack.refusal) return null;
	await saveExport(new Blob([pack.bytes], { type: "application/zip" }), pack.name);
	return { name: pack.name, files: pack.entries.length, manifest: pack.manifest };
}
