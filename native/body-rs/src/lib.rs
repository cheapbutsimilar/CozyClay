// bodyDistance (src/motion3/body.js) for body-wasm.js: the nearest skin of a fitted body's signed distance grids, each
// carried rigidly by its bone. Every float op keeps the JS evaluation order so the doubles match bit for bit; hypot,
// floor and min are the host's Math (V8's hypot is not the naive square root of the squares). The cull reads the naive
// root first and leaves to the host's hypot every case the naive root cannot decide for certain (see culled).

#[link(wasm_import_module = "m")]
extern "C" {
	fn hypot(a: f64, b: f64, c: f64) -> f64;
	fn floor(x: f64) -> f64;
	fn min(a: f64, b: f64) -> f64;
}

/// Distance read outside a grid (body.js FAR).
const FAR: f64 = 0.1;
/// Grids per body, and the floats per grid in META (min[3], reach, dims[3], cells) and in STATE (centre[3], P[3], R[9]).
const MAXG: usize = 64;
const META: usize = 8;
const ST: usize = 15;
const SLOTS: usize = 4;
/// Points one body_depths call reads.
const MAXPTS: usize = 256;

struct Grid {
	min: [f64; 3],
	reach: f64,
	nx: f64,
	ny: f64,
	nz: f64,
	nyi: usize,
	nzi: usize,
	off: usize,
}

struct Body {
	step: f64,
	grids: Vec<Grid>,
	data: Vec<i8>,
}

static mut BODIES: [Option<Body>; SLOTS] = [None, None, None, None];
static mut META_IN: [f64; MAXG * META] = [0.0; MAXG * META];
static mut STATE: [f64; MAXG * ST] = [0.0; MAXG * ST];
static mut PTS: [f64; MAXPTS * 3] = [0.0; MAXPTS * 3];
static mut OUT_D: [f64; MAXPTS] = [0.0; MAXPTS];
static mut OUT_G: [i32; MAXPTS] = [0; MAXPTS];

/// The layout body-wasm.js was written against: it refuses a module answering another.
#[no_mangle]
pub extern "C" fn abi() -> u32 { 1 }

#[no_mangle]
pub extern "C" fn meta_ptr() -> *mut f64 { core::ptr::addr_of_mut!(META_IN) as *mut f64 }
#[no_mangle]
pub extern "C" fn state_ptr() -> *mut f64 { core::ptr::addr_of_mut!(STATE) as *mut f64 }
#[no_mangle]
pub extern "C" fn pts_ptr() -> *mut f64 { core::ptr::addr_of_mut!(PTS) as *mut f64 }
#[no_mangle]
pub extern "C" fn out_d_ptr() -> *mut f64 { core::ptr::addr_of_mut!(OUT_D) as *mut f64 }
#[no_mangle]
pub extern "C" fn out_g_ptr() -> *mut i32 { core::ptr::addr_of_mut!(OUT_G) as *mut i32 }
#[no_mangle]
pub extern "C" fn max_grids() -> usize { MAXG }
#[no_mangle]
pub extern "C" fn max_points() -> usize { MAXPTS }

/// Body slot `slot` takes the n grids META_IN describes (cells: their total); returns where their signed bytes go
/// (grid after grid, each x-major as body.js reads it), for the host to fill before the first query.
#[no_mangle]
#[allow(static_mut_refs)]
pub unsafe extern "C" fn body_init(slot: usize, n: usize, step: f64) -> *mut i8 {
	let mut grids = Vec::with_capacity(n);
	let mut off = 0usize;
	for i in 0..n {
		let m = &META_IN[i * META..(i + 1) * META];
		grids.push(Grid { min: [m[0], m[1], m[2]], reach: m[3], nx: m[4], ny: m[5], nz: m[6], nyi: m[5] as usize, nzi: m[6] as usize, off });
		off += m[7] as usize;
	}
	let mut data = BODIES[slot].take().map(|b| b.data).unwrap_or_default();
	data.clear();
	data.resize(off, 0);
	BODIES[slot] = Some(Body { step, grids, data });
	BODIES[slot].as_mut().unwrap().data.as_mut_ptr()
}

