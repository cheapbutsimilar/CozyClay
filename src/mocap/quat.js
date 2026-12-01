// Quaternion helpers the mocap modules add to rig17.js's (qMul, qConj, qRotate, qAxisAngle). [x, y, z, w]. Pure.

export function qNormalize(q) {
	const n = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
	return [q[0] / n, q[1] / n, q[2] / n, q[3] / n];
}

/** Shortest-arc slerp from a to b at t in [0, 1]. */
export function qSlerp(a, b, t) {
	let dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
	const s = dot < 0 ? -1 : 1;
	dot *= s;
	if (dot > 0.9995) return qNormalize([0, 1, 2, 3].map((k) => a[k] + (s * b[k] - a[k]) * t));
	const theta = Math.acos(dot), sin = Math.sin(theta), wa = Math.sin((1 - t) * theta) / sin, wb = (s * Math.sin(t * theta)) / sin;
	return [0, 1, 2, 3].map((k) => wa * a[k] + wb * b[k]);
}

/** The shortest rotation that turns unit vector `from` onto unit vector `to`. */
export function qFromUnitVectors(from, to) {
	const dot = from[0] * to[0] + from[1] * to[1] + from[2] * to[2];
	if (dot < -0.999999) {
		// opposite: any axis across `from`
		const axis = Math.abs(from[0]) < 0.9 ? [0, -from[2], from[1]] : [-from[2], 0, from[0]];
		return qNormalize([...axis, 0]);
	}
	return qNormalize([from[1] * to[2] - from[2] * to[1], from[2] * to[0] - from[0] * to[2], from[0] * to[1] - from[1] * to[0], 1 + dot]);
}

export const vSub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export function vNormalize(v) {
	const n = Math.hypot(v[0], v[1], v[2]) || 1;
	return [v[0] / n, v[1] / n, v[2] / n];
}
