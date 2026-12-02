#!/usr/bin/env node
// Motion QA's floor depth, skin walk and box distance on the WebAssembly module (src/motion3/qa/qa-wasm.js,
// native/qa-rs) are the JS references bit for bit: floorDepths gives the same parts in the same Map order with
// Object.is-equal depths (NaN and -0 included) on random poses of both fitted rigs and on every frame of the fixture
// takes; visitSkin visits the same (part, x, y, z, r) in the same order with and without keep, stopping early or not, on
// fitted and unfitted rigs, across bones moved between walks; the segment-box minima and the per-point box distances
// are Math.min(...segPoints(a, b, n).map(p => sdBox(p, box))) inside and outside the box; and a compiled take is the same
// in a child process on the JS paths (CCLAY_QA_WASM=0), which says so once.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { floorDepths, floorDepthsJs, visitSkin, visitSkinJs } from "../../src/motion3/qa/floor.js";
import { capsBoxSd, fingerCapsules, pointsBoxSd, sdBoxJs, segBoxMin, segBoxesMin, segPointsJs } from "../../src/motion3/qa/geometry.js";
import { qaWasmReady } from "../../src/motion3/qa/qa-wasm.js";
import { bodyFor } from "../../src/motion3/body.js";
import { pose } from "../../src/motion3/compiler/pose.js";
import { createSkeleton } from "../../src/motion3/compiler/skeleton.js";
import { axisRot, norm } from "../../src/motion3/compiler/math.js";
import { registerRig, skeletonFor } from "../../src/motion3/rigs/index.js";
import { compileSpec } from "../../src/motion3/pipeline.js";
import { motionScene } from "../../src/motion3/scene.js";

const FIXTURES = ["bench-parkour-spec.json", "bench-sit-spec.json", "h-sit-spec.json"], FRAMES = [...FIXTURES, "bench-crawl-r1-spec.json"], RIGS = ["x-bot-tpose", "y-bot-tpose"];
let seed = 20261202;
const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const range = (lo, hi) => lo + (hi - lo) * rnd();
const vec = (c, r) => c.map(v => v + range(-r, r));
const pick = xs => xs[Math.floor(rnd() * xs.length)];

/** A random pose of sk: the trunk, the head and the limbs turned, from standing to lying on (and in) the floor. */
const randomPose = sk => pose(sk, {
	root: vec([0, range(0, 1), 0], 0.3), yaw: range(-180, 180), pitch: range(-90, 90), roll: range(-40, 40),
	spine_yaw: range(-40, 40), spine_pitch: range(-30, 60), spine_roll: range(-20, 20), head_yaw: range(-60, 60), head_pitch: range(-40, 40),
	arm_rest: range(20, 90), abend_l: range(0, 160), abend_r: range(0, 160), aswing_l: range(-70, 70), aswing_r: range(-70, 70),
	foot_l: vec(sk.restWorldPos[sk.index.LeftFoot], 0.3), foot_r: vec(sk.restWorldPos[sk.index.RightFoot], 0.3),
}, {}).s;

/** The take of a fixture's spec compiled once. */
function compiled(name) {
	const doc = JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8")), sk = skeletonFor(doc.model ?? "x-bot-tpose");
	return { sk, r: compileSpec({ fps: 24, ...doc.spec }, { sk, scene: motionScene(doc.objects ?? []) }, {}) };
}
/** Its frames' bone positions and its QA, hashed. */
function takeHash(name) {
	const { r } = compiled(name), hash = createHash("sha256");
	for (const fr of r.out.frames) for (const p of fr.s.P) hash.update(new Float64Array(p));
	return hash.update(JSON.stringify(r.qa)).digest("hex");
}

if (process.argv[2] === "--hash") {
	console.log(JSON.stringify({ wasm: qaWasmReady(), takes: Object.fromEntries(FIXTURES.map(name => [name, takeHash(name)])) }));
	process.exit(0);
}

assert.ok(qaWasmReady(), "the WebAssembly QA kernels load in Node");
console.log("PASS qaWasmReady() in Node: the module loaded at import");

