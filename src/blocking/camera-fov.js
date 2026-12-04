// What a camera covers, seen from straight above. Pure math: no three.js, no
// DOM. Angles are radians unless a name ends in Deg.
//
// Camera pose follows the editor's YXZ free-look convention (camera-move.js):
// yaw 0 looks down -Z, positive yaw turns toward -X, positive pitch looks up,
// roll turns about the optical axis. `fovDeg` is the VERTICAL field of view,
// as three's PerspectiveCamera and every camera key store it.
//
// The plan wedge is not "the horizontal FOV drawn flat": once a camera tilts or
// rolls, the frame's corners sweep a wider (or lopsided) arc on the floor plan.
// planWedge projects the four frustum corner rays onto the ground plane and
// takes their bearings, which is exact: a frame edge projects to a straight
// segment, and a bearing is monotonic along a straight segment, so the
// extremes always sit on corners.

const DEG = Math.PI / 180;
const TWO_PI = Math.PI * 2;

/** Wrap to (-PI, PI]. */
export function wrapAngle(angle) {
	const wrapped = ((angle + Math.PI) % TWO_PI + TWO_PI) % TWO_PI - Math.PI;
	return wrapped === -Math.PI ? Math.PI : wrapped;
}

/** Horizontal field of view of a frame `aspect` (width / height) wide. */
export function horizontalFov(verticalFov, aspect) {
	return 2 * Math.atan(Math.tan(verticalFov / 2) * aspect);
}

/** Vertical field of view from the horizontal one; the inverse of horizontalFov. */
export function verticalFov(horizontal, aspect) {
	return 2 * Math.atan(Math.tan(horizontal / 2) / aspect);
}

/** Unit forward / right / up of a camera, in world space. */
export function cameraBasis({ yaw = 0, pitch = 0, rollDeg = 0 }) {
	const sy = Math.sin(yaw), cy = Math.cos(yaw), sp = Math.sin(pitch), cp = Math.cos(pitch);
	const forward = { x: -sy * cp, y: sp, z: -cy * cp };
	const levelRight = { x: cy, y: 0, z: -sy };
	const levelUp = { x: sy * sp, y: cp, z: cy * sp };
	const roll = rollDeg * DEG, cr = Math.cos(roll), sr = Math.sin(roll);
	const mix = (a, b, ka, kb) => ({ x: a.x * ka + b.x * kb, y: a.y * ka + b.y * kb, z: a.z * ka + b.z * kb });
	return { forward, right: mix(levelRight, levelUp, cr, sr), up: mix(levelRight, levelUp, -sr, cr) };
}

/** The four frustum corner rays (not normalized): top-left, top-right, bottom-right, bottom-left. */
export function frustumCorners(camera, aspect) {
	const { forward, right, up } = cameraBasis(camera);
	const tanV = Math.tan((camera.fovDeg * DEG) / 2), tanH = tanV * aspect;
	return [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([h, v]) => ({
		x: forward.x + right.x * tanH * h + up.x * tanV * v,
		y: forward.y + right.y * tanH * h + up.y * tanV * v,
		z: forward.z + right.z * tanH * h + up.z * tanV * v,
	}));
}

/** Bearing of a ground direction: 0 = +Z, positive toward +X (the same sense as a character's `rot`). */
export const bearingOf = (x, z) => Math.atan2(x, z);

/** True when straight down or straight up lies inside the frame: the plan view then has no wedge, the camera sees all around its foot. */
function seesVertical(camera, aspect) {
	const { forward, right, up } = cameraBasis(camera);
	const tanV = Math.tan((camera.fovDeg * DEG) / 2), tanH = tanV * aspect;
	return [1, -1].some((sign) => {
		// the vertical axis in camera coordinates
		const depth = forward.y * sign, across = right.y * sign, rise = up.y * sign;
		return depth > 1e-9 && Math.abs(across / depth) <= tanH && Math.abs(rise / depth) <= tanV;
	});
}

/**
 * The camera's coverage on the floor plan.
 * @param {{ yaw: number, pitch: number, rollDeg?: number, fovDeg: number }} camera
 * @param {number} aspect  frame width / height
 * @returns {{ heading: number, start: number, end: number, spread: number, full: boolean }}
 *   bearings (bearingOf sense). `start`..`end` runs through increasing bearing and is `spread` wide;
 *   `full` means the frame holds the vertical, so the coverage is the whole circle.
 */
export function planWedge(camera, aspect) {
	const { forward, up } = cameraBasis(camera);
	// Looking straight down or up the optical axis has no bearing; the top of the frame does.
	const flat = Math.hypot(forward.x, forward.z) > 1e-6 ? forward : (forward.y < 0 ? up : { x: -up.x, z: -up.z });
	const heading = bearingOf(flat.x, flat.z);
	if (seesVertical(camera, aspect)) return { heading, start: heading - Math.PI, end: heading + Math.PI, spread: TWO_PI, full: true };
	const offsets = frustumCorners(camera, aspect).map((ray) => wrapAngle(bearingOf(ray.x, ray.z) - heading));
	const low = Math.min(...offsets), high = Math.max(...offsets);
	return { heading, start: heading + low, end: heading + high, spread: high - low, full: false };
}

/**
 * How far the wedge is drawn (metres along the floor). A camera looking down
 * reaches the floor where its optical axis lands; a level or upward camera has
 * no such point and gets `far`.
 */
export function wedgeReach({ height, pitch }, { near = 0.5, far = 6 } = {}) {
	if (!(pitch < 0) || !(height > 0)) return far;
	const landing = height / Math.tan(-pitch);
	return Math.max(near, Math.min(far, landing));
}

/** The wedge as world-space floor points: the camera's foot, then the arc from `start` to `end`. */
export function wedgePoints(position, wedge, reach, segments = 24) {
	const count = Math.max(2, Math.ceil(segments * Math.min(1, wedge.spread / Math.PI)) + 1);
	const arc = Array.from({ length: count }, (_, index) => {
		const bearing = wedge.start + (wedge.spread * index) / (count - 1);
		return { x: position.x + Math.sin(bearing) * reach, z: position.z + Math.cos(bearing) * reach };
	});
	return wedge.full ? arc : [{ x: position.x, z: position.z }, ...arc];
}

/**
 * The patch of floor (y = 0) inside the frame: where the four corner rays land,
 * in frame order. Null when a corner looks at or above the horizon, or lands
 * farther than `maxDistance`: the frame then has no closed footprint to draw.
 */
export function groundFootprint(camera, aspect, maxDistance = 60) {
	const height = camera.pos.y;
	if (!(height > 0)) return null;
	const points = [];
	for (const ray of frustumCorners(camera, aspect)) {
		if (!(ray.y < -1e-9)) return null;
		const t = height / -ray.y, x = camera.pos.x + ray.x * t, z = camera.pos.z + ray.z * t;
		if (Math.hypot(x - camera.pos.x, z - camera.pos.z) > maxDistance) return null;
		points.push({ x, z });
	}
	return points;
}
