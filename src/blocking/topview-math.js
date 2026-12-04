// The 2D top view's coordinate system. Pure: no DOM, no React, no three.js.
//
// World is metres on the ground plane (x, z), y up. The view looks straight
// down with -Z at the top of the screen, so a camera at yaw 0 points up the
// page and screen x grows with world x:
//
//   screen.x = width / 2  + (world.x - centerX) * pxPerM
//   screen.y = height / 2 + (world.z - centerZ) * pxPerM
//
// A view is { width, height, centerX, centerZ, pxPerM }.

const MIN_PX_PER_M = 2;
const MAX_PX_PER_M = 400;
const GRID_STEPS_M = [0.25, 0.5, 1, 2, 5, 10, 25, 50, 100];

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

export function createTopView({ width = 640, height = 480, centerX = 0, centerZ = 0, pxPerM = 40 } = {}) {
	return {
		width: Math.max(1, width), height: Math.max(1, height),
		centerX: Number.isFinite(centerX) ? centerX : 0, centerZ: Number.isFinite(centerZ) ? centerZ : 0,
		pxPerM: clamp(Number.isFinite(pxPerM) ? pxPerM : 40, MIN_PX_PER_M, MAX_PX_PER_M),
	};
}

export function worldToView(view, point) {
	return { x: view.width / 2 + (point.x - view.centerX) * view.pxPerM, y: view.height / 2 + (point.z - view.centerZ) * view.pxPerM };
}

export function viewToWorld(view, pixel) {
	return { x: view.centerX + (pixel.x - view.width / 2) / view.pxPerM, z: view.centerZ + (pixel.y - view.height / 2) / view.pxPerM };
}

/** Same view in a pane of another size: the centre and the scale stay. */
export function resizeTopView(view, width, height) {
	return createTopView({ ...view, width, height });
}

/** Bounds of ground points: { minX, maxX, minZ, maxZ }, or null with no finite point. */
export function boundsOf(points) {
	let bounds = null;
	for (const point of points) {
		if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.z)) continue;
		bounds = bounds
			? { minX: Math.min(bounds.minX, point.x), maxX: Math.max(bounds.maxX, point.x), minZ: Math.min(bounds.minZ, point.z), maxZ: Math.max(bounds.maxZ, point.z) }
			: { minX: point.x, maxX: point.x, minZ: point.z, maxZ: point.z };
	}
	return bounds;
}

/** The view that shows `bounds` whole with `marginM` metres around it. No bounds frames 12 m about the origin. */
export function fitTopView(bounds, { width, height }, marginM = 1.5) {
	const box = bounds ?? { minX: -6, maxX: 6, minZ: -6, maxZ: 6 };
	const spanX = Math.max(box.maxX - box.minX, 1) + marginM * 2, spanZ = Math.max(box.maxZ - box.minZ, 1) + marginM * 2;
	return createTopView({
		width, height,
		centerX: (box.minX + box.maxX) / 2, centerZ: (box.minZ + box.maxZ) / 2,
		pxPerM: Math.min(width / spanX, height / spanZ),
	});
}

/** Drag the paper: the world point under the pointer stays under it. */
export function panTopView(view, dxPx, dyPx) {
	return createTopView({ ...view, centerX: view.centerX - dxPx / view.pxPerM, centerZ: view.centerZ - dyPx / view.pxPerM });
}

/** Zoom by `factor` about a pixel, which keeps its world point. */
export function zoomTopViewAt(view, factor, pixel) {
	const anchor = viewToWorld(view, pixel);
	const pxPerM = clamp(view.pxPerM * factor, MIN_PX_PER_M, MAX_PX_PER_M);
	return createTopView({
		...view, pxPerM,
		centerX: anchor.x - (pixel.x - view.width / 2) / pxPerM,
		centerZ: anchor.z - (pixel.y - view.height / 2) / pxPerM,
	});
}

