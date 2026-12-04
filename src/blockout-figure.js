// The material pass of the blockout detail level (blockout-detail.js) on one drawn figure of a lowvis look
// (lowvis/studio/skin.jsx). The geometry stays the look's; only how it is painted changes. At Lv.3 nothing is touched.
//   mass  every mesh takes one flat grey material and the look's own edge lines are taken off: one mass
//   low   every material takes the one tone and drops its maps
// Lv.2 also draws no outline. That is not set here: the ink pass and the toon finish leave out a node flagged
// userData.noInk, and the flag goes on the figure's root (DETAIL_NO_INK), because a look shows and hides its hand
// shapes by their own `visible` at every render (skin-pose.js), which would undo a flag on each mesh.
import * as THREE from "three";
import { DETAIL_TONES, detailLevelOf } from "./blockout-detail.js";

/** What a figure's root carries in userData at `level`: the level and the look it is drawn in (QA reads what is drawn),
 *  and at Lv.2 the flag that keeps it out of the outline passes. */
export const detailMarks = (level, look) => ({ detailLevel: detailLevelOf(level), figureLook: look, ...(detailLevelOf(level) === "low" ? { noInk: true } : {}) });

const MAPS = ["map", "normalMap", "bumpMap", "roughnessMap", "metalnessMap", "emissiveMap", "aoMap", "alphaMap"];

/** Paints `root` for `level` and returns it. The materials it makes are disposed with the figure's own (its meshes hold them). */
export function paintForDetail(root, level) {
	const tone = DETAIL_TONES[detailLevelOf(level)];
	if (!tone) return root;
	const mass = detailLevelOf(level) === "mass", lines = [], seen = new Set();
	const flat = mass ? new THREE.MeshStandardMaterial({ color: tone, roughness: 0.8, metalness: 0 }) : null;
	root.traverse((node) => {
		if (node.isLine) { if (mass) lines.push(node); return; }
		if (!node.isMesh) return;
		if (mass) { for (const material of [node.material].flat()) if (material && !seen.has(material)) { seen.add(material); material.dispose(); } node.material = flat; return; }
		for (const material of [node.material].flat()) {
			if (!material || seen.has(material)) continue;
			seen.add(material);
			material.color?.set(tone);
			material.vertexColors = false;
			for (const key of MAPS) if (material[key]) material[key] = null;
			material.needsUpdate = true;
		}
	});
	// a look shows and hides its hand shapes by their own `visible` (block.js setPose), so a line is taken out, not hidden
	for (const line of lines) { line.removeFromParent(); line.geometry?.dispose(); line.material?.dispose?.(); }
	return root;
}
