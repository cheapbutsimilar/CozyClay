// floor.js floorDepths / visitSkin and geometry.js's box distance (segPoints + sdBox) in WebAssembly (native/qa-rs,
// built into qa-rs.wasm by `npm run build:qa-wasm`). A skeleton's two skins (floor.js bodySkin: the 1 cm one floorDepths
// reads, the 3 cm one visitSkin walks) and its finger joints go up once (up to four skeletons held, the least used one
// replaced); a state's bones go up again only when their P or R array is not the one sent (a solver assigns fresh
// arrays), and visitSkin's world points are made once per such state, as far as a walk reaches, however often it is
// walked. The module keeps JS's float order and the host's Math.hypot, so the answers are the JS ones bit for bit
// (verify-motion3-qa-wasm.mjs). Node loads it at import; a browser fetches it, and the JS paths run until it is ready, if
// it fails to load (or is not the layout ABI says), or with CCLAY_QA_WASM=0. The buffers are the module's static ones,
// made once per skeleton: a call allocates none (floorDepths' answer is still a new Map, as the JS one is).
const url = new URL("./qa-rs.wasm", import.meta.url), imports = { m: { hypot: Math.hypot } };
const ABI = 1, SLOTS = 4, BLOCK = 256, ST = 12, SEG = 7, BOX = 15, FINGER_JOINTS = 20;
let X = null, V = null, maxParts = 0, maxSeg = 0, maxBox = 0, maxN = 0, maxPts = 0;
const slots = new Array(SLOTS).fill(null), used = new Array(SLOTS).fill(0), entries = new WeakMap(), refused = new WeakSet();
let clock = 0, walking = 0;

function ready(exports) {
	if (exports.abi?.() !== ABI) throw new Error(`qa-rs.wasm has layout ${exports.abi?.()}, this wrapper reads ${ABI} (npm run build:qa-wasm)`);
	X = exports;
	[maxParts, maxSeg, maxBox, maxN, maxPts] = [X.max_parts(), X.max_seg(), X.max_box(), X.max_n(), X.max_pts()];
	view();
}
const warn = why => console.warn(`qa-wasm: ${why}, the JS floor depth, skin walk and box distance run`);
const failed = error => warn(`the WebAssembly QA kernels did not load (${error?.message ?? error})`);
const fs = globalThis.process?.getBuiltinModule?.("node:fs"), off = globalThis.process?.env?.CCLAY_QA_WASM === "0";
if (off) warn("CCLAY_QA_WASM=0");
else if (fs) { try { ready(new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(url)), imports).exports); } catch (error) { failed(error); } }
else if (typeof fetch === "function") fetch(url).then(r => r.arrayBuffer()).then(b => WebAssembly.instantiate(b, imports)).then(m => ready(m.instance.exports)).catch(failed);

/** Whether the QA kernels can run on the module now. */
export const qaWasmReady = () => X !== null;

// the module only grows its memory in skin_alloc, so the views are made again there and nowhere else
function view() {
	const buf = X.memory.buffer, f64 = (ptr, n) => new Float64Array(buf, ptr, n);
	V = { part: new Int32Array(buf, X.out_part_ptr(), maxParts), depth: f64(X.out_depth_ptr(), maxParts), seg: f64(X.seg_in_ptr(), maxSeg * SEG),
		box: f64(X.box_in_ptr(), maxBox * BOX), min: f64(X.out_min_ptr(), maxSeg * maxBox), sd: f64(X.out_sd_ptr(), maxSeg * maxN),
		pin: f64(X.pts_in_ptr(), maxPts * 3), psd: f64(X.out_psd_ptr(), maxPts), fingers: new Int32Array(buf, X.finger_in_ptr(), 2 * FINGER_JOINTS + 2) };
	for (const e of slots) if (e) { e.S = f64(X.state_ptr(e.slot), e.bones.length * ST); e.pts = f64(X.skin_pts_ptr(e.slot), e.nPts * 3); }
}

/**
 * The module's slot holding skeleton sk's skins (uploaded on a miss from init(): { fine, coarse, fingers }, floor.js's
 * bodySkin decimations and geometry.js fingerRig), null for a rig without a fitted body or with more parts than it holds.
 */
