// The 2D top-down blocking view: an SVG drawn from editor state, outside the
// 3D canvas and its render loop. It redraws when the document changes, never
// per frame. Markers are picked, dragged and turned here; every edit goes to
// the same commands the 3D view uses, so both views show one scene.
//
// Left drag on a marker moves it (Shift snaps to half a metre), its dot turns
// it, a click on a cut camera switches the viewport to it. Dragging the paper
// or the middle/right button pans, the wheel zooms about the pointer.
import { useEffect, useRef, useState } from "react";
import { useStudioShell } from "../shell/studio-shell-context.js";
import { ko } from "../locale.js";
import { setBlockingView, useBlockingView } from "./blocking-view-store.js";
import { cameraYawToward, fitTopView, gridLines, groundDistance, metresLabel, panTopView, resizeTopView, rotToward, snapPoint, viewToWorld, worldToView, zoomTopViewAt } from "./topview-math.js";
import { liveCamera, topViewScene } from "./topview-scene.js";
import { Camera, Character, Grid, Note, Prop, Range, TravelPath, TurnHandle } from "./topview-markers.jsx";
import NoteEditor from "./NoteEditor.jsx";

const SELECTS = { character: "character", prop: "prop", cut: "cut", live: "live", note: "note", "measure-a": "note", "measure-b": "note" };
const TOOLS = [["select", () => ko("Select", "선택", "选择")], ["note", () => ko("Note pin", "노트 핀", "备注图钉")], ["measure", () => ko("Measure", "거리 재기", "测距")]];

