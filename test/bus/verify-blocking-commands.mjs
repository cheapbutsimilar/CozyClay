// The blocking view's commands on the shipped stage and shot owners:
// stage.setBlocking (one undoable entry, a drag is one entry, saved with the
// scene), shot.placeCamera fed by a cut camera (switching the viewport between
// cameras) and shot.layCuts (cut cameras into the sequence, one undo).
import assert from 'node:assert/strict';
import { createSceneDocument, readSceneDocument, serializeSceneDocument } from '../../src/scenes.js';
import { addCutCamera, createBlocking, cutCameraFraming, cutCameraPlacement, updateCutCamera } from '../../src/blocking/blocking-model.js';
import { shotOfCutCamera } from '../../src/blocking/cut-sequence.js';
import { focalMmToFov, shotAspectRatio } from '../../src/shot.js';
import { stageFixture } from './stage-fixture.mjs';
import { shotsFixture } from './shots-fixture.mjs';

const cameras = [
  { id: 'front', name: 'Front', pos: { x: 0, y: 1.6, z: 6 }, yaw: 0, pitch: 0, fovDeg: 40 },
  { id: 'side', name: 'Side', pos: { x: 5, y: 1.2, z: 0 }, yaw: Math.PI / 2, pitch: -0.2, fovDeg: 24 },
];

{
  const f = stageFixture();
  try {
    assert.equal('blocking' in f.stage.read(), false, 'a stage with no cut cameras carries no blocking field');
    const authored = createBlocking({ cameras, notes: [{ id: 'n1', kind: 'note', x: 1, z: 1, text: 'mark', heightM: null }] });
    const set = f.run('stage.setBlocking', { blocking: authored });
    assert.equal(set.ok, true, JSON.stringify(set));
    assert.deepEqual(f.stage.read().blocking, authored);
    assert.equal(f.stage.documentStore.depths().past, 1, 'one history entry');
    assert.deepEqual(f.live.current.stage.blocking, authored, 'the live stage the views read carries it');
    // repaired on the way in, like every stage field
    assert.equal(f.run('stage.setBlocking', { blocking: { cameras: [{ id: 'x', fovDeg: 500 }], notes: [] } }).ok, true);
    assert.equal(f.stage.read().blocking.cameras[0].fovDeg, 90, 'the lens is clamped to the editor range');
    assert.equal(f.run('stage.setBlocking', { blocking: 'cameras' }).ok, false, 'a non-object is refused at the boundary');
    f.run('stage.setBlocking', { blocking: authored });
    // a marker drag: begin, many updates, commit = one entry
    const depth = f.stage.documentStore.depths().past;
    const tx = f.run('run.begin', { id: 'stage.setBlocking', args: {} });
    assert.equal(tx.ok, true, JSON.stringify(tx));
    for (const x of [1, 2, 3]) assert.equal(f.run('run.update', { txId: tx.txId, args: { blocking: updateCutCamera(f.stage.read().blocking, 'front', { pos: { x } }) } }).ok, true);
    assert.equal(f.stage.read().blocking.cameras[0].pos.x, 3, 'the drag shows live');
    assert.equal(f.stage.documentStore.depths().past, depth, 'no entry until the drag commits');
    assert.equal(f.run('run.commit', { txId: tx.txId }).ok, true);
    assert.equal(f.stage.documentStore.depths().past, depth + 1, 'a whole drag is one entry');
    // saved and loaded with the scene
    const saved = createSceneDocument();
    saved.scenes[0].stage = f.stage.document().stage;
    assert.equal(readSceneDocument(serializeSceneDocument(saved)).document.scenes[0].stage.blocking.cameras[0].pos.x, 3, 'the blocking survives save and load');
    assert.equal(f.stage.stepHistory(false), true);
    assert.equal(f.stage.read().blocking.cameras[0].pos.x, 0, 'undo takes the whole drag back');
    // an agent writes the field through the same action, as a validated receipt
    const agent = f.binding.handlers.run_action(f.request('run_action', { action: 'stage.setBlocking', args: { blocking: addCutCamera(f.stage.read().blocking, cutCameraFraming(cameras[1]), 'Agent cam').blocking } }));
    assert.equal(agent.ok, true, JSON.stringify(agent));
    assert.equal(f.stage.read().blocking.cameras.at(-1).name, 'Agent cam');
    // The field is not a generic set path: a scene receipt reads back at most 32 paths, and the stage already fills them.
    assert.equal(f.run('stage.set', { blocking: authored }, 'agent').ok, false, 'stage.set does not take the field');
    const scene = f.binding.handlers.run_action(f.request('run_action', { action: 'stage.set', args: { floor: false } }));
    assert.equal(scene.ok, true, `a scene receipt still validates with the blocking on the stage: ${JSON.stringify(scene)}`);
    // removing the last camera and note takes the field out of the stage, the live read and the saved scene
    assert.equal(f.run('stage.setBlocking', { blocking: { cameras: [], notes: [] } }).ok, true);
    assert.equal('blocking' in f.stage.read() || 'blocking' in f.live.current.stage || 'blocking' in f.stage.document().stage, false, 'an emptied board leaves no field behind');
    f.run('stage.setBlocking', { blocking: authored });
    // loading another scene's stage replaces it
    f.stage.load({ ...f.stage.document().stage, blocking: undefined });
    assert.equal('blocking' in f.stage.read(), false, 'a stage without the field loads without one');
    console.log('PASS stage.setBlocking: one entry, a drag is one entry, undo, save and load, the agent door, load');
  } finally { f.dispose(); }
}

