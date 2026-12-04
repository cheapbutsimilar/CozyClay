// The sequence commands (src/commands/shot-sequence.js, #33) through the real App wiring: every origin an agent
// reaches the bus from gets the same answer, one undo takes each back, and each refusal carries its code.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shotsFixture } from './shots-fixture.mjs';
import { declarations } from '../../src/commands/shot-sequence.js';
import { cinemaPresetPlan } from '../../src/camera-presets-cinema.js';
import { setStepMode, stepMode } from '../../src/stepping-store.js';
import { activeAt, resolveRailSchedule } from '../../src/camera-rail-schedule.js';

const origins = ['ui', 'agent', 'mcp', 'cli'];
const inputs = {
  'shot.add': { name: 'Wide', frames: 36, preset: 'lowAngle' },
  'shot.planSequence': { shots: [{ name: 'Hero', frames: 30 }, { name: 'Orbit', frames: 48, preset: 'orbit', sweepDeg: 180 }] },
  'shot.applyPreset': { preset: 'dollyZoom', direction: 'out' },
};
const rows = shots => shots.map(shot => [shot.name, shot.startFrame, shot.endFrame, shot.cameraKeys.length]);

test('1: the declarations are agent-callable, one undo domain, with the presets spelled out', () => {
  assert.deepEqual(declarations.map(row => [row.id, row.kind, row.undoDomain, row.exposure]), [
    ['shot.add', 'mutation', 'shot', undefined], ['shot.planSequence', 'mutation', 'shot', undefined], ['shot.applyPreset', 'mutation', 'shot', undefined], ['view.setStepMode', 'transient', undefined, undefined]]);
  assert.deepEqual(Object.keys(inputs), declarations.filter(row => row.kind === 'mutation').map(row => row.id));
  for (const id of ['shot.planSequence', 'shot.applyPreset']) assert.match(declarations.find(row => row.id === id).description, /lowAngle .*overShoulder .*dollyZoom .*orbit .*handheld .*actionPan/);
});

test('2: every sequence command and origin applies once, names its shots and undoes in one step', () => {
  for (const [command, args] of Object.entries(inputs)) for (const origin of origins) {
    const f = shotsFixture();
    try {
      f.live.current.timeline.currentFrame = 12;
      const before = f.snapshot(), receipt = f.run(command, args, origin);
      assert.equal(receipt.ok, true, `${command} from ${origin}: ${JSON.stringify(receipt)}`);
      assert.equal(receipt.status, 'applied');
      assert.equal(receipt.revision.after, receipt.revision.before + 1);
      assert.ok(receipt.undo?.historyEntryId && receipt.affectedIds.length);
      assert.notDeepEqual(f.snapshot(), before);
      assert.equal(f.run('edit.undo', { receiptId: receipt.receiptId }, origin).status, 'undone');
      assert.deepEqual(f.snapshot(), before, `${command} from ${origin} is one undo step`);
    } finally { f.dispose(); }
  }
});

test('3: shot.add follows the last shot, grows the take, keys the shot and moves the playhead to it', () => {
  const f = shotsFixture();
  try {
    const added = f.run('shot.add', { name: 'Wide', frames: 120 }, 'mcp');
    assert.match(added.summary, /^Added Wide \[24, 144\)\.$/);
    assert.deepEqual(rows(f.live.current.shots), [['Hero', 0, 23, 1], ['Wide', 24, 143, 1]]);
    assert.equal(f.live.current.timeline.frameCount, 144, 'the 120-frame take grew to hold the shot');
    assert.equal(f.live.current.timeline.currentFrame, 24, 'the playhead is on the new shot');
    assert.deepEqual(f.live.current.shots[1].cameraKeys[0].frame, 24);
    const placed = f.run('shot.add', { frames: 10, startFrame: 200, preset: 'orbit' }, 'mcp');
    assert.match(placed.summary, /^Added Shot 3 \[200, 210\) with the Orbit preset \(2 camera keys\)\.$/);
    const clash = f.run('shot.add', { frames: 10, startFrame: 140 }, 'mcp');
    assert.deepEqual([clash.ok, clash.code], [false, 'INVALID_RANGE']);
    assert.match(clash.message, /overlaps another shot/);
    assert.equal(f.live.current.shots.length, 3, 'a refused add changes nothing');
  } finally { f.dispose(); }
});

