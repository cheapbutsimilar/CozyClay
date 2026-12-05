import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AppContext } from "../app-context.js";
import { useStudioShell } from "../shell/studio-shell-context.js";
import Foldout from "./Foldout.jsx";
import { ko } from "../locale.js";
import { characterName } from "../character-name.js";
import { imageFilesFrom } from "../scene-assets.js";
import { assetRecord } from "../scene-asset-cache.js";
import { importSheetPictures } from "../shell/sheet-import.js";
import { SHEET_IMAGES_MAX, SHEET_NOTE_MAX, SHEET_ROLES, SHEET_ROLE_LABELS, SHEET_STYLE_NOTE_MAX, SHEET_TAG_MAX, isSheetTag } from "../reference-sheet.js";
import "./reference-sheet.css";

const roleLabel = (role) => ko(SHEET_ROLE_LABELS[role].en, SHEET_ROLE_LABELS[role].ko, SHEET_ROLE_LABELS[role].zh);

/** A thumbnail URL per picture id of the sheet; "missing" for an id the store does not hold. */
function useSheetThumbs(ids) {
	const [thumbs, setThumbs] = useState({});
	const key = ids.join(",");
	useEffect(() => {
		let alive = true;
		const urls = [];
		(async () => {
			const next = {};
			for (const id of new Set(ids)) {
				const record = await assetRecord(id).catch(() => null);
				if (!record) { next[id] = "missing"; continue; }
				next[id] = URL.createObjectURL(new Blob([record.bytes], { type: record.type }));
				urls.push(next[id]);
			}
			if (alive) setThumbs(next);
			else urls.forEach((url) => URL.revokeObjectURL(url));
		})();
		return () => { alive = false; urls.forEach((url) => URL.revokeObjectURL(url)); };
	}, [key]);
	return thumbs;
}

