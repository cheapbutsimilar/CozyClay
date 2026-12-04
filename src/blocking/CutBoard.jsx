// The cut board: the scene's cut cameras as cards. A click on a card switches
// the viewport to that camera; the card shows its lens, both fields of view and
// the frame's aspect, and carries rename, duplicate, delete, "update from the
// view" and "send to the sequence".
import { useState } from "react";
import { useStudioShell } from "../shell/studio-shell-context.js";
import { ko } from "../locale.js";
import { BLOCKING_LIMITS, cutCameraLens, fovDegOfFocal } from "./blocking-model.js";
import { shotOfCutCamera } from "./cut-sequence.js";
import { setBlockingView, useBlockingView } from "./blocking-view-store.js";
import { metresLabel } from "./topview-math.js";

function CutCard({ camera, number, api, active, selected, shot, aspectLabel }) {
	const shell = useStudioShell();
	const [renaming, setRenaming] = useState(false);
	const lens = cutCameraLens(camera, api.filmback);
	const finishRename = (event) => { const name = event.target.value.trim(); if (name && name !== camera.name) api.patchCut(camera.id, { name }); setRenaming(false); };
	const stop = (handler) => (event) => { event.stopPropagation(); handler(event); };
	return (
		<li className={"cut-card" + (active ? " active" : "") + (selected ? " selected" : "")} data-testid="cut-card" data-cut-id={camera.id} data-active={active ? "" : undefined}>
			<button type="button" className="cut-card-main" data-testid="cut-card-switch" aria-pressed={active}
				title={ko("Look through this camera", "이 카메라 시점으로 보기", "通过此摄影机观看")} onClick={() => api.switchToCut(camera.id)}>
				<span className="cut-number">{number}</span>
				{renaming
					? <input autoFocus defaultValue={camera.name} maxLength={BLOCKING_LIMITS.name} data-testid="cut-card-name-input" aria-label={ko("Camera name", "카메라 이름", "摄影机名称")}
						onClick={(event) => event.stopPropagation()} onBlur={finishRename} onKeyDown={(event) => { event.stopPropagation(); if (event.key === "Enter") event.currentTarget.blur(); if (event.key === "Escape") setRenaming(false); }} />
					: <strong data-testid="cut-card-name">{camera.name}</strong>}
				{shot && <em className="cut-shot" data-testid="cut-card-shot" title={ko("In the shot sequence", "샷 시퀀스에 있음", "已在镜头序列中")}>{shot.name}</em>}
			</button>
			<dl className="cut-lens" data-testid="cut-card-lens">
				<div><dt>{ko("Lens", "렌즈", "镜头")}</dt><dd>
					<input type="number" min="8" max="400" step="1" defaultValue={Math.round(lens.focalMm)} key={lens.focalMm} data-testid="cut-card-focal" aria-label={ko("Focal length (mm)", "초점 거리 (mm)", "焦距（毫米）")}
						onKeyDown={(event) => { event.stopPropagation(); if (event.key === "Enter") event.currentTarget.blur(); }}
						onBlur={(event) => { const mm = Number(event.target.value); if (mm > 0 && Math.round(lens.focalMm) !== mm) api.patchCut(camera.id, { fovDeg: fovDegOfFocal(mm, api.filmback) }); }} /> mm</dd></div>
				<div className="wide"><dt>FOV</dt><dd>{`H ${lens.horizontalFovDeg.toFixed(1)}° · V ${lens.verticalFovDeg.toFixed(1)}°`}</dd></div>
				<div><dt>{ko("Frame", "화면비", "画幅")}</dt><dd>{aspectLabel}</dd></div>
				<div><dt>{ko("Height", "높이", "高度")}</dt><dd>{metresLabel(camera.pos.y)}</dd></div>
			</dl>
			<div className="cut-actions">
				<button type="button" data-testid="cut-card-rename" onClick={stop(() => setRenaming(true))}>{ko("Rename", "이름", "重命名")}</button>
				<button type="button" data-testid="cut-card-duplicate" onClick={stop(() => api.duplicateCut(camera.id))}>{ko("Duplicate", "복제", "复制")}</button>
				<button type="button" data-testid="cut-card-update" title={ko("Move this camera to where the viewport's shot camera stands", "뷰포트의 샷 카메라 위치로 이 카메라를 옮깁니다", "将此摄影机移到视口镜头摄影机所在位置")} onClick={stop(() => api.updateCutFromView(camera.id))}>{ko("From view", "뷰에서", "取自视图")}</button>
				<button type="button" data-testid="cut-card-sequence" title={ko("Add this camera to the shot sequence (or bring its shot up to date), so exports include it", "이 카메라를 샷 시퀀스에 넣습니다(이미 있으면 갱신). Export 대상이 됩니다", "将此摄影机加入镜头序列（已存在则更新），以便导出")}
					onClick={stop(() => { api.sendToSequence([camera.id]); })}>{shot ? ko("Update shot", "샷 갱신", "更新镜头") : ko("To sequence", "시퀀스로", "加入序列")}</button>
				{shot && <button type="button" data-testid="cut-card-goto" onClick={stop(() => shell.shotsDomain.selectTimelineShot(shot.id))}>{ko("Go to shot", "샷으로", "转到镜头")}</button>}
				<button type="button" className="danger" data-testid="cut-card-delete" onClick={stop(() => api.removeCut(camera.id))}>{ko("Delete", "삭제", "删除")}</button>
			</div>
		</li>
	);
}