function entryOf(sk, init) {
	const had = entries.get(sk);
	if (had && slots[had.slot] === had) { used[had.slot] = ++clock; return had; }
	if (refused.has(sk)) return null;
	const { fine, coarse, fingers } = init(sk) ?? {};
	const names = [], parts = new Map(), bones = [], boneIds = new Map();
	const id = (map, list, key) => { let i = map.get(key); if (i === undefined) { i = list.length; map.set(key, i); list.push(key); } return i; };
	const bp = skin => skin.map(([b, , part]) => [id(boneIds, bones, b), id(parts, names, part)]), fineBP = fine && bp(fine), coarseBP = coarse && bp(coarse);
	const hands = fingers?.sides.map(J => J && J.map(j => id(boneIds, bones, j))), handPart = ["l", "r"].map(k => id(parts, names, `fingers_${k}`));
	if (!fine || !coarse || names.length > maxParts) { refused.add(sk); return null; }
	const slot = used.indexOf(Math.min(...used)), caps = [];
	hands.forEach((J, h) => { V.fingers.set(J ?? new Array(FINGER_JOINTS).fill(-1), h * FINGER_JOINTS); if (J) for (let c = 0; c < 15; c++) caps.push(handPart[h]); });
	V.fingers.set(handPart, 2 * FINGER_JOINTS);
	X.skin_alloc(slot, fine.length, coarse.length, bones.length, fingers.r, fingers.past);
	const e = { slot, names, bones: Int32Array.from(bones), coarsePart: Int32Array.from(coarseBP, x => x[1]), nCoarse: coarse.length, caps: Int32Array.from(caps),
		r: fingers.r, nPts: coarse.length + caps.length * 3, mask: new Uint8Array(names.length), sentP: new Array(bones.length).fill(null), sentR: new Array(bones.length).fill(null), made: 0 };
	slots[slot] = e;
	view();
	[[fine, fineBP], [coarse, coarseBP]].forEach(([skin, ids], which) => {
		const Q = new Float64Array(X.memory.buffer, X.skin_q_ptr(slot, which), skin.length * 3), B = new Uint32Array(X.memory.buffer, X.skin_bp_ptr(slot, which), skin.length * 2);
		skin.forEach(([, q], k) => { Q.set(q, k * 3); B.set(ids[k], k * 2); });
	});
	X.skin_filled(slot);
	entries.set(sk, e);
	used[slot] = ++clock;
	return e;
}

/** The slot's state holds s: a bone goes up again only when its P or R array is not the one sent; its walk's points are then made again. */
function sync(e, s) {
	const { bones, sentP, sentR, S } = e;
	let moved = false;
	for (let i = 0; i < bones.length; i++) {
		const b = bones[i], p = s.P[b], R = s.R[b], o = i * ST;
		if (p !== sentP[i]) { S[o] = p[0]; S[o + 1] = p[1]; S[o + 2] = p[2]; sentP[i] = p; moved = true; }
		if (R !== sentR[i]) {
			const [r0, r1, r2] = R;
			S[o + 3] = r0[0]; S[o + 4] = r0[1]; S[o + 5] = r0[2]; S[o + 6] = r1[0]; S[o + 7] = r1[1]; S[o + 8] = r1[2]; S[o + 9] = r2[0]; S[o + 10] = r2[1]; S[o + 11] = r2[2];
			sentR[i] = R; moved = true;
		}
	}
	if (moved) e.made = 0;
}

/** floor.js floorDepths on the module: Map part -> depth in the order each part was first met; null when it cannot (init:
 * entryOf), or from inside a walk (its state upload would move the points the walk has still to make). */
export function floorDepthsWasm(sk, s, init) {
	if (walking) return null;
	const e = entryOf(sk, init);
	if (!e) return null;
	sync(e, s);
	const n = X.floor_depths(e.slot), { part, depth } = V, out = new Map();
	for (let i = 0; i < n; i++) out.set(e.names[part[i]], depth[i]);
	return out;
}

/**
 * floor.js visitSkin on the module's world points: the same points in the same order, whether the walk stopped (true)
 * or not (false); undefined when it cannot (no fitted body, or from inside a walk, whose points it would move).
 * keep is read once per part.
 */
