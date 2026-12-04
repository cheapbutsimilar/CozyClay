// The blocking view's place in the Studio: a glass panel over the stage holding
// the 2D top view and the cut board. "split" lays it over the left half of the
// stage so the 3D view stays visible beside it; "full" covers the stage. It is
// DOM, a sibling of the 3D canvas: nothing here runs in the render loop.
import { useEffect } from "react";
import { useStudioShell } from "../shell/studio-shell-context.js";
import { ko } from "../locale.js";
import { setBlockingView, useBlockingView } from "./blocking-view-store.js";
import { useBlocking } from "./use-blocking.js";
import TopView from "./TopView.jsx";
import CutBoard from "./CutBoard.jsx";
import "./blocking.css";

function BlockingPanel({ mode }) {
	const shell = useStudioShell(), ui = useBlockingView(), api = useBlocking();
	// Leaving the shot camera's view ends "looking through a cut camera".
	useEffect(() => { if (!shell.lookThroughShot && ui.activeCutId) setBlockingView({ activeCutId: null }); }, [shell.lookThroughShot, ui.activeCutId]);
	const layouts = [["split", ko("Split", "분할", "分屏")], ["full", ko("Full", "전체", "全屏")]];
	return (
		<aside className="blocking-layer" data-testid="blocking-layer" data-mode={mode} aria-label={ko("Blocking view", "블로킹 뷰", "走位视图")}>
			<header className="blocking-head">
				<strong>{ko("Top view", "탑뷰", "俯视图")}</strong>
				<span className="blocking-layouts" role="group" aria-label={ko("Layout", "배치", "布局")}>
					{layouts.map(([value, label]) => (
						<button key={value} type="button" data-testid={`blocking-mode-${value}`} aria-pressed={mode === value} className={mode === value ? "active" : undefined} onClick={() => setBlockingView({ mode: value })}>{label}</button>
					))}
				</span>
				<button type="button" className="blocking-close" data-testid="blocking-close" aria-label={ko("Close the top view", "탑뷰 닫기", "关闭俯视图")} onClick={() => setBlockingView({ mode: "off" })}>×</button>
			</header>
			<TopView api={api} />
			<CutBoard api={api} />
		</aside>
	);
}

export default function BlockingLayer() {
	const shell = useStudioShell(), { mode } = useBlockingView();
	// Embeds are players: no editing chrome.
	if (shell.embedMode || mode === "off") return null;
	return <BlockingPanel mode={mode} />;
}
