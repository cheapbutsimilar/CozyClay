// Cut cameras into the shot sequence. Every export (shot pack, keyframe pack,
// OTIO, storyboard, mp4) works on timeline shots, so a cut camera becomes an
// export target by standing in the sequence as a shot that holds its framing.
// A shot made here carries `cutCameraId`, the link back to its camera. Pure.
import { createShot } from "../cuts.js";
import { createStableItemId } from "../stable-items.js";

export const CUT_SHOT_FRAMES = 40;

/** The shot a cut camera was sent to, or null. */
export function shotOfCutCamera(shots, cameraId) {
	return shots.find((shot) => shot.cutCameraId === cameraId) ?? null;
}

/**
 * Lay `cuts` ([{ cutCameraId, name, framing }]) into the sequence.
 * - A camera with no shot gets a new CUT_SHOT_FRAMES shot after the last one,
 *   holding its framing on one camera key; the take grows to hold it.
 * - A camera whose shot still holds one key (nobody keyed a move onto it) has
 *   that key and the shot's name brought up to date. A shot with a keyed move
 *   is left alone: it is the author's now.
 * Past `maxFrameCount` nothing more is added.
 * @returns {{ shots: object[], frameCount: number, added: string[], updated: string[], skipped: string[] }}
 */
export function layCutShots(shots, frameCount, cuts, maxFrameCount = Infinity) {
	let list = [...shots], count = frameCount;
	const added = [], updated = [], skipped = [];
	for (const cut of cuts) {
		const linked = shotOfCutCamera(list, cut.cutCameraId);
		if (linked) {
			if (linked.cameraKeys.length > 1) { skipped.push(linked.id); continue; }
			const key = { id: linked.cameraKeys[0]?.id ?? createStableItemId("camera-key"), frame: linked.startFrame, framing: cut.framing };
			const next = { ...linked, name: cut.name, cameraKeys: [key] };
			if (JSON.stringify(next) !== JSON.stringify(linked)) updated.push(linked.id);
			list = list.map((shot) => (shot.id === linked.id ? next : shot));
			continue;
		}
		const startFrame = list.length ? Math.max(...list.map((shot) => shot.endFrame)) + 1 : 0, endFrame = startFrame + CUT_SHOT_FRAMES - 1;
		if (endFrame + 1 > maxFrameCount) { skipped.push(cut.cutCameraId); continue; }
		const shot = { ...createShot(cut.name, startFrame, endFrame, [{ id: createStableItemId("camera-key"), frame: startFrame, framing: cut.framing }]), cutCameraId: cut.cutCameraId };
		list = [...list, shot];
		count = Math.max(count, endFrame + 1);
		added.push(shot.id);
	}
	return { shots: list, frameCount: count, added, updated, skipped };
}