export default function TopView({ api }) {
	const shell = useStudioShell(), ui = useBlockingView();
	const hostRef = useRef(null), svgRef = useRef(null), drag = useRef(null);
	const [size, setSize] = useState({ width: 0, height: 0 });
	// null frames the content; the first gesture pins the view so nothing jumps under the pointer
	const [nav, setNav] = useState(null);
	const [rubber, setRubber] = useState(null);

	useEffect(() => {
		const host = hostRef.current;
		const observer = new ResizeObserver(([entry]) => setSize({ width: Math.round(entry.contentRect.width), height: Math.round(entry.contentRect.height) }));
		observer.observe(host);
		return () => observer.disconnect();
	}, []);

	const selection = ui.selection;
	const focusCameraId = selection?.kind === "cut" || selection?.kind === "live" ? selection.id : ui.activeCutId;
	// While the viewport looks through a cut camera the two stand on one spot: the cut's marker speaks for both.
	const liveCut = shell.lookThroughShot && api.blocking.cameras.find((camera) => camera.id === ui.activeCutId);
	const live = liveCamera(shell.shotCameraTransform, shell.fovDeg);
	const scene = topViewScene({
		characters: shell.characters, objects: shell.sceneObjects, blocking: api.blocking,
		live: liveCut && live && groundDistance(liveCut.pos, live.pos) < 0.01 ? null : live, aspect: api.filmback.aspectRatio, focusCameraId,
	});
	const ready = size.width > 0 && size.height > 0;
	const view = !ready ? null : nav ? resizeTopView(nav, size.width, size.height) : fitTopView(scene.bounds, size);
	// The wheel listener must be non-passive to keep the page from scrolling, so it is bound by hand, to the view it zooms.
	useEffect(() => {
		const svg = svgRef.current;
		if (!svg || !view) return undefined;
		const onWheel = (event) => {
			event.preventDefault();
			const box = svg.getBoundingClientRect();
			setNav(zoomTopViewAt(view, Math.exp(-event.deltaY * 0.0015), { x: event.clientX - box.left, y: event.clientY - box.top }));
		};
		svg.addEventListener("wheel", onWheel, { passive: false });
		return () => svg.removeEventListener("wheel", onWheel);
	}, [view]);

	const pixelOf = (event) => { const box = svgRef.current.getBoundingClientRect(); return { x: event.clientX - box.left, y: event.clientY - box.top }; };
	const entityOf = (kind, id) => (kind === "character" ? scene.cast : kind === "prop" ? scene.props : kind === "note" ? scene.notes : scene.cameras).find((entry) => entry.id === id);

	function select(kind, id) {
		setBlockingView({ selection: { kind, id } });
		if (kind === "prop") shell.setSelectedHierarchyId(`object:${id}`);
		else if (kind === "live") shell.setSelectedHierarchyId("camera");
		else if (kind === "character") {
			const row = shell.rowIdForCharIndex(shell.characters.findIndex((character) => character.id === id));
			if (row) shell.setSelectedHierarchyId(row);
		}
	}

	function onPointerDown(event) {
		if (!view) return;
		if (!nav) setNav(view);
		const pixel = pixelOf(event), world = viewToWorld(view, pixel);
		const hit = event.button === 0 ? event.target.closest?.("[data-kind]") : null;
		svgRef.current.setPointerCapture?.(event.pointerId);
		if (!hit) {
			if (event.button === 0 && ui.tool === "note") {
				api.addNote({ kind: "note", x: world.x, z: world.z, text: "", heightM: null });
				setBlockingView({ tool: "select" });
			} else if (event.button === 0 && ui.tool === "measure") {
				drag.current = { kind: "new-measure", a: world };
				setRubber({ a: world, b: world });
			} else {
				drag.current = { kind: "pan", last: pixel, start: pixel };
			}
			return;
		}
		const kind = hit.dataset.kind, id = hit.dataset.id;
		if (kind === "turn") {
			drag.current = { kind, start: pixel, target: turnTarget };
			return;
		}
		const entity = entityOf(SELECTS[kind], id), anchor = entity?.kind === "measure" ? entity.a : entity;
		select(SELECTS[kind], id);
		drag.current = { kind, id, start: pixel, offset: anchor ? { x: world.x - anchor.x, z: world.z - anchor.z } : { x: 0, z: 0 }, origin: entity };
	}

	function propToken(state) {
		state.token ??= shell.beginSceneTransaction({ owner: "blocking-top-view", cancel: () => { drag.current = null; } });
		return state.token;
	}

	function onPointerMove(event) {
		const state = drag.current;
		if (!state || !view) return;
		const pixel = pixelOf(event), world = viewToWorld(view, pixel);
		if (state.kind === "pan") {
			state.moved ||= Math.hypot(pixel.x - state.start.x, pixel.y - state.start.y) > 3;
			setNav(panTopView(view, pixel.x - state.last.x, pixel.y - state.last.y));
			state.last = pixel;
			return;
		}
		if (state.kind === "new-measure") { setRubber({ a: state.a, b: world }); return; }
		if (!state.moved && Math.hypot(pixel.x - state.start.x, pixel.y - state.start.y) < 3) return;
		if (!state.moved && state.kind === "live") shell.shotsDomain.beginCameraFramingGesture?.();
		state.moved = true;
		const at = snapPoint({ x: world.x - (state.offset?.x ?? 0), z: world.z - (state.offset?.z ?? 0) }, event.shiftKey ? 0.5 : 0);
		if (state.kind === "character") shell.castDomain.moveCharacter(state.id, at);
		else if (state.kind === "prop") shell.changeSceneObject(state.id, at, propToken(state));
		else if (state.kind === "cut") api.dragCut(state.id, { pos: at });
		else if (state.kind === "live") shell.setShotCameraTransform(at);
		else if (state.kind === "measure-a") api.dragNote(state.id, { a: snapPoint(world, event.shiftKey ? 0.5 : 0) });
		else if (state.kind === "measure-b") api.dragNote(state.id, { b: snapPoint(world, event.shiftKey ? 0.5 : 0) });
		else if (state.kind === "note" && state.origin?.kind === "measure") {
			const { a, b } = state.origin;
			api.dragNote(state.id, { a: at, b: { x: at.x + b.x - a.x, z: at.z + b.z - a.z } });
		} else if (state.kind === "note") api.dragNote(state.id, at);
		else if (state.kind === "turn") {
			const target = state.target;
			if (target.kind === "character") shell.castDomain.moveCharacter(target.id, { rot: rotToward(target, world) });
			else if (target.kind === "prop") shell.changeSceneObject(target.id, { rot: rotToward(target, world) }, propToken(state));
			else if (target.kind === "cut") api.dragCut(target.id, { yaw: cameraYawToward(target, world) });
			else shell.setShotCameraTransform({ rot: (cameraYawToward(target, world) * 180) / Math.PI });
		}
	}

	function onPointerUp(event) {
		const state = drag.current;
		drag.current = null;
		svgRef.current?.releasePointerCapture?.(event.pointerId);
		if (!state) return;
		if (state.token != null) shell.endSceneTransaction(state.token, { commit: true });
		api.endDrag();
		if (state.kind === "pan") { if (!state.moved && event.button === 0) setBlockingView({ selection: null }); return; }
		if (state.kind === "new-measure") {
			const b = viewToWorld(view, pixelOf(event));
			setRubber(null);
			if (groundDistance(state.a, b) > 0.05) api.addNote({ kind: "measure", a: state.a, b });
			setBlockingView({ tool: "select" });
			return;
		}
		// A click on a cut camera looks through it; a moved or turned one takes the viewport along when it is the live one.
		const cutId = state.kind === "cut" ? state.id : state.kind === "turn" && state.target.kind === "cut" ? state.target.id : null;
		if (cutId && (!state.moved || ui.activeCutId === cutId)) api.switchToCut(cutId);
	}

	const chosen = selection && entityOf(selection.kind, selection.id);
	const turnTarget = !chosen || selection.kind === "note" ? null
		: { kind: selection.kind, id: chosen.id, x: chosen.x, z: chosen.z, bearing: "heading" in chosen ? chosen.heading : (chosen.rot * Math.PI) / 180 };
	const grid = view && gridLines(view);
	const isSelected = (kind, id) => selection?.kind === kind && selection.id === id;
	const rubberEnds = rubber && view && [worldToView(view, rubber.a), worldToView(view, rubber.b)];

	return (
		<div className="blocking-topview" ref={hostRef} data-tool={ui.tool}>
			<svg ref={svgRef} data-testid="blocking-topview" role="img" aria-label={ko("Top view of the scene's blocking", "씬 블로킹 탑뷰", "场景走位俯视图")}
				width={size.width} height={size.height} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onContextMenu={(event) => event.preventDefault()}>
				{view && (
					<>
						<Grid view={view} grid={grid} />
						{scene.props.map((prop) => <Prop key={prop.id} view={view} prop={prop} selected={isSelected("prop", prop.id)} />)}
						{scene.cast.map((character) => <TravelPath key={character.id} view={view} path={character.path} />)}
						{scene.ranges.map((range) => <Range key={range.characterId} view={view} range={range} />)}
						{scene.cameras.map((camera) => <Camera key={camera.id} view={view} camera={camera} selected={isSelected(camera.live ? "live" : "cut", camera.id)} active={!camera.live && ui.activeCutId === camera.id} />)}
						{scene.cast.map((character) => <Character key={character.id} view={view} character={character} selected={isSelected("character", character.id)} />)}
						{scene.notes.map((note) => <Note key={note.id} view={view} note={note} selected={isSelected("note", note.id)} />)}
						{rubberEnds && <line className="bv-rubber" x1={rubberEnds[0].x} y1={rubberEnds[0].y} x2={rubberEnds[1].x} y2={rubberEnds[1].y} />}
						{turnTarget && <TurnHandle view={view} target={turnTarget} />}
					</>
				)}
			</svg>
			<div className="blocking-tools" role="toolbar" aria-label={ko("Top view tools", "탑뷰 도구", "俯视图工具")}>
				{TOOLS.map(([tool, label]) => (
					<button key={tool} type="button" data-testid={`blocking-tool-${tool}`} aria-pressed={ui.tool === tool} className={ui.tool === tool ? "active" : undefined} onClick={() => setBlockingView({ tool })}>{label()}</button>
				))}
				<button type="button" data-testid="blocking-fit" title={ko("Frame everything", "전체 맞춤", "显示全部")} onClick={() => setNav(null)}>{ko("Fit", "맞춤", "适应")}</button>
				{grid && <span className="blocking-scale" data-testid="blocking-scale">{ko("grid", "그리드", "网格")} {metresLabel(grid.step)}</span>}
			</div>
			{selection?.kind === "note" && chosen && <NoteEditor key={chosen.id} note={chosen} api={api} />}
		</div>
	);
}
