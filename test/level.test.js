import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { TYPES, emptyLevel, paintObject, paintTrigger, addLayer, objectKey, triggerKey, triggerItemKey, eraseCell, removeSelection, moveSelection, layerShift, moveSelectionLayers, moveDestinations, nextId, triggerConflicts, triggers } from '../src/level.js';
import { sampleLevel } from '../src/starters.js';
import { encodeLevel, decodeLevel, encodeLevelCode, decodeLevelCode, stringifyLevel, gameplayText, parseLevel, toWire, fromWire, validateLevel } from '../src/format.js';
import { box, copyItems, itemsInBox, itemsOnLayers, mergePaintedGroups, pasteItems, regroup } from '../src/selection.js';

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
  await assert.rejects(() => decodeLevel(new TextEncoder().encode('MOE9bad')), /Unsupported level file envelope/);
  wire.l.find(l => l[3].length)[3][0][4][0][0] = 999999;
  assert.throws(() => fromWire(wire), /invalid or duplicate target/);
});

test('off-page tiles retain their positions and packed trigger offsets in drafts and shared maps', async () => {
  const level = emptyLevel(8, 6), [terrain, events] = level.layers, group = nextId(level);
  const tiles = [-3, -2, -1].map(x => paintObject(level, terrain.id, TYPES.BLOCK, x, 4, group));
  const trigger = paintTrigger(level, events.id, 1, 4);
  trigger.targets = tiles.map(tile => ({ id: tile.id, x: tile.x + 5, y: tile.y }));
  assert.ok(paintObject(level, terrain.id, TYPES.EXIT, 8, 6));
  assert.equal(paintObject(level, terrain.id, TYPES.SPAWN, -1, 0), null);
  assert.equal(paintTrigger(level, events.id, 8, 4), null);
  assert.deepEqual(parseLevel(stringifyLevel(level)), level);
  assert.deepEqual(await decodeLevelCode(await encodeLevelCode(level)), level);
  const copy = pasteItems(level, copyItems(level, new Set([objectKey(group)])), terrain.id);
  assert.deepEqual(copy.level.layers[0].objects.slice(-3).map(tile => tile.x), [-3, -2, -1]);
});

test('compact codes preserve group names and trigger paths, and older files and codes still open', async () => {
  const legacyJson = '{"v":1,"r":1,"n":"Legacy","s":[8,6],"l":[[1,"Graphite",[[2,0,36,2]],[]]]}';
  const legacy = Buffer.concat([Buffer.from('MOE1'), gzipSync(legacyJson)]);
  const legacyLevel = await decodeLevel(legacy);
  assert.equal(legacyLevel.name, 'Legacy');
  assert.deepEqual(legacyLevel.layers[0].objects, [{ id: 2, type: TYPES.BLOCK, x: 4, y: 4, group: 2 }]);
  assert.deepEqual(await decodeLevelCode('MOE:' + legacy.toString('base64url')), legacyLevel);

  const level = sampleLevel();
  level.names = { [triggerKey(triggers(level)[0].id)]: 'Bring up the spikes' };
  const code = await encodeLevelCode(level);
  assert.ok(code.length < 750);
  assert.deepEqual(await decodeLevelCode(code), level);

  const invalid = toWire(level);
  invalid.l[0][2][0].push(100_000);
  const oversized = Buffer.concat([Buffer.from('MOE1'), gzipSync(JSON.stringify({ ...invalid, p: 1 }))]);
  await assert.rejects(() => decodeLevel(oversized), /Invalid compact map data/);
});

