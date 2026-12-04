// The live import_sheet_image command (mcp/LIVE-PROTOCOL.md, #39): a picture sent as a data URL is stored the way a
// file picked on the Reference sheet card is (importImageFile: decoded, longest edge 2048, named by the hash of its
// stored bytes) and answered by its id, which set_reference_sheet then binds. The scene is not edited here.
import { importImageFile } from "../scene-assets.js";
import { rememberAsset } from "../scene-asset-cache.js";

const DATA_URL = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/;
const refuse = (message) => { throw Object.assign(new Error(message), { code: "INVALID_ARGUMENT" }); };

/**
 * @param {{ dataUrl: string, name?: string }} args
 * @param {{ importImage?: typeof importImageFile, remember?: typeof rememberAsset }} [ports]  for tests
 * @returns {Promise<{ assetId: string, type: string, width: number, height: number, byteSize: number }>}
 */
export async function liveImportSheetImage(args = {}, { importImage = importImageFile, remember = rememberAsset } = {}) {
	const match = typeof args.dataUrl === "string" ? DATA_URL.exec(args.dataUrl) : null;
	if (!match) refuse("dataUrl must be a base64 data URL of a PNG, JPEG, WebP or GIF image.");
	if (args.name !== undefined && typeof args.name !== "string") refuse("name must be text.");
	const binary = atob(match[2].replace(/\s+/g, "")), bytes = new Uint8Array(binary.length);
	for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
	let asset;
	try {
		asset = await remember(await importImage(new File([bytes], args.name || `reference.${match[1].split("/")[1]}`, { type: match[1] })));
	} catch (error) {
		refuse(`The picture could not be stored: ${error.message}`);
	}
	return { assetId: asset.id, type: asset.type, width: asset.width, height: asset.height, byteSize: asset.bytes.byteLength };
}
