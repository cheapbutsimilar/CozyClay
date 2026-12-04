// Sequence commands (#33): what an agent needs to take a blocked scene to a Seedance shot pack without a hand on the
// UI. The Studio's own controls reach the same results through ui-only writes (the Cinematic presets card through
// shot.replace, the step control through its store); these are the agent-callable door onto the same pure code
// (shot-sequence.js, camera-presets-cinema.js, stepping-store.js). Each shot command is one undo step.
import { CINEMA_PRESETS, HANDHELD_LEVELS, ORBIT_SWEEPS } from '../camera-presets-cinema.js';
import { frameSubjectsAt } from '../studio-frame-subject.js';
import { bodyScale } from '../lowvis/studio/figure.js';
import { setStepMode, stepMode } from '../stepping-store.js';
import { STEP_MODES } from '../stepping.js';
import { TIMELINE_FPS } from '../timeline-defaults.js';
import { SEQUENCE_MAX_FRAMES, SEQUENCE_MAX_SHOTS, SEQUENCE_REFUSALS, addSequenceShot, findShot, layCinemaPreset, planSequence } from '../shot-sequence.js';
import { fail, shotLabel } from './shared.js';

const input = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const name = { type: 'string', minLength: 1, maxLength: 80 };
const frames = { type: 'integer', minimum: 1, maximum: SEQUENCE_MAX_FRAMES };
const preset = { type: 'string', enum: CINEMA_PRESETS.map(entry => entry.id) };
const PRESET_OPTIONS = {
  sweepDeg: { type: 'integer', enum: [...ORBIT_SWEEPS], description: 'orbit: degrees swept (default 90).' },
  direction: { type: 'string', enum: ['in', 'out'], description: 'dollyZoom: push in (default) or pull out.' },
  level: { type: 'string', enum: ['off', ...Object.keys(HANDHELD_LEVELS)], description: 'handheld: drift strength (default subtle); off removes the drift.' },
  side: { type: 'integer', enum: [1, -1], description: 'overShoulder and actionPan: 1 right (default), -1 left.' },
};
const PRESETS = `Presets: ${CINEMA_PRESETS.map(entry => `${entry.id} (${entry.use.en})`).join('; ')}.`;
const STEP_LABELS = { 1: 'on 1s (every frame)', 2: 'on 2s (12 poses a second)', 3: 'on 3s (8 poses a second)', keys: 'key-pose hold' };
const shot = (id, label, properties, required, description) => ({ id, label, description, kind: 'mutation', undoDomain: 'shot', input: input(properties, required) });

export const declarations = Object.freeze([
  shot('shot.add', 'Add named shot', { name, frames, startFrame: { type: 'integer', minimum: 0 }, preset, ...PRESET_OPTIONS }, [],
    `Add one shot by name and length: frames long (${TIMELINE_FPS} fps; default ${2 * TIMELINE_FPS}), after the last shot, or at startFrame when that range is free (an overlap is refused, never moved). The timeline grows to hold it, the playhead moves to its first frame and it is keyed with the shot camera's framing now, so frame_shot before it sets its look. preset lays a cinematic preset onto it in the same step. shot.create is the timeline's own Add Shot at the playhead.`),
  shot('shot.planSequence', 'Plan shot sequence', { shots: { type: 'array', minItems: 1, maxItems: SEQUENCE_MAX_SHOTS, items: input({ name, frames, preset, ...PRESET_OPTIONS }, ['frames']) } }, ['shots'],
    `Lay the whole timeline out from a shot list, back to back from frame 0 in the order given: each entry is { name, frames, preset? }. An entry named like a shot already on the timeline (or by its id) keeps that shot and its camera on the new range, its keys keeping their place in the shot; any other entry is a new shot keyed with the shot camera's framing now. Shots the list does not name are removed and the timeline becomes the sequence's length. ${PRESETS}`),
  shot('shot.applyPreset', 'Apply cinematic preset', { shotId: { type: 'string', minLength: 1, maxLength: 120 }, preset, ...PRESET_OPTIONS }, ['preset'],
    `Lay a cinematic camera preset onto a shot as ordinary camera keys, as the Cinematic presets card does; it frames the shot's subjects where they stand and replaces the shot's keys. Without shotId: the shot under the playhead, else the last one; on a timeline with no shot, a first two-second shot is added to carry it. handheld is a seeded drift on whatever the camera does and stays until level off. ${PRESETS}`),
  { id: 'view.setStepMode', label: 'Pose step', kind: 'transient', input: input({ mode: { type: 'string', enum: [...STEP_MODES] } }, ['mode']),
    description: 'Set the pose rhythm characters play and export on, like the timeline\'s step control: "1" every frame, "2" on twos (each pose held 2 frames), "3" on threes, "keys" key-pose hold. The clock stays 24 fps; exports and the Seedance shot pack are made on it. A viewer setting of this browser: never saved in the scene or undone.' },
]);

