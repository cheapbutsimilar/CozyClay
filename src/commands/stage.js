import { elementSetSchema, registerElementSet } from './elements.js';
import { normalizeStage } from './elements/stage.js';
import { applyLightingRecipe, LIGHTING_KEEP_PATHS, LIGHTING_PRESETS } from '../stage-lighting.js';
import { DETAIL_LEVELS, detailLevelLabel, detailLevelOf, parseDetailLevel } from '../blockout-detail.js';
import { fail } from './shared.js';
export { STAGE_FIELDS, normalizeStage } from './elements/stage.js';

const input = elementSetSchema('stage');
const declaration = (id, properties = input.properties) => ({ id, label: 'Set stage', kind: 'mutation', undoDomain: 'stage',
  description: 'Update authored stage fields, normalized by scene persistence.',
  input: { ...input, properties } });
const applyLighting = { id: 'stage.applyLighting', label: 'Apply lighting', kind: 'mutation', undoDomain: 'stage',
  description: 'Give the stage a whole lighting look in one undoable step: writes every stage.lighting field (sky, skyTop, ambient, hemiSky, hemiGround, fill, fog, exposure, shadowSoftness, envLight, ao) and the key light\'s colour, intensity and position from the recipe, then sets lighting.preset to its name. studio is the neutral grey default; day is a high sun under a blue sky; overcast is soft, shadowless grey daylight; golden a low warm sun with long shadows; dusk a dim warm horizon glow under a blue sky; night a dark blue-black sky, a dim cool moon key with soft shadows, low cool ambient and haze; interior a warm tungsten lamp in a dark room; stage a black void lit by the key alone. Every recipe but studio lights the set with a sky environment map (envLight 1) and darkens contacts and creases (ao 0.6 to 1); studio keeps both at 0. keep lists paths left as they are, e.g. ["keyLight.position"] to keep where the light stands; a recipe also clears an HDR environment (stage.lighting.hdr) unless keep has "lighting.hdr". Tweak any value afterwards with stage.set; check the result with verify_result checks ["lighting"].',
  input: { type: 'object', properties: { preset: { type: 'string', enum: [...LIGHTING_PRESETS] },
    keep: { type: 'array', items: { type: 'string', enum: [...LIGHTING_KEEP_PATHS] }, minItems: 1, maxItems: LIGHTING_KEEP_PATHS.length, uniqueItems: true } }, required: ['preset'], additionalProperties: false } };
// The cut cameras and top-view annotations (src/blocking/blocking-model.js), replaced whole. A marker drag is a
// run.begin transaction of this action, so `blocking` is optional: the begin carries none. `viewport` also puts the
// viewport's shot camera there (shot.placeCamera's arguments) inside the same history entry: the cut camera the
// viewport looks through moves with its view, and one undo takes both back (domains/stage.js setBlocking).
const number = { type: 'number' };
const setBlocking = { id: 'stage.setBlocking', label: 'Set blocking', kind: 'mutation', undoDomain: 'stage',
  description: 'Replace the scene\'s blocking: { cameras: [{ id, name, pos: { x, y, z }, yaw, pitch (radians), fovDeg (vertical), rollDeg }], notes: [{ kind: "note", x, z, text, heightM } or { kind: "measure", a: { x, z }, b: { x, z } }] }. Cut cameras are the cut board\'s cards and the top view\'s camera markers; the stage normalizes the value.',
  input: { type: 'object', properties: { blocking: { type: 'object', properties: {}, additionalProperties: true },
    viewport: { type: 'object', properties: Object.fromEntries(['x', 'y', 'z', 'lookAtX', 'lookAtY', 'lookAtZ', 'focalMm'].map(key => [key, number])), required: ['x', 'y', 'z', 'lookAtX', 'lookAtY', 'lookAtZ', 'focalMm'], additionalProperties: false } }, required: [], additionalProperties: false } };
// The blockout detail level of the cast (src/blockout-detail.js). The level is given as the toolbar and an agent name
// it (a name, 1 to 3, "lv2"); the stage keeps the name and leaves the field out at Lv.3.
const setDetailLevel = { id: 'stage.setDetailLevel', label: 'Set detail level', kind: 'mutation', undoDomain: 'stage',
  description: 'Set the scene\'s blockout detail level: how densely every character is drawn. "mass" (Lv.1): block figures of plain boxes in the blockout grey, each rigged character in its pose; an imported character is a block figure standing at its placement and its file is not loaded. "low" (Lv.2): the doll mannequin in one flat tone, with no part colours, texture or outline; an imported character shows the doll. "detail" (Lv.3, the default): each character as the project holds it. level is a name, 1 to 3, or "lv1" to "lv3". Only the drawn cast changes: placement, poses, cameras, shots and set props stay as they are, and captures and exports draw the level the scene is at. One undo step; the level the scene already has changes nothing.',
  input: { type: 'object', properties: { level: { oneOf: [{ type: 'string', minLength: 1, maxLength: 16 }, { type: 'integer', minimum: 1, maximum: DETAIL_LEVELS.length }] } }, required: ['level'], additionalProperties: false } };
export const declarations = Object.freeze([
  declaration('stage.set'),
  declaration('stage.setKeyLight', { keyLight: input.properties.keyLight }),
  declaration('stage.setEnvironment', Object.fromEntries(['environment', 'environmentImage', 'hasEnvSheet'].map(key => [key, input.properties[key]]))),
  declaration('stage.setStyle', { style: input.properties.style }),
  declaration('stage.setFilmback', Object.fromEntries(['shotAspect', 'cameraPresetId', 'sensorId'].filter(key => input.properties[key]).map(key => [key, input.properties[key]]))),
  setBlocking, setDetailLevel, applyLighting,
]);
export function register(registry, ports) {
  for (const declaration of declarations.filter(entry => entry !== applyLighting && entry !== setBlocking && entry !== setDetailLevel)) registerElementSet(registry, ports, declaration);
  registry.register({ ...setBlocking, available: () => true, run({ blocking, viewport }) {
    const domain = ports.storeDomain('stage'), before = domain.read();
    const next = blocking === undefined ? before : normalizeStage({ ...before, blocking });
    if (JSON.stringify(next) !== JSON.stringify(before) || viewport) domain.setBlocking(next.blocking, viewport);
    return { affectedIds: [ports.state().activeSceneId], summary: `Blocking: ${next.blocking?.cameras.length ?? 0} cut cameras, ${next.blocking?.notes.length ?? 0} notes.` };
  } });
  registry.register({ ...setDetailLevel, available: () => true, run({ level }) {
    const next = parseDetailLevel(level);
    if (!next) fail('INVALID_ARGUMENT', `No detail level "${level}": give ${DETAIL_LEVELS.map((name, index) => `${index + 1} or "${name}"`).join(', ')}.`);
    const domain = ports.storeDomain('stage');
    if (detailLevelOf(domain.read()) !== next) domain.write(before => ({ ...before, detailLevel: next }));
    return { affectedIds: [ports.state().activeSceneId], summary: `Detail level: ${detailLevelLabel(next)}.` };
  } });
  registry.register({ ...applyLighting, available: () => true, run({ preset, keep = [] }) {
    const domain = ports.storeDomain('stage'), before = domain.read();
    const next = normalizeStage({ ...before, ...applyLightingRecipe(before, preset, keep) });
    if (JSON.stringify(next) !== JSON.stringify(before)) domain.write(next);
    return { affectedIds: [ports.state().activeSceneId], summary: `Applied the ${preset} lighting recipe${keep.length ? `, keeping ${keep.join(', ')}` : ''}.` };
  } });
}
