// What the 2D top view draws, computed from editor state. Pure: no React, no
// DOM, no three.js, so the same model is what the tests read.
//
// Everything is in world metres on the ground plane; TopView.jsx maps it to
// pixels with topview-math.js.
import { isEffectivelyHidden } from "../scene-objects.js";
import { characterName } from "../character-name.js";
import { groundFootprint, planWedge, wedgePoints, wedgeReach } from "./camera-fov.js";
import { boundsOf, footprintCorners, groundDistance } from "./topview-math.js";

export const LIVE_CAMERA_ID = "live";
const DEG = Math.PI / 180;
const round = (value) => Math.round(value * 1000) / 1000 + 0;

/** One camera's plan-view record: where it stands, where it points and what it covers. */
export function cameraMarker(camera, aspect, { reachFar = 6 } = {}) {
	const wedge = planWedge(camera, aspect), reach = wedgeReach({ height: camera.pos.y, pitch: camera.pitch }, { far: reachFar });
	return {
		id: camera.id, name: camera.name,
		x: camera.pos.x, z: camera.pos.z, heightM: round(camera.pos.y),
		heading: wedge.heading, wedge, reach,
		wedgePoints: wedgePoints(camera.pos, wedge, reach),
		// the floor inside the frame, when the whole frame looks at the floor
		footprint: groundFootprint(camera, aspect),
	};
}

/** The viewport's shot camera (shell.shotCameraTransform: degrees) as a camera the markers understand. */
export function liveCamera(transform, fovDeg) {
	if (!transform || !Number.isFinite(transform.x)) return null;
	return { id: LIVE_CAMERA_ID, name: "Shot", pos: { x: transform.x, y: transform.y, z: transform.z }, yaw: transform.yaw * DEG, pitch: transform.pitch * DEG, rollDeg: transform.roll ?? 0, fovDeg };
}

/**
 * @param {object} input
 * @param {object[]} input.characters   cast rows (id, x, z, rot, hidden, layer.waypoints)
 * @param {object[]} input.objects      scene objects (footprint, scale, rot, hidden, attach)
 * @param {{ cameras: object[], notes: object[] }} input.blocking
 * @param {object|null} input.live      liveCamera() of the viewport's shot camera
 * @param {number} input.aspect         frame width / height
 * @param {string|null} input.focusCameraId  the camera whose distances to the cast are measured
 */
export function topViewScene({ characters = [], objects = [], blocking, live = null, aspect = 16 / 9, focusCameraId = null }) {
	const visible = (entry) => !isEffectivelyHidden(entry, objects, characters);
	// A carried prop's numbers are local to the bone it rides: it has no floor spot of its own.
	const area = (object) => (object.footprint?.width ?? 0) * (object.scaleX ?? 1) * (object.footprint?.depth ?? 0) * (object.scaleZ ?? 1);
	const props = objects.filter((object) => visible(object) && !object.attach && object.footprint)
		.sort((a, b) => area(b) - area(a)) // large first, so a floor slab never covers the props standing on it
		.map((object) => ({ id: object.id, name: object.name || object.id, x: object.x, z: object.z, rot: object.rot ?? 0, corners: footprintCorners(object) }));
	const cast = characters.filter(visible).map((character) => {
		const waypoints = [...(character.layer?.waypoints ?? [])].sort((a, b) => a.frame - b.frame);
		return {
			id: character.id, name: characterName(character), x: character.x, z: character.z, rot: character.rot ?? 0,
			// the travel path: from where the character stands through its root waypoints, in time order
			path: waypoints.length ? [{ x: character.x, z: character.z }, ...waypoints.map((waypoint) => ({ x: waypoint.x, z: waypoint.z }))] : [],
		};
	});
	const cameras = blocking.cameras.map((camera, index) => ({ ...cameraMarker(camera, aspect), number: index + 1, live: false }));
	if (live) cameras.push({ ...cameraMarker(live, aspect), number: null, live: true });
	const focus = cameras.find((camera) => camera.id === focusCameraId) ?? null;
	const ranges = focus ? cast.map((character) => ({ cameraId: focus.id, characterId: character.id, a: { x: focus.x, z: focus.z }, b: { x: character.x, z: character.z }, distanceM: round(groundDistance(focus, character)) })) : [];
	const notes = blocking.notes.map((note) => (note.kind === "measure" ? { ...note, distanceM: round(groundDistance(note.a, note.b)) } : note));
	const points = [
		...props.flatMap((prop) => prop.corners), ...cast, ...cast.flatMap((character) => character.path),
		...cameras.flatMap((camera) => [camera, ...camera.wedgePoints]),
		...notes.flatMap((note) => (note.kind === "measure" ? [note.a, note.b] : [note])),
	];
	return { props, cast, cameras, ranges, notes, bounds: boundsOf(points) };
}
