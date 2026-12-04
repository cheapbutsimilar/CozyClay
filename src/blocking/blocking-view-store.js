// Viewer state of the 2D blocking view: which layout it wears, what is selected
// in it and which cut camera the viewport is looking through. None of it is
// authored: the layout is a per-browser preference (like grid-view.js), the
// rest lasts for the page.
import { useSyncExternalStore } from "react";

const BLOCKING_VIEW_STORAGE_KEY = "cozyclay.blocking-view.v1";
/** off: hidden. split: the top view beside the 3D view. full: the top view over the whole stage. */
export const BLOCKING_VIEW_MODES = Object.freeze(["off", "split", "full"]);

function readStoredBlockingMode(storage) {
	try {
		const value = storage?.getItem(BLOCKING_VIEW_STORAGE_KEY);
		return BLOCKING_VIEW_MODES.includes(value) ? value : "off";
	} catch {
		return "off";
	}
}

let state = { mode: readStoredBlockingMode(globalThis.localStorage), selection: null, activeCutId: null, tool: "select" };
const listeners = new Set();

export const blockingView = () => state;

/** Patch the viewer state; a mode change is remembered for the next visit. */
export function setBlockingView(patch) {
	const next = { ...state, ...patch };
	if (!BLOCKING_VIEW_MODES.includes(next.mode)) next.mode = state.mode;
	if (Object.keys(next).every((key) => next[key] === state[key])) return;
	if (next.mode !== state.mode) {
		try { globalThis.localStorage?.setItem(BLOCKING_VIEW_STORAGE_KEY, next.mode); } catch { /* a private window keeps the choice for the page only */ }
	}
	state = next;
	for (const listener of listeners) listener();
}

const subscribe = (listener) => { listeners.add(listener); return () => listeners.delete(listener); };

export function useBlockingView() {
	return useSyncExternalStore(subscribe, blockingView, blockingView);
}
