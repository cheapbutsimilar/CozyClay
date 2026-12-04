import { memo, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import { ProxyFigure } from "./proxy-figure.jsx";
import { CharacterLoadBoundary } from "./character-load-boundary.js";
import { ImportedCharacter } from "./imported-character.jsx";
import { isImportedCharacter } from "./character-rig.js";
import { isProxyFigure } from "./scenes.js";
import { applyPartColours } from "./part-colours.js";
import { applyHipsOffset, applyPose, primeBindPose } from "./poses.js";
import { REST_BONES } from "./stage-startup-defaults.js";
import { buildRigModel } from "./rig-model.js";
import { heldFrame, useStepMode } from "./stepping-store.js";
import { playbackFrame, usePlaybackSnapshot } from "./motion/playback-frame-store.js";
import { placementAt } from "./root-path.js";
import { shotAtFrame } from "./cuts.js";
import { sampleAt } from "./sample-at.js";
import { DETAIL_TONES, detailLevelOf, lookForLevel } from "./blockout-detail.js";
import { detailMarks } from "./blockout-figure.js";
import { FIGURE, lookBody } from "./lowvis/studio/figure.js";
import { DEFAULT_POSE } from "./poses.js";

/** The rig the stand-in of an imported character is built on at Lv.1 and Lv.2: the look's own rig. */
const STAND_IN_RIG = "x-bot-tpose";

// Memoized: unchanged cast members skip re-rendering on every playhead tick.
// detail: the scene's blockout detail level (blockout-detail.js; none given: Lv.3). It picks the look the rig model is
// built in and the one tone it is painted in; everything else about the character is read as before.
export const Character = memo(function Character({ character, detail = null, ...props }) {
	const level = detailLevelOf(detail), look = lookForLevel(level, FIGURE ?? "block");
	if (isImportedCharacter(character)) {
		// an imported character (character-import.js) plays on its own file's bones
		if (level === "detail") return <ImportedCharacter {...props} character={character} />;
		// Lv.1 and Lv.2: the block / doll figure standing where the character is placed. Its file is not asked for, and
		// no rig is reported: a take of the file's own bones has nothing to play on here, so the figure stands, as large as
		// the rig characters beside it (figure.js lookBody).
		const { onRig: _file, url: _url, ...placed } = props;
		return <RiggedCharacter {...placed} model={STAND_IN_RIG} look={look} level={level} pose={DEFAULT_POSE} scale={lookBody()} />;
	}
	if (isProxyFigure(props)) return <ProxyFigure {...props} />;
	// a model the Studio cannot make (a scene from another build) falls back to the proxy figure instead of crashing the stage
	return (
		<CharacterLoadBoundary key={props.model} url={props.model} fallback={<ProxyFigure {...props} />}>
			<RiggedCharacter {...props} look={look} level={level} />
		</CharacterLoadBoundary>
	);
});

export const PlaybackCharacter = memo(function PlaybackCharacter({
	entry,
	clip,
	shots,
	...props
}) {
	const frame = usePlaybackSnapshot(playbackFrame);
	useStepMode(); // a new step mode moves the body to its held pose
	const placement = placementAt(entry, frame, {
		shotAt: (at) => shotAtFrame(shots, at),
		takeRoot: clip ? sampleAt({ frameCount: clip.frames, motion: clip }, null, heldFrame(frame, clip)).subject : null,
	});
	return (
		<Character
			{...props}
			character={entry}
			position={[placement.x, entry.y ?? 0, placement.z]}
			rot={placement.rot}
			pose={clip ? null : (placement.pose ?? props.pose)}
			posture={placement.posture}
		/>
	);
});

const RiggedCharacter = memo(function RiggedCharacter({ model: modelId, position, rot, tint: ownTint, pose, scale = 1, onRig, pickId, partColoursEnabled: ownPartColours = false, partColoursMode = "shaded", look, level = "detail" }) {
	// Lv.1 and Lv.2 paint the whole figure in the level's one tone: no tint, no darker joints, no part colours
	const tone = DETAIL_TONES[level], tint = tone ?? ownTint, partColoursEnabled = ownPartColours && !tone;
	const model = useMemo(() => {
		const clone = buildRigModel(modelId, look);
		// The rig model is in centimetres; `scale` is the FILMED person's stature.
		// THE INVARIANT: extraction divided this take's root travel by that
		// stature, so the clip and the scale must travel together — apply one
		// without the other and every stride overshoots by the same factor and
		// the feet skate. It belongs HERE, on the world transform, and never
		// inside rig space: playback.js derives prep.scale from the bind pose,
		// so a scaled bone hierarchy would be measured as a different rig.
		clone.scale.setScalar(0.01 * scale);
		clone.traverse((child) => {
			if (child.isMesh) {
				// warm clay reads as a maquette; cold grey reads as a broken render.
				// Its colour is the tint, set below in place.
				child.material = new THREE.MeshStandardMaterial({
					// A slightly tighter highlight gives the clay enough form to read
					// at blocking distance without turning it into shiny plastic.
					roughness: 0.66,
					metalness: 0,
					envMapIntensity: 0.35,
				});
				child.frustumCulled = false;
				// The subject's own shadow is what plants it on the deck; a blocking
				// frame without one leaves the figure floating over flat colour.
				child.castShadow = true;
				child.receiveShadow = true;
			}
		});
		// the level and the look on the root; at Lv.2 the root is left out of the outline passes (blockout-figure.js)
		Object.assign(clone.userData, detailMarks(level, look));
		if (partColoursEnabled) applyPartColours(clone, partColoursMode);
		// Stamp the bind pose while the rig is still untouched: the pose effect
		// below runs immediately after and would otherwise be baked into "rest".
		primeBindPose(clone);
		return clone;
	}, [modelId, look, level, partColoursEnabled, partColoursMode]);

	// The tint recolours the clay in place, before the next frame. It must not rebuild the clone: a colour
	// picker streams a value every drag frame, and a new clone re-binds the rig (playback, IK, contact radii).
	// The dark parts (Figure_Joints: soles, eyes) take a darkened
	// shade of the body tint so they read as separate pieces. The shipped clay is intentionally pale,
	// but the stage deck is pale too: a small value drop keeps the authored hue and restores silhouette
	// contrast in the editor. Part colours paint the vertices themselves and keep their white material.
	const invalidate = useThree((state) => state.invalidate);
	useLayoutEffect(() => {
		if (partColoursEnabled) return;
		const bodyTint = new THREE.Color(tint).multiplyScalar(tone ? 1 : 0.9);
		const jointTint = bodyTint.clone().multiplyScalar(tone ? 1 : 0.62);
		model.traverse((child) => {
			if (child.isMesh) child.material.color.copy(/_Joints$/i.test(child.name) ? jointTint : bodyTint);
		});
		invalidate();
	}, [model, tint, tone, partColoursEnabled, invalidate]);

	// A new stature (a fresh extraction on this character) must not rebuild the
	// clone — that would drop the rig the playback effects hold. Only the world
	// transform moves; the same invariant as above applies.
	useEffect(() => {
		model.scale.setScalar(0.01 * scale);
	}, [model, scale]);

	useEffect(() => {
		// During playback the pose prop is null and the motion drives the rig;
		// this effect can flush AFTER the playback effect in a later commit
		// (measured: playback at t, pose reset at t+1.8ms), and resetting to
		// REST then would clobber the animation back to the bind pose. So a
		// null pose means "playback owns the rig" — do not touch it.
		if (!pose) return;
		// every joint is reset first, otherwise switching presets leaves stale limbs
		applyPose(model, { ...REST_BONES, ...pose.bones });
		// A measured pose (photo, bottled take frame) carries its hips height;
		// rotations alone would leave a crouch floating at standing height.
		applyHipsOffset(model, pose.rootY ?? 0);
	}, [model, pose]);

	const onRigRef = useRef(onRig);
	onRigRef.current = onRig;
	// Report on MODEL change only — a per-render callback identity change
	// must not re-run this effect.
	useEffect(() => {
		onRigRef.current?.(model);
	}, [model]);

	return (
		// characterPick makes the body a first-class click target: the Scene
		// picker walks up from any hit mesh, finds the tag, and routes the
		// selection to the hierarchy so the Inspector owns the controls.
		<group position={position} rotation={[0, (rot * Math.PI) / 180, 0]} userData={pickId ? { characterPick: pickId } : undefined}>
			<primitive object={model} />
		</group>
	);
});
