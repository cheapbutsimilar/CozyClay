#!/usr/bin/env node
// npm run bench:body: the self-collision skin distance (src/motion3/body.js bodyDistance) on its JS reference and on the
// WebAssembly module (body-wasm.js, native/body-rs), median of 5 runs each. The kernel: 100 random poses x 2000 random
// points on the X Bot's fit, in this process. The compile: compileSpec of test/motion3/fixtures/bench-parkour-spec.json,
// a run being one fresh child process (CCLAY_BODY_WASM=0 keeps it on JS) timing one compile after a warm-up one; the runs
// of the two paths alternate, so a machine that slows down mid-bench slows both.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { bodyFor, bodyDistance, bodyDistanceJs } from "../../src/motion3/body.js";
import { bodyWasmReady } from "../../src/motion3/body-wasm.js";
import { pose } from "../../src/motion3/compiler/pose.js";
import { skeletonFor } from "../../src/motion3/rigs/index.js";
import { compileSpec } from "../../src/motion3/pipeline.js";
import { motionScene } from "../../src/motion3/scene.js";

const RUNS = 5, POSES = 100, POINTS = 2000, SPEC = new URL("../../test/motion3/fixtures/bench-parkour-spec.json", import.meta.url);
const median = xs => xs.slice().sort((a, b) => a - b)[xs.length >> 1];
let seed = 20261201;
const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647, range = (lo, hi) => lo + (hi - lo) * rnd();

function compileTime() {
	const doc = JSON.parse(readFileSync(SPEC, "utf8")), sk = skeletonFor(doc.model ?? "x-bot-tpose"), scene = motionScene(doc.objects ?? []);
	const once = () => { const t0 = performance.now(); compileSpec({ fps: 24, ...doc.spec }, { sk, scene }, {}); return performance.now() - t0; };
	once();
	return once();
}

if (process.argv[2] === "--compile") {
	console.log(JSON.stringify({ wasm: bodyWasmReady(), time: compileTime() }));
	process.exit(0);
}

function kernel() {
	const sk = skeletonFor("x-bot-tpose"), body = bodyFor(sk);
	const states = Array.from({ length: POSES }, () => pose(sk, {
		root: [range(-0.2, 0.2), range(0.7, 1), range(-0.2, 0.2)], yaw: range(-180, 180), spine_pitch: range(-20, 50), spine_yaw: range(-30, 30),
		abend_l: range(0, 150), abend_r: range(0, 150), aswing_l: range(-60, 60), aswing_r: range(-60, 60), arm_rest: range(30, 90),
	}, {}).s);
	const pts = Array.from({ length: POINTS }, () => [range(-0.7, 0.7), range(0, 1.9), range(-0.7, 0.7)]);
	const run = f => { const t0 = performance.now(); let sum = 0; for (const s of states) for (const p of pts) sum += f(body, s, p).d; return [performance.now() - t0, sum]; };
	const out = {};
	for (const [name, f] of [["js", bodyDistanceJs], ["wasm", bodyDistance]]) {
		run(f);
		const runs = Array.from({ length: RUNS }, () => run(f));
		out[name] = { times: runs.map(r => r[0]), sum: runs[0][1] };
	}
	if (!Object.is(out.js.sum, out.wasm.sum)) throw new Error(`bench: the two paths disagree (${out.js.sum} vs ${out.wasm.sum})`);
	return out;
}

if (!bodyWasmReady()) throw new Error("bench: the WebAssembly skin distance did not load (npm run build:body-wasm)");
const k = kernel(), compile = { js: [], wasm: [] };
for (let i = 0; i < RUNS; i++) {
	for (const [name, env] of [["js", { CCLAY_BODY_WASM: "0" }], ["wasm", {}]]) {
		const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "--compile"], { env: { ...process.env, ...env }, encoding: "utf8" });
		if (r.status !== 0) throw new Error(r.stderr);
		const out = JSON.parse(r.stdout.trim().split("\n").at(-1));
		if (out.wasm !== (name === "wasm")) throw new Error(`bench: the ${name} compile ran the other path`);
		compile[name].push(out.time);
	}
}
const row = (what, js, wasm) => `| ${what} | ${median(js).toFixed(1)} ms | ${median(wasm).toFixed(1)} ms | ${(median(js) / median(wasm)).toFixed(2)}x |`;
console.log(`Node ${process.version}, median of ${RUNS} runs\n`);
console.log("| What | JS | WASM | Speedup |\n|---|---|---|---|");
console.log(row(`bodyDistance, ${POSES} poses x ${POINTS} points (x-bot)`, k.js.times, k.wasm.times));
console.log(row("compileSpec bench-parkour-spec.json", compile.js, compile.wasm));
