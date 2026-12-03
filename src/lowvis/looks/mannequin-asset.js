// The mannequin look's model: public/lowvis/models/mannequin-male.glb (Quaternius, CC0; public/lowvis/models/README.md),
// read once per page or process and kept. The browser fetches it from the site; node (the tests, tools/lowvis) reads the
// file. GLTFLoader.parse needs no DOM for this texture-less binary glTF, so both take the same path from the bytes on.
// What is kept is the model fitted to the rig (mannequin-fit.js): every character clones that, nothing parses again.
//
// loadMannequin() starts the read on its first call and answers the same promise after; it never rejects: a model that
// cannot be read is null, and the look draws the cube look instead (mannequin-figure.js). mannequinAsset() is the kept
// model, or undefined while it is read.
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { fitToRig } from "./mannequin-fit.js";

/** The model's path under the site's root (vite serves public/ there) and in the source tree under public/. */
export const MANNEQUIN_MODEL = "lowvis/models/mannequin-male.glb";

let loading = null, asset;

/** The model's bytes: fetched in a page, read from public/ under node (process.getBuiltinModule: no import of node:fs
 *  for the page's bundle to trip on). */
async function bytes() {
	const fs = globalThis.process?.getBuiltinModule?.("node:fs");
	if (fs && typeof window === "undefined") {
		// this file is src/lowvis/looks/mannequin-asset.js: the model is public/<MANNEQUIN_MODEL> from the same root
		const file = new URL(import.meta.url.replace(/src\/lowvis\/looks\/[^/]+$/, `public/${MANNEQUIN_MODEL}`));
		const b = fs.readFileSync(file);
		return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
	}
	const res = await fetch(`${import.meta.env?.BASE_URL ?? "/"}${MANNEQUIN_MODEL}`);
	if (!res.ok) throw new Error(`${MANNEQUIN_MODEL}: HTTP ${res.status}`);
	return res.arrayBuffer();
}

/** The fitted model ({ scene, skeleton, ... }, mannequin-fit.js), read once; null when it could not be read. */
export function loadMannequin() {
	loading ??= bytes()
		.then(data => new GLTFLoader().parseAsync(data, ""))
		.then(gltf => (asset = fitToRig(gltf.scene)))
		.catch(error => {
			console.warn(`The mannequin look's model could not be read (${error?.message ?? error}); the cube look is drawn instead.`);
			return (asset = null);
		});
	return loading;
}

/** The kept model, null when it could not be read, undefined until loadMannequin has answered. */
export const mannequinAsset = () => asset;
