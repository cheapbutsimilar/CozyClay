// Shot recipe card (ROADMAP_FORK.md A8): save the selected shot's camera move, lens, frame and lights as a
// `.recipe.json`, or lay a recipe file onto the shot (or onto a new shot). The recipe logic is pure
// (shot-recipe.js, shot-recipe-apply.js); this card only reads the shell snapshot and writes through the bus.
import { useRef, useState } from "react";
import Foldout from "./Foldout.jsx";
import { ko } from "../locale.js";
import { Field } from "../ui.jsx";
import { useStudioShell } from "../shell/studio-shell-context.js";
import { saveExport } from "../export-workspace.js";
import { captureRecipe, parseRecipe, recipeFileName, serializeRecipe } from "../shot-recipe.js";
import { RECIPE_PARTS, planRecipeApply, shotsWithRecipe } from "../shot-recipe-apply.js";

const PART_LABELS = { camera: () => ko("Camera move + lens", "카메라 동선 + 렌즈"), frame: () => ko("Aspect, sensor + guides", "비율·센서·가이드"), lights: () => ko("Lights", "조명") };

/** One note from planRecipeApply in the UI language. */
function noteText(note) {
	switch (note.code) {
		case "retimed": return ko(`Keys respaced from ${note.from} to ${note.to} frames`, `키 간격을 ${note.from}프레임에서 ${note.to}프레임으로 맞춤`, `关键帧间距从 ${note.from} 帧调整为 ${note.to} 帧`);
		case "lens-clamped": return ko(`${Math.round(note.focalMm)} mm is outside this filmback's lens range; held at the nearest edge`, `${Math.round(note.focalMm)}mm는 이 필름백의 렌즈 범위 밖이라 가장 가까운 끝값으로 맞춤`, `${Math.round(note.focalMm)}mm 超出此胶片画幅的镜头范围，已取最近的极限值`);
		case "keys-merged": return ko(`Two keys landed on frame ${note.frame}; the later one was kept`, `키 두 개가 ${note.frame}프레임에 겹쳐 뒤의 키를 남김`, `两个关键帧落在第 ${note.frame} 帧，保留了后一个`);
		case "cast-missing": return ko(`No "${note.name}" in this scene (${note.role}); left out`, `이 장면에 "${note.name}"이(가) 없어 뺌 (${note.role})`, `此场景中没有“${note.name}”（${note.role}），已略过`);
		case "hdr-dropped": return ko("The recipe's loaded HDR file is not in this project; the look's own sky is used", "레시피의 HDR 파일이 이 프로젝트에 없어 조명 룩의 하늘을 씀", "此项目中没有配方加载的 HDR 文件，改用该光照的天空");
		case "motion-matches": return ko(`${note.name}: the take matches the recipe's length`, `${note.name}: 테이크 길이가 레시피와 같음`, `${note.name}：动作长度与配方一致`);
		case "motion-differs": return ko(`${note.name}: the take differs from the recipe's (motion is not changed)`, `${note.name}: 테이크가 레시피와 다름 (모션은 바꾸지 않음)`, `${note.name}：动作与配方不同（不会修改动作）`);
		case "motion-missing": return ko(`${note.name}: no take here (motion is a reference only)`, `${note.name}: 테이크 없음 (모션은 참조로만 저장됨)`, `${note.name}：此处没有动作（动作仅作参考）`);
		case "motion-cast-missing": return ko(`${note.name}: not in this scene (motion reference)`, `${note.name}: 이 장면에 없음 (모션 참조)`, `${note.name}：不在此场景中（动作参考）`);
		default: return note.code;
	}
}

