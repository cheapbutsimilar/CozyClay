// One gesture, one undo, for the cut camera the viewport looks through. The cut camera lives in the stage document and
// the viewport's shot camera in the shot document; stage.setBlocking with `viewport` writes both inside one composed
// history entry (domains/stage.js setBlocking, app-context.js beginAction). Both owners are the shipped ones, mounted
// on one app, and every count below is read from their stores and from the app's history.
import assert from 'node:assert/strict';
import { createBlocking, cutCameraPlacement, updateCutCamera } from '../../src/blocking/blocking-model.js';
import { shotAspectRatio } from '../../src/shot.js';
import { stageFixture } from './stage-fixture.mjs';
import { shotsFixture } from './shots-fixture.mjs';

const base = stageFixture(), f = shotsFixture(base);
const app = f.scope.appContext, stage = base.stage, shots = f.shots;
const filmback = { sensorId: 'fullFrame', aspectRatio: shotAspectRatio('16:9') };
const authored = createBlocking({ cameras: [
  { id: 'live', name: 'Live', pos: { x: 0, y: 1.6, z: 6 }, yaw: 0, pitch: 0, fovDeg: 40 },
  { id: 'other', name: 'Other', pos: { x: 4, y: 1.5, z: 1 }, yaw: 1, pitch: -0.1, fovDeg: 28 },
] });
const cut = id => stage.read().blocking.cameras.find(camera => camera.id === id);
const depths = () => ({ stage: stage.documentStore.depths().past, shot: shots.documentStore.depths().past });
const viewport = () => { const { camera, fovDeg } = shots.state(); return { position: camera.position, lookAt: camera.lookAt, fovDeg }; };
const onCut = camera => { const placed = cutCameraPlacement(camera, filmback), now = viewport();
  return ['x', 'y', 'z'].every(axis => Math.abs(now.position[axis] - placed[axis]) < 1e-9) && Math.abs(now.lookAt.x - placed.lookAtX) < 1e-6 && Math.abs(now.lookAt.z - placed.lookAtZ) < 1e-6 && Math.abs(now.fovDeg - camera.fovDeg) < 1e-6; };
/** The app's own traversal, as Edit > Undo / Redo does it: the entry on the history frontier, stepped once. */
const step = redo => { const handle = app.nextStoreHistory(redo); assert.ok(handle, `there is an entry to ${redo ? 'redo' : 'undo'}`); assert.equal(handle.stepHistory(redo), true); };
const ok = receipt => { assert.equal(receipt.ok, true, JSON.stringify(receipt)); return receipt; };

