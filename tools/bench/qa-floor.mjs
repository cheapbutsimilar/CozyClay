#!/usr/bin/env node
// npm run bench:qa: motion QA's floor depth, skin walk and box distance (src/motion3/qa/floor.js floorDepths / visitSkin,
// geometry.js segPoints + sdBox) on their JS references and on the WebAssembly module (qa-wasm.js, native/qa-rs), median
// of 5 runs each, in this process on the X Bot's fit: every state a fresh pose (so each call uploads its bones). floorDepths
// also against the flat-JS floor (the same walk on typed arrays, one max per part, no Map in the loop): the module has to
// beat that, not just the tuple walk. The compile: compileSpec of test/motion3/fixtures/bench-parkour-spec.json, a run
// being one fresh child process (CCLAY_QA_WASM=0 keeps it on JS) timing one compile after a warm-up one; the runs of the
// two paths alternate, so a machine that slows down mid-bench slows both.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { bodySkin, floorDepths, floorDepthsJs, visitSkin, visitSkinJs } from "../../src/motion3/qa/floor.js";
import { fingerCapsules, segBoxMin, segPointsJs, sdBoxJs, pointsBoxSd } from "../../src/motion3/qa/geometry.js";
import { qaWasmReady } from "../../src/motion3/qa/qa-wasm.js";
import { pose } from "../../src/motion3/compiler/pose.js";
import { ry } from "../../src/motion3/compiler/math.js";
import { skeletonFor } from "../../src/motion3/rigs/index.js";
import { compileSpec } from "../../src/motion3/pipeline.js";
import { motionScene } from "../../src/motion3/scene.js";

const RUNS = 5, POSES = 400, SPEC = new URL("../../test/motion3/fixtures/bench-parkour-spec.json", import.meta.url);
const median = xs => xs.slice().sort((a, b) => a - b)[xs.length >> 1];
let seed = 20261202;
const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647, range = (lo, hi) => lo + (hi - lo) * rnd();

function compileTime() {
	const doc = JSON.parse(readFileSync(SPEC, "utf8")), sk = skeletonFor(doc.model ?? "x-bot-tpose"), scene = motionScene(doc.objects ?? []);
	const once = () => { const t0 = performance.now(); compileSpec({ fps: 24, ...doc.spec }, { sk, scene }, {}); return performance.now() - t0; };
	once();
	return once();
}

if (process.argv[2] === "--compile") {
	console.log(JSON.stringify({ wasm: qaWasmReady(), time: compileTime() }));
	process.exit(0);
}
if (!qaWasmReady()) throw new Error("bench: the WebAssembly QA kernels did not load (npm run build:qa-wasm)");

const sk = skeletonFor("x-bot-tpose"), H = /^(hand|fingers)_[lr]$/;
const states = Array.from({ length: POSES }, () => pose(sk, {
	root: [range(-0.2, 0.2), range(0.2, 1), range(-0.2, 0.2)], yaw: range(-180, 180), pitch: range(-60, 60), spine_pitch: range(-20, 50), spine_yaw: range(-30, 30),
	abend_l: range(0, 150), abend_r: range(0, 150), aswing_l: range(-60, 60), aswing_r: range(-60, 60), arm_rest: range(30, 90),
}, {}).s);

/** The flat-JS floor: floorDepths' skin walk on typed arrays (bone, part, q), one max per part in first-met order. */
function flatFloor() {
	const skin = bodySkin(sk), names = [], ids = new Map(), n = skin.length, bone = new Int32Array(n), part = new Int32Array(n), q = new Float64Array(n * 3);
	skin.forEach(([b, p, nm], k) => { if (!ids.has(nm)) { ids.set(nm, names.length); names.push(nm); } bone[k] = b; part[k] = ids.get(nm); q.set(p, k * 3); });
	const at = new Int32Array(names.length), order = new Int32Array(names.length), depth = new Float64Array(names.length);
	return s => {
		at.fill(-1);
		let m = 0;
		for (let k = 0; k < n; k++) {
			const b = bone[k], R = s.R[b][1], d = -(s.P[b][1] + R[0] * q[k * 3] + R[1] * q[k * 3 + 1] + R[2] * q[k * 3 + 2]), p = part[k];
			if (at[p] < 0) { at[p] = m; order[m] = p; depth[m++] = d; } else if (!(depth[at[p]] >= d)) depth[at[p]] = d;
		}
		const out = new Map();
		for (let i = 0; i < m; i++) out.set(names[order[i]], depth[i]);
		return out;
	};
}