test('mixed groups retain trigger links across layers when ungrouped, copied, or deleted from one layer', async () => {
  const level = emptyLevel(), [terrain, events] = level.layers;
  const group = nextId(level);
  const tiles = [1, 2, 3, 4].map(x => paintObject(level, terrain.id, TYPES.BLOCK, x, 10, group));
  const trigger = paintTrigger(level, events.id, 3, 9);
  trigger.targets = tiles.slice(2).map(tile => ({ id: tile.id, x: tile.x, y: 13 }));
  regroup(level, [itemsOnLayers([terrain])[0]]);
  assert.deepEqual(tiles.map(tile => tile.group), tiles.map(tile => tile.id));
  assert.deepEqual(trigger.targets.map(t => t.id), tiles.slice(2).map(tile => tile.id));
  const bounds = box({ x: 3, y: 9 }, { x: 4, y: 10 });
  const chosen = itemsInBox(level, bounds, new Set(), tile => tile, false);
  assert.deepEqual(chosen, new Set([...tiles.slice(2).map(tile => objectKey(tile.id)), triggerKey(trigger.id)]));
  const selection = regroup(level, itemsOnLayers(level.layers).filter(item => chosen.has(item.key)));
  assert.deepEqual(selection, new Set([triggerItemKey(trigger)]));
  level.names = { [triggerItemKey(trigger)]: 'Falling step' };
  assert.deepEqual(await decodeLevel(await encodeLevel(level)), level);

  const pasted = pasteItems(level, copyItems(level, selection), terrain.id);
  const copiedTiles = pasted.level.layers[0].objects.slice(-2);
  const copiedTrigger = pasted.level.layers[1].triggers.at(-1);
  assert.equal(pasted.level.names[objectKey(copiedTiles[0].group)], 'Falling step');
  assert.deepEqual(copiedTrigger.targets.map(t => t.id), copiedTiles.map(tile => tile.id));
  assert.deepEqual(copiedTrigger.targets.map(t => t.y), copiedTiles.map(tile => tile.y + 3));
  assert.equal(triggerItemKey(copiedTrigger), objectKey(copiedTiles[0].group));
  assert.equal(terrain.objects.length, 4);
  validateLevel(pasted.level);
  removeSelection(level, selection, events.id);
  assert.equal(terrain.objects.length, 4);
  assert.equal(events.triggers.length, 0);
  validateLevel(level);
});

test('blocks that join a moving group move with it, and items that already move keep their own path', () => {
  const level = emptyLevel(), [terrain, events] = level.layers;
  const paint = (type, x, y, group) => paintObject(level, terrain.id, type, x, y, group);
  const lift = paint(TYPES.BLOCK, 4, 10), drop = paint(TYPES.BLOCK, 20, 10);
  const [first, second, other] = [3, 5, 7].map(x => paintTrigger(level, events.id, x, 13));
  first.targets = [{ id: lift.id, x: 6, y: 7, speed: 25 }];
  second.targets = [{ id: lift.id, x: 4, y: 12 }];
  other.targets = [{ id: drop.id, x: 20, y: 13 }];

  const painted = paint(TYPES.BLOCK, 5, 10);
  mergePaintedGroups(level, new Set([objectKey(lift.group), objectKey(painted.group)]));
  assert.deepEqual(first.targets.at(-1), { id: painted.id, x: 7, y: 7, speed: 25 });
  assert.deepEqual(second.targets.at(-1), { id: painted.id, x: 5, y: 12 });

  const spike = paint(TYPES.SPIKE_UP, 20, 9);
  regroup(level, itemsOnLayers([terrain]));
  assert.deepEqual(other.targets, [{ id: drop.id, x: 20, y: 13 }, { id: spike.id, x: 20, y: 12 }]);
  assert.equal(first.targets.length, 2);
  validateLevel(level);
});