test('4: shot.planSequence keeps named shots on their new range, adds the rest and sets the timeline', () => {
  const f = shotsFixture();
  try {
    f.run('shot.add', { name: 'Spare', frames: 24 }, 'mcp');
    const planned = f.run('shot.planSequence', { shots: [{ name: 'Close', frames: 12 }, { name: 'hero', frames: 48 }, { frames: 24, preset: 'actionPan', side: -1 }] }, 'mcp');
    assert.match(planned.summary, /^Planned 3 shots over 84 frames \(3\.5 s\): Close \[0, 12\); Hero \[12, 60\); Shot 3 \[60, 84\); removed 1 unnamed shot\.$/);
    assert.deepEqual(rows(f.live.current.shots), [['Close', 0, 11, 1], ['Hero', 12, 59, 1], ['Shot 3', 60, 83, 3]]);
    assert.equal(f.live.current.shots[1].id, 'shot-a', 'the named shot is the same shot, moved');
    assert.deepEqual([f.live.current.timeline.frameCount, f.live.current.timeline.currentFrame], [84, 0]);
    assert.equal(planned.affectedIds.length, 4, 'the receipt names the three shots and the one removed');
    const refused = f.run('shot.planSequence', { shots: [{ name: 'Solo', frames: 12, preset: 'handheld', level: 'off' }, { frames: 1, preset: 'orbit' }] }, 'mcp');
    assert.deepEqual([refused.ok, refused.code], [false, 'TARGET_NOT_READY']);
    assert.match(refused.message, /at least two frames/);
    assert.deepEqual(rows(f.live.current.shots).map(row => row[0]), ['Close', 'Hero', 'Shot 3'], 'a plan one preset refuses is not half applied');
    assert.equal(f.run('shot.planSequence', { shots: [] }, 'mcp').code, 'INVALID_ARGUMENT');
  } finally { f.dispose(); }
});

test('4b: shot.planSequence scales a kept rail shot\'s clip, so the longer shot rides its rail to the end', () => {
  const f = shotsFixture();
  try {
    // Hero [0, 24) on a rail whose clip the user set to the whole shot, as the timeline's ribbon stores it
    assert.equal(f.run('shot.setCameraRail', { shotId: 'shot-a', points: [{ x: -2, z: 4 }, { x: 2, z: 4 }] }, 'mcp').ok, true);
    assert.equal(f.run('shot.setCamera', { shotId: 'shot-a', patch: { railFollow: { mode: 'range', startFrame: 0, endFrame: 23 } } }, 'ui').ok, true);
    const onRail = (shot, local) => activeAt(resolveRailSchedule({ ...shot.camera, frameCount: shot.endFrame - shot.startFrame + 1 }), local);
    assert.equal(f.run('shot.planSequence', { shots: [{ name: 'Hero', frames: 72 }] }, 'mcp').ok, true);
    const hero = f.live.current.shots[0];
    assert.deepEqual([hero.startFrame, hero.endFrame, hero.camera.mode, hero.camera.railFollow], [0, 71, 'rail', { mode: 'range', startFrame: 0, endFrame: 71 }]);
    assert.deepEqual([onRail(hero, 0), onRail(hero, 24), onRail(hero, 71)], [true, true, true], 'every frame of the longer shot is on the rail');
    assert.equal(f.run('shot.planSequence', { shots: [{ frames: 12 }, { name: 'Hero', frames: 36 }] }, 'mcp').ok, true);
    const later = f.live.current.shots[1];
    assert.deepEqual([later.startFrame, later.endFrame, later.camera.railFollow], [12, 47, { mode: 'range', startFrame: 0, endFrame: 35 }], 'moved and shortened: the clip is the shot again');
  } finally { f.dispose(); }
});