/** The other shape for visitSkin, a fused flat-JS walk: each point made from typed arrays as it is visited (nothing made
 * that an early stop does not reach, nothing kept for the state's next walk); the fingers as fingerCapsules gives them. */
function flatWalk() {
	const skin = bodySkin(sk, 0.03), n = skin.length, bone = new Int32Array(n), q = new Float64Array(n * 3), part = skin.map(x => x[2]);
	skin.forEach(([b, p], k) => { bone[k] = b; q.set(p, k * 3); });
	return (s, visit, keep = null) => {
		for (let k = 0, o = 0; k < n; k++, o += 3) {
			if (keep && !keep(part[k])) continue;
			const b = bone[k], R = s.R[b], P = s.P[b], q0 = q[o], q1 = q[o + 1], q2 = q[o + 2];
			if (visit(part[k], P[0] + R[0][0] * q0 + R[0][1] * q1 + R[0][2] * q2, P[1] + R[1][0] * q0 + R[1][1] * q1 + R[1][2] * q2, P[2] + R[2][0] * q0 + R[2][1] * q1 + R[2][2] * q2, 0)) return true;
		}
		for (const side of ["Left", "Right"]) for (const [nm, a, b, r] of fingerCapsules(sk, s, side)) {
			if (keep && !keep(nm)) continue;
			for (let i = 0; i < 3; i++) { const t = i / 2; if (visit(nm, a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, r)) return true; }
		}
		return false;
	};
}

/** µs per call of f(i) over the states, median of RUNS (one warm-up), each run at least 20 ms; and a checksum of its answers. */
function time(f) {
	const pass = () => { let sum = 0; for (let i = 0; i < POSES; i++) sum += f(i); return sum; };
	let passes = 1;
	for (let t0 = performance.now(); performance.now() - t0 < 20; passes++) pass();
	const run = () => { const t0 = performance.now(); let sum = 0; for (let k = 0; k < passes; k++) sum = pass(); return [((performance.now() - t0) * 1000) / (passes * POSES), sum]; };
	const runs = Array.from({ length: RUNS }, run);
	return { us: median(runs.map(r => r[0])), sum: runs[0][1] };
}
const pair = (what, js, wasm) => {
	if (!Object.is(js.sum, wasm.sum)) throw new Error(`bench: ${what}: the two paths disagree (${js.sum} vs ${wasm.sum})`);
	return `| ${what} | ${js.us.toFixed(2)} µs | ${wasm.us.toFixed(2)} µs | ${(js.us / wasm.us).toFixed(2)}x |`;
};

const depthSum = m => { let t = 0; for (const v of m.values()) t += v; return t; };
const flat = flatFloor(), skinOnly = m => { let t = 0; for (const [p, v] of m) if (!p.startsWith("fingers_")) t += v; return t; };
const fj = time(i => depthSum(floorDepthsJs(sk, states[i]))), fw = time(i => depthSum(floorDepths(sk, states[i])));
const ff = time(i => skinOnly(flat(states[i]))), fws = time(i => skinOnly(floorDepths(sk, states[i])));

// the callbacks of support.js and relaxed.js: a test on the point, accumulating into a typed array (no boxed number)
const acc = new Float64Array(1), sumUp = v => i => { acc[0] = 0; v(sk, states[i], (_, x, y, z, r) => { acc[0] += y + r; return false; }); return acc[0]; };
const keepHands = v => i => { acc[0] = 0; v(sk, states[i], (_, x, y, z, r) => { acc[0] += x + r; return false; }, p => H.test(p)); return acc[0]; };
const carries = v => i => +v(sk, states[i], (_, x, y, z, r) => y - r < -1) + +v(sk, states[i], (_, x, y, z, r) => x - r > 2, p => H.test(p)) + +v(sk, states[i], (_, x, y, z, r) => y - r > 3);
const early = v => i => { acc[0] = 0; v(sk, states[i], (_, x, y) => (acc[0]++, y < 0.4)); return acc[0]; };
const fused = flatWalk(), fusedV = (_, s, visit, keep) => fused(s, visit, keep);
const walks = [["callback never stops", sumUp], ["keep = hands", keepHands], ["x3 on one state (skinCarries' shape)", carries], ["stops early", early]]
	.map(([what, f]) => ({ what, js: time(f(visitSkinJs)), wasm: time(f(visitSkin)), fused: time(f(fusedV)) }));

