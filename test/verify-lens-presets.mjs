// One-click lens presets (src/lens-presets.js, ROADMAP_FORK.md A6 / #2). A prime past the editor lens range
// (vertical FOV 14–90°) is applied at the range's edge and reports the focal length it lands on; the values the UI
// shows for 85 mm on Full Frame are pinned here for 16:9, 2.39:1 and 9:16.
import { EDITOR_FOV_MAX, EDITOR_FOV_MIN, LENS_PRESETS, lensPresetResult, lensResultLabel } from "../src/lens-presets.js";
import { focalMmToFov, fovToFocalMm, shotAspectRatio } from "../src/shot.js";

let failed = 0;
const expect = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok || !detail ? "" : ` — ${detail}`}`); if (!ok) failed += 1; };
const near = (a, b, eps) => Math.abs(a - b) <= eps;
const DEG = 180 / Math.PI;

expect("three presets: 18 / 35 / 85 mm, widest first", LENS_PRESETS.map((preset) => preset.focalMm).join() === "18,35,85");
expect("every preset is named in en / ko / zh with a use", LENS_PRESETS.every((preset) => preset.en && preset.ko && preset.zh && preset.useEn && preset.useKo && preset.useZh));
expect("the editor range is the one shot.setLens enforces", EDITOR_FOV_MIN === 14 && EDITOR_FOV_MAX === 90);

// --- 85 mm on Full Frame: the pinned results per aspect
const cases = [
	// aspect, used gate height (mm), clamped?, applied mm (3 dp), label
	["16:9", 20.25, "max", 82.462, "85mm → 82mm"],
	["2.39:1", 36 / 2.39, "max", 61.338, "85mm → 61mm"],
	["9:16", 24, null, 85, "85mm"],
];
for (const [aspect, gateMm, clamped, appliedMm, label] of cases) {
	const result = lensPresetResult(85, { sensorId: "fullFrame", shotAspect: aspect });
	const wanted = 2 * Math.atan(gateMm / 170) * DEG;
	expect(`85mm on ${aspect}: asks for ${wanted.toFixed(2)}° vertical`, near(result.wantedFovDeg, wanted, 1e-9));
	expect(`85mm on ${aspect}: ${clamped ? "clamped at the long end" : "inside the range"}`, result.clamped === clamped, String(result.clamped));
	expect(`85mm on ${aspect}: applies ${appliedMm} mm`, near(result.appliedMm, appliedMm, 5e-4), result.appliedMm.toFixed(4));
	expect(`85mm on ${aspect}: the label reads "${label}"`, lensResultLabel(result) === label, lensResultLabel(result));
	expect(`85mm on ${aspect}: the FOV applied is inside the editor range`, result.fovDeg >= EDITOR_FOV_MIN && result.fovDeg <= EDITOR_FOV_MAX);
	expect(`85mm on ${aspect}: the requested lens stays the button's name`, result.requestedMm === 85);
}
const clamped169 = lensPresetResult(85, { sensorId: "fullFrame", shotAspect: "16:9" });
expect("a clamped lens sits exactly on 14°", clamped169.fovDeg === EDITOR_FOV_MIN);

// --- the wider presets stay as asked on all three aspects
for (const aspect of ["16:9", "2.39:1", "9:16"]) {
	for (const mm of [18, 35]) {
		const result = lensPresetResult(mm, { sensorId: "fullFrame", shotAspect: aspect });
		expect(`${mm}mm on ${aspect} is applied as asked`, !result.clamped && result.appliedMm === mm && lensResultLabel(result) === `${mm}mm`);
	}
}

// --- round trip: preset -> FOV -> the focal length the lens readouts report (shot.js)
for (const aspect of ["16:9", "2.39:1", "9:16"]) {
	for (const preset of LENS_PRESETS) {
		const result = lensPresetResult(preset.focalMm, { sensorId: "fullFrame", shotAspect: aspect });
		const reported = fovToFocalMm(result.fovDeg / DEG, "fullFrame", shotAspectRatio(aspect));
		expect(`${preset.focalMm}mm on ${aspect}: the FOV reads back as ${result.appliedMm.toFixed(2)} mm`, near(reported, result.appliedMm, 1e-9));
	}
}

// --- other filmbacks: 85 mm fits on 65mm 16:9, a wide lens clamps at the wide end on a small gate
const large = lensPresetResult(85, { sensorId: "65mm", shotAspect: "16:9" });
expect("85mm fits a 65mm gate at 16:9", !large.clamped && large.appliedMm === 85);
const wide = lensPresetResult(4, { sensorId: "fullFrame", shotAspect: "9:16" });
expect("a lens wider than 90° clamps at the wide end", wide.clamped === "min" && wide.fovDeg === EDITOR_FOV_MAX && near(focalMmToFov(wide.appliedMm, "fullFrame", 9 / 16) * DEG, 90, 1e-9));
expect("aspectRatio wins over shotAspect", lensPresetResult(85, { sensorId: "fullFrame", aspectRatio: 9 / 16, shotAspect: "16:9" }).clamped === null);

if (failed) { console.error(`${failed} failed`); process.exit(1); }
