// Floor depth, the skin walk and the box distance of motion QA (src/motion3/qa/floor.js floorDepths / visitSkin and
// geometry.js segPoints / sdBox) for qa-wasm.js. Every float op keeps the JS evaluation order so the doubles match bit
// for bit; Math.hypot is the host's (V8's hypot is not the naive square root of the squares), called wherever two or
// more of its arguments are not zero. Math.min / Math.max are written out with JS's NaN and signed-zero rules.

#[link(wasm_import_module = "m")]
extern "C" {
	fn hypot(a: f64, b: f64, c: f64) -> f64;
}

/// Skeletons held at once, and the parts a skeleton's skin may name.
const SLOTS: usize = 4;
const MAXPARTS: usize = 64;
/// Fingers per hand and joints per finger (geometry.js fingerCapsules: Hand<Finger>1-4), capsules per hand.
const FINGERS: usize = 5;
const CAPS: usize = 15;
/// Segments and boxes one seg_box_min call reads, points per segment, points one pts_box_sd call reads.
const MAXSEG: usize = 64;
const MAXBOX: usize = 64;
const MAXN: usize = 16;
const MAXPTS: usize = 2048;
/// Floats per segment in SEG_IN (a[3], b[3], n) and per box in BOX_IN (pos[3], R[9] row-major, half[3]);
/// floats per bone in a skin's state (P[3], R[9] row-major).
const SEG: usize = 7;
const BOX: usize = 15;
const ST: usize = 12;

struct Skin {
	/// points of the 1 cm and 3 cm skins (q[3] in the bone frame, then bone and part ids), the finger joints per hand
	/// (bone ids, -1 for a hand without them) and their parts, the phalanx radius and tip, the state (P[3], R[9] per
	/// bone: the skins' and the finger joints') and visitSkin's world points
	fine_q: Vec<f64>,
	fine_bp: Vec<u32>,
	coarse_q: Vec<f64>,
	coarse_bp: Vec<u32>,
	fingers: [[i32; FINGERS * 4]; 2],
	finger_part: [u32; 2],
	r: f64,
	past: f64,
	state: Vec<f64>,
	pts: Vec<f64>,
	/// each skin as runs of points carried by one bone with one part (bodySkin makes them grid by grid): first point,
	/// end, bone, part
	fine_runs: Vec<[u32; 4]>,
	coarse_runs: Vec<[u32; 4]>,
}

/// The runs of points sharing bone and part in a (bone, part) list.
fn runs_of(bp: &[u32]) -> Vec<[u32; 4]> {
	let mut out: Vec<[u32; 4]> = Vec::new();
	for (k, x) in bp.chunks_exact(2).enumerate() {
		match out.last_mut() {
			Some(r) if r[2] == x[0] && r[3] == x[1] => r[1] = k as u32 + 1,
			_ => out.push([k as u32, k as u32 + 1, x[0], x[1]]),
		}
	}
	out
}

static mut SKINS: [Option<Skin>; SLOTS] = [None, None, None, None];
static mut FINGER_IN: [i32; 2 * FINGERS * 4 + 2] = [0; 2 * FINGERS * 4 + 2];
static mut OUT_PART: [i32; MAXPARTS] = [0; MAXPARTS];
static mut OUT_DEPTH: [f64; MAXPARTS] = [0.0; MAXPARTS];
static mut SEG_IN: [f64; MAXSEG * SEG] = [0.0; MAXSEG * SEG];
static mut BOX_IN: [f64; MAXBOX * BOX] = [0.0; MAXBOX * BOX];
static mut OUT_MIN: [f64; MAXSEG * MAXBOX] = [0.0; MAXSEG * MAXBOX];
static mut OUT_SD: [f64; MAXSEG * MAXN] = [0.0; MAXSEG * MAXN];
static mut PTS_IN: [f64; MAXPTS * 3] = [0.0; MAXPTS * 3];
static mut OUT_PSD: [f64; MAXPTS] = [0.0; MAXPTS];