const boxes = states.map(() => ({ pos: [range(-0.5, 0.5), 0, range(-0.5, 0.5)], R: ry(range(-180, 180)), half: [range(0.1, 0.5), range(0.2, 0.6), range(0.1, 0.5)] }));
const segs = states.map(s => [s.P[sk.index.LeftForeArm], s.P[sk.index.LeftHand]]);
const segMinJs = i => Math.min(...segPointsJs(segs[i][0], segs[i][1]).map(p => sdBoxJs(p, boxes[i])));
const probes = states.map(s => Array.from({ length: 120 }, (_, j) => s.P[j % s.P.length]));
const ptsJs = i => { let t = 0; for (const p of probes[i]) t += sdBoxJs(p, boxes[i]); return t; };
const ptsW = i => { const P = probes[i], d = pointsBoxSd(P, boxes[i]); let t = 0; for (let j = 0; j < P.length; j++) t += d[j]; return t; };
const one = time(i => sdBoxJs(segs[i][0], boxes[i]));

const compile = { js: [], wasm: [] };
for (let i = 0; i < RUNS; i++) {
	for (const [name, env] of [["js", { CCLAY_QA_WASM: "0" }], ["wasm", {}]]) {
		const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "--compile"], { env: { ...process.env, ...env }, encoding: "utf8" });
		if (r.status !== 0) throw new Error(r.stderr);
		const out = JSON.parse(r.stdout.trim().split("\n").at(-1));
		if (out.wasm !== (name === "wasm")) throw new Error(`bench: the ${name} compile ran the other path`);
		compile[name].push(out.time);
	}
}

console.log(`Node ${process.version}, x-bot-tpose (${bodySkin(sk).length} 1 cm and ${bodySkin(sk, 0.03).length} 3 cm skin points), ${POSES} fresh poses, median of ${RUNS} runs\n`);
console.log("| Call | JS | WASM | Speedup |\n|---|---|---|---|");
console.log(pair("floorDepths (skin + fingers, Map)", fj, fw));
console.log(pair("floorDepths skin parts: flat JS vs WASM", ff, fws));
for (const w of walks) console.log(pair(`visitSkin, ${w.what}`, w.js, w.wasm));
console.log(pair("min(segPoints(a, b, 9).map(sdBox)) vs segBoxMin", time(segMinJs), time(i => segBoxMin(segs[i][0], segs[i][1], boxes[i]))));
console.log(pair("sdBox x 120 points vs pointsBoxSd (footDepths' shape)", time(ptsJs), time(ptsW)));
console.log(`| sdBox, one point (stays JS) | ${one.us.toFixed(3)} µs | | |`);
console.log(`\n| floorDepths' skin walk | µs |\n|---|---|\n| JS reference (tuples, Map per point) | ${fj.us.toFixed(1)} |\n| flat JS | ${ff.us.toFixed(1)} |\n| WASM (with the bone upload) | ${fw.us.toFixed(1)} |`);
console.log("\n| visitSkin's shape | JS reference | fused flat-JS walk | WASM points, made per state as far as walked, kept |\n|---|---|---|---|");
for (const w of walks) {
	if (!Object.is(w.fused.sum, w.js.sum)) throw new Error(`bench: the fused walk disagrees (${w.what})`);
	console.log(`| ${w.what} | ${w.js.us.toFixed(1)} µs | ${w.fused.us.toFixed(1)} µs | ${w.wasm.us.toFixed(1)} µs |`);
}
console.log(`\n| compileSpec bench-parkour-spec.json | JS | WASM | Speedup |\n|---|---|---|---|\n| ms | ${median(compile.js).toFixed(1)} | ${median(compile.wasm).toFixed(1)} | ${(median(compile.js) / median(compile.wasm)).toFixed(2)}x |`);
