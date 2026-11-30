// The step mode the Studio plays and exports characters on (stepping.js), held outside React like the playhead
// (motion/playback-frame-store.js): every place that samples a character's take or placement asks heldFrame(), so the
// viewport, playback and the offscreen recorder (every mp4 / depth export) show the same held poses.
// Pose mode bypasses it: IK editing keys exact frames. Saved per browser as a viewer preference (ROADMAP_FORK §6-16).
import { useSyncExternalStore } from "react";
import { keyPoseFrames, normalizeStepMode, steppedFrame } from "./stepping.js";

const STORAGE_KEY = "cozyclay.stepping.v1";
const listeners = new Set();
const keyCache = new WeakMap();
let bypass = false;

function readStored() {
	try {
		return normalizeStepMode(globalThis.localStorage?.getItem(STORAGE_KEY));
	} catch {
		return "1";
	}
}
let mode = readStored();

export function stepMode() {
	return mode;
}

export function setStepMode(next) {
	const value = normalizeStepMode(next);
	if (value === mode) return;
	mode = value;
	try {
		globalThis.localStorage?.setItem(STORAGE_KEY, value);
	} catch {
		// private mode: the choice holds for this page
	}
	for (const listener of listeners) listener();
}

/** Pose mode turns stepping off while it edits (the timeline control sets this). */
export function setStepBypass(value) {
	if (bypass === Boolean(value)) return;
	bypass = Boolean(value);
	for (const listener of listeners) listener();
}

/** The key-pose frames of a take, computed once per take object. */
export function takeKeyPoses(take) {
	if (!take?.rot || !take?.hips) return null;
	if (!keyCache.has(take)) keyCache.set(take, keyPoseFrames(take));
	return keyCache.get(take);
}

/** The frame whose pose `frame` shows under the current mode; `take` supplies the key poses for "keys". */
export function heldFrame(frame, take = null) {
	if (bypass || mode === "1") return frame;
	return steppedFrame(frame, mode, mode === "keys" ? takeKeyPoses(take) : null);
}

const subscribe = (listener) => {
	listeners.add(listener);
	return () => listeners.delete(listener);
};
/** The mode, re-rendering the caller when it (or the Pose-mode bypass) changes; "off" while bypassed. */
export function useStepMode() {
	return useSyncExternalStore(subscribe, () => (bypass ? "off" : mode), () => "1");
}
