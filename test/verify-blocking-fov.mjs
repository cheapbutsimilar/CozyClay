// The camera coverage math of the 2D top view (src/blocking/camera-fov.js):
// horizontal FOV from the lens and aspect, the plan wedge of a level, tilted
// and rolled camera, its reach and the floor footprint. Every case is checked
// against three.js's own PerspectiveCamera, the camera the viewport renders with.
import * as THREE from "three";
import { bearingOf, cameraBasis, frustumCorners, groundFootprint, horizontalFov, planWedge, verticalFov, wedgePoints, wedgeReach, wrapAngle } from "../src/blocking/camera-fov.js";
import { focalMmToFov, shotAspectRatio } from "../src/shot.js";

let failed = 0;
const expect = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok || !detail ? "" : ` — ${detail}`}`); if (!ok) failed += 1; };
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;
const DEG = Math.PI / 180;

/** The viewport's camera for a pose, built the way the Studio builds it (YXZ, rotation.set(pitch, yaw, roll)). */
function threeCamera({ pos = { x: 0, y: 1.6, z: 0 }, yaw = 0, pitch = 0, rollDeg = 0, fovDeg }, aspect) {
	const camera = new THREE.PerspectiveCamera(fovDeg, aspect, 0.1, 100);
	camera.position.set(pos.x, pos.y, pos.z);
	camera.rotation.order = "YXZ";
	camera.rotation.set(pitch, yaw, rollDeg * DEG);
	camera.updateMatrixWorld(true);
	camera.updateProjectionMatrix();
	return camera;
}
/** World direction through a normalized device corner, from three's projection. */
function threeRay(camera, x, y) {
	return new THREE.Vector3(x, y, 0.5).unproject(camera).sub(camera.position).normalize();
}

// --- horizontal FOV
expect("16:9 at 40 deg vertical is 65.8 deg wide", near(horizontalFov(40 * DEG, 16 / 9) / DEG, 65.81, 0.01));
expect("a square frame is as wide as it is tall", near(horizontalFov(50 * DEG, 1), 50 * DEG));
expect("9:16 is narrower than its height", horizontalFov(40 * DEG, 9 / 16) < 40 * DEG);
for (const aspect of [16 / 9, 2.39, 9 / 16, 4 / 3]) {
	const vertical = 33 * DEG;
	expect(`vertical -> horizontal -> vertical at ${aspect.toFixed(2)}`, near(verticalFov(horizontalFov(vertical, aspect), aspect), vertical, 1e-12));
}
// the lens the cut board shows: 35 mm on full frame 16:9
const fullFrame = focalMmToFov(35, "fullFrame", shotAspectRatio("16:9"));
expect("35 mm on full frame 16:9 covers 54.4 deg across", near(horizontalFov(fullFrame, 16 / 9) / DEG, 54.43, 0.01));

// --- basis and corners agree with three.js
const poses = [
	{ yaw: 0, pitch: 0, fovDeg: 40 },
	{ yaw: 0.7, pitch: -0.4, fovDeg: 28 },
	{ yaw: -2.2, pitch: 0.35, rollDeg: 12, fovDeg: 60 },
	{ yaw: 3, pitch: -1.2, rollDeg: -30, fovDeg: 75 },
];
for (const pose of poses) {
	for (const aspect of [16 / 9, 2.39, 9 / 16]) {
		const camera = threeCamera(pose, aspect), basis = cameraBasis(pose);
		const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion), right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion), up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
		const same = (a, b) => near(a.x, b.x, 1e-9) && near(a.y, b.y, 1e-9) && near(a.z, b.z, 1e-9);
		expect(`basis matches three (yaw ${pose.yaw}, pitch ${pose.pitch}, roll ${pose.rollDeg ?? 0})`, same(basis.forward, forward) && same(basis.right, right) && same(basis.up, up));
		const mine = frustumCorners(pose, aspect).map((ray) => new THREE.Vector3(ray.x, ray.y, ray.z).normalize());
		const theirs = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([x, y]) => threeRay(camera, x, y));
		expect(`frustum corners match three at aspect ${aspect.toFixed(2)}`, mine.every((ray, index) => ray.distanceTo(theirs[index]) < 1e-6));
	}
}

// --- the plan wedge
const level = planWedge({ yaw: 0, pitch: 0, fovDeg: 40 }, 16 / 9);
expect("a level camera's wedge is exactly its horizontal FOV", near(level.spread, horizontalFov(40 * DEG, 16 / 9), 1e-12) && !level.full);
expect("a level camera's wedge is centred on its heading", near(wrapAngle(level.start - level.heading), -level.spread / 2, 1e-12) && near(wrapAngle(level.end - level.heading), level.spread / 2, 1e-12));
expect("yaw 0 heads down -Z", near(Math.abs(level.heading), Math.PI));
expect("the wedge follows the yaw", near(wrapAngle(planWedge({ yaw: 0.5, pitch: 0, fovDeg: 40 }, 16 / 9).heading - level.heading), 0.5, 1e-12));
expect("the wedge follows the aspect", near(planWedge({ yaw: 0, pitch: 0, fovDeg: 40 }, 2.39).spread, horizontalFov(40 * DEG, 2.39), 1e-12)
	&& near(planWedge({ yaw: 0, pitch: 0, fovDeg: 40 }, 9 / 16).spread, horizontalFov(40 * DEG, 9 / 16), 1e-12));
// A tilted camera: the frame's far corners swing wider on the plan. Closed form for roll 0:
// half spread = atan(tan(h/2) / (cos p - |sin p| tan(v/2))).
for (const pitch of [-0.3, 0.3, -0.8]) {
	const fovDeg = 40, aspect = 16 / 9, tanV = Math.tan((fovDeg * DEG) / 2), tanH = tanV * aspect;
	const expected = 2 * Math.atan(tanH / (Math.cos(pitch) - Math.abs(Math.sin(pitch)) * tanV));
	const wedge = planWedge({ yaw: 1.1, pitch, fovDeg }, aspect);
	expect(`a camera tilted ${pitch} rad spreads wider than its horizontal FOV, by the closed form`, near(wedge.spread, expected, 1e-9) && wedge.spread > horizontalFov(fovDeg * DEG, aspect));
}
// Against three: every ray inside the frame has a plan bearing inside the wedge, and the corners touch its ends.
for (const pose of poses) {
	const aspect = 16 / 9, wedge = planWedge(pose, aspect), camera = threeCamera(pose, aspect);
	if (wedge.full) { expect("a steep rolled camera that holds the vertical is full circle", true); continue; }
	let inside = true, low = Infinity, high = -Infinity;
	for (let ix = -8; ix <= 8; ix += 1) for (let iy = -8; iy <= 8; iy += 1) {
		const ray = threeRay(camera, ix / 8, iy / 8), offset = wrapAngle(bearingOf(ray.x, ray.z) - wedge.start);
		// measured from the wedge's start, every bearing lies within the spread
		const along = offset < -1e-7 ? offset + Math.PI * 2 : offset;
		inside &&= along <= wedge.spread + 1e-7;
		low = Math.min(low, along); high = Math.max(high, along);
	}
	expect(`three's rays stay inside the wedge and reach both ends (yaw ${pose.yaw}, pitch ${pose.pitch}, roll ${pose.rollDeg ?? 0})`, inside && near(low, 0, 1e-6) && near(high, wedge.spread, 1e-6));
}
const rolled = planWedge({ yaw: 0, pitch: -0.5, rollDeg: 20, fovDeg: 40 }, 16 / 9);
expect("a rolled, tilted camera's wedge is lopsided about its heading", Math.abs(wrapAngle(rolled.start - rolled.heading) + wrapAngle(rolled.end - rolled.heading)) > 0.01);
expect("rolling a level camera by 90 deg swaps the plan spread to the vertical FOV", near(planWedge({ yaw: 0, pitch: 0, rollDeg: 90, fovDeg: 40 }, 16 / 9).spread, 40 * DEG, 1e-9));
const down = planWedge({ yaw: 0.3, pitch: -Math.PI / 2, fovDeg: 40 }, 16 / 9);
expect("a camera looking straight down sees all around its foot", down.full && near(down.spread, Math.PI * 2));
expect("its heading is the top of its frame", near(wrapAngle(down.heading - planWedge({ yaw: 0.3, pitch: 0, fovDeg: 40 }, 16 / 9).heading), 0, 1e-9));
expect("steep but not holding the vertical is still a wedge", !planWedge({ yaw: 0, pitch: -(Math.PI / 2 - 25 * DEG), fovDeg: 40 }, 16 / 9).full);
expect("the vertical just inside the frame's bottom edge makes it full", planWedge({ yaw: 0, pitch: -(Math.PI / 2 - 19 * DEG), fovDeg: 40 }, 16 / 9).full);

