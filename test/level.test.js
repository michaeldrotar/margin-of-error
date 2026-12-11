import test from 'node:test';
import assert from 'node:assert/strict';
import { TYPES, emptyLevel, sampleLevel, paintObject, paintTrigger, addLayer, objectKey, triggerKey, removeSelection, moveSelection, moveDestinations, nextId, triggerConflicts } from '../src/level.js';
import { encodeLevel, decodeLevel, stringifyLevel, parseLevel, toWire, fromWire, validateLevel } from '../src/format.js';

test('versioned compressed levels round-trip notes, group IDs and destinations', async () => {
  const level = sampleLevel(), bytes = await encodeLevel(level);
  assert.equal(new TextDecoder().decode(bytes.slice(0, 4)), 'MOE1');
  assert.ok(bytes.length < new TextEncoder().encode(stringifyLevel(level)).length);
  assert.deepEqual(await decodeLevel(bytes), level);
  assert.deepEqual(parseLevel(stringifyLevel(level)), level);
  const { t, ...withoutNote } = toWire(level);
  assert.equal(t, level.note);
  assert.equal(fromWire(withoutNote).note, undefined);
});

test('invalid or unsupported levels cannot silently load', async () => {
  const wire = toWire(sampleLevel());
  assert.throws(() => fromWire({ ...wire, v: 99 }), /Unsupported level format/);
  assert.throws(() => fromWire({ ...wire, r: 99 }), /Unsupported simulation rules/);
  assert.throws(() => fromWire({ ...wire, t: 42 }), /page note/);
  await assert.rejects(() => decodeLevel(new TextEncoder().encode('MOE2bad')), /Unsupported level file envelope/);
  wire.l.find(l => l[3].length)[3][0][4][0][0] = 999999;
  assert.throws(() => fromWire(wire), /invalid or duplicate target/);
});

test('painted groups move together, cannot collide on their layer, and can overlap other layers', () => {
  const level = emptyLevel(16, 12), [terrain, events] = level.layers, group = nextId(level);
  const a = paintObject(level, terrain.id, TYPES.BLOCK, 2, 6, group);
  const b = paintObject(level, terrain.id, TYPES.BLOCK, 3, 6, group);
  assert.ok(paintTrigger(level, events.id, 2, 6)); // overlap on a different layer
  assert.equal(paintObject(level, terrain.id, TYPES.BLOCK, 2, 6), null);
  const blocker = paintObject(level, terrain.id, TYPES.BLOCK, 5, 6);
  const selection = new Set([objectKey(group)]);
  assert.equal(moveSelection(level, selection, 2, 0), false);
  assert.equal(moveSelection(level, selection, 1, -1), true);
  assert.deepEqual([[a.x,a.y],[b.x,b.y],[blocker.x,blocker.y]], [[3,5],[4,5],[5,6]]);
  validateLevel(level);
});

test('trigger destinations can be staged separately and then translated as a multi-selection', () => {
  const level = emptyLevel(18, 12), [terrain, events] = level.layers;
  const a = paintObject(level, terrain.id, TYPES.BLOCK, 2, 6), b = paintObject(level, terrain.id, TYPES.BLOCK, 7, 6);
  const trigger = paintTrigger(level, events.id, 1, 1);
  assert.ok(moveDestinations(level, trigger, new Set([objectKey(a.group)]), 4, 0));
  const selection = new Set([objectKey(a.group), objectKey(b.group)]);
  assert.ok(moveDestinations(level, trigger, selection, 2, -3));
  assert.deepEqual(trigger.targets, [{id:a.id,x:8,y:3},{id:b.id,x:9,y:3}]);
  assert.deepEqual([a.x,a.y,b.x,b.y],[2,6,7,6]);
  // Editing authored positions is independent of the fixed destinations.
  assert.ok(moveSelection(level, new Set([objectKey(a.group)]), 0, 1));
  assert.equal(trigger.targets[0].y,3);
  removeSelection(level, new Set([objectKey(a.group)]));
  assert.deepEqual(trigger.targets,[{id:b.id,x:9,y:3}]);
  validateLevel(level);
});

test('trigger overlap only conflicts for different destinations assigned to the same object', () => {
  const level = emptyLevel(), [terrain, events] = level.layers, extra = addLayer(level, 'Extra');
  const door = paintObject(level, terrain.id, TYPES.EXIT, 15, 10);
  const first = paintTrigger(level, events.id, 4, 5), second = paintTrigger(level, extra.id, 4, 5);
  first.targets = [{id:door.id,x:12,y:10}]; second.targets = [{id:door.id,x:12,y:10}];
  assert.equal(triggerConflicts(level).length,0);
  second.targets[0].x = 9;
  assert.equal(triggerConflicts(level).length,1);
  removeSelection(level,new Set([triggerKey(second.id)]));
  assert.equal(triggerConflicts(level).length,0);
});
