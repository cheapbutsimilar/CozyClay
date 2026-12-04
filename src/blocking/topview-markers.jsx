// The top view's drawing: plain SVG from the model topview-scene.js computes.
// No pointer logic lives here; every pickable shape names itself with
// data-kind / data-id and TopView.jsx reads those.
import { ko } from "../locale.js";
import { alongBearing, metresLabel, polygonPoints, worldToView } from "./topview-math.js";

const HANDLE_PX = 34;
const deg = (radians) => (radians * 180) / Math.PI;
/** SVG rotation of a glyph drawn pointing down the page, to a bearing (0 = +Z = down, positive toward +X = right). */
const turn = (bearing) => `rotate(${(-deg(bearing)).toFixed(2)})`;

export function Grid({ view, grid }) {
	const origin = worldToView(view, { x: 0, z: 0 });
	return (
		<g className="bv-grid" aria-hidden="true">
			{grid.x.map((line) => <line key={`x${line.at}`} className={line.major ? "major" : undefined} x1={line.px} y1={0} x2={line.px} y2={view.height} />)}
			{grid.z.map((line) => <line key={`z${line.at}`} className={line.major ? "major" : undefined} x1={0} y1={line.px} x2={view.width} y2={line.px} />)}
			<line className="axis-x" x1={0} y1={origin.y} x2={view.width} y2={origin.y} />
			<line className="axis-z" x1={origin.x} y1={0} x2={origin.x} y2={view.height} />
		</g>
	);
}

export function Prop({ view, prop, selected }) {
	const at = worldToView(view, prop);
	return (
		<g className={"bv-prop" + (selected ? " selected" : "")} data-kind="prop" data-id={prop.id}>
			<polygon points={polygonPoints(view, prop.corners)} />
			<text x={at.x} y={at.y} textAnchor="middle" dominantBaseline="middle">{prop.name}</text>
		</g>
	);
}

/** The travel path: the route from the character through its waypoints, an arrowhead on every leg. */
export function TravelPath({ view, path }) {
	if (path.length < 2) return null;
	const points = path.map((point) => worldToView(view, point));
	return (
		<g className="bv-path" aria-hidden="true">
			<polyline points={points.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(" ")} />
			{points.slice(1).map((point, index) => {
				const from = points[index], angle = deg(Math.atan2(point.y - from.y, point.x - from.x));
				return <path key={index} d="M-7,-4 L0,0 L-7,4" transform={`translate(${point.x.toFixed(1)} ${point.y.toFixed(1)}) rotate(${angle.toFixed(1)})`} />;
			})}
		</g>
	);
}

export function Character({ view, character, selected }) {
	const at = worldToView(view, character), radius = Math.max(7, 0.3 * view.pxPerM);
	return (
		<g className={"bv-character" + (selected ? " selected" : "")} data-kind="character" data-id={character.id} data-testid="blocking-character" transform={`translate(${at.x.toFixed(1)} ${at.y.toFixed(1)})`}>
			<g transform={turn((character.rot * Math.PI) / 180)}>
				<circle r={radius} />
				{/* the facing arrow: out of the disc, the way the character looks */}
				<path className="facing" d={`M0,${radius} L0,${radius + 14} M-4,${radius + 9} L0,${radius + 14} L4,${radius + 9}`} />
			</g>
			<text y={-radius - 6} textAnchor="middle">{character.name}</text>
		</g>
	);
}

export function Camera({ view, camera, selected, active }) {
	const at = worldToView(view, camera);
	const name = camera.live ? ko("Shot camera", "샷 카메라", "镜头摄影机") : camera.name;
	return (
		<g className={"bv-camera" + (camera.live ? " live" : "") + (selected ? " selected" : "") + (active ? " active" : "")} data-testid={camera.live ? "blocking-live-camera" : "blocking-cut-camera"}>
			<polygon className="wedge" points={polygonPoints(view, camera.wedgePoints)} />
			{camera.footprint && <polygon className="footprint" points={polygonPoints(view, camera.footprint)} />}
			<g data-kind={camera.live ? "live" : "cut"} data-id={camera.id} transform={`translate(${at.x.toFixed(1)} ${at.y.toFixed(1)})`}>
				<g transform={turn(camera.heading)}>
					{/* a camera body with its lens toward the heading */}
					<rect className="body" x={-8} y={-11} width={16} height={14} rx={2} />
					<path className="body" d="M-5,3 L5,3 L8,10 L-8,10 Z" />
				</g>
				{camera.number !== null && <text className="number" textAnchor="middle" dominantBaseline="middle">{camera.number}</text>}
				<text className="name" y={-18} textAnchor="middle">{name}</text>
				<text className="height" y={24} textAnchor="middle">{`h ${metresLabel(camera.heightM)}`}</text>
			</g>
		</g>
	);
}

/** Distance from the selected camera to a cast member, on the floor plan. */
export function Range({ view, range }) {
	const a = worldToView(view, range.a), b = worldToView(view, range.b);
	return (
		<g className="bv-range" aria-hidden="true">
			<line x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
			<text x={(a.x + b.x) / 2} y={(a.y + b.y) / 2 - 4} textAnchor="middle">{metresLabel(range.distanceM)}</text>
		</g>
	);
}

export function Note({ view, note, selected }) {
	if (note.kind === "measure") {
		const a = worldToView(view, note.a), b = worldToView(view, note.b);
		return (
			<g className={"bv-measure" + (selected ? " selected" : "")} data-testid="blocking-measure">
				<line data-kind="note" data-id={note.id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
				<circle data-kind="measure-a" data-id={note.id} cx={a.x} cy={a.y} r={4} />
				<circle data-kind="measure-b" data-id={note.id} cx={b.x} cy={b.y} r={4} />
				<text x={(a.x + b.x) / 2} y={(a.y + b.y) / 2 - 6} textAnchor="middle">{metresLabel(note.distanceM)}</text>
			</g>
		);
	}
	const at = worldToView(view, note);
	const words = [note.text, note.heightM === null ? "" : `h ${metresLabel(note.heightM)}`].filter(Boolean).join(" · ") || ko("Note", "노트", "备注");
	return (
		<g className={"bv-note" + (selected ? " selected" : "")} data-kind="note" data-id={note.id} data-testid="blocking-note" transform={`translate(${at.x.toFixed(1)} ${at.y.toFixed(1)})`}>
			<path d="M0,0 L-5,-11 A6,6 0 1 1 5,-11 Z" />
			<text x={10} y={-10}>{words}</text>
		</g>
	);
}

/** The dot that turns the selected marker: it sits out along the marker's heading. */
export function TurnHandle({ view, target }) {
	const at = worldToView(view, alongBearing(target, target.bearing, HANDLE_PX / view.pxPerM)), from = worldToView(view, target);
	return (
		<g className="bv-turn">
			<line x1={from.x} y1={from.y} x2={at.x} y2={at.y} />
			<circle data-kind="turn" data-id={target.id} data-testid="blocking-turn-handle" cx={at.x} cy={at.y} r={6}>
				<title>{ko("Drag to turn", "끌어서 방향 돌리기", "拖动以旋转")}</title>
			</circle>
		</g>
	);
}