test('5: shot.applyPreset lays the card\'s plan onto the playhead\'s shot, a named shot, or a first shot it adds', () => {
  const f = shotsFixture();
  try {
    const subjects = f.actual.readStudioState().characters;
    assert.ok(subjects.length >= 1, 'the fixture has a cast to frame');
    f.run('shot.add', { name: 'Wide', frames: 48 }, 'mcp');
    const here = f.run('shot.applyPreset', { preset: 'orbit', sweepDeg: 360 }, 'mcp');
    assert.match(here.summary, /^Laid the Orbit preset \(5 camera keys\) onto Wide \[24, 72\)\.$/);
    const named = f.run('shot.applyPreset', { shotId: 'shot-a', preset: 'handheld', level: 'strong' }, 'mcp');
    assert.deepEqual(named.affectedIds, ['shot-a']);
    const hero = f.live.current.shots[0];
    assert.deepEqual([hero.camera.handheld.rotDeg, hero.camera.mode], [0.8, 'keys']);
    const low = f.run('shot.applyPreset', { shotId: 'shot-a', preset: 'lowAngle' }, 'mcp'), after = f.live.current.shots[0];
    assert.equal(low.ok, true, JSON.stringify(low));
    assert.equal(after.camera.handheld.rotDeg, 0.8, 'handheld stays under the next preset');
    // the same two keys cinemaPresetPlan gives the card for this shot
    const plan = cinemaPresetPlan('lowAngle', { shot: hero, subjects: [{ x: subjects[0].x, z: subjects[0].z, rot: subjects[0].rot ?? 0 }], filmback: f.actual.readStudioState().filmback });
    assert.deepEqual(after.cameraKeys.map(key => key.frame), plan.keys.map(key => key.frame));
    for (const axis of ['x', 'y', 'z']) assert.ok(Math.abs(after.cameraKeys[0].framing.pos[axis] - plan.keys[0].framing.pos[axis]) < 0.2, `lens ${axis} is where the card would put it`);
    assert.equal(f.run('shot.applyPreset', { shotId: 'shot-gone', preset: 'orbit' }, 'mcp').code, 'STALE_TARGET');
    assert.equal(f.run('shot.applyPreset', { preset: 'crane' }, 'mcp').code, 'INVALID_ARGUMENT');
    for (const shot of [...f.live.current.shots]) f.run('shot.remove', { shotId: shot.id }, 'mcp');
    assert.equal(f.live.current.shots.length, 0);
    const first = f.run('shot.applyPreset', { preset: 'highAngle' }, 'mcp');
    assert.match(first.summary, /^Laid the High angle preset \(2 camera keys\) onto Shot 1 \[0, 48\); the timeline had no shot, so this one was added to carry it\.$/);
    assert.equal(f.run('edit.undo', { receiptId: first.receiptId }, 'mcp').status, 'undone');
    assert.equal(f.live.current.shots.length, 0, 'the shot it added goes with the same undo');
  } finally { f.dispose(); }
});

test('6: view.setStepMode sets the pose step exports are made on, outside the undo history', () => {
  const f = shotsFixture();
  try {
    const before = f.snapshot();
    for (const mode of ['2', '3', 'keys', '1']) {
      const receipt = f.run('view.setStepMode', { mode }, 'mcp');
      assert.deepEqual([receipt.ok, receipt.status, stepMode()], [true, 'transient', mode]);
    }
    assert.match(f.run('view.setStepMode', { mode: '2' }, 'agent').summary, /^Pose step: on 2s \(12 poses a second\)\.$/);
    assert.equal(f.run('view.setStepMode', { mode: '4' }, 'mcp').code, 'INVALID_ARGUMENT');
    assert.deepEqual(f.snapshot(), before, 'a viewer setting: the document is untouched');
  } finally { setStepMode('1'); f.dispose(); }
});