export function visitSkinWasm(sk, s, visit, keep, init) {
	if (walking) return undefined;
	const e = entryOf(sk, init);
	if (!e) return undefined;
	sync(e, s);
	const { names, coarsePart, nCoarse, caps, r, pts, mask, slot } = e;
	if (keep) for (let p = 0; p < names.length; p++) mask[p] = keep(names[p]) ? 1 : 0;
	walking++;
	try {
		// the points are made BLOCK at a time as the walk reaches them, and kept for the state's next walks
		for (let i = 0, o = 0; i < nCoarse; i++, o += 3) {
			if (i === e.made) { X.skin_points(slot, i, Math.min(nCoarse, i + BLOCK)); e.made = Math.min(nCoarse, i + BLOCK); }
			const p = coarsePart[i];
			if (keep && mask[p] === 0) continue;
			if (visit(names[p], pts[o], pts[o + 1], pts[o + 2], 0)) return true;
		}
		if (e.made === nCoarse && caps.length) { X.skin_points(slot, nCoarse, e.nPts); e.made = e.nPts; }
		for (let c = 0, o = nCoarse * 3; c < caps.length; c++, o += 9) {
			const p = caps[c], nm = names[p];
			if (keep && mask[p] === 0) continue;
			if (visit(nm, pts[o], pts[o + 1], pts[o + 2], r) || visit(nm, pts[o + 3], pts[o + 4], pts[o + 5], r) || visit(nm, pts[o + 6], pts[o + 7], pts[o + 8], r)) return true;
		}
		return false;
	} finally { walking--; }
}

function putBox(k, { pos, R, half }) {
	const B = V.box, o = k * BOX, [r0, r1, r2] = R;
	B[o] = pos[0]; B[o + 1] = pos[1]; B[o + 2] = pos[2];
	B[o + 3] = r0[0]; B[o + 4] = r0[1]; B[o + 5] = r0[2]; B[o + 6] = r1[0]; B[o + 7] = r1[1]; B[o + 8] = r1[2]; B[o + 9] = r2[0]; B[o + 10] = r2[1]; B[o + 11] = r2[2];
	B[o + 12] = half[0]; B[o + 13] = half[1]; B[o + 14] = half[2];
}
function putSeg(k, a, b, n) {
	const G = V.seg, o = k * SEG;
	G[o] = a[0]; G[o + 1] = a[1]; G[o + 2] = a[2]; G[o + 3] = b[0]; G[o + 4] = b[1]; G[o + 5] = b[2]; G[o + 6] = n;
}

/** Math.min(...segPoints(a, b, n).map(p => sdBox(p, box))) on the module; null when n is more than it samples. */
export function segBoxMinWasm(a, b, n, box) {
	if (n > maxN) return null;
	putSeg(0, a, b, n); putBox(0, box);
	X.seg_box_min(1, 1);
	return V.min[0];
}

/** segBoxMinWasm against each of boxes: a view whose first boxes.length entries are the minima, valid until the next
 * call here; null when there are more boxes than the module holds. */
export function segBoxesMinWasm(a, b, n, boxes) {
	if (n > maxN || boxes.length > maxBox) return null;
	putSeg(0, a, b, n);
	for (let k = 0; k < boxes.length; k++) putBox(k, boxes[k]);
	X.seg_box_min(1, boxes.length);
	return V.min;
}

/** sdBox of each of n points on each capsule's axis ([part, a, b, r]: segPoints(a, b, n)) against box: a view holding
 * capsule c's point i at c * n + i, valid until the next call here; null when the module cannot take them. */
export function capsBoxSdWasm(caps, n, box) {
	if (n > maxN || caps.length > maxSeg) return null;
	for (let c = 0; c < caps.length; c++) putSeg(c, caps[c][1], caps[c][2], n);
	putBox(0, box);
	X.seg_box_min(caps.length, 1);
	return V.sd;
}
/** sdBox of each of points pts against box: a view of their distances, valid until the next call here; null for more
 * points than the module takes. */
export function pointsBoxSdWasm(pts, box) {
	if (pts.length > maxPts) return null;
	const P = V.pin;
	for (let k = 0, o = 0; k < pts.length; k++, o += 3) { const p = pts[k]; P[o] = p[0]; P[o + 1] = p[1]; P[o + 2] = p[2]; }
	putBox(0, box);
	X.pts_box_sd(pts.length);
	return V.psd;
}