/** The card of one slot: `slot` is { kind: "character" | "object", id, name, sheet }. Every edit replaces the whole sheet in one undo step. */
function SheetCard({ slot }) {
	const app = useContext(AppContext), inputRef = useRef(null);
	const [dropping, setDropping] = useState(false);
	const images = useMemo(() => slot.sheet?.images ?? [], [slot.sheet]), styleNote = slot.sheet?.styleNote ?? "";
	const thumbs = useSheetThumbs(images.map((image) => image.assetId));
	// The sheet as the store last answered and as this card last wrote it. Every edit is worked out from this, not from the
	// `images` of the render it started in: a picture import decodes for a while, and an edit made meanwhile stays. It
	// follows the store in a layout effect, so a change from an undo or another writer is in it before any handler runs.
	const currentSheet = useRef({ images, styleNote });
	useLayoutEffect(() => { currentSheet.current = { images, styleNote }; }, [images, styleNote]);
	const sheetNow = () => currentSheet.current;
	const write = (next) => {
		const receipt = slot.kind === "character"
			? app.bus.run("cast.setReferenceSheet", { characterId: slot.id, sheet: next })
			: app.bus.run("object.setReferenceSheet", { objectId: slot.id, sheet: next });
		if (receipt && !receipt.ok) { app.notify(receipt.message); return receipt; }
		currentSheet.current = next;
		return receipt;
	};
	const withImages = (next) => write({ images: next, styleNote: sheetNow().styleNote || null });
	const patch = (index, change) => withImages(sheetNow().images.map((image, at) => (at === index ? { ...image, ...change } : image)));
	async function add(files) {
		const result = await importSheetPictures(files, { sheet: sheetNow, slot });
		if (files.length > result.room) app.notify(ko(`A sheet holds at most ${SHEET_IMAGES_MAX} images`, `시트에는 이미지를 최대 ${SHEET_IMAGES_MAX}장까지 담을 수 있어요`, `一份设定最多包含 ${SHEET_IMAGES_MAX} 张图片`));
		for (const failure of result.failures) app.notify(ko(`Could not read that image — ${failure.message}`, `이미지를 읽지 못했어요 — ${failure.message}`, `无法读取该图片 — ${failure.message}`));
		if (result.dropped) app.notify(ko(`A sheet holds at most ${SHEET_IMAGES_MAX} images; ${result.dropped} picture(s) did not fit`, `시트에는 이미지를 최대 ${SHEET_IMAGES_MAX}장까지 담을 수 있어요; ${result.dropped}장은 들어가지 않았어요`, `一份设定最多包含 ${SHEET_IMAGES_MAX} 张图片；有 ${result.dropped} 张未能放入`));
		if (result.sheet) write(result.sheet);
	}
	function commitTag(index, input) {
		const current = sheetNow().images, value = input.value.trim();
		if (!current[index] || value === current[index].tag) return;
		const duplicate = current.some((image, at) => at !== index && image.tag === value);
		if (isSheetTag(value) && !duplicate) return void patch(index, { tag: value });
		input.value = current[index].tag;
		app.notify(duplicate
			? ko(`The tag "${value}" is already used on this sheet`, `"${value}" 태그는 이 시트에서 이미 쓰고 있어요`, `标签“${value}”已在此设定中使用`)
			: ko(`A tag is 1 to ${SHEET_TAG_MAX} characters of a-z, 0-9 and "-"`, `태그는 a-z, 0-9, "-"로 1~${SHEET_TAG_MAX}자여야 해요`, `标签须为 1 到 ${SHEET_TAG_MAX} 个字符，仅限 a-z、0-9 和“-”`));
	}
	const move = (index, by) => { const next = [...sheetNow().images]; next.splice(index + by, 0, ...next.splice(index, 1)); withImages(next); };
	const blurOnEnter = (event) => { if (event.key === "Enter") event.currentTarget.blur(); };
	return (
		<div
			className="sheet-card" data-testid="sheet-card" data-slot={`${slot.kind}:${slot.id}`} data-drop={dropping ? "true" : undefined}
			onDragOver={(event) => { if (event.dataTransfer?.types?.includes("Files")) { event.preventDefault(); setDropping(true); } }}
			onDragLeave={() => setDropping(false)}
			onDrop={(event) => { event.preventDefault(); event.stopPropagation(); setDropping(false); add(imageFilesFrom(event.dataTransfer)); }}
		>
			<p className="inspector-hint">
				{ko("Your own reference pictures and a style note for this slot. A shot pack carries them under refs/ with a table of which file and prompt tag belong to which slot.",
					"이 슬롯에 붙이는 내 레퍼런스 이미지와 스타일 메모입니다. 샷 팩의 refs/ 폴더에 어떤 파일과 프롬프트 태그가 어느 슬롯의 것인지 적은 표와 함께 담깁니다.",
					"为此槽位绑定你自己的参考图和风格说明。镜头包会把它们放在 refs/ 下，并附上文件、提示词标签与槽位的对应表。")}
			</p>
			<ul className="sheet-rows">
				{images.map((image, index) => (
					<li className="sheet-row" key={`${index}:${image.assetId}:${image.tag}:${image.note ?? ""}`} data-testid={`sheet-row-${index}`}>
						<span className="sheet-thumb" data-testid={`sheet-thumb-${index}`} data-missing={thumbs[image.assetId] === "missing" ? "true" : undefined} title={image.assetId}>
							{thumbs[image.assetId] === "missing" ? ko("missing", "없음", "缺失") : thumbs[image.assetId] ? <img src={thumbs[image.assetId]} alt={image.tag} /> : null}
						</span>
						<span className="sheet-fields">
							<input className="sheet-tag" data-testid={`sheet-tag-${index}`} defaultValue={image.tag} maxLength={SHEET_TAG_MAX} spellCheck={false}
								aria-label={ko("Prompt tag", "프롬프트 태그", "提示词标签")} title={ko("Prompt tag: what you type in a generation prompt for this picture", "프롬프트 태그: 생성 프롬프트에서 이 이미지를 가리킬 때 적는 이름", "提示词标签：在生成提示词中指代这张图片的名称")}
								onBlur={(event) => commitTag(index, event.currentTarget)} onKeyDown={blurOnEnter} />
							<select data-testid={`sheet-role-${index}`} value={image.role} aria-label={ko("Role", "역할", "用途")} onChange={(event) => patch(index, { role: event.target.value })}>
								{SHEET_ROLES.map((role) => <option key={role} value={role}>{roleLabel(role)}</option>)}
							</select>
							<input className="sheet-note" data-testid={`sheet-note-${index}`} defaultValue={image.note ?? ""} maxLength={SHEET_NOTE_MAX}
								placeholder={ko("Note (optional): back view only, hair tied", "메모 (선택): 뒷모습만, 머리 묶음", "备注（可选）：仅背面，扎发")}
								onBlur={(event) => { if (event.currentTarget.value !== (image.note ?? "")) patch(index, { note: event.currentTarget.value || null }); }} onKeyDown={blurOnEnter} />
						</span>
						<span className="sheet-row-actions">
							<button type="button" data-testid={`sheet-up-${index}`} disabled={index === 0} aria-label={ko("Move up", "위로", "上移")} onClick={() => move(index, -1)}>▲</button>
							<button type="button" data-testid={`sheet-down-${index}`} disabled={index === images.length - 1} aria-label={ko("Move down", "아래로", "下移")} onClick={() => move(index, 1)}>▼</button>
							<button type="button" data-testid={`sheet-remove-${index}`} aria-label={ko("Remove from the sheet", "시트에서 빼기", "从设定中移除")} onClick={() => withImages(sheetNow().images.filter((_, at) => at !== index))}>✕</button>
						</span>
					</li>
				))}
			</ul>
			<button type="button" className="btn ghost small" data-testid="sheet-add" disabled={images.length >= SHEET_IMAGES_MAX} onClick={() => inputRef.current?.click()}>
				{ko("Add reference images", "레퍼런스 이미지 추가", "添加参考图")}
			</button>
			<input ref={inputRef} type="file" className="multimodel-file-input" accept="image/png,image/webp,image/jpeg,image/gif" multiple data-testid="sheet-file-input"
				onChange={(event) => { const files = imageFilesFrom(event.target); event.target.value = ""; add(files); }} />
			<label className="sheet-style-label" htmlFor={`sheet-style-${slot.id}`}>{ko("Style note", "스타일 메모", "风格说明")}</label>
			<textarea id={`sheet-style-${slot.id}`} key={styleNote} data-testid="sheet-style-note" defaultValue={styleNote} maxLength={SHEET_STYLE_NOTE_MAX}
				placeholder={ko("flat cel shading, warm key, no rim light", "플랫 셀 셰이딩, 따뜻한 키 라이트, 림 라이트 없음", "平涂赛璐珞，暖色主光，无轮廓光")}
				onBlur={(event) => { if (event.currentTarget.value !== sheetNow().styleNote) write({ images: sheetNow().images, styleNote: event.currentTarget.value || null }); }} />
		</div>
	);
}

/** The Reference sheet card of the selection: the selected prop, or the character the hierarchy has selected. */
export default function ReferenceSheetPanel() {
	const { isCharacterSelection, activeChar, selectedSceneObject } = useStudioShell();
	const slot = selectedSceneObject
		? { kind: "object", id: selectedSceneObject.id, name: selectedSceneObject.name, sheet: selectedSceneObject.sheets }
		: isCharacterSelection && activeChar ? { kind: "character", id: activeChar.id, name: characterName(activeChar), sheet: activeChar.sheets } : null;
	if (!slot) return null;
	return (
		<Foldout title={ko("Reference sheet", "레퍼런스 시트", "参考设定")}>
			<SheetCard key={`${slot.kind}:${slot.id}`} slot={slot} />
		</Foldout>
	);
}