const rigJson = rig => JSON.parse(readFileSync(new URL(`../../src/motion3/rigs/${rig}.json`, import.meta.url), "utf8"));
const fitted = RIGS.map(rig => skeletonFor(rig)), xBot = rigJson("x-bot-tpose"), yBot = rigJson("y-bot-tpose");
const unfitted = createSkeleton({ ...xBot, model: "qa-wasm-unfitted" });
assert.equal(bodyFor(unfitted), null, "a rig of its own with no body registered has no fitted body");
fitted.forEach((sk, i) => assert.ok(bodyFor(sk), `${RIGS[i]} has a fitted body`));

/** floorDepths on the module and in JS: the same keys in the same order, Object.is on each depth. */
function sameDepths(sk, s, what) {
	const a = floorDepths(sk, s), b = floorDepthsJs(sk, s);
	assert.equal(a.size, b.size, `${what}: parts`);
	assert.deepEqual([...a.keys()], [...b.keys()], `${what}: the Map order`);
	for (const [k, v] of b) assert.ok(Object.is(a.get(k), v), `${what}: ${k} ${a.get(k)} (wasm) vs ${v} (js)`);
	return b;
}

/** A state with some bones' arrays replaced: NaN, a zero frame (-0 depths), or another pose's. */
function oddState(sk, s) {
	const t = { ...s, P: [...s.P], R: [...s.R] }, other = randomPose(sk);
	for (let b = 0; b < sk.names.length; b++) {
		const u = rnd();
		if (u < 0.04) t.P[b] = [NaN, NaN, NaN];
		else if (u < 0.06) { t.P[b] = [0, 0, 0]; t.R[b] = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]; }
		else if (u < 0.2) { t.P[b] = other.P[b]; t.R[b] = other.R[b]; }
	}
	return t;
}

let poses = 0, nan = 0, negZero = 0;
for (let t = 0; t < 400; t++) {
	const sk = pick(fitted), s = rnd() < 0.8 ? randomPose(sk) : oddState(sk, randomPose(sk)), b = sameDepths(sk, s, `${sk.model} pose ${t}`);
	poses++;
	for (const v of b.values()) { if (Number.isNaN(v)) nan++; if (Object.is(v, -0)) negZero++; }
}
assert.ok(nan > 0 && negZero > 0, `the odd states reach NaN and -0 depths: ${nan} NaN, ${negZero} -0`);
sameDepths(unfitted, randomPose(unfitted), "unfitted rig");
console.log(`PASS floorDepths on ${poses} random poses of both fitted rigs (${nan} NaN and ${negZero} -0 depths among them) and an unfitted one: the same parts, Map order and depths`);

const takes = FRAMES.map(name => ({ name, ...compiled(name) }));
let frames = 0;
for (const { name, sk, r } of takes) r.out.frames.forEach(({ s }, f) => { sameDepths(sk, s, `${name} f${f}`); frames++; });
console.log(`PASS floorDepths on every frame of ${FRAMES.length} fixture takes (${frames} frames)`);

