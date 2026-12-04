// stage.setDetailLevel on the shipped stage owner (src/commands/stage.js, src/domains/stage.js): it writes the field
// in one history entry, the same level is a no-op that still answers, an unknown level is refused, a change back to
// Lv.3 takes the field out of the store, the live stage and the saved scene, and nothing else on the stage moves.
// An agent reaches it through run_action, and its receipt says the level.
import assert from 'node:assert/strict';
import { createSceneDocument, readSceneDocument, serializeSceneDocument } from '../../src/scenes.js';
import { detailLevelOf } from '../../src/blockout-detail.js';
import { stageFixture } from './stage-fixture.mjs';

const f = stageFixture();
try {
  const past = () => f.stage.documentStore.depths().past;
  const fieldLeft = () => 'detailLevel' in f.stage.read() || 'detailLevel' in f.live.current.stage || 'detailLevel' in f.stage.document().stage;
  // the stage as a saved scene holds it: written, read back and written again
  const savedStage = () => { const saved = createSceneDocument(); saved.scenes[0].stage = f.stage.document().stage; return JSON.stringify(readSceneDocument(serializeSceneDocument(saved)).document.scenes[0].stage); };
  const others = () => { const { detailLevel: _level, ...rest } = f.stage.read(); return JSON.stringify(rest); };

  // a stage that never had the field is at Lv.3
  assert.equal(fieldLeft(), false, 'a new stage carries no detail level');
  assert.equal(detailLevelOf(f.stage.read()), 'detail');
  const original = savedStage(), untouched = others(), depth = past();

  // one change, one history entry, read by the live stage the views draw from
  const mass = f.run('stage.setDetailLevel', { level: 'mass' });
  assert.equal(mass.ok, true, JSON.stringify(mass));
  assert.equal(mass.status, 'applied');
  assert.match(mass.summary, /Lv\.1 Mass/, 'the receipt says the level it set');
  assert.deepEqual(mass.affectedIds, ['scene'], 'the receipt names the scene');
  assert.equal(f.stage.read().detailLevel, 'mass');
  assert.equal(f.live.current.stage.detailLevel, 'mass', 'the live stage carries it');
  assert.equal(f.stage.document().stage.detailLevel, 'mass', 'the stage the scene saves carries it');
  assert.equal(past(), depth + 1, 'one history entry');
  assert.equal(others(), untouched, 'no other stage field moved');
  assert.match(savedStage(), /"detailLevel":"mass"/, 'the saved scene carries the level');

  // the same level again: an answer, no write, no entry
  for (const level of ['mass', 1, 'lv1', ' MASS ']) {
    const again = f.run('stage.setDetailLevel', { level });
    assert.equal(again.ok, true, JSON.stringify(again));
    assert.equal(again.status, 'noop', `${JSON.stringify(level)} is the level the scene has`);
    assert.match(again.summary, /Lv\.1 Mass/, 'a no-op still answers the level');
    assert.equal(past(), depth + 1, 'no entry for the same level');
  }

  // every way to name a level; each change is one entry
  for (const [level, stored] of [[2, 'low'], ['lv1', 'mass'], ['low', 'low'], ['Lv.1', 'mass'], ['2', 'low']]) {
    const before = past(), set = f.run('stage.setDetailLevel', { level });
    assert.equal(set.ok, true, JSON.stringify(set));
    assert.equal(f.stage.read().detailLevel, stored, `${JSON.stringify(level)} stores ${stored}`);
    assert.equal(past(), before + 1);
  }

  // an unknown level is refused and nothing is written
  for (const level of ['huge', 0, 4, '', 'lv9']) {
    const before = past(), refused = f.run('stage.setDetailLevel', { level });
    assert.equal(refused.ok, false, `${JSON.stringify(level)} is refused`);
    assert.equal(refused.code, 'INVALID_ARGUMENT');
    assert.equal(refused.mutated, false);
    assert.equal(f.stage.read().detailLevel, 'low', 'the level stays');
    assert.equal(past(), before);
  }
  assert.equal(f.run('stage.setDetailLevel', {}).ok, false, 'level is required');
  assert.equal(f.run('stage.setDetailLevel', { level: 'low', scene: 'x' }).ok, false, 'no other argument');

  // undo and redo step one change at a time
  const entries = past();
  assert.equal(f.stage.stepHistory(false), true);
  assert.equal(f.stage.read().detailLevel, 'mass', 'undo restores the level before the last change');
  assert.equal(past(), entries - 1);
  assert.equal(f.stage.stepHistory(true), true);
  assert.equal(f.stage.read().detailLevel, 'low', 'redo brings it back');

  // back to Lv.3: the field leaves the store, the live stage and the saved scene, byte for byte
  const detail = f.run('stage.setDetailLevel', { level: 3 });
  assert.equal(detail.ok, true, JSON.stringify(detail));
  assert.match(detail.summary, /Lv\.3 Detail/);
  assert.equal(fieldLeft(), false, 'Lv.3 leaves no field behind');
  assert.equal(savedStage(), original, 'a scene back at Lv.3 is saved as it was before the level was ever set');
  assert.equal(others(), untouched);
  assert.equal(f.run('stage.setDetailLevel', { level: 'detail' }).status, 'noop', 'Lv.3 on a stage without the field is a no-op');
  assert.equal(f.stage.stepHistory(false), true);
  assert.equal(f.stage.read().detailLevel, 'low', 'undo of the change to Lv.3 puts the field back');
  assert.equal(f.live.current.stage.detailLevel, 'low');

  // the agent's door: run_action, a validated receipt that says the level
  const agent = f.binding.handlers.run_action(f.request('run_action', { action: 'stage.setDetailLevel', args: { level: 1 } }));
  assert.equal(agent.ok, true, JSON.stringify(agent));
  assert.match(agent.summary, /Lv\.1 Mass/);
  assert.equal(f.stage.read().detailLevel, 'mass');
  // The field is not a generic set path: a scene receipt reads back at most 32 paths, and the stage already fills them.
  assert.equal(f.run('stage.set', { detailLevel: 'low' }, 'agent').ok, false, 'stage.set does not take the field');
  const scene = f.binding.handlers.run_action(f.request('run_action', { action: 'stage.set', args: { floor: false } }));
  assert.equal(scene.ok, true, `a scene receipt still validates with the level on the stage: ${JSON.stringify(scene)}`);
  assert.equal(f.stage.read().detailLevel, 'mass', 'another stage write leaves the level');
  f.run('stage.setDetailLevel', { level: 3 });
  assert.equal(fieldLeft(), false);

  // loading another scene's stage replaces the level
  f.run('stage.setDetailLevel', { level: 2 });
  f.stage.load({ ...f.stage.document().stage, detailLevel: undefined });
  assert.equal(fieldLeft(), false, 'a stage without the field loads at Lv.3');
  f.stage.load({ ...f.stage.document().stage, detailLevel: 'mass' });
  assert.equal(f.live.current.stage.detailLevel, 'mass', 'a stage with the field loads at its level');
  console.log('PASS stage.setDetailLevel: one entry, no-op on the same level, refusal, undo and redo, Lv.3 removes the field, save, the agent door, load');
} finally { f.dispose(); }