/// The layout qa-wasm.js was written against: it refuses a module answering another.
#[no_mangle]
pub extern "C" fn abi() -> u32 { 1 }

#[no_mangle]
pub extern "C" fn max_parts() -> usize { MAXPARTS }
#[no_mangle]
pub extern "C" fn max_seg() -> usize { MAXSEG }
#[no_mangle]
pub extern "C" fn max_box() -> usize { MAXBOX }
#[no_mangle]
pub extern "C" fn max_n() -> usize { MAXN }
#[no_mangle]
pub extern "C" fn max_pts() -> usize { MAXPTS }
#[no_mangle]
pub extern "C" fn finger_in_ptr() -> *mut i32 { core::ptr::addr_of_mut!(FINGER_IN) as *mut i32 }
#[no_mangle]
pub extern "C" fn out_part_ptr() -> *mut i32 { core::ptr::addr_of_mut!(OUT_PART) as *mut i32 }
#[no_mangle]
pub extern "C" fn out_depth_ptr() -> *mut f64 { core::ptr::addr_of_mut!(OUT_DEPTH) as *mut f64 }
#[no_mangle]
pub extern "C" fn seg_in_ptr() -> *mut f64 { core::ptr::addr_of_mut!(SEG_IN) as *mut f64 }
#[no_mangle]
pub extern "C" fn box_in_ptr() -> *mut f64 { core::ptr::addr_of_mut!(BOX_IN) as *mut f64 }
#[no_mangle]
pub extern "C" fn out_min_ptr() -> *mut f64 { core::ptr::addr_of_mut!(OUT_MIN) as *mut f64 }
#[no_mangle]
pub extern "C" fn out_sd_ptr() -> *mut f64 { core::ptr::addr_of_mut!(OUT_SD) as *mut f64 }
#[no_mangle]
pub extern "C" fn pts_in_ptr() -> *mut f64 { core::ptr::addr_of_mut!(PTS_IN) as *mut f64 }
#[no_mangle]
pub extern "C" fn out_psd_ptr() -> *mut f64 { core::ptr::addr_of_mut!(OUT_PSD) as *mut f64 }

/// Math.min(a, b): NaN if either is, -0 below +0.
#[inline(always)]
fn js_min(a: f64, b: f64) -> f64 {
	if a.is_nan() || b.is_nan() { return f64::NAN; }
	if a < b { return a; }
	if b < a { return b; }
	if a == 0.0 && (a.is_sign_negative() || b.is_sign_negative()) { return -0.0; }
	a
}

/// Math.max(a, b): NaN if either is, +0 above -0.
#[inline(always)]
fn js_max(a: f64, b: f64) -> f64 {
	if a.is_nan() || b.is_nan() { return f64::NAN; }
	if a > b { return a; }
	if b > a { return b; }
	if a == 0.0 && (a.is_sign_positive() || b.is_sign_positive()) { return 0.0; }
	a
}

/// Math.hypot(x, y, z) of three values that are each NaN, +0 or above it (Math.max(d, 0)): the host's, but for all
/// three zero (+0) or two zero (the third itself: the host's hypot of one non-zero value is its magnitude exactly).
#[inline(always)]
fn hypot_pos(x: f64, y: f64, z: f64) -> f64 {
	let zeros = (x == 0.0) as u32 + (y == 0.0) as u32 + (z == 0.0) as u32;
	if zeros == 3 { return 0.0; }
	if zeros == 2 {
		let v = if x != 0.0 { x } else if y != 0.0 { y } else { z };
		if v > 0.0 { return v; }
	}
	unsafe { hypot(x, y, z) }
}

