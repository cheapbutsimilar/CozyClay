// The 2D top view's coordinates (src/blocking/topview-math.js) and the model it
// draws (src/blocking/topview-scene.js): world <-> pixel, fit, pan, zoom, grid,
// headings, prop footprints and the multi-camera scene.
import { alongBearing, bearingBetween, boundsOf, cameraYawToward, createTopView, fitTopView, footprintCorners, gridLines, gridStep, groundDistance,
	metresLabel, panTopView, polygonPoints, resizeTopView, rotToward, snapPoint, viewToWorld, worldToView, zoomTopViewAt } from "../src/blocking/topview-math.js";
import { LIVE_CAMERA_ID, cameraMarker, liveCamera, topViewScene } from "../src/blocking/topview-scene.js";
import { createBlocking } from "../src/blocking/blocking-model.js";

let failed = 0;
const expect = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok || !detail ? "" : ` — ${detail}`}`); if (!ok) failed += 1; };
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;
const nearPoint = (a, b, eps = 1e-9) => near(a.x, b.x, eps) && near(a.z ?? a.y, b.z ?? b.y, eps);

// --- world <-> view
const view = createTopView({ width: 800, height: 600, centerX: 2, centerZ: -1, pxPerM: 50 });
expect("the view centre is the pane centre", nearPoint(worldToView(view, { x: 2, z: -1 }), { x: 400, y: 300 }));
expect("+X is right and +Z is down the page", nearPoint(worldToView(view, { x: 3, z: 1 }), { x: 450, y: 400 }));
for (const point of [{ x: 0, z: 0 }, { x: -7.25, z: 3.5 }, { x: 240, z: -240 }]) {
	const back = viewToWorld(view, worldToView(view, point));
	expect(`world -> view -> world returns (${point.x}, ${point.z})`, nearPoint(back, point, 1e-9));
}
for (const pixel of [{ x: 0, y: 0 }, { x: 800, y: 600 }, { x: 123.5, y: 77 }]) {
	const back = worldToView(view, viewToWorld(view, pixel));
	expect(`view -> world -> view returns (${pixel.x}, ${pixel.y})`, near(back.x, pixel.x, 1e-9) && near(back.y, pixel.y, 1e-9));
}
expect("the scale is clamped to a drawable range", createTopView({ pxPerM: 1e9 }).pxPerM === 400 && createTopView({ pxPerM: 0 }).pxPerM === 2 && createTopView({ pxPerM: NaN }).pxPerM === 40);
const resized = resizeTopView(view, 400, 300);
expect("a resize keeps the centre and the scale", resized.centerX === 2 && resized.pxPerM === 50 && nearPoint(worldToView(resized, { x: 2, z: -1 }), { x: 200, y: 150 }));

// --- fit
const bounds = boundsOf([{ x: -4, z: -2 }, { x: 6, z: 3 }, null, { x: NaN, z: 0 }]);
expect("bounds skip missing and non-finite points", bounds.minX === -4 && bounds.maxX === 6 && bounds.minZ === -2 && bounds.maxZ === 3);
expect("no finite point has no bounds", boundsOf([]) === null && boundsOf([{ x: NaN, z: 1 }]) === null);
const fitted = fitTopView(bounds, { width: 800, height: 600 }, 1);
const corners = [worldToView(fitted, { x: -5, z: -3 }), worldToView(fitted, { x: 7, z: 4 })];
expect("fit centres the content", near(fitted.centerX, 1) && near(fitted.centerZ, 0.5));
expect("fit shows the content and its margin inside the pane", corners[0].x >= -1e-9 && corners[0].y >= -1e-9 && corners[1].x <= 800 + 1e-9 && corners[1].y <= 600 + 1e-9);
expect("fit fills the tighter axis", near(fitted.pxPerM, Math.min(800 / 12, 600 / 7)));
expect("an empty scene frames 12 m about the origin", near(fitTopView(null, { width: 600, height: 600 }, 0).pxPerM, 50));

// --- pan and zoom
const panned = panTopView(view, 100, -50);
expect("a pan moves the world with the pointer", nearPoint(worldToView(panned, { x: 2, z: -1 }), { x: 500, y: 250 }));
const anchor = { x: 650, y: 120 }, under = viewToWorld(view, anchor), zoomed = zoomTopViewAt(view, 2, anchor);
expect("zoom doubles the scale", zoomed.pxPerM === 100);
expect("zoom keeps the world point under the pointer", nearPoint(viewToWorld(zoomed, anchor), under, 1e-9));
expect("zoom stops at the scale limits", zoomTopViewAt(view, 1e6, anchor).pxPerM === 400 && nearPoint(viewToWorld(zoomTopViewAt(view, 1e6, anchor), anchor), under, 1e-9));

// --- grid
expect("the grid step keeps lines apart", gridStep(50) === 0.5 && gridStep(10) === 2 && gridStep(400) === 0.25 && gridStep(0.05) === 100);
const grid = gridLines(createTopView({ width: 400, height: 200, pxPerM: 20 }));
expect("grid lines cover the pane at the 1 m step", grid.step === 1 && grid.x.length === 21 && grid.z.length === 11 && grid.x[0].at === -10 && grid.x.at(-1).at === 10);
expect("every fifth line is major and the origin is one", grid.x.filter((line) => line.major).map((line) => line.at).join() === "-10,-5,0,5,10" && grid.x.find((line) => line.at === 0).px === 200);

// --- headings, snapping, labels
expect("bearing 0 is +Z, positive toward +X", near(bearingBetween({ x: 0, z: 0 }, { x: 0, z: 1 }), 0) && near(bearingBetween({ x: 0, z: 0 }, { x: 1, z: 0 }), Math.PI / 2));
expect("a character's rot faces the pointer", rotToward({ x: 1, z: 1 }, { x: 2, z: 1 }) === 90 && Math.abs(rotToward({ x: 0, z: 0 }, { x: 0, z: -3 })) === 180 && rotToward({ x: 0, z: 0 }, { x: -1, z: 1 }) === -45);
// a camera's forward is (-sin yaw, -cos yaw): yaw 0 looks down -Z
const yaw = cameraYawToward({ x: 0, z: 0 }, { x: 3, z: -3 });
expect("a camera's yaw points its forward at the pointer", near(-Math.sin(yaw), Math.SQRT1_2) && near(-Math.cos(yaw), -Math.SQRT1_2));
expect("a camera at yaw 0 looks down -Z", near(cameraYawToward({ x: 0, z: 0 }, { x: 0, z: -1 }), 0));
expect("alongBearing walks the bearing", nearPoint(alongBearing({ x: 1, z: 1 }, Math.PI / 2, 2), { x: 3, z: 1 }) && near(groundDistance({ x: 1, z: 1 }, alongBearing({ x: 1, z: 1 }, 0.7, 2.5)), 2.5));
expect("snap rounds to the step and 0 leaves it free", nearPoint(snapPoint({ x: 1.26, z: -0.74 }, 0.5), { x: 1.5, z: -0.5 }) && nearPoint(snapPoint({ x: 1.26, z: -0.74 }), { x: 1.26, z: -0.74 }));
expect("distance labels", metresLabel(3.24) === "3.2 m" && metresLabel(0.456) === "46 cm" && metresLabel(12) === "12.0 m" && metresLabel(NaN) === "");

// --- prop footprints
const box = footprintCorners({ x: 2, z: 1, rot: 0, scaleX: 2, scaleZ: 1, footprint: { width: 1, depth: 4 } });
expect("a footprint is width*scaleX by depth*scaleZ about the prop", box.map((p) => `${p.x},${p.z}`).join(" ") === "1,-1 3,-1 3,3 1,3");
const turned = footprintCorners({ x: 0, z: 0, rot: 90, footprint: { width: 2, depth: 6 } });
expect("rot 90 lays the depth along X", turned.every((p) => near(Math.abs(p.x), 3) && near(Math.abs(p.z), 1)));
expect("polygon text is in pixels", polygonPoints(createTopView({ width: 100, height: 100, pxPerM: 10 }), [{ x: 0, z: 0 }, { x: 1, z: 2 }]) === "50.0,50.0 60.0,70.0");

// --- the scene the view draws: several cameras at once
const blocking = createBlocking({
	cameras: [
		{ id: "cam-a", name: "Wide", pos: { x: 0, y: 1.6, z: 6 }, yaw: 0, pitch: 0, fovDeg: 40 },
		{ id: "cam-b", name: "Over shoulder", pos: { x: 3, y: 1.5, z: 0 }, yaw: Math.PI / 2, pitch: -0.1, fovDeg: 25 },
		{ id: "cam-c", name: "Top shot", pos: { x: 0, y: 6, z: 0 }, yaw: 0, pitch: -Math.PI / 2, fovDeg: 50 },
	],
	notes: [{ id: "n1", kind: "note", x: 1, z: 1, text: "mark", heightM: 0.9 }, { id: "n2", kind: "measure", a: { x: 0, z: 0 }, b: { x: 3, z: 4 } }],
});
const characters = [
	{ id: "char-1", subject: "Mina", x: 0, z: 0, rot: 0, layer: { waypoints: [{ id: "w2", frame: 48, x: 2, z: 2 }, { id: "w1", frame: 24, x: 1, z: 0 }] } },
	{ id: "char-2", subject: "Joon", x: -3, z: 4, rot: 90, hidden: true, layer: { waypoints: [] } },
];
const objects = [
	{ id: "table", name: "Table", x: 1, z: -1, rot: 0, footprint: { width: 1, depth: 1 } },
	{ id: "floor", name: "Floor", x: 0, z: 0, rot: 0, footprint: { width: 10, depth: 10 } },
	{ id: "cup", name: "Cup", x: 0, z: 0, rot: 0, footprint: { width: 0.1, depth: 0.1 }, attach: { characterId: "char-1", bone: "rightHand" } },
	{ id: "ghost", name: "Hidden", x: 5, z: 5, rot: 0, hidden: true, footprint: { width: 1, depth: 1 } },
];
const live = liveCamera({ x: -2, y: 1.2, z: 3, yaw: 45, pitch: -10, roll: 0 }, 35);
const scene = topViewScene({ characters, objects, blocking, live, aspect: 16 / 9, focusCameraId: "cam-b" });
expect("every cut camera has a marker, numbered in board order", scene.cameras.filter((camera) => !camera.live).map((camera) => `${camera.number}:${camera.name}`).join() === "1:Wide,2:Over shoulder,3:Top shot");
expect("the viewport's shot camera is drawn too, unnumbered", scene.cameras.at(-1).id === LIVE_CAMERA_ID && scene.cameras.at(-1).live && scene.cameras.at(-1).number === null && near(scene.cameras.at(-1).heightM, 1.2));
expect("a marker stands at the camera's foot and names its height", scene.cameras[0].x === 0 && scene.cameras[0].z === 6 && scene.cameras[0].heightM === 1.6);
expect("a camera at yaw 0 heads up the page (-Z)", near(Math.abs(scene.cameras[0].heading), Math.PI) && near(scene.cameras[1].heading, -Math.PI / 2, 1e-4));
expect("a camera looking straight down covers the full circle", scene.cameras[2].wedge.full && scene.cameras[2].wedgePoints.length > 12);
expect("hidden cast and hidden or carried props are not drawn", scene.cast.map((c) => c.id).join() === "char-1" && scene.props.map((p) => p.id).join() === "floor,table");
expect("the travel path runs from the character through its waypoints in time order", scene.cast[0].path.map((p) => `${p.x},${p.z}`).join(" ") === "0,0 1,0 2,2");
expect("the focused camera measures its distance to the cast", scene.ranges.length === 1 && scene.ranges[0].cameraId === "cam-b" && scene.ranges[0].distanceM === 3);
expect("a measure reports its length and a pin keeps its words", scene.notes[1].distanceM === 5 && scene.notes[0].text === "mark" && scene.notes[0].heightM === 0.9);
expect("the bounds hold props, cast, paths, cameras and wedges", scene.bounds.minX <= -5 && scene.bounds.maxX >= 5 && scene.bounds.maxZ >= 6);
expect("no shot camera, no live marker", topViewScene({ characters, objects, blocking, live: liveCamera(null, 40) }).cameras.length === 3);
const marker = cameraMarker(blocking.cameras[1], 2.39);
expect("a marker's wedge starts at the camera and spans its plan spread", nearPoint(marker.wedgePoints[0], { x: 3, z: 0 }) && near(marker.wedge.end - marker.wedge.start, marker.wedge.spread));

if (failed) { console.error(`${failed} failed`); process.exit(1); }
console.log("verify-blocking-topview: all passed");