try {
  ok(f.run('stage.setBlocking', { blocking: authored }));
  ok(f.run('shot.placeCamera', cutCameraPlacement(cut('live'), filmback))); // the viewport looks through "live"
  assert.ok(onCut(cut('live')));

  // --- a drag of the live cut camera: a transaction of updates that each carry the viewport
  let before = depths(), frontier = app.historyEntry();
  const startCut = structuredClone(cut('live')), startView = structuredClone(viewport());
  const tx = ok(f.run('run.begin', { id: 'stage.setBlocking', args: {} }));
  for (const x of [0.5, 1.2, 2]) {
    const next = updateCutCamera(stage.read().blocking, 'live', { pos: { x }, yaw: x / 4 });
    ok(f.run('run.update', { txId: tx.txId, args: { blocking: next, viewport: cutCameraPlacement(next.cameras[0], filmback) } }));
    assert.ok(onCut(cut('live')), 'the viewport follows the marker while it is dragged');
  }
  assert.deepEqual(depths(), before, 'nothing is recorded while the drag is open');
  assert.equal(f.run('shot.placeCamera', { x: 9 }).ok, false, 'another mutation cannot cut into the open drag');
  ok(f.run('run.commit', { txId: tx.txId }));
  assert.deepEqual(depths(), { stage: before.stage + 1, shot: before.shot + 1 }, 'each document holds one snapshot of the drag');
  const dragEntry = app.historyEntry();
  assert.ok(dragEntry && dragEntry !== frontier, 'the drag is the app history\'s newest entry');
  assert.equal(cut('live').pos.x, 2);

  step(false);
  assert.deepEqual(cut('live'), startCut, 'one undo: the cut marker is back where the drag began (position and yaw)');
  assert.deepEqual(viewport(), startView, 'the same undo: the viewport camera is back with it');
  assert.equal(app.historyEntry(), frontier, 'and the history frontier is the entry before the drag: one entry was undone, not two');
  assert.deepEqual(depths(), before);
  step(true);
  assert.equal(cut('live').pos.x, 2, 'one redo: the marker is at the drag\'s end');
  assert.ok(onCut(cut('live')), 'the same redo: so is the viewport');
  assert.equal(app.historyEntry(), dragEntry);
  step(false);
  console.log('PASS a drag of the live cut camera is one history entry: one undo and one redo move the marker and the viewport together');

  // --- a card edit of the live cut camera (lens): one command, one entry
  before = depths(); frontier = app.historyEntry();
  const lensed = updateCutCamera(stage.read().blocking, 'live', { fovDeg: 20 });
  ok(f.run('stage.setBlocking', { blocking: lensed, viewport: cutCameraPlacement(lensed.cameras[0], filmback) }));
  assert.equal(shots.state().fovDeg, 20, 'the viewport wears the new lens');
  assert.deepEqual(depths(), { stage: before.stage + 1, shot: before.shot + 1 });
  step(false);
  assert.deepEqual([cut('live').fovDeg, shots.state().fovDeg, app.historyEntry()], [40, 40, frontier], 'one undo takes the card\'s lens and the viewport\'s lens back');
  console.log('PASS a card edit of the live cut camera is one history entry');

  // --- a drag of a camera the viewport is NOT looking through: the stage alone, still one entry
  before = depths(); frontier = app.historyEntry();
  const view = structuredClone(viewport());
  const other = ok(f.run('run.begin', { id: 'stage.setBlocking', args: {} }));
  for (const z of [2, 3]) ok(f.run('run.update', { txId: other.txId, args: { blocking: updateCutCamera(stage.read().blocking, 'other', { pos: { z } }) } }));
  ok(f.run('run.commit', { txId: other.txId }));
  assert.deepEqual(depths(), { stage: before.stage + 1, shot: before.shot }, 'only the stage records it');
  assert.deepEqual(viewport(), view, 'the viewport does not move');
  step(false);
  assert.deepEqual([cut('other').pos.z, app.historyEntry()], [1, frontier], 'one undo puts the marker back');
  console.log('PASS a drag of another cut camera is one stage entry and leaves the viewport alone');

  // --- a rename of the live camera sends the viewport it already has: no shot snapshot, one entry
  before = depths();
  const renamed = updateCutCamera(stage.read().blocking, 'live', { name: 'Hero' });
  ok(f.run('stage.setBlocking', { blocking: renamed, viewport: cutCameraPlacement(renamed.cameras[0], filmback) }));
  assert.deepEqual(depths(), { stage: before.stage + 1, shot: before.shot }, 'an unchanged viewport adds nothing to the shot history');
  step(false);
  assert.equal(cut('live').name, 'Live');
  // a cancelled drag leaves no entry and restores both documents
  before = depths();
  const cancelled = ok(f.run('run.begin', { id: 'stage.setBlocking', args: {} }));
  const away = updateCutCamera(stage.read().blocking, 'live', { pos: { x: -5 } });
  ok(f.run('run.update', { txId: cancelled.txId, args: { blocking: away, viewport: cutCameraPlacement(away.cameras[0], filmback) } }));
  ok(f.run('run.cancel', { txId: cancelled.txId }));
  assert.deepEqual(depths(), before);
  assert.ok(cut('live').pos.x === 0 && onCut(cut('live')), 'a cancelled drag puts the marker and the viewport back');
  console.log('PASS a rename adds no shot snapshot; a cancelled drag restores both documents');
} finally { f.dispose(); base.stage.dispose?.(); }
