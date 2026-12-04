// The View menu's Top view group: hide the 2D blocking view, or show it beside
// or over the 3D view. A viewer preference, not a document field.
import { ko } from "../locale.js";
import { BLOCKING_VIEW_MODES, setBlockingView, useBlockingView } from "./blocking-view-store.js";

const LABELS = { off: () => ko("Off", "끔"), split: () => ko("Split with 3D", "3D와 분할", "与 3D 分屏"), full: () => ko("Full", "전체", "全屏") };

export default function BlockingMenuGroup() {
	const { mode } = useBlockingView();
	return (
		<div className="view-menu-group" role="group" aria-label={ko("Top view (2D blocking)", "탑뷰 (2D 블로킹)", "俯视图（2D 走位）")}>
			<span className="view-menu-label" aria-hidden="true">{ko("Top view (2D blocking)", "탑뷰 (2D 블로킹)", "俯视图（2D 走位）")}</span>
			{BLOCKING_VIEW_MODES.map((value) => (
				<button type="button" key={value} role="menuitemradio" className={"view-menu-item" + (mode === value ? " active" : "")} data-testid={`view-blocking-${value}`} aria-checked={mode === value} onClick={() => setBlockingView({ mode: value })}>
					<span className="view-menu-mark" aria-hidden="true">{mode === value ? "✓" : ""}</span>
					{LABELS[value]()}
				</button>
			))}
		</div>
	);
}