export default function ShotRecipePanel({ isCameraSelection, activeShot }) {
	const { runStudioAction, characters, sceneObjects, keyLight, lighting, guideMode, shotAspectKey, filmback, cameraPresetId,
		activeChar, motion, appContext, setToast } = useStudioShell();
	const fileRef = useRef(null);
	const [name, setName] = useState("");
	const [loaded, setLoaded] = useState(null);
	const [parts, setParts] = useState(() => new Set(RECIPE_PARTS));
	const [notes, setNotes] = useState([]);
	const stage = { shotAspect: shotAspectKey, sensorId: filmback?.sensorId, keyLight, lighting, cameraPresetId };
	const motionOf = (entry) => (entry.id === activeChar?.id ? motion : entry.sessionMotion) ?? null;
	const cast = { characters, objects: sceneObjects, motionOf };

	async function save() {
		if (!activeShot) return;
		const recipe = captureRecipe({ shot: activeShot, stage, name: name.trim() || activeShot.name, guideMode, ...cast });
		try {
			await saveExport(new Blob([serializeRecipe(recipe)], { type: "application/json" }), recipeFileName(recipe.name));
			setToast(ko(`Recipe saved · ${recipe.camera.keys.length} keys`, `레시피 저장됨 · 키 ${recipe.camera.keys.length}개`, `配方已保存 · ${recipe.camera.keys.length} 个关键帧`));
		} catch (error) {
			setToast(error?.message || String(error));
		}
	}

	async function load(event) {
		const file = event.target.files?.[0];
		event.target.value = "";
		if (!file) return;
		const result = parseRecipe(await file.text());
		setNotes([]);
		setLoaded(result.ok ? { file: file.name, recipe: result.recipe } : { file: file.name, errors: result.errors });
	}

	function apply(asNewShot) {
		const shotOwner = appContext.storeDomain("shot");
		let target = activeShot;
		if (asNewShot) {
			const before = new Set(shotOwner.read().map((entry) => entry.id));
			if (!runStudioAction("shot.create")) return;
			target = shotOwner.read().find((entry) => !before.has(entry.id));
			// the new shot takes the recipe's length when the free time allows it; otherwise its keys are respaced
			if (target) runStudioAction("shot.setRange", { shotId: target.id, range: { startFrame: target.startFrame, endFrameExclusive: target.startFrame + loaded.recipe.camera.durationFrames } });
			target = shotOwner.read().find((entry) => entry.id === target?.id);
		}
		if (!target) return;
		const plan = planRecipeApply(loaded.recipe, { shot: target, stage, ...cast, parts: [...parts] });
		// The frame first: the keys' fields of view were worked out on the filmback the stage is about to have.
		if (plan.stage) runStudioAction("stage.set", plan.stage);
		if (plan.shot) runStudioAction("shot.replace", { shots: shotsWithRecipe(shotOwner.read(), target.id, plan.shot) });
		if (plan.guideMode) runStudioAction("view.setGuideMode", { mode: plan.guideMode });
		if (asNewShot) runStudioAction("view.select", { shotId: target.id });
		setNotes(plan.notes);
		setToast(ko(`Applied recipe "${loaded.recipe.name}" to ${target.name}`, `레시피 "${loaded.recipe.name}"을(를) ${target.name}에 적용함`, `已将配方“${loaded.recipe.name}”应用到 ${target.name}`));
	}

	const recipe = loaded?.recipe;
	const togglePart = (part) => setParts((current) => { const next = new Set(current); if (next.has(part)) next.delete(part); else next.add(part); return next; });
	return (
		<Foldout hidden={!isCameraSelection} title={ko("Shot recipe", "샷 레시피")}>
			<p className="inspector-hint v2-details-hint">{ko("Save this shot's camera move, lens, frame and lights as one file, or lay a recipe onto a shot.", "이 샷의 카메라 동선·렌즈·화면·조명을 파일 하나로 저장하거나, 레시피를 샷에 적용합니다.")}</p>
			<Field label={ko("Recipe name", "레시피 이름")}>
				<input type="text" data-testid="recipe-name" maxLength={120} value={name} placeholder={activeShot?.name ?? ""} disabled={!activeShot} onChange={(event) => setName(event.target.value)} />
			</Field>
			<div className="v2-details-grid-2">
				<button type="button" className="btn" data-testid="recipe-save" disabled={!activeShot}
					title={activeShot ? ko("Save as .recipe.json", ".recipe.json으로 저장") : ko("Select a Shot block first", "먼저 샷 블록을 선택하세요")}
					onClick={() => void save()}>{ko("Save recipe", "레시피 저장")}</button>
				<button type="button" className="btn" data-testid="recipe-load" onClick={() => fileRef.current?.click()}>{ko("Load recipe…", "레시피 불러오기…")}</button>
			</div>
			<input ref={fileRef} type="file" hidden data-testid="recipe-file" accept=".json,application/json" onChange={(event) => void load(event)} />
			{loaded?.errors && (
				<div className="inspector-hint" role="alert" data-testid="recipe-errors">
					<strong>{ko(`${loaded.file} is not a recipe this build can read:`, `${loaded.file}은(는) 이 버전이 읽을 수 있는 레시피가 아닙니다:`, `${loaded.file} 不是此版本可读取的配方：`)}</strong>
					<ul>{loaded.errors.slice(0, 6).map((error) => <li key={error.path + error.message}><code>{error.path}</code> {error.message}</li>)}</ul>
				</div>
			)}
			{recipe && (
				<div data-testid="recipe-loaded">
					<div className="readout v2-details-readout">
						<span><small>{ko("Recipe", "레시피")}</small> {recipe.name}</span>
						<span><small>{ko("Length", "길이")}</small> {recipe.camera.durationFrames}f · {recipe.camera.keys.length} {ko("keys", "키")}</span>
						{recipe.camera.lens && <span><small>{ko("Lens", "렌즈")}</small> {Math.round(recipe.camera.lens.focalMm)} mm</span>}
						{recipe.camera.aspect && <span><small>{ko("Aspect", "비율")}</small> {recipe.camera.aspect}</span>}
					</div>
					{RECIPE_PARTS.map((part) => (
						<label key={part} className="inspector-check">
							<input type="checkbox" data-recipe-part={part} checked={parts.has(part)} onChange={() => togglePart(part)} /> {PART_LABELS[part]()}
						</label>
					))}
					<div className="v2-details-grid-2">
						<button type="button" className="btn" data-testid="recipe-apply" disabled={!activeShot || !parts.size}
							title={activeShot ? ko("Overwrite the selected shot", "선택한 샷에 덮어쓰기") : ko("Select a Shot block first", "먼저 샷 블록을 선택하세요")}
							onClick={() => apply(false)}>{ko("Apply to this shot", "이 샷에 적용")}</button>
						<button type="button" className="btn" data-testid="recipe-apply-new" disabled={!parts.size} onClick={() => apply(true)}>{ko("Apply as new shot", "새 샷으로 적용")}</button>
					</div>
					<p className="inspector-hint">{ko("Undo takes the shot and the stage back as two steps.", "실행 취소는 샷과 스테이지를 두 단계로 되돌립니다.")}</p>
				</div>
			)}
			{notes.length > 0 && <ul className="inspector-hint" data-testid="recipe-notes">{notes.map((note, index) => <li key={index}>{noteText(note)}</li>)}</ul>}
		</Foldout>
	);
}