export default function CutBoard({ api }) {
	const shell = useStudioShell(), ui = useBlockingView();
	const cameras = api.blocking.cameras, shots = shell.shotsDomain.shots ?? [];
	return (
		<section className="cut-board" data-testid="cut-board" aria-label={ko("Cut board", "컷 보드", "分镜板")}>
			<header>
				<h3>{ko("Cut board", "컷 보드", "分镜板")} <small data-testid="cut-count">{cameras.length}</small></h3>
				<button type="button" data-testid="cut-add" disabled={cameras.length >= BLOCKING_LIMITS.cameras}
					title={ko("Add a cut camera where the viewport's shot camera stands", "뷰포트의 샷 카메라 위치에 컷 카메라를 추가합니다", "在视口镜头摄影机所在位置添加分镜摄影机")} onClick={() => api.addCutFromView()}>{ko("+ Camera", "+ 카메라", "+ 摄影机")}</button>
				<button type="button" data-testid="cut-send-all" disabled={!cameras.length}
					title={ko("Lay every cut camera into the shot sequence, so the exports (shot pack, keyframe pack, cut list) include them", "모든 컷 카메라를 샷 시퀀스에 넣어 Export(샷 팩, 키프레임 팩, 컷 리스트) 대상이 되게 합니다", "将所有分镜摄影机加入镜头序列，以便导出（镜头包、关键帧包、剪辑表）")} onClick={() => api.sendToSequence()}>{ko("All to sequence", "모두 시퀀스로", "全部加入序列")}</button>
			</header>
			{cameras.length === 0
				? <p className="cut-empty" data-testid="cut-empty">{ko("No cut cameras yet. Frame a view, then press + Camera.", "아직 컷 카메라가 없어요. 뷰를 잡고 + 카메라를 누르세요.", "还没有分镜摄影机。取好景后按 + 摄影机。")}</p>
				: <ol className="cut-cards" onPointerDown={(event) => { const id = event.target.closest?.("[data-cut-id]")?.dataset.cutId; if (id) setBlockingView({ selection: { kind: "cut", id } }); }}>
					{cameras.map((camera, index) => (
						<CutCard key={camera.id} camera={camera} number={index + 1} api={api} aspectLabel={shell.shotAspectKey}
							active={ui.activeCutId === camera.id} selected={ui.selection?.kind === "cut" && ui.selection.id === camera.id} shot={shotOfCutCamera(shots, camera.id)} />
					))}
				</ol>}
		</section>
	);
}
