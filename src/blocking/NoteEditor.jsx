// The selected annotation's fields: a note pin's words and optional height, or
// a measure's length. Edits commit on blur or Enter, one history entry each.
import { useState } from "react";
import { ko } from "../locale.js";
import { BLOCKING_LIMITS } from "./blocking-model.js";
import { metresLabel } from "./topview-math.js";

export default function NoteEditor({ note, api }) {
	const [text, setText] = useState(note.text ?? "");
	const [height, setHeight] = useState(note.heightM ?? "");
	const remove = <button type="button" className="danger" data-testid="blocking-note-delete" onClick={() => api.removeNote(note.id)}>{ko("Delete", "삭제", "删除")}</button>;
	if (note.kind === "measure") {
		return <div className="blocking-note-editor" data-testid="blocking-note-editor"><span>{ko("Distance", "거리", "距离")} {metresLabel(note.distanceM)}</span>{remove}</div>;
	}
	const commit = () => {
		const heightM = height === "" || !Number.isFinite(Number(height)) ? null : Number(height);
		if (text !== note.text || heightM !== note.heightM) api.patchNote(note.id, { text, heightM });
	};
	const onKeyDown = (event) => { if (event.key === "Enter") event.currentTarget.blur(); event.stopPropagation(); };
	return (
		<div className="blocking-note-editor" data-testid="blocking-note-editor">
			<input type="text" autoFocus data-testid="blocking-note-text" maxLength={BLOCKING_LIMITS.text} value={text} placeholder={ko("Note", "노트", "备注")}
				aria-label={ko("Note text", "노트 내용", "备注内容")} onChange={(event) => setText(event.target.value)} onBlur={commit} onKeyDown={onKeyDown} />
			<label>
				{ko("Height (m)", "높이 (m)", "高度（米）")}
				<input type="number" min="0" step="0.1" data-testid="blocking-note-height" value={height} onChange={(event) => setHeight(event.target.value)} onBlur={commit} onKeyDown={onKeyDown} />
			</label>
			{remove}
		</div>
	);
}
