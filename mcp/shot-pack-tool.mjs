/**
 * export_shot_pack (#33): the Seedance shot pack, out of the Studio's Export menu and onto disk.
 *
 * The pack is rendered by the connected editor, through the same export pipeline its menu item uses
 * (src/shell/seedance-pack-export.js): this server has no renderer. It asks over the live hub, the way capture_frame
 * asks for a frame, once per shot with the `export_shot_pack` command (LIVE-PROTOCOL.md), checks what comes back is the
 * ZIP it claims to be, and writes it under the project root. Without an editor there is nothing to render, and the
 * tool says so instead of writing an empty pack.
 */
import { constants as fsConstants } from "node:fs";
import { lstat, mkdir, open, realpath } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";

import { z } from "zod";

import { seedancePackName } from "../src/seedance-pack.js";
import { findShot } from "../src/shot-sequence.js";
import { STEP_MODES } from "../src/stepping.js";
import { MAX_COMMAND_TIMEOUT_MS } from "./live-hub.mjs";

// writes the files it is asked for outside the scene; overwrite: true replaces an earlier pack
const ANNOTATIONS = Object.freeze({ readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true });
const ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);

/** The pose step, as "2", "2s" or 2: the A5 rhythm characters play and export on. */
export const stepSchema = z.preprocess((value) => (typeof value === "number" || typeof value === "string" ? String(value).trim().replace(/^(\d)s$/i, "$1") : value), z.enum(STEP_MODES));
export const STEP_LABELS = Object.freeze({ 1: "on 1s (every frame)", 2: "on 2s (each pose held 2 frames)", 3: "on 3s (each pose held 3 frames)", keys: "key-pose hold" });
/** What to say when a shot reference does not resolve. */
export const shotHint = (shots) => (shots.length
	? `Shots: ${shots.map((shot, index) => `${index + 1}=${shot.name} (${shot.id})`).join(", ")}.`
	: "The timeline has no shots; add one with add_shot or plan_sequence.");

const inside = (root, path) => path === root || path.startsWith(root.endsWith(sep) ? root : root + sep);

/** The deepest part of `path` that is on disk, by lstat: a link counts even when what it names is gone. */
async function existingAncestor(path) {
	for (let current = path; ; current = dirname(current)) {
		try {
			await lstat(current);
			return current;
		} catch (error) {
			if (!["ENOENT", "ENOTDIR"].includes(error?.code) || dirname(current) === current) throw error;
		}
	}
}

/** The pack the editor answered, as the bytes of one ZIP; anything else is refused before it reaches the disk. */
function packBytes(pack) {
	if (!pack || pack.mimeType !== "application/zip" || pack.encoding !== "base64" || typeof pack.data !== "string") throw new Error("Live editor returned an invalid shot pack payload.");
	const bytes = Buffer.from(pack.data, "base64");
	if (bytes.length < ZIP_MAGIC.length || bytes.length !== pack.byteSize || !bytes.subarray(0, ZIP_MAGIC.length).equals(ZIP_MAGIC)) throw new Error("Live editor returned a shot pack that is not a ZIP of the size it reported.");
	return bytes;
}

/** A pack's reference sheet count: the pictures under refs/ and the slots of the shot that carry a sheet. */
const refsOf = (manifest) => ({ files: Number(manifest?.refs?.files) || 0, slots: Number(manifest?.refs?.slots) || 0 });

const tool = (name, config, handler) => ({ name, title: config.title, description: config.description, inputSchema: config.inputSchema, annotations: ANNOTATIONS, live: true, handler });