{
  const f = shotsFixture();
  try {
    const filmback = f.live.current.filmback ?? { sensorId: 'fullFrame', aspectRatio: shotAspectRatio('16:9') };
    // switching the viewport: each cut camera's placement becomes the shot camera
    for (const camera of cameras) {
      const placed = f.run('shot.placeCamera', cutCameraPlacement(camera, filmback));
      assert.equal(placed.ok, true, JSON.stringify(placed));
      const state = f.shots.state();
      assert.deepEqual(state.camera.position, camera.pos, `${camera.name}: the shot camera stands on the cut camera`);
      assert.ok(Math.abs(state.fovDeg - camera.fovDeg) < 1e-6, `${camera.name}: and wears its lens (${state.fovDeg})`);
      assert.ok(Math.abs(focalMmToFov(state.camera.focalMm, filmback.sensorId, filmback.aspectRatio) * 180 / Math.PI - camera.fovDeg) < 1e-6);
      assert.equal(state.manual, true, 'held where it was put until the playhead moves');
      const aim = ['x', 'y', 'z'].map(axis => state.camera.lookAt[axis] - state.camera.position[axis]);
      assert.ok(Math.abs(Math.atan2(-aim[0], -aim[2]) - camera.yaw) < 1e-4 || Math.abs(Math.abs(Math.atan2(-aim[0], -aim[2]) - camera.yaw) - Math.PI * 2) < 1e-4, `${camera.name}: aimed along its yaw`);
      assert.ok(Math.abs(Math.atan2(aim[1], Math.hypot(aim[0], aim[2])) - camera.pitch) < 1e-4, `${camera.name}: and its pitch`);
    }
    console.log('PASS shot.placeCamera from a cut camera: position, aim and lens for each camera in turn');

    const before = f.shots.read(), frameCount = f.shots.state().frameCount, depth = f.shots.documentStore.depths().past;
    const cuts = cameras.map(camera => ({ cutCameraId: camera.id, name: camera.name, framing: cutCameraFraming(camera) }));
    const laid = f.run('shot.layCuts', { cuts });
    assert.equal(laid.ok, true, JSON.stringify(laid));
    const shots = f.shots.read();
    assert.equal(shots.length, before.length + 2, 'one shot per cut camera');
    assert.deepEqual(shots.slice(0, before.length).map(shot => [shot.id, shot.startFrame, shot.endFrame]), before.map(shot => [shot.id, shot.startFrame, shot.endFrame]), 'the shots already there are not moved');
    for (const camera of cameras) {
      const shot = shotOfCutCamera(shots, camera.id);
      assert.ok(shot, `${camera.name} has a shot`);
      assert.equal(shot.name, camera.name);
      assert.deepEqual(shot.cameraKeys.map(key => key.framing), [cutCameraFraming(camera)], 'holding the camera on one key');
    }
    assert.ok(shots.every((shot, index) => index === 0 || shot.startFrame > shots[index - 1].endFrame), 'no overlap');
    assert.equal(f.shots.state().frameCount, Math.max(frameCount, shots.at(-1).endFrame + 1), 'the take holds every shot');
    assert.equal(f.shots.documentStore.depths().past, depth + 1, 'one history entry for shots and take length together');
    assert.equal(f.run('shot.layCuts', { cuts }).ok, true);
    assert.equal(f.shots.read().length, shots.length, 'laying them again adds no second shot');
    f.shots.stepHistory(false);
    assert.deepEqual([f.shots.read().length, f.shots.state().frameCount], [before.length, frameCount], 'undo takes the shots and the take length back');
    console.log('PASS shot.layCuts: a linked shot per camera, existing shots untouched, idempotent, one undo');
  } finally { f.dispose(); }
}
