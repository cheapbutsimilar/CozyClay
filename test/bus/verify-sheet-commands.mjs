// cast.setReferenceSheet and object.setReferenceSheet on the shipped cast and objects owners
// (src/commands/reference-sheet.js): one history entry per change, a no-op that still answers for the sheet a slot
// already has, a refusal that writes nothing, a removal that leaves no field on the record or in the saved scene,
// undo and redo, the agent's run_action door, what a scene read reports, and the asset store's usage sweep counting a
// bound picture id.
import assert from 'node:assert/strict';
import { createSceneDocument, readSceneDocument, serializeSceneDocument } from '../../src/scenes.js';
import { referencedAssetIds } from '../../src/scene-assets.js';
import { castFixture } from './cast-fixture.mjs';
import { objectsFixture } from './objects-fixture.mjs';

const img = n => `img-${String(n).repeat(32).slice(0, 32)}`;
const ok = receipt => { assert.equal(receipt.ok, true, JSON.stringify(receipt)); return receipt; };
const f = castFixture(objectsFixture());
try {
  const cast = f.scope.appContext.storeDomain('cast'), objects = f.scope.appContext.storeDomain('objects');
  const actor = () => cast.read().find(row => row.id === 'actor-a'), cube = () => objects.read().find(row => row.id === 'cube');
  const past = owner => owner.documentStore.depths().past;
  // the scene as it is saved: written, read back and written again
  const saved = () => { const doc = createSceneDocument(); doc.scenes[0].stage = { ...doc.scenes[0].stage, characters: cast.read() }; doc.scenes[0].objects = objects.read(); return readSceneDocument(serializeSceneDocument(doc)).document; };
  const savedText = () => { const { stage, objects: set } = saved().scenes[0]; return JSON.stringify({ stage, set }); };
  assert.equal('sheets' in actor(), false, 'a cast member starts without a sheet');
  assert.equal('sheets' in cube(), false, 'a prop starts without a sheet');
  const original = savedText(), portrait = 'data:image/png;base64,iVBORw0KGgo=';
  ok(f.run('character.update', { characterId: 'actor-a', patch: { identityImage: portrait } }));
  const withPortrait = savedText();

  // ---- a character: one change, one entry -------------------------------------------------------------------
  const sheet = { images: [{ assetId: img(1), tag: 'hero', role: 'turnaround' }, { assetId: img(2), tag: 'hero-outfit', role: 'outfit', note: 'back view only, hair tied' }], styleNote: 'flat cel shading, warm key, no rim light' };
  let depth = past(cast);
  const set = ok(f.run('cast.setReferenceSheet', { characterId: 'actor-a', sheet }));
  assert.equal(set.status, 'applied');
  assert.deepEqual(set.affectedIds, ['actor-a']);
  assert.match(set.summary, /2 images \(hero, hero-outfit\), style note/, 'the receipt says what the sheet holds');
  assert.match(set.summary, /1 slot of this scene carries a sheet/, 'the receipt says how many slots carry a sheet');
  assert.ok(set.summary.length <= 240, 'the summary fits a receipt');
  assert.deepEqual(actor().sheets, sheet, 'the record holds the sheet as written, in its order');
  assert.equal(past(cast), depth + 1, 'one history entry');
  assert.equal(actor().identityImage, portrait, 'the portrait is not touched');
  assert.match(savedText(), /"sheets":\{"images":\[\{"assetId":"img-1{32}","tag":"hero","role":"turnaround"\}/, 'the saved scene carries ids, not bytes');
  assert.equal(f.live.current.characters.find(row => row.id === 'actor-a').sheets.images.length, 2, 'the live cast the panels draw from carries it');

  // the same sheet again: an answer, no write, no entry
  const again = ok(f.run('cast.setReferenceSheet', { characterId: 'actor-a', sheet: structuredClone(sheet) }));
  assert.equal(again.status, 'noop', 'the sheet the slot has is a no-op');
  assert.match(again.summary, /2 images \(hero, hero-outfit\)/, 'a no-op still answers the sheet');
  assert.equal(past(cast), depth + 1);

  // refusals write nothing
  for (const [bad, pattern] of [
    [{ images: [{ assetId: img(1), tag: 'hero', role: 'turnaround' }, { assetId: img(3), tag: 'hero', role: 'outfit' }] }, /already used on this sheet/],
    [{ images: [{ assetId: img(1), tag: 'Hero Outfit', role: 'outfit' }] }, /a-z, 0-9 and "-"/],
    [{ images: [{ assetId: img(1), tag: 'x'.repeat(33), role: 'outfit' }] }, /1 to 32 characters/],
    [{ images: [{ assetId: img(1), tag: 'hero', role: 'poster' }] }, /role must be one of/],
    [{ images: [{ assetId: 'data:image/png;base64,AAAA', tag: 'hero', role: 'style' }] }, /stored picture id/],
    [{ images: [{ assetId: 'mesh-' + '1'.repeat(32), tag: 'hero', role: 'prop' }] }, /stored picture id/],
  ]) {
    const refused = f.run('cast.setReferenceSheet', { characterId: 'actor-a', sheet: bad });
    assert.equal(refused.ok, false, JSON.stringify(bad));
    assert.equal(refused.code, 'INVALID_ARGUMENT');
    assert.match(refused.message, pattern);
    assert.deepEqual(actor().sheets, sheet, 'a refused sheet leaves the one the slot has');
    assert.equal(past(cast), depth + 1);
  }
  assert.equal(f.run('cast.setReferenceSheet', { characterId: 'nobody', sheet }).code, 'STALE_TARGET');
  assert.equal(f.run('cast.setReferenceSheet', { characterId: 'actor-a' }).ok, false, 'sheet is required');
  assert.equal(f.run('cast.setReferenceSheet', { characterId: 'actor-a', sheet: { images: [], bytes: 'x' } }).ok, false, 'no other sheet field');
  assert.equal(f.run('character.set', { id: 'actor-a', set: { sheets: sheet } }, 'agent').ok, false, 'the generic set does not take the field');

  // ---- a prop -------------------------------------------------------------------------------------------------
  const propSheet = { images: [{ assetId: img(4), tag: 'crate-oak', role: 'prop' }] };
  depth = past(objects);
  const prop = ok(f.run('object.setReferenceSheet', { objectId: 'cube', sheet: propSheet }));
  assert.deepEqual(prop.affectedIds, ['cube']);
  assert.match(prop.summary, /1 image \(crate-oak\)/);
  assert.match(prop.summary, /2 slots of this scene carry a sheet/);
  assert.deepEqual(cube().sheets, propSheet);
  assert.equal(past(objects), depth + 1, 'one history entry on the objects owner');
  assert.equal(ok(f.run('object.setReferenceSheet', { objectId: 'cube', sheet: propSheet })).status, 'noop');
  assert.equal(past(objects), depth + 1);
  assert.equal(f.run('object.setReferenceSheet', { objectId: 'no-object', sheet: propSheet }).code, 'STALE_TARGET');
  // another edit of the prop keeps its sheet
  ok(f.run('object.update', { id: 'cube', patch: { x: 1.5 } }));
  assert.deepEqual(cube().sheets, propSheet, 'a move leaves the sheet');

  // ---- a scene read reports the binding with its tags ---------------------------------------------------------
  const read = f.binding.handlers.inspect_studio({ scope: 'entities', ids: ['actor-a', 'actor-b', 'cube', 'sphere'], limit: 24 }).entities;
  assert.deepEqual(read.find(row => row.id === 'actor-a').sheet, { tags: ['hero', 'hero-outfit'], styleNote: true }, 'inspect_studio entities names the tags of a character\'s sheet');
  assert.deepEqual(read.find(row => row.id === 'cube').sheet, { tags: ['crate-oak'], styleNote: false });
  assert.equal('sheet' in read.find(row => row.id === 'actor-b') || 'sheet' in read.find(row => row.id === 'sphere'), false, 'a slot without a sheet reads back none');

  // ---- the store's usage sweep ----------------------------------------------------------------------------------
  const scenes = saved().scenes, stored = [img(1), img(2), img(4), img(9)];
  assert.deepEqual([...referencedAssetIds(scenes)].sort(), [img(1), img(2), img(4)], 'a bound picture id is a reference');
  assert.deepEqual(stored.filter(id => !referencedAssetIds(scenes).has(id)), [img(9)], 'only the picture no sheet names is left for the sweep');
  // an id the store does not hold is accepted: the picture can arrive later
  ok(f.run('object.setReferenceSheet', { objectId: 'sphere', sheet: { images: [{ assetId: img(7), tag: 'ball', role: 'prop' }] } }));
  assert.equal(objects.read().find(row => row.id === 'sphere').sheets.images[0].assetId, img(7));

  // ---- undo and redo --------------------------------------------------------------------------------------------
  ok(f.run('cast.setReferenceSheet', { characterId: 'actor-a', sheet: { images: [sheet.images[1]], styleNote: null } }));
  assert.deepEqual(actor().sheets, { images: [sheet.images[1]] }, 'the whole sheet is replaced; a null style note leaves no field');
  assert.equal(cast.stepHistory(false), true);
  assert.deepEqual(actor().sheets, sheet, 'undo restores the sheet before the last change');
  assert.equal(cast.stepHistory(true), true);
  assert.deepEqual(actor().sheets, { images: [sheet.images[1]] }, 'redo brings it back');

  // ---- removal leaves no field ----------------------------------------------------------------------------------
  const removed = ok(f.run('cast.setReferenceSheet', { characterId: 'actor-a', sheet: { images: [], styleNote: null } }));
  assert.match(removed.summary, /no sheet/);
  assert.equal('sheets' in actor(), false, 'an empty sheet removes the field');
  assert.equal(actor().identityImage, portrait, 'removing the sheet does not clear the portrait');
  assert.equal(cast.stepHistory(false), true);
  assert.deepEqual(actor().sheets, { images: [sheet.images[1]] }, 'undo of the removal puts the sheet back');
  assert.equal(cast.stepHistory(true), true);
  assert.equal('sheets' in actor(), false, 'redo removes it again');
  ok(f.run('object.setReferenceSheet', { objectId: 'sphere', sheet: { images: [] } }));
  ok(f.run('object.update', { id: 'cube', patch: { x: 0 } }));
  ok(f.run('object.setReferenceSheet', { objectId: 'cube', sheet: { images: [], styleNote: '' } }));
  assert.equal(objects.read().some(row => 'sheets' in row), false);
  assert.equal(savedText(), withPortrait, 'a scene whose sheets were removed is saved as it was before any was set');
  ok(f.run('character.update', { characterId: 'actor-a', patch: { identityImage: null } }));
  assert.equal(savedText(), original);

  // ---- the agent's door ---------------------------------------------------------------------------------------
  const agent = f.binding.handlers.run_action(f.request('run_action', { action: 'object.setReferenceSheet', args: { objectId: 'cube', sheet: { images: [], styleNote: 'weathered oak, iron bands' } } }));
  assert.equal(agent.ok, true, JSON.stringify(agent));
  assert.match(agent.summary, /style note/);
  assert.deepEqual(cube().sheets, { images: [], styleNote: 'weathered oak, iron bands' }, 'a style note alone is a sheet');
  const patched = f.binding.handlers.run_action(f.request('run_action', { action: 'object.set', args: { id: 'cube', set: { color: '#884422' } } }));
  assert.equal(patched.ok, true, `an object receipt still validates with a sheet on the record: ${JSON.stringify(patched)}`);
  assert.deepEqual(cube().sheets, { images: [], styleNote: 'weathered oak, iron bands' });
  console.log('PASS reference sheet commands: one entry, no-op, refusals, a prop, the scene read, the usage sweep, undo and redo, removal leaves no field, the agent door');
} finally { f.dispose(); }