/** visitSkin's visits on the module and in JS, recorded: the same (part, x, y, z, r) in the same order, the same answer. */
function sameWalk(sk, s, stop, keep, what) {
	const rec = out => (part, x, y, z, r) => { out.push([part, x, y, z, r]); return stop(part, x, y, z, r); };
	const a = [], b = [], wa = visitSkin(sk, s, rec(a), keep), wb = visitSkinJs(sk, s, rec(b), keep);
	assert.equal(wa, wb, `${what}: the answer`);
	assert.equal(a.length, b.length, `${what}: the visits`);
	for (let i = 0; i < b.length; i++) for (let k = 0; k < 5; k++) assert.ok(Object.is(a[i][k], b[i][k]), `${what}: visit ${i} [${k}] ${a[i][k]} (wasm) vs ${b[i][k]} (js)`);
	return b.length;
}
const HAND = /^(hand|fingers)_[lr]$/, keeps = [null, p => HAND.test(p), p => p === "hips", p => p === "fingers_r", p => p.startsWith("torso")];
/** A stop at about one point in k, the same on both walks (a test on the point, not a draw). */
const every = k => (_, x, y, z) => Math.abs(Math.floor(x * 1e5 + y * 1e4 + z * 1e3)) % k === 0;
const stops = [() => false, (_, x, y, z, r) => y - r < 0.05, (_, x) => x > 0.1, every(500)];
let walks = 0, visits = 0, stopped = 0;
for (let t = 0; t < 240; t++) {
	const sk = pick([...fitted, ...fitted, unfitted]), s = randomPose(sk);
	// the same state walked again (its points kept), a stop at a random point first, then every way
	for (const stop of [pick(stops), ...stops]) for (const keep of [pick(keeps), null]) {
		const n = sameWalk(sk, s, stop, keep, `${sk.model} pose ${t}`);
		visits += n; walks++;
		if (n && stop !== stops[0]) stopped++;
	}
}
assert.ok(stopped > 100, `walks stop early: ${stopped}`);
console.log(`PASS visitSkin on ${walks} walks (${visits} visits) of both fitted rigs and an unfitted one, with and without keep, stopping early or not`);

// a solver moving the state in place: fresh bone arrays between walks (and between a stopped walk and the next)
for (const sk of fitted) for (let t = 0; t < 60; t++) {
	const s = randomPose(sk), moved = randomPose(sk);
	sameWalk(sk, s, every(100), null, `${sk.model} case ${t} before`);
	for (let b = 0; b < sk.names.length; b++) if (rnd() < 0.3) { s.P[b] = moved.P[b]; if (rnd() < 0.5) s.R[b] = moved.R[b]; }
	sameWalk(sk, s, () => false, pick(keeps), `${sk.model} case ${t} after a move`);
	sameDepths(sk, s, `${sk.model} case ${t} after a move`);
}
// a visit that walks another state and reads its floor (now and then, all the way through a walk): the outer walk's
// points stay its own
for (const sk of fitted) for (let t = 0; t < 6; t++) {
	const s = randomPose(sk), other = randomPose(sk), now = every(400);
	const inner = (_, x, y, z) => { if (now(_, x, y, z)) { sameWalk(sk, other, (__, X, Y) => Y < y, null, "inner"); sameDepths(sk, other, "inner"); } return false; };
	assert.ok(sameWalk(sk, s, inner, null, `${sk.model} nested ${t}`) > 3000, "the nested walks go past the first block");
}
console.log("PASS bones moved between walks, and walks inside a walk, read the same on the module and in JS");

// more skeletons than the module holds (four): copies of both rigs registered under ids of their own, interleaved, each
// evicting another's skins and coming back to a slot that held someone else's
const many = [...fitted, ...[0, 1, 2, 3].map(i => { registerRig(`qa-wasm-copy-${i}`, i % 2 ? yBot : xBot); return skeletonFor(`qa-wasm-copy-${i}`); })];
many.forEach(sk => assert.ok(bodyFor(sk), `${sk.model} has a fitted body`));
for (let t = 0; t < 120; t++) {
	const sk = pick(many), s = randomPose(sk);
	sameDepths(sk, s, `${sk.model} interleaved ${t}`);
	sameWalk(sk, s, pick(stops), pick(keeps), `${sk.model} interleaved ${t}`);
}
console.log(`PASS ${many.length} fitted skeletons interleaved (more than the module holds) read the same on the module and in JS`);