export const createShotPackTool = (context) => {
	const { scene, text, liveError } = context;
	// Packs go under the project root, like project files: a folder there is made on demand, a link out of it refused.
	// The realpath after mkdir stays as the second check, for a path that changed between the first one and the making.
	const resolveOutDir = async (outDir) => {
		const root = await context.projectRootPromise;
		if (!root) throw new Error("export_shot_pack needs a project root to write under (COZYCLAY_PROJECT_ROOT).");
		const requested = resolve(root, outDir);
		if (!inside(root, requested)) throw new Error(`Shot packs are written under the project root ${root}; "${outDir}" is outside it.`);
		const escapes = new Error(`"${outDir}" leads outside the project root ${root}.`);
		// Before anything is made: mkdir follows a link on the way, so the part of the path that exists is
		// resolved first and a refused request leaves the disk as it was. A link to nowhere is refused too.
		const anchor = await realpath(await existingAncestor(requested)).catch(() => null);
		if (!anchor || !inside(root, anchor)) throw escapes;
		await mkdir(requested, { recursive: true });
		const real = await realpath(requested);
		if (!inside(root, real)) throw escapes;
		return { root, path: real };
	};
	const writePack = async (path, bytes, overwrite) => {
		const flags = fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_NOFOLLOW | (overwrite ? fsConstants.O_TRUNC : fsConstants.O_EXCL);
		let file;
		try {
			file = await open(path, flags, 0o600);
		} catch (error) {
			throw error?.code === "EEXIST" ? new Error(`${path} already exists; pass overwrite: true to replace it.`) : error;
		}
		try {
			await file.writeFile(bytes);
		} finally {
			await file.close();
		}
	};

	return tool(
		"export_shot_pack",
		{
			title: "Export Seedance shot packs",
			description:
				"Unlike capture_frame, export_shot_pack renders whole shots through the connected editor and writes one Seedance shot pack ZIP per shot to a local folder instead of returning a preview frame. " +
				"Each ZIP holds the shot's RGB, depth and normal clips (frame for frame through one camera), its first and last frame, the Seedance camera prompt (text-only and reference-clip), the shot recipe, camera.json, a manifest and a README; " +
				"when a cast member or prop of the shot carries a reference sheet (set_reference_sheet) it also holds refs/ with the pictures, refs/sheets.json (slot, prompt tag, file) and refs/assemble.md, and the answer counts them as refs: { files, slots }. " +
				"It exports every shot on the timeline, or the ones named in shots; step sets the pose rhythm first. The files go to out_dir under the project root as cozyclay-seedance-<n>-<shot>.zip and the answer lists each path, byte size, frame count and warning. " +
				"It needs a connected CozyClay editor to render (memory-only MCP has no renderer) and takes about as long as three video exports per shot, so keep shots short: 3-5 s is also what a Seedance reference clip holds best.",
			inputSchema: {
				out_dir: z.string().min(1).max(400).default("shot-packs").describe("folder for the ZIPs, inside the project root; created when missing"),
				shots: z.array(z.string().min(1).max(120)).min(1).max(64).optional().describe("shots to export: ids, names or 1-based timeline indexes; every shot when omitted"),
				step: stepSchema.optional().describe('pose step to render on: "1", "2", "3" or "keys"; the editor\'s current step when omitted'),
				overwrite: z.boolean().default(false).describe("replace a pack that is already in out_dir"),
				timeoutMs: z.number().int().min(1).max(MAX_COMMAND_TIMEOUT_MS).default(MAX_COMMAND_TIMEOUT_MS).describe("how long the hub waits for one shot's pack"),
			},
		},
		async ({ out_dir = "shot-packs", shots: refs, step, overwrite = false, timeoutMs = MAX_COMMAND_TIMEOUT_MS }) => {
			const hub = context.hub();
			if (!hub?.connected) {
				return liveError(new Error(context.noLiveEditor(
					"export_shot_pack requires a connected CozyClay editor to render the pack. Open the Studio in a browser tab (npm run dev, or the cozyclay launcher) " +
					"so it connects to this server, check it with live_status, then call export_shot_pack again. Shots planned without an editor are kept by save_project.",
				)));
			}
			const workspaceHandle = context.liveWorkspace.getStore();
			try {
				await context.refreshLiveDescription(workspaceHandle);
				const all = scene().shotDocument?.shots ?? [];
				if (!all.length) return liveError(new Error("The timeline has no shot to pack; add one with add_shot or plan_sequence."));
				const targets = (refs ?? all.map((shot) => shot.id)).map((ref) => findShot(all, ref) ?? ref);
				const unknown = targets.filter((target) => typeof target === "string");
				if (unknown.length) return liveError(new Error(`No shot ${unknown.map((ref) => `"${ref}"`).join(", ")}. ${shotHint(all)}`));
				const out = await resolveOutDir(out_dir);
				if (step !== undefined) {
					const stepped = await context.executeStudioCommand({ action: "view.setStepMode", args: { mode: step } });
					if (!stepped.ok) return context.studioResult(stepped);
				}
				const packs = [], failed = [];
				for (const shot of [...new Set(targets)]) {
					const index = all.indexOf(shot), named = { id: shot.id, name: shot.name, index: index + 1 };
					try {
						const pack = await hub.command("export_shot_pack", { shotId: shot.id }, workspaceHandle, { timeoutMs });
						const bytes = packBytes(pack), path = join(out.path, seedancePackName(shot, index));
						await writePack(path, bytes, overwrite);
						packs.push({ shot: named, path, file: relative(out.root, path), byteSize: bytes.length, files: pack.files?.length ?? null,
							frames: pack.manifest?.frames?.count ?? null, durationS: pack.manifest?.durationS ?? null, stepMode: pack.manifest?.stepMode ?? null, refs: refsOf(pack.manifest), warnings: pack.manifest?.warnings ?? [] });
					} catch (error) {
						failed.push({ shot: named, ...(typeof error?.code === "string" ? { code: error.code } : {}), error: error?.message ?? String(error) });
					}
				}
				// refs: the reference sheet files packed under refs/ and the slots they belong to, per pack and summed over the packs
				const packed = { files: packs.reduce((sum, pack) => sum + pack.refs.files, 0), slots: packs.reduce((sum, pack) => sum + pack.refs.slots, 0) };
				const report = { outDir: out.path, exported: packs.length, refs: packed, packs, ...(failed.length ? { failed } : {}) };
				return failed.length ? { content: [{ type: "text", text: JSON.stringify(report) }], isError: true } : text(JSON.stringify(report));
			} catch (error) {
				return liveError(error);
			}
		},
	);
};
