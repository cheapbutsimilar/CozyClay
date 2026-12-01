#!/usr/bin/env node
// The self-collision skin distance on the WebAssembly module (src/motion3/body-wasm.js, native/body-rs) is the JS
// reference bit for bit: random poses and points on both shipped fits, with and without skip sets, give Object.is-equal
// distances and the same bone (outside every grid the FAR 0.1 with no bone, inside the skin negative depths), and the
// queries built on it (bodyNormal, segmentDepth, limbDepth, keepOut) and a compiled take are the same in a child process
// on the JS path (CCLAY_BODY_WASM=0).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { bodyFor, bodyDistance, bodyDistanceJs, bodyNormal, segmentDepth, limbDepth, keepOut, wristBody, forgetCentres, axisEnd } from "../../src/motion3/body.js";
import { bodyWasmReady } from "../../src/motion3/body-wasm.js";
import { pose } from "../../src/motion3/compiler/pose.js";
import { add, apply, norm, scale } from "../../src/motion3/compiler/math.js";
import { skeletonFor } from "../../src/motion3/rigs/index.js";
import { compileSpec } from "../../src/motion3/pipeline.js";
import { motionScene } from "../../src/motion3/scene.js";

const FIXTURES = ["bench-parkour-spec.json", "bench-sit-spec.json", "h-sit-spec.json"], RIGS = ["x-bot-tpose", "y-bot-tpose"];
let seed = 20261201;
const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const range = (lo, hi) => lo + (hi - lo) * rnd();
const vec = (c, r) => c.map(v => v + range(-r, r));
const pick = xs => xs[Math.floor(rnd() * xs.length)];

/** A random pose of sk: the trunk, the head and the limbs turned, somewhere near the origin. */
const randomPose = sk => pose(sk, {
	root: vec([0, 0.9, 0], 0.3), yaw: range(-180, 180), pitch: range(-40, 40), roll: range(-30, 30),
	spine_yaw: range(-40, 40), spine_pitch: range(-30, 60), spine_roll: range(-20, 20), head_yaw: range(-60, 60), head_pitch: range(-40, 40),
	arm_rest: range(20, 90), abend_l: range(0, 160), abend_r: range(0, 160), aswing_l: range(-70, 70), aswing_r: range(-70, 70),
	foot_l: vec(sk.restWorldPos[sk.index.LeftFoot], 0.3), foot_r: vec(sk.restWorldPos[sk.index.RightFoot], 0.3),
}, {}).s;

/** A query point at state s: anywhere around the body, on a bone (inside the skin), or far from every grid. */
function randomPoint(s) {
	const u = rnd();
	if (u < 0.45) return vec(s.P[0], 1.1);
	if (u < 0.85) return vec(pick(s.P), 0.04);
	return vec(s.P[0], 0).map((v, k) => v + (k === 1 ? 3 : range(2, 4)) * (rnd() < 0.5 ? -1 : 1));
}

/** A skip set for body on sk: none, a limb's neighbours, the wrist's, a random few grids' bones, or every grid's. */
function randomSkip(sk, body) {
	const u = rnd(), bones = body.grids.map(g => g.b);
	if (u < 0.3) return null;
	if (u < 0.6) return body.skip.get(pick([...body.skip.keys()]));
	if (u < 0.7) return wristBody(sk).skip;
	if (u < 0.95) return new Set(bones.filter(() => rnd() < 0.3));
	return new Set(bones);
}

/** The queries built on bodyDistance at random poses of both rigs, hashed (the child compares them on the JS path). */
function queryHash() {
	seed = 77;
	const hash = createHash("sha256"), put = (...xs) => hash.update(JSON.stringify(xs, (k, v) => (Object.is(v, -0) ? "-0" : Number.isNaN(v) ? "NaN" : v)));
	for (const rig of RIGS) {
		const sk = skeletonFor(rig), body = bodyFor(sk), limbs = [...body.skip.keys()].filter(b => axisEnd(sk, b) !== undefined);
		for (let t = 0; t < 120; t++) {
			const s = randomPose(sk), b = pick(limbs), p = randomPoint(s), skip = randomSkip(sk, body);
			put(bodyNormal(body, s, p, skip), segmentDepth(body, sk, s, b, vec(s.P[b], 0.1), vec(s.P[axisEnd(sk, b)], 0.1)), limbDepth(body, sk, s, b));
			put(keepOut(body, sk, s, p, 0.03, skip), bodyDistance(body, s, p, skip));
		}
	}
	return hash.digest("hex");
}

/** The take of a fixture's spec compiled once: its frames' bone positions and its QA, hashed. */
function takeHash(name) {
	const doc = JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8"));
	const r = compileSpec({ fps: 24, ...doc.spec }, { sk: skeletonFor(doc.model ?? "x-bot-tpose"), scene: motionScene(doc.objects ?? []) }, {});
	const hash = createHash("sha256");
	for (const fr of r.out.frames) for (const p of fr.s.P) hash.update(new Float64Array(p));
	return hash.update(JSON.stringify(r.qa)).digest("hex");
}