/// Skin slot `slot` takes a skeleton: nfine and ncoarse points, nb state bones, the finger joints and parts in FINGER_IN
/// (two hands of 20 bone ids, -1 for a hand without them, then the two hands' part ids), the phalanx radius r and how far
/// past the tip joint the last phalanx stops. The host fills the points (skin_q_ptr, skin_bp_ptr) before the first call.
#[no_mangle]
#[allow(static_mut_refs)]
pub unsafe extern "C" fn skin_alloc(slot: usize, nfine: usize, ncoarse: usize, nb: usize, r: f64, past: f64) {
	let mut fingers = [[-1i32; FINGERS * 4]; 2];
	for h in 0..2 { for j in 0..FINGERS * 4 { fingers[h][j] = FINGER_IN[h * FINGERS * 4 + j]; } }
	let finger_part = [FINGER_IN[2 * FINGERS * 4] as u32, FINGER_IN[2 * FINGERS * 4 + 1] as u32];
	let caps = fingers.iter().filter(|f| f[0] >= 0).count() * CAPS;
	SKINS[slot] = Some(Skin {
		fine_q: vec![0.0; nfine * 3],
		fine_bp: vec![0; nfine * 2],
		coarse_q: vec![0.0; ncoarse * 3],
		coarse_bp: vec![0; ncoarse * 2],
		fingers,
		finger_part,
		r,
		past,
		state: vec![0.0; nb * ST],
		pts: vec![0.0; (ncoarse + caps * 3) * 3],
		fine_runs: Vec::new(),
		coarse_runs: Vec::new(),
	});
}

/// The host has filled slot's points: their runs are read once here.
#[no_mangle]
#[allow(static_mut_refs)]
pub unsafe extern "C" fn skin_filled(slot: usize) {
	let s = SKINS[slot].as_mut().unwrap();
	s.fine_runs = runs_of(&s.fine_bp);
	s.coarse_runs = runs_of(&s.coarse_bp);
}

/// Where the host writes slot's points (which 0: the 1 cm skin, 1: the 3 cm one): q[3] each, then bone and part each.
#[no_mangle]
#[allow(static_mut_refs)]
pub unsafe extern "C" fn skin_q_ptr(slot: usize, which: u32) -> *mut f64 {
	let s = SKINS[slot].as_mut().unwrap();
	if which == 0 { s.fine_q.as_mut_ptr() } else { s.coarse_q.as_mut_ptr() }
}
#[no_mangle]
#[allow(static_mut_refs)]
pub unsafe extern "C" fn skin_bp_ptr(slot: usize, which: u32) -> *mut u32 {
	let s = SKINS[slot].as_mut().unwrap();
	if which == 0 { s.fine_bp.as_mut_ptr() } else { s.coarse_bp.as_mut_ptr() }
}
/// Slot's state (P[3], R[9] per bone), which the host keeps current, and the world points skin_points writes.
#[no_mangle]
#[allow(static_mut_refs)]
pub unsafe extern "C" fn state_ptr(slot: usize) -> *mut f64 { SKINS[slot].as_mut().unwrap().state.as_mut_ptr() }
#[no_mangle]
#[allow(static_mut_refs)]
pub unsafe extern "C" fn skin_pts_ptr(slot: usize) -> *mut f64 { SKINS[slot].as_mut().unwrap().pts.as_mut_ptr() }

/// geometry.js fingerCapsules at the state: each present hand's 15 phalanx capsules (a, b) to caps, in its order.
fn finger_caps(s: &Skin, caps: &mut [[f64; 6]; 2 * CAPS]) -> usize {
	let st = &s.state;
	let mut n = 0;
	for h in 0..2 {
		let j = &s.fingers[h];
		if j[0] < 0 { continue; }
		for f in 0..FINGERS {
			for i in 0..3 {
				let (ja, jt) = (j[f * 4 + i] as usize * ST, j[f * 4 + i + 1] as usize * ST);
				let a = [st[ja], st[ja + 1], st[ja + 2]];
				let tip = [st[jt], st[jt + 1], st[jt + 2]];
				let mut b = tip;
				if i == 2 {
					let ab = [tip[0] - a[0], tip[1] - a[1], tip[2] - a[2]];
					let l = unsafe { hypot(ab[0], ab[1], ab[2]) };
					if l > 1e-9 {
						let k = js_min(0.9, (s.r - s.past) / l);
						b = [tip[0] - ab[0] * k, tip[1] - ab[1] * k, tip[2] - ab[2] * k];
					}
				}
				caps[n] = [a[0], a[1], a[2], b[0], b[1], b[2]];
				n += 1;
			}
		}
	}
	n
}