test('ungrouping a trigger gives each cell its own trigger with the same settings and motion', () => {
  const level = emptyLevel(16, 12, 'Split'), [terrain, events] = level.layers;
  const block = paintObject(level, terrain.id, TYPES.BLOCK, 2, 8);
  const trigger = paintTrigger(level, events.id, 3, 7);
  for (const x of [4, 5]) paintTrigger(level, events.id, x, 7, trigger.id);
  trigger.repeat = true;
  trigger.targets = [{ id: block.id, x: 2, y: 4 }];
  const selection = regroup(level, itemsOnLayers([events]));
  assert.deepEqual(events.triggers.map(t => t.cells), [3, 4, 5].map(x => [{ x, y: 7 }]));
  assert.deepEqual(selection, new Set(events.triggers.map(triggerItemKey)));
  for (const part of events.triggers) {
    assert.equal(part.repeat, true);
    assert.deepEqual(part.targets, trigger.targets);
  }
  validateLevel(level);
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

test('selections move between layers as a unit and keep their trigger links and names', () => {
  const level = emptyLevel(16, 12, 'Layers', ['A', 'B', 'C', 'D', 'E']), [a, b, c, d, e] = level.layers;
  const group = nextId(level);
  const tiles = [3, 4].map(x => paintObject(level, c.id, TYPES.BLOCK, x, 6, group));
  const trigger = paintTrigger(level, d.id, 3, 6);
  trigger.targets = tiles.map(tile => ({ id: tile.id, x: tile.x, y: 9 }));
  level.names = { [objectKey(group)]: 'Step' };
  const step = new Set([objectKey(group)]), both = new Set([...step, triggerKey(trigger.id)]);
  const shifts = selection => ['front', 'forward', 'backward', 'back'].map(direction => layerShift(level, selection, direction));
  assert.deepEqual(shifts(step), [2, 1, -1, -2]);
  assert.deepEqual(shifts(both), [1, 1, -1, -2]);

  // The trigger lands on the step's cell as the step leaves it.
  assert.deepEqual(moveSelectionLayers(level, both, -1), { moved: new Map([[c.id, b.id], [d.id, c.id]]) });
  assert.deepEqual([b.objects, c.triggers, c.objects, d.triggers], [tiles, [trigger], [], []]);
  assert.equal(moveSelectionLayers(level, both, -2), null);
  assert.equal(moveSelectionLayers(level, both, 0), null);
  assert.deepEqual(moveSelectionLayers(level, step, layerShift(level, step, 'front')), { moved: new Map([[b.id, e.id]]) });
  assert.deepEqual([a.objects, b.objects, e.objects], [[], [], tiles]);
  assert.deepEqual(shifts(step), [0, 0, -1, -4]);
  assert.deepEqual(trigger.targets.map(target => target.id), tiles.map(tile => tile.id));
  assert.equal(level.names[objectKey(group)], 'Step');
  validateLevel(level);
});

test('a layer move is blocked by other items in any destination cell and reports those cells', () => {
  const level = emptyLevel(16, 12, 'Layers', ['Back', 'Middle', 'Front']), [back, middle, front] = level.layers;
  const group = nextId(level);
  for (const x of [3, 4, 5]) paintObject(level, front.id, TYPES.BLOCK, x, 6, group);
  paintObject(level, middle.id, TYPES.BLOCK, 8, 6, group);
  const spike = paintObject(level, middle.id, TYPES.SPIKE_UP, 4, 6);
  const trigger = paintTrigger(level, back.id, 8, 6);
  paintTrigger(level, back.id, 9, 6, trigger.id);
  const before = structuredClone(level), selection = new Set([objectKey(group)]);

  assert.deepEqual(moveSelectionLayers(level, selection, -1), {
    blocked: [{ layer: back, inTheWay: [{ x: 8, y: 6, trigger }] }, { layer: middle, inTheWay: [spike] }],
  });
  assert.deepEqual(level, before);
});

test('erasing a cell preserves the rest of its group and removes only its movement target', () => {
  const level = emptyLevel(), [terrain, events] = level.layers, group = nextId(level);
  const first = paintObject(level, terrain.id, TYPES.BLOCK, 4, 10, group);
  const second = paintObject(level, terrain.id, TYPES.BLOCK, 5, 10, group);
  const trigger = paintTrigger(level, events.id, 4, 10);
  paintTrigger(level, events.id, 5, 10, trigger.id);
  trigger.group = group;
  trigger.targets = [first, second].map(tile => ({ id: tile.id, x: tile.x, y: 12 }));
  level.names = { [objectKey(group)]: 'Trap floor' };

  eraseCell(level, terrain.id, 4, 10);
  assert.deepEqual(terrain.objects, [second]);
  assert.equal(trigger.cells.length, 2);
  assert.deepEqual(trigger.targets, [{ id: second.id, x: 5, y: 12 }]);
  eraseCell(level, events.id, 4, 10);
  assert.deepEqual(trigger.cells, [{ x: 5, y: 10 }]);
  assert.deepEqual(events.triggers, [trigger]);
  validateLevel(level);

  eraseCell(level, events.id, 5, 10);
  assert.deepEqual(events.triggers, []);
  assert.equal(level.names[objectKey(group)], 'Trap floor');
  eraseCell(level, terrain.id, 5, 10);
  assert.equal(level.names, undefined);
  validateLevel(level);
});

test('trigger destinations can be staged separately and then translated as a multi-selection', () => {
  const level = emptyLevel(18, 12), [terrain, events] = level.layers;
  const a = paintObject(level, terrain.id, TYPES.BLOCK, 2, 6), b = paintObject(level, terrain.id, TYPES.BLOCK, 7, 6);
  const trigger = paintTrigger(level, events.id, 1, 1);
  assert.ok(moveDestinations(level, trigger, new Set([objectKey(b.group)]), 4, 0));
  const selection = new Set([objectKey(a.group), objectKey(b.group)]);
  // The existing connection keeps its place and the new one joins the end.
  assert.ok(moveDestinations(level, trigger, selection, 2, -3));
  assert.deepEqual(trigger.targets, [{id:b.id,x:13,y:3},{id:a.id,x:4,y:3}]);
  assert.deepEqual([a.x,a.y,b.x,b.y],[2,6,7,6]);
  // Editing authored positions is independent of the fixed destinations.
  assert.ok(moveSelection(level, new Set([objectKey(a.group)]), 0, 1));
  assert.equal(trigger.targets[1].y,3);
  removeSelection(level, new Set([objectKey(a.group)]));
  assert.deepEqual(trigger.targets,[{id:b.id,x:13,y:3}]);
  validateLevel(level);
});

test('overlapping trigger connections conflict when their speed or destination differs', () => {
  const level = emptyLevel(), [terrain, events] = level.layers, extra = addLayer(level, 'Extra');
  const door = paintObject(level, terrain.id, TYPES.EXIT, 15, 10);
  const first = paintTrigger(level, events.id, 4, 5), second = paintTrigger(level, extra.id, 4, 5);
  first.targets = [{id:door.id,x:12,y:10}]; second.targets = [{id:door.id,x:12,y:10}];
  assert.equal(triggerConflicts(level).length,0);
  second.targets[0].speed = 5;
  assert.equal(triggerConflicts(level).length, 1);
  delete second.targets[0].speed;
  second.targets[0].x = 9;
  assert.equal(triggerConflicts(level).length,1);
  removeSelection(level,new Set([triggerKey(second.id)]));
  assert.equal(triggerConflicts(level).length,0);
});

test('connection speeds round-trip through packed codes and survive destination edits', async () => {
  const level = sampleLevel(), movement = triggers(level)[0];
  for (const target of movement.targets) target.speed = 100;
  movement.targets.at(-1).speed = 7;
  const exported = await decodeLevelCode(await encodeLevelCode(level));
  assert.deepEqual(exported, level);
  const edited = triggers(exported)[0], target = edited.targets[0];
  const tile = exported.layers.flatMap(layer => layer.objects).find(tile => tile.id === target.id);
  assert.ok(moveDestinations(exported, edited, new Set([objectKey(tile.group)]), 0, -1));
  assert.deepEqual(edited.targets.find(next => next.id === target.id), { ...target, y: target.y - 1 });
  movement.targets[0].speed = 101;
  assert.throws(() => validateLevel(level), /Invalid connection speed/);
});

test('only changes that could affect beating a level change its gameplay', () => {
  const changed = edit => { const level = sampleLevel(); edit(level); return gameplayText(level) !== gameplayText(sampleLevel()); };
  const cosmetic = [
    level => { level.name = 'Renamed'; }, level => { level.note = 'New hint'; }, level => { level.layers[0].name = 'Renamed'; },
    level => { addLayer(level, 'Empty'); },
  ];
  const real = [
    level => { level.width++; }, level => { paintObject(level, level.layers[0].id, TYPES.BLOCK, 0, 0); },
    level => { triggers(level)[0].repeat = !triggers(level)[0].repeat; }, level => { triggers(level)[0].speed = 1; },
  ];
  assert.deepEqual(cosmetic.map(changed), [false, false, false, false]);
  assert.deepEqual(real.map(changed), [true, true, true, true]);
});