if (process.argv[2] === "--hash") {
	console.log(JSON.stringify({ wasm: bodyWasmReady(), queries: queryHash(), takes: Object.fromEntries(FIXTURES.map(name => [name, takeHash(name)])) }));
	process.exit(0);
}

assert.ok(bodyWasmReady(), "the WebAssembly skin distance loads in Node");

const same = (a, b, what) => {
	assert.ok(Object.is(a.d, b.d), `${what}: distance ${a.d} (wasm) vs ${b.d} (js)`);
	assert.equal(a.bone, b.bone, `${what}: bone`);
};

// both fits, interleaved, and copies of them (a body is uploaded by identity: more than the module holds evict each other)
const rigs = RIGS.map(rig => { const sk = skeletonFor(rig); return { rig, sk, body: bodyFor(sk) }; });
const bodies = rigs.flatMap(r => [r, { ...r, body: { ...r.body } }, { ...r, body: { ...r.body } }]);
const seen = { far: 0, inside: 0, outside: 0, hits: 0 };
for (let t = 0; t < 600; t++) {
	const { rig, sk, body } = pick(bodies), s = randomPose(sk);
	for (let k = 0; k < 60; k++) {
		const p = randomPoint(s), skip = randomSkip(sk, body), a = bodyDistance(body, s, p, skip), b = bodyDistanceJs(body, s, p, skip);
		same(a, b, `${rig} pose ${t} point ${k}`);
		if (b.bone < 0) { assert.ok(Object.is(b.d, 0.1), "no bone: the FAR answer"); seen.far++; } else if (b.d < 0) seen.inside++; else seen.outside++;
		seen.hits++;
	}
}
assert.ok(seen.far > 1000 && seen.inside > 1000 && seen.outside > 1000, `the points reach every answer: ${JSON.stringify(seen)}`);
console.log(`PASS ${seen.hits} random points on random poses of both fits (${seen.inside} inside the skin, ${seen.outside} outside it, ${seen.far} FAR), with and without skip sets: bit for bit the JS distance and bone`);

// points on a grid's cull sphere (hypot(p - centre) - reach == FAR, the other grids skipped): the naive root cannot
// decide there, the host's Math.hypot does, on both paths
let edge = 0;
for (const { rig, sk, body } of rigs) {
	for (let t = 0; t < 40; t++) {
		const s = randomPose(sk);
		body.grids.forEach((g, i) => {
			const centre = add(s.P[g.b], apply(s.R[g.b], g.centre)), skip = new Set(body.grids.filter((_, j) => j !== i).map(h => h.b));
			for (const r of [g.reach + 0.1, g.reach + 0.1 + 1e-12, g.reach + 0.1 - 1e-12]) {
				const p = add(centre, scale(norm(vec([0, 0, 0], 1)), r));
				same(bodyDistance(body, s, p, skip), bodyDistanceJs(body, s, p, skip), `${rig} grid ${i} cull edge`);
				edge++;
			}
		});
	}
}
console.log(`PASS ${edge} points on the grids' cull spheres (the host's hypot decides) are the JS distance and bone`);

// a solver moving the state in place: fresh bone arrays between reads, with and without forgetCentres (the JS cull keeps
// the centres it cached until then, and the module must read the same stale centres and the same fresh bones)
for (const { rig, sk, body } of rigs) {
	for (let t = 0; t < 100; t++) {
		const s = randomPose(sk), moved = randomPose(sk), p = randomPoint(s), skip = randomSkip(sk, body);
		same(bodyDistance(body, s, p, skip), bodyDistanceJs(body, s, p, skip), `${rig} case ${t} before`);
		for (const b of body.grids.map(g => g.b).filter(() => rnd() < 0.4)) { s.P[b] = moved.P[b]; s.R[b] = moved.R[b]; }
		if (rnd() < 0.5) forgetCentres(s);
		for (let k = 0; k < 5; k++) { const q = randomPoint(s); same(bodyDistance(body, s, q, skip), bodyDistanceJs(body, s, q, skip), `${rig} case ${t} after a move`); }
	}
}
console.log("PASS bones moved between reads (with and without forgetCentres) read the same on the module and in JS");

const child = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "--hash"], { env: { ...process.env, CCLAY_BODY_WASM: "0" }, encoding: "utf8" });
assert.equal(child.status, 0, child.stderr);
const js = JSON.parse(child.stdout);
assert.equal(js.wasm, false, "CCLAY_BODY_WASM=0 keeps the child on the JS skin distance");
assert.equal(child.stderr.match(/body-wasm:/g)?.length, 1, `CCLAY_BODY_WASM=0 says so once: ${child.stderr}`);
assert.equal(queryHash(), js.queries, "bodyNormal, segmentDepth, limbDepth and keepOut are the same on the module and in JS");
console.log("PASS bodyNormal, segmentDepth, limbDepth and keepOut on random poses of both fits are the same with CCLAY_BODY_WASM=0");
assert.deepEqual(Object.fromEntries(FIXTURES.map(name => [name, takeHash(name)])), js.takes, "a compiled take is the same on the module and in JS");
console.log(`PASS ${FIXTURES.length} bench specs compile to the same take (frames and QA) on the WebAssembly and the JS skin distance`);