/// floor.js floorDepths at the state: per part the max of -(y) over its 1 cm skin points, then the phalanx capsules'
/// r - min(a.y, b.y), a NaN replacing (put: !(cur >= d)). The parts go to OUT_PART in the order each was first met,
/// their depths to OUT_DEPTH; returns how many.
#[no_mangle]
#[allow(static_mut_refs)]
pub unsafe extern "C" fn floor_depths(slot: usize) -> usize {
	let s = SKINS[slot].as_ref().unwrap();
	let mut at = [u8::MAX; MAXPARTS];
	let mut part = [0i32; MAXPARTS];
	let mut depth = [0.0f64; MAXPARTS];
	let mut n = 0usize;
	let st = &s.state;
	for run in &s.fine_runs {
		let o = run[2] as usize * ST;
		let (y, r0, r1, r2) = (st[o + 1], st[o + 6], st[o + 7], st[o + 8]);
		let q = &s.fine_q[run[0] as usize * 3..run[1] as usize * 3];
		let p = run[3] as usize;
		let mut points = q.chunks_exact(3);
		// a part's first point sets it (Map.get is undefined: !(undefined >= d)), each later one replaces it unless it is >=
		let mut cur = if at[p] == u8::MAX {
			let v = points.next().unwrap();
			at[p] = n as u8; part[n] = p as i32; n += 1;
			-(y + r0 * v[0] + r1 * v[1] + r2 * v[2])
		} else { depth[at[p] as usize] };
		for v in points {
			let d = -(y + r0 * v[0] + r1 * v[1] + r2 * v[2]);
			if !(cur >= d) { cur = d; }
		}
		depth[at[p] as usize] = cur;
	}
	let mut caps = [[0.0; 6]; 2 * CAPS];
	let nc = finger_caps(s, &mut caps);
	for (c, cap) in caps[..nc].iter().enumerate() {
		let p = s.finger_part[if c < CAPS && s.fingers[0][0] >= 0 { 0 } else { 1 }] as usize;
		let d = s.r - js_min(cap[1], cap[4]);
		if at[p] == u8::MAX { at[p] = n as u8; part[n] = p as i32; depth[n] = d; n += 1; }
		else if !(depth[at[p] as usize] >= d) { depth[at[p] as usize] = d; }
	}
	OUT_PART[..n].copy_from_slice(&part[..n]);
	OUT_DEPTH[..n].copy_from_slice(&depth[..n]);
	n
}

/// floor.js visitSkin's points at the state, to skin_pts: the 3 cm skin in world space, then three points on the axis
/// of each phalanx capsule (segPoints(a, b, 3)). Only points from..to are made (a walk that stops early has not paid for
/// the rest): the skin's points in that range, and the fingers' when to reaches past the skin. Returns how many there are.
#[no_mangle]
#[allow(static_mut_refs)]
pub unsafe extern "C" fn skin_points(slot: usize, from: usize, to: usize) -> usize {
	let s = SKINS[slot].as_mut().unwrap();
	let n = s.coarse_bp.len() / 2;
	let (st, out) = (&s.state, &mut s.pts);
	for run in &s.coarse_runs {
		let (a, b) = ((run[0] as usize).max(from), (run[1] as usize).min(to));
		if a >= b { continue; }
		let m: &[f64; ST] = st[run[2] as usize * ST..][..ST].try_into().unwrap();
		for (v, w) in s.coarse_q[a * 3..b * 3].chunks_exact(3).zip(out[a * 3..b * 3].chunks_exact_mut(3)) {
			let (q0, q1, q2) = (v[0], v[1], v[2]);
			w[0] = m[0] + m[3] * q0 + m[4] * q1 + m[5] * q2;
			w[1] = m[1] + m[6] * q0 + m[7] * q1 + m[8] * q2;
			w[2] = m[2] + m[9] * q0 + m[10] * q1 + m[11] * q2;
		}
	}
	let mut caps = [[0.0; 6]; 2 * CAPS];
	let nc = if to > n { finger_caps(s, &mut caps) } else { 0 };
	let out = &mut s.pts;
	let mut at = n * 3;
	for cap in &caps[..nc] {
		for i in 0..3 {
			let t = i as f64 / 2.0;
			for c in 0..3 { out[at + c] = cap[c] + (cap[3 + c] - cap[c]) * t; }
			at += 3;
		}
	}
	out.len() / 3
}

