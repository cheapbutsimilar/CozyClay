// Shared by the Camera prompt card and Export > Camera prompts: one shot (or every shot) read through the shell
// snapshot into camera-prompt records, and the files Export writes. No React here; the callers own the UI.
import { cameraPromptRecord, cameraPromptsText } from "../camera-prompt.js";
import { shotCameraPromptFacts } from "../camera-prompt-shot.js";

/** The shell snapshot fields a camera prompt reads (studio-shell-context.js). */
function cameraPromptApp(shell) {
	return {
		shotFramingAtFrame: shell.shotFramingAtFrame,
		cameraSubjectsAt: shell.cameraSubjectsAt,
		filmback: shell.filmback ?? {},
		fps: shell.tlFps || 24,
		aspect: shell.shotAspectKey ?? "16:9",
	};
}

/** The prompt record for one shot, or null when its camera cannot be read. */
export function shotCameraPromptRecord(shell, shot) {
	if (!shot || typeof shell.shotFramingAtFrame !== "function" || typeof shell.cameraSubjectsAt !== "function") return null;
	const facts = shotCameraPromptFacts(cameraPromptApp(shell), shot);
	return facts ? cameraPromptRecord(facts) : null;
}

/** Every shot's records in timeline order (unreadable shots left out), and the two files Export writes. */
export function cameraPromptFiles(shell, shots) {
	const records = [...shots].sort((a, b) => a.startFrame - b.startFrame).map((shot) => shotCameraPromptRecord(shell, shot)).filter(Boolean);
	return {
		records,
		files: records.length ? [
			{ name: "cozyclay-camera-prompts.txt", blob: new Blob([cameraPromptsText(records)], { type: "text/plain" }) },
			{ name: "cozyclay-camera-prompts.json", blob: new Blob([`${JSON.stringify(records, null, 2)}\n`], { type: "application/json" }) },
		] : [],
	};
}

/** Copy text: the async clipboard when the page may use it, else a selected textarea and execCommand. */
export async function copyText(text) {
	try {
		await navigator.clipboard.writeText(text);
		return true;
	} catch {
		const area = Object.assign(document.createElement("textarea"), { value: text });
		area.setAttribute("readonly", "");
		Object.assign(area.style, { position: "fixed", opacity: "0" });
		document.body.append(area);
		area.select();
		const done = document.execCommand?.("copy") ?? false;
		area.remove();
		return done;
	}
}
