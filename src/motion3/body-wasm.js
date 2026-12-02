// body.js bodyDistance in WebAssembly (native/body-rs, built into body-rs.wasm by `npm run build:body-wasm`): the nearest
// skin of a fitted body. A body's grids go up once (up to four bodies held, the least used one replaced), a state's grid
// bones once per pose (re-sent when the state, its centres or any of those bones' P/R arrays changed: a solver assigns
// fresh arrays, pose.js forgetCentres drops the centres). The module keeps JS's float order and the host's Math, so the
// answer is the JS one bit for bit (verify-motion3-body-wasm.mjs): the cull's Math.hypot is the host's wherever the naive
// root could decide otherwise. Node loads it at import; a browser fetches it, and body.js runs the JS path until it is
// ready, if it fails to load (or is not the layout ABI says), or with CCLAY_BODY_WASM=0.
const url = new URL("./body-rs.wasm", import.meta.url), imports = { m: { hypot: Math.hypot, floor: Math.floor, min: Math.min } };
const ABI = 1, META = 8, ST = 15, SLOTS = 4;
let X = null, maxGrids = 0, maxPoints = 0, views = null;
const slots = new Array(SLOTS).fill(null), used = new Array(SLOTS).fill(0);
let clock = 0, lastBody = null, lastSlot = -1;
const st = { body: null, c: null, P: [], R: [] };
const masks = new WeakMap(), tooBig = new WeakSet();

function ready(exports) {
	if (exports.abi?.() !== ABI) throw new Error(`body-rs.wasm has layout ${exports.abi?.()}, this wrapper reads ${ABI} (npm run build:body-wasm)`);
	X = exports;
	maxGrids = X.max_grids();
	maxPoints = X.max_points();
	view();
}
const warn = why => console.warn(`body-wasm: ${why}, the JS skin distance runs`);
const failed = error => warn(`the WebAssembly skin distance did not load (${error?.message ?? error})`);
const fs = globalThis.process?.getBuiltinModule?.("node:fs"), off = globalThis.process?.env?.CCLAY_BODY_WASM === "0";
if (off) warn("CCLAY_BODY_WASM=0");
else if (fs) { try { ready(new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(url)), imports).exports); } catch (error) { failed(error); } }
else if (typeof fetch === "function") fetch(url).then(r => r.arrayBuffer()).then(b => WebAssembly.instantiate(b, imports)).then(m => ready(m.instance.exports)).catch(failed);

/** Whether bodyDistance can run on the module now. */
export const bodyWasmReady = () => X !== null;

// the module only grows its memory in body_init, so the views are made again there and nowhere else
function view() {
	const buf = X.memory.buffer;
	views = { S: new Float64Array(buf, X.state_ptr(), maxGrids * ST), pts: new Float64Array(buf, X.pts_ptr(), maxPoints * 3), D: new Float64Array(buf, X.out_d_ptr(), maxPoints), G: new Int32Array(buf, X.out_g_ptr(), maxPoints) };
}

/** The module's slot holding body's grids (uploaded on a miss), -1 for a body it cannot hold. */
function slotOf(body) {
	if (body === lastBody) return lastSlot;
	let i = slots.indexOf(body);
	if (i < 0) {
		if (tooBig.has(body) || body.grids.length > maxGrids) { tooBig.add(body); return -1; }
		i = used.indexOf(Math.min(...used));
		const meta = new Float64Array(X.memory.buffer, X.meta_ptr(), body.grids.length * META);
		body.grids.forEach((g, k) => meta.set([g.min[0], g.min[1], g.min[2], g.reach, g.dims[0], g.dims[1], g.dims[2], g.data.length], k * META));
		const ptr = X.body_init(i, body.grids.length, body.step);
		view();
		let at = ptr;
		for (const g of body.grids) { new Int8Array(X.memory.buffer, at, g.data.length).set(g.data); at += g.data.length; }
		slots[i] = body;
		if (st.body !== null && slots.indexOf(st.body) < 0) st.body = null;
	}
	used[i] = ++clock;
	lastBody = body; lastSlot = i;
	return i;
}

/** STATE holds state s (its grid centres c) for body's grids: a grid's bone goes up again only when its P or R array is
 * not the one sent (solvers assign fresh arrays), the centres when c is not (pose.js forgetCentres drops them). */
function sync(body, s, c) {
	const grids = body.grids, n = grids.length, S = views.S, all = st.body !== body, centres = all || st.c !== c;
	for (let i = 0; i < n; i++) {
		const b = grids[i].b, p = s.P[b], R = s.R[b], o = i * ST;
		if (centres) { const q = c[i]; S[o] = q[0]; S[o + 1] = q[1]; S[o + 2] = q[2]; }
		if (all || p !== st.P[i]) { S[o + 3] = p[0]; S[o + 4] = p[1]; S[o + 5] = p[2]; st.P[i] = p; }
		if (all || R !== st.R[i]) {
			S[o + 6] = R[0][0]; S[o + 7] = R[0][1]; S[o + 8] = R[0][2]; S[o + 9] = R[1][0]; S[o + 10] = R[1][1]; S[o + 11] = R[1][2]; S[o + 12] = R[2][0]; S[o + 13] = R[2][1]; S[o + 14] = R[2][2];
			st.R[i] = R;
		}
	}
	st.body = body; st.c = c;
}

/** The grids of body a skip set leaves out, as two 32-bit masks (kept per set, made again should its size change). */
function maskOf(body, skip) {
	if (!skip) return null;
	let m = masks.get(skip);
	if (m && m.body === body && m.size === skip.size) return m;
	m = { body, size: skip.size, lo: 0, hi: 0 };
	body.grids.forEach((g, i) => { if (skip.has(g.b)) { if (i < 32) m.lo |= 1 << i; else m.hi |= 1 << (i - 32); } });
	masks.set(skip, m);
	return m;
}

/** body.js bodyDistance on the module, given state s's grid centres c; null when the module cannot hold this body. */
export function bodyDistanceWasm(body, s, c, p, skip) {
	const slot = slotOf(body);
	if (slot < 0) return null;
	sync(body, s, c);
	const m = maskOf(body, skip), d = X.body_distance(slot, p[0], p[1], p[2], m ? m.lo : 0, m ? m.hi : 0), g = views.G[0];
	return { d, bone: g >= 0 ? body.grids[g].b : -1 };
}

/** bodyDistanceWasm for each of points pts (at most maxPoints a call), as { d, bone } each; null as bodyDistanceWasm. */
export function bodyDistancesWasm(body, s, c, pts, skip) {
	const slot = slotOf(body);
	if (slot < 0) return null;
	sync(body, s, c);
	const m = maskOf(body, skip), { pts: buf, D, G } = views, out = [];
	for (let at = 0; at < pts.length; at += maxPoints) {
		const n = Math.min(maxPoints, pts.length - at);
		for (let k = 0; k < n; k++) { const p = pts[at + k]; buf[k * 3] = p[0]; buf[k * 3 + 1] = p[1]; buf[k * 3 + 2] = p[2]; }
		X.body_depths(slot, n, m ? m.lo : 0, m ? m.hi : 0);
		for (let k = 0; k < n; k++) out.push({ d: D[k], bone: G[k] >= 0 ? body.grids[G[k]].b : -1 });
	}
	return out;
}