/// geometry.js sdBox(p, box) for box b of BOX_IN: signed distance, negative inside.
#[inline(always)]
#[allow(static_mut_refs)]
unsafe fn sd_box(b: &[f64], p0: f64, p1: f64, p2: f64) -> f64 {
	let (v0, v1, v2) = (p0 - b[0], p1 - b[1], p2 - b[2]);
	let r = &b[3..12];
	let q0 = r[0] * v0 + r[3] * v1 + r[6] * v2;
	let q1 = r[1] * v0 + r[4] * v1 + r[7] * v2;
	let q2 = r[2] * v0 + r[5] * v1 + r[8] * v2;
	let (h0, h1, h2) = (b[12], b[13], b[14]);
	let d0 = (q0 - 0.0).abs() - h0;
	let d1 = (q1 - h1).abs() - h1;
	let d2 = (q2 - 0.0).abs() - h2;
	let outside = hypot_pos(js_max(d0, 0.0), js_max(d1, 0.0), js_max(d2, 0.0));
	outside + js_min(js_max(js_max(d0, d1), d2), 0.0)
}

/// For each of nseg segments in SEG_IN and nbox boxes in BOX_IN: the least sdBox over the segment's n points
/// (segPoints(a, b, n)), as Math.min(...segPoints(a, b, n).map(p => sdBox(p, box))), to OUT_MIN[seg * nbox + box].
/// With one box, each point's distance also goes to OUT_SD, segment after segment (seg * n + i when they share n).
#[no_mangle]
#[allow(static_mut_refs)]
pub unsafe extern "C" fn seg_box_min(nseg: usize, nbox: usize) {
	let mut off = 0usize;
	for si in 0..nseg.min(MAXSEG) {
		let sg = &SEG_IN[si * SEG..(si + 1) * SEG];
		let n = (sg[6] as usize).min(MAXN);
		let den = sg[6] - 1.0;
		for bi in 0..nbox.min(MAXBOX) {
			let b = &BOX_IN[bi * BOX..(bi + 1) * BOX];
			let mut m = f64::INFINITY;
			for i in 0..n {
				let t = i as f64 / den;
				let d = sd_box(b, sg[0] + (sg[3] - sg[0]) * t, sg[1] + (sg[4] - sg[1]) * t, sg[2] + (sg[5] - sg[2]) * t);
				if nbox == 1 { OUT_SD[off + i] = d; }
				m = js_min(m, d);
			}
			OUT_MIN[si * nbox + bi] = m;
		}
		off += n;
	}
}

/// sdBox of each of npts points in PTS_IN against box 0 of BOX_IN, to OUT_PSD.
#[no_mangle]
#[allow(static_mut_refs)]
pub unsafe extern "C" fn pts_box_sd(npts: usize) {
	let b = &BOX_IN[0..BOX];
	for k in 0..npts.min(MAXPTS) { OUT_PSD[k] = sd_box(b, PTS_IN[k * 3], PTS_IN[k * 3 + 1], PTS_IN[k * 3 + 2]); }
}