const CODES = { 'overlap': 'INVALID_RANGE', 'too-long': 'INVALID_RANGE', 'no-shot': 'STALE_TARGET', 'unknown-preset': 'INVALID_ARGUMENT' };
const refuse = refusal => fail(CODES[refusal] ?? 'TARGET_NOT_READY', SEQUENCE_REFUSALS[refusal] ?? refusal);
const options = ({ sweepDeg, direction, level, side }) => ({ sweepDeg, direction, level, side });

export function register(registry, ports) {
  const owner = () => ports.storeDomain('shot');
  const mounted = () => Boolean(ports.storeDomain?.('shot')) || 'The shots document owner is not mounted.';
  // The preset reads the shot's subjects as the card does: where they stand at the shot's first frame.
  function lay(shots, shotId, args) {
    const raw = ports.readView(), at = frameSubjectsAt(raw, shots, TIMELINE_FPS), target = shots.find(row => row.id === shotId);
    const subjectsOf = row => at(row, row.startFrame).map(entry => ({ id: entry.id, x: entry.x, z: entry.z, rot: entry.rot ?? 0, height: 1.75 * bodyScale(entry) }));
    const laid = layCinemaPreset(shots, shotId, args.preset, { subjects: target ? subjectsOf(target) : [], filmback: raw.filmback, current: owner().capture(), options: options(args),
      pair: target ? subjectsOf({ ...target, subjectIds: raw.characters.slice(0, 2).map(entry => entry.id) }) : [] });
    return laid.refusal ? refuse(laid.refusal) : laid;
  }
  const said = laid => `the ${laid.preset.name.en} preset (${laid.keys} camera key${laid.keys === 1 ? '' : 's'}${laid.clamped ? ', lens held at the editor range' : ''})`;
  const seek = made => { const { selection, view } = ports.readView(); ports.publishView({ selection, view: { ...view, frame: made.startFrame }, shotId: made.id }); };
  const methods = {
    'shot.add': ({ name: label, frames: length, startFrame, ...rest }) => {
      const added = addSequenceShot(owner().read(), owner().state().frameCount, { name: label, frames: length, startFrame, framing: owner().capture() });
      if (added.refusal) refuse(added.refusal);
      const laid = rest.preset ? lay(added.shots, added.shot.id, rest) : null;
      owner().writeState(state => ({ ...state, shots: laid?.shots ?? added.shots, frameCount: added.frameCount }));
      const made = owner().read().find(row => row.id === added.shot.id);
      seek(made);
      return { affectedIds: [made.id], summary: `Added ${shotLabel(made)}${laid ? ` with ${said(laid)}` : ''}.` };
    },
    'shot.planSequence': ({ shots: entries }) => {
      const planned = planSequence(owner().read(), entries, { framing: owner().capture() });
      if (planned.refusal) refuse(planned.refusal);
      const shots = entries.reduce((rows, entry, index) => (entry.preset ? lay(rows, planned.shots[index].id, entry).shots : rows), planned.shots);
      owner().writeState(state => ({ ...state, shots, frameCount: planned.frameCount }));
      const after = owner().read();
      if (after.length) seek(after[0]);
      const total = entries.reduce((sum, entry) => sum + entry.frames, 0), gone = planned.removed.length;
      return { affectedIds: [...after.map(row => row.id), ...planned.removed.map(row => row.id)].slice(0, 100),
        summary: `Planned ${after.length} shot${after.length === 1 ? '' : 's'} over ${total} frames (${(total / TIMELINE_FPS).toFixed(1)} s): ${after.map(shotLabel).join('; ')}${gone ? `; removed ${gone} unnamed shot${gone === 1 ? '' : 's'}` : ''}.`.slice(0, 240) };
    },
    'shot.applyPreset': ({ shotId, ...rest }) => {
      const before = owner().read(), first = before.length ? null : addSequenceShot([], owner().state().frameCount, { framing: owner().capture() });
      const shots = first?.shots ?? before, target = shotId ? shots.find(row => row.id === shotId) : findShot(shots, null, ports.state().frame);
      if (!target) fail('STALE_TARGET', `Shot ${shotId} is not in this scene.`);
      const laid = lay(shots, target.id, rest);
      owner().writeState(state => ({ ...state, shots: laid.shots, ...(first ? { frameCount: first.frameCount } : {}) }));
      return { affectedIds: [target.id], summary: `Laid ${said(laid)} onto ${shotLabel(laid.shot)}${first ? '; the timeline had no shot, so this one was added to carry it' : ''}.` };
    },
  };
  for (const declaration of declarations.filter(row => row.kind === 'mutation')) registry.register({ ...declaration, available: () => mounted(), run: methods[declaration.id] });
  registry.register({ ...declarations.at(-1), available: () => true, run({ mode }) {
    setStepMode(mode);
    return { affectedIds: [], summary: `Pose step: ${STEP_LABELS[stepMode()]}.` };
  } });
}