// the box distance: random segments and boxes, the points inside the box and outside it, near a face, an edge or a corner
const box = () => ({ pos: vec([0, 0, 0], 1), R: axisRot(norm(vec([0, 0, 0], 1)), range(-180, 180)), half: [range(0, 0.5), range(0, 0.6), range(0, 0.5)] });
const around = b => b.pos.map((v, i) => v + b.R[i][1] * b.half[1] + range(-1, 1) * (rnd() < 0.5 ? 0.6 : 0.2));
const ref = (a, b, bx, n) => Math.min(...segPointsJs(a, b, n).map(p => sdBoxJs(p, bx)));
/** On how many of the box's axes p lies outside it: 0 inside, 1 beside a face (sdBox's hypot of one value), 2-3 by an edge or a corner. */
const outsideAxes = (p, { pos, R, half }) => [0, 1, 2].filter(i => Math.abs(R[0][i] * (p[0] - pos[0]) + R[1][i] * (p[1] - pos[1]) + R[2][i] * (p[2] - pos[2]) - (i === 1 ? half[1] : 0)) > half[i]).length;
const seen = { inside: 0, face: 0, edge: 0 };
for (let t = 0; t < 4000; t++) {
	const bx = box(), a = around(bx), b = rnd() < 0.05 ? a : around(bx), n = pick([3, 4, 5, 9]);
	if (rnd() < 0.01) a[pick([0, 1, 2])] = NaN;
	const m = ref(a, b, bx, n);
	assert.ok(Object.is(segBoxMin(a, b, bx, n), m), `segment ${t}: ${segBoxMin(a, b, bx, n)} (wasm) vs ${m} (js)`);
	for (const p of segPointsJs(a, b, n)) { const out = outsideAxes(p, bx); seen[out === 0 ? "inside" : out === 1 ? "face" : "edge"]++; }
	const boxes = Array.from({ length: Math.floor(range(0, 8)) }, box), mins = segBoxesMin(a, b, boxes, n);
	boxes.forEach((bb, k) => assert.ok(Object.is(mins[k], ref(a, b, bb, n)), `segment ${t} box ${k}`));
	const caps = Array.from({ length: Math.floor(range(1, 31)) }, () => ["x", around(bx), around(bx), 0.01]), sd = capsBoxSd(caps, 4, bx);
	caps.forEach(([, p, q], c) => segPointsJs(p, q, 4).forEach((pt, i) => assert.ok(Object.is(sd[c * 4 + i], sdBoxJs(pt, bx)), `capsule ${c} point ${i}`)));
	const pts = Array.from({ length: Math.floor(range(1, 300)) }, () => around(bx)), pd = pointsBoxSd(pts, bx);
	pts.forEach((p, i) => assert.ok(Object.is(pd[i], sdBoxJs(p, bx)), `point ${i}`));
}
assert.ok(seen.inside > 1000 && seen.face > 1000 && seen.edge > 1000, `every branch: ${JSON.stringify(seen)}`);
console.log(`PASS segBoxMin, segBoxesMin, capsBoxSd and pointsBoxSd on 4000 random segments and boxes (segment points ${seen.inside} inside a box, ${seen.face} beside a face, ${seen.edge} by an edge or corner): Object.is the JS minima and distances`);

// the fingers' capsules the module walks are geometry.js's own
for (const sk of fitted) {
	const s = randomPose(sk), caps = ["Left", "Right"].flatMap(side => fingerCapsules(sk, s, side)), pts = [];
	visitSkin(sk, s, (part, x, y, z, r) => { if (r > 0) pts.push([part, x, y, z, r]); });
	assert.deepEqual(pts, caps.flatMap(([part, a, b, r]) => segPointsJs(a, b, 3).map(p => [part, ...p, r])), `${sk.model}: the finger points`);
}

const child = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "--hash"], { env: { ...process.env, CCLAY_QA_WASM: "0" }, encoding: "utf8" });
assert.equal(child.status, 0, child.stderr);
const js = JSON.parse(child.stdout);
assert.equal(js.wasm, false, "CCLAY_QA_WASM=0 keeps the child on the JS paths");
assert.equal(child.stderr.match(/qa-wasm:/g)?.length, 1, `CCLAY_QA_WASM=0 says so once: ${child.stderr}`);
assert.deepEqual(Object.fromEntries(FIXTURES.map(name => [name, takeHash(name)])), js.takes, "a compiled take is the same on the module and in JS");
console.log(`PASS ${FIXTURES.length} bench specs compile to the same take (frames and QA) on the WebAssembly and the JS QA kernels`);