/** Minor grid spacing (m): the smallest step whose lines stand at least `minPx` apart. */
export function gridStep(pxPerM, minPx = 18) {
	return GRID_STEPS_M.find((step) => step * pxPerM >= minPx) ?? GRID_STEPS_M.at(-1);
}

/**
 * Grid lines inside the view: { step, majorEvery, x: [{ at, px, major }], z: [...] }.
 * `at` is the world coordinate, `px` its screen position; every fifth line is major.
 */
export function gridLines(view, minPx = 18) {
	const step = gridStep(view.pxPerM, minPx), majorEvery = 5;
	const topLeft = viewToWorld(view, { x: 0, y: 0 }), bottomRight = viewToWorld(view, { x: view.width, y: view.height });
	const axis = (low, high, toPx) => {
		const lines = [];
		for (let index = Math.ceil(low / step); index * step <= high; index += 1) {
			const at = Math.round(index * step * 1000) / 1000 + 0;
			lines.push({ at, px: toPx(at), major: index % majorEvery === 0 });
		}
		return lines;
	};
	return {
		step, majorEvery,
		x: axis(topLeft.x, bottomRight.x, (at) => worldToView(view, { x: at, z: 0 }).x),
		z: axis(topLeft.z, bottomRight.z, (at) => worldToView(view, { x: 0, z: at }).y),
	};
}

/** Round a dragged position to the snap step (m); 0 leaves it free. */
export function snapPoint(point, step = 0) {
	if (!(step > 0)) return { x: point.x, z: point.z };
	return { x: Math.round(point.x / step) * step + 0, z: Math.round(point.z / step) * step + 0 };
}

/** Bearing (radians, 0 = +Z, positive toward +X) from one ground point to another. */
export function bearingBetween(from, to) {
	return Math.atan2(to.x - from.x, to.z - from.z);
}

/** A character's `rot` (degrees, wrapped to -180..180) that faces `to` from `from`. */
export function rotToward(from, to) {
	const degrees = (bearingBetween(from, to) * 180) / Math.PI;
	return Math.round((((degrees + 180) % 360 + 360) % 360 - 180) * 10) / 10 + 0;
}

/** A camera's yaw (radians) that points it at `to` from `from`: its forward is the bearing plus half a turn. */
export function cameraYawToward(from, to) {
	return Math.atan2(-(to.x - from.x), -(to.z - from.z));
}

/** The point `distance` metres along a bearing. */
export function alongBearing(origin, bearing, distance) {
	return { x: origin.x + Math.sin(bearing) * distance, z: origin.z + Math.cos(bearing) * distance };
}

export function groundDistance(a, b) {
	return Math.hypot(b.x - a.x, b.z - a.z);
}

/** "3.2 m" / "45 cm": the label a measure or a height note wears. */
export function metresLabel(metres) {
	if (!Number.isFinite(metres)) return "";
	if (Math.abs(metres) < 1) return `${Math.round(metres * 100)} cm`;
	return `${(Math.round(metres * 10) / 10).toFixed(1)} m`;
}

/** SVG `points` text of world ground points. */
export function polygonPoints(view, points) {
	return points.map((point) => { const p = worldToView(view, point); return `${p.x.toFixed(1)},${p.y.toFixed(1)}`; }).join(" ");
}

/** Ground corners of a prop's footprint: width * scaleX by depth * scaleZ, turned by `rot` (yaw degrees, 0 = +Z, positive toward +X). */
export function footprintCorners(object) {
	const halfWidth = ((object.footprint?.width ?? 0) * (object.scaleX ?? 1)) / 2, halfDepth = ((object.footprint?.depth ?? 0) * (object.scaleZ ?? 1)) / 2;
	const yaw = ((object.rot ?? 0) * Math.PI) / 180, cos = Math.cos(yaw), sin = Math.sin(yaw);
	return [[-halfWidth, -halfDepth], [halfWidth, -halfDepth], [halfWidth, halfDepth], [-halfWidth, halfDepth]]
		.map(([lx, lz]) => ({ x: object.x + lx * cos + lz * sin, z: object.z - lx * sin + lz * cos }));
}