// --- reach
expect("a level or upward camera reaches the far limit", wedgeReach({ height: 1.6, pitch: 0 }, { far: 6 }) === 6 && wedgeReach({ height: 1.6, pitch: 0.4 }, { far: 6 }) === 6);
expect("a camera looking down reaches where its axis lands", near(wedgeReach({ height: 2, pitch: -Math.PI / 4 }, { far: 6 }), 2));
expect("the reach is clamped between near and far", wedgeReach({ height: 0.1, pitch: -1.4 }, { near: 0.5, far: 6 }) === 0.5 && wedgeReach({ height: 5, pitch: -0.05 }, { far: 6 }) === 6);
const fan = wedgePoints({ x: 2, z: -1 }, level, 4);
expect("the fan starts at the camera and every arc point is `reach` away", fan[0].x === 2 && fan[0].z === -1 && fan.slice(1).every((point) => near(Math.hypot(point.x - 2, point.z + 1), 4, 1e-9)));
expect("the arc ends on the wedge's two edges", near(bearingOf(fan[1].x - 2, fan[1].z + 1), wrapAngle(level.start), 1e-9) && near(bearingOf(fan.at(-1).x - 2, fan.at(-1).z + 1), wrapAngle(level.end), 1e-9));
expect("a full circle has no apex", wedgePoints({ x: 0, z: 0 }, down, 3).every((point) => near(Math.hypot(point.x, point.z), 3, 1e-9)));

// --- the floor inside the frame
const high = { pos: { x: 1, y: 3, z: 2 }, yaw: 0.4, pitch: -0.9, rollDeg: 5, fovDeg: 35 };
const footprint = groundFootprint(high, 16 / 9), highCamera = threeCamera(high, 16 / 9);
const landed = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([x, y]) => { const ray = threeRay(highCamera, x, y), t = high.pos.y / -ray.y; return { x: high.pos.x + ray.x * t, z: high.pos.z + ray.z * t }; });
expect("the footprint is where three's corner rays meet the floor", footprint.length === 4 && footprint.every((point, index) => near(point.x, landed[index].x, 1e-6) && near(point.z, landed[index].z, 1e-6)));
expect("a frame that holds the horizon has no closed footprint", groundFootprint({ pos: { x: 0, y: 1.6, z: 0 }, yaw: 0, pitch: -0.1, fovDeg: 40 }, 16 / 9) === null);
expect("a corner landing past the limit has no footprint", groundFootprint({ pos: { x: 0, y: 10, z: 0 }, yaw: 0, pitch: -0.45, fovDeg: 40 }, 16 / 9, 20) === null);

if (failed) { console.error(`${failed} failed`); process.exit(1); }
console.log("verify-blocking-fov: all passed");
