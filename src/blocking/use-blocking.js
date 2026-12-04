// The blocking view's one door to the document. The top view and the cut board
// read the stage's `blocking` field and write it back whole through the command
// bus (stage.setBlocking), so every edit is undoable and saved with the scene.
// Switching the viewport to a cut camera and laying cuts into the sequence go
// through the shot commands the rest of the Studio uses.
import { useRef } from "react";
import { useStudioShell } from "../shell/studio-shell-context.js";
import { useStageTransaction } from "../domains/stage.js";
import { useDocumentDomain } from "../store/use-document-store.js";
import { ko } from "../locale.js";
import { addCutCamera, addNote, createBlocking, cutCameraFraming, cutCameraPlacement, duplicateCutCamera, framingOfTransform, removeCutCamera, removeNote, updateCutCamera, updateNote } from "./blocking-model.js";
import { blockingView, setBlockingView } from "./blocking-view-store.js";

const EMPTY = createBlocking();

export function useBlocking() {
	const shell = useStudioShell(), app = shell.appContext;
	const stage = useDocumentDomain(app.storeDomain("stage").documentStore, "stage");
	const blocking = stage.blocking ?? EMPTY;
	const tx = useStageTransaction(), drag = useRef(null);
	const filmback = shell.filmback;
	// The field as the store holds it now: a drag writes several times between renders.
	const now = () => app.storeDomain("stage").read().blocking ?? EMPTY;

	const write = (next) => tx.run("stage.setBlocking", { blocking: next });
	// A drag is one history entry: begin once, update the whole field, commit on release.
	const dragWrite = (next) => {
		drag.current ??= tx.begin("stage.setBlocking");
		if (drag.current) tx.run("run.update", { txId: drag.current, args: { blocking: next } });
	};
	const endDrag = (cancel = false) => { if (!drag.current) return; drag.current = null; (cancel ? tx.cancel : tx.commit)(); };

	/** Put the viewport's shot camera on a cut camera and look through it. */
	function switchToCut(cameraId, source = now()) {
		const camera = source.cameras.find((entry) => entry.id === cameraId);
		if (!camera) return false;
		const receipt = tx.run("shot.placeCamera", cutCameraPlacement(camera, filmback));
		if (!receipt.ok) return false;
		setBlockingView({ activeCutId: camera.id, selection: { kind: "cut", id: camera.id } });
		if (!shell.lookThroughShot) shell.enterShotLook();
		return true;
	}
	// The mounted shot camera is what the viewport shows: a keyed or rail shot plays its own lens and roll onto it,
	// which the shot domain's fovDeg and the Details transform (roll 0) do not carry.
	const viewFraming = () => {
		const camera = shell.shotCamRef?.current, look = shell.shotLook?.current;
		if (!camera || !look) return framingOfTransform(shell.shotCameraTransform, shell.fovDeg);
		return { pos: { x: camera.position.x, y: camera.position.y, z: camera.position.z }, yaw: look.yaw, pitch: look.pitch, fovDeg: camera.fov, rollDeg: ((look.roll ?? 0) * 180) / Math.PI };
	};

	return {
		blocking, filmback, switchToCut, dragWrite, endDrag,
		/** A new cut camera where the viewport's shot camera stands now. */
		addCutFromView() {
			const { blocking: next, id } = addCutCamera(blocking, viewFraming());
			if (!id) { shell.setToast(ko("The cut board is full", "컷 보드가 가득 찼어요", "分镜板已满")); return null; }
			write(next);
			// the viewport is already standing there, so the new camera is the one it looks through
			setBlockingView({ selection: { kind: "cut", id }, ...(shell.lookThroughShot ? { activeCutId: id } : {}) });
			return id;
		},
		duplicateCut(cameraId) {
			const { blocking: next, id } = duplicateCutCamera(blocking, cameraId);
			if (id) { write(next); setBlockingView({ selection: { kind: "cut", id } }); }
			return id;
		},
		removeCut(cameraId) {
			write(removeCutCamera(blocking, cameraId));
			const view = blockingView();
			setBlockingView({ activeCutId: view.activeCutId === cameraId ? null : view.activeCutId, selection: view.selection?.id === cameraId ? null : view.selection });
		},
		patchCut(cameraId, patch) {
			const next = updateCutCamera(blocking, cameraId, patch);
			write(next);
			// the viewport follows the camera it is looking through
			if (blockingView().activeCutId === cameraId && !("name" in patch && Object.keys(patch).length === 1)) switchToCut(cameraId, next);
		},
		/** Bring a cut camera to where the viewport's shot camera stands now. */
		updateCutFromView(cameraId) {
			write(updateCutCamera(blocking, cameraId, viewFraming()));
			if (shell.lookThroughShot) setBlockingView({ activeCutId: cameraId });
		},
		dragCut(cameraId, patch) { dragWrite(updateCutCamera(now(), cameraId, patch)); },
		addNote(note) {
			const { blocking: next, id } = addNote(blocking, note);
			if (id) { write(next); setBlockingView({ selection: { kind: "note", id } }); }
			return id;
		},
		patchNote(noteId, patch) { write(updateNote(blocking, noteId, patch)); },
		dragNote(noteId, patch) { dragWrite(updateNote(now(), noteId, patch)); },
		removeNote(noteId) { write(removeNote(blocking, noteId)); setBlockingView({ selection: null }); },
		/** Lay cut cameras into the shot sequence (all of them, or the ones named), so every export reaches them. */
		sendToSequence(cameraIds = null) {
			const cuts = blocking.cameras.filter((camera) => !cameraIds || cameraIds.includes(camera.id))
				.map((camera) => ({ cutCameraId: camera.id, name: camera.name, framing: cutCameraFraming(camera) }));
			if (!cuts.length) return null;
			const receipt = tx.run("shot.layCuts", { cuts });
			if (receipt.ok) shell.setToast(ko(`Cut cameras in the sequence: ${receipt.summary}`, `컷 카메라를 시퀀스에 넣었어요: ${receipt.summary}`, `已将分镜摄影机加入序列：${receipt.summary}`));
			return receipt;
		},
	};
}