/// body.js sample(): trilinear signed distance (m) of point q in grid g's bone frame.
fn sample(b: &Body, g: &Grid, q0: f64, q1: f64, q2: f64) -> f64 {
	let step = b.step;
	let fx = (q0 - g.min[0]) / step;
	let fy = (q1 - g.min[1]) / step;
	let fz = (q2 - g.min[2]) / step;
	if fx < 0.0 || fy < 0.0 || fz < 0.0 || fx > g.nx - 1.0 || fy > g.ny - 1.0 || fz > g.nz - 1.0 { return FAR; }
	// JS reads undefined cells there: NaN all the way
	if fx.is_nan() || fy.is_nan() || fz.is_nan() { return f64::NAN; }
	let (x, y, z) = unsafe { (min(g.nx - 2.0, floor(fx)), min(g.ny - 2.0, floor(fy)), min(g.nz - 2.0, floor(fz))) };
	let u = fx - x;
	let v = fy - y;
	let w = fz - z;
	let (xi, yi, zi) = (x as usize, y as usize, z as usize);
	let (ny, nz, d) = (g.nyi, g.nzi, &b.data[g.off..]);
	let at = |i: usize, j: usize, k: usize| d[((xi + i) * ny + yi + j) * nz + zi + k] as f64;
	let c00 = at(0, 0, 0) * (1.0 - u) + at(1, 0, 0) * u;
	let c01 = at(0, 0, 1) * (1.0 - u) + at(1, 0, 1) * u;
	let c10 = at(0, 1, 0) * (1.0 - u) + at(1, 1, 0) * u;
	let c11 = at(0, 1, 1) * (1.0 - u) + at(1, 1, 1) * u;
	((c00 * (1.0 - v) + c10 * v) * (1.0 - w) + (c01 * (1.0 - v) + c11 * v) * w) / 1000.0
}

/// body.js bodyDistance(): the nearest skin to p of the grids not in the skip mask (bit i: grid i) at the state in
/// STATE. Returns the distance; the grid it came from goes to *grid (-1: none nearer than FAR).
#[allow(static_mut_refs)]
unsafe fn distance(b: &Body, p0: f64, p1: f64, p2: f64, lo: u32, hi: u32, grid: &mut i32) -> f64 {
	let mut best = FAR;
	let mut bone = -1i32;
	for (i, g) in b.grids.iter().enumerate() {
		let skip = if i < 32 { lo >> i & 1 } else { hi >> (i - 32) & 1 };
		if skip != 0 { continue; }
		let s = &STATE[i * ST..(i + 1) * ST];
		if culled(p0 - s[0], p1 - s[1], p2 - s[2], g.reach, best) { continue; }
		let (v0, v1, v2) = (p0 - s[3], p1 - s[4], p2 - s[5]);
		let r = &s[6..15];
		let d = sample(b, g, r[0] * v0 + r[3] * v1 + r[6] * v2, r[1] * v0 + r[4] * v1 + r[7] * v2, r[2] * v0 + r[5] * v1 + r[8] * v2);
		if d < best { best = d; bone = i as i32; }
	}
	*grid = bone;
	best
}

/// body.js's cull, `Math.hypot(dx, dy, dz) - reach > best`, decided by the host's hypot. The naive root of the squares
/// is within a few ulp of it (no over- or underflow at body scale), so when it clears the threshold by far more than
/// that (1e-9 m: the answer cannot differ) it decides alone and the host is not called; otherwise, NaN included, the
/// host's hypot decides, as in JS.
#[inline(always)]
fn culled(dx: f64, dy: f64, dz: f64, reach: f64, best: f64) -> bool {
	let t = (dx * dx + dy * dy + dz * dz).sqrt() - reach - best;
	if t > 1e-9 { return true; }
	if t < -1e-9 { return false; }
	unsafe { hypot(dx, dy, dz) - reach > best }
}

/// One point: the distance is returned, the grid index goes to OUT_G[0].
#[no_mangle]
#[allow(static_mut_refs)]
pub unsafe extern "C" fn body_distance(slot: usize, x: f64, y: f64, z: f64, lo: u32, hi: u32) -> f64 {
	let b = BODIES[slot].as_ref().unwrap();
	distance(b, x, y, z, lo, hi, &mut OUT_G[0])
}

/// n points from PTS (x, y, z each): their distances to OUT_D, their grids to OUT_G.
#[no_mangle]
#[allow(static_mut_refs)]
pub unsafe extern "C" fn body_depths(slot: usize, n: usize, lo: u32, hi: u32) {
	let b = BODIES[slot].as_ref().unwrap();
	for k in 0..n.min(MAXPTS) {
		OUT_D[k] = distance(b, PTS[k * 3], PTS[k * 3 + 1], PTS[k * 3 + 2], lo, hi, &mut OUT_G[k]);
	}
}
