import test from 'node:test';
import assert from 'node:assert/strict';
import { STEP } from '../src/engine.js';
import { ZONES } from '../src/routes.js';
import { layoutWorld, middle, nextStop, openStops, standAt } from '../src/world.js';


// Plays the run from one door to another, and gives what happened on the way.
function travel(from, to) {
  const blob = standAt(from), seen = new Set();
  for (let time = 0; time < 20; time += STEP) {
    if (blob.step(to)) return { arrived: Math.abs(blob.x - middle(to)) < .1 && Math.abs(blob.y - to.y - 1) < .01, seen };
    for (const { type } of blob.game.events) seen.add(type);
    if (blob.game.status !== 'playing') break;
  }
  return { arrived: false, seen };
}

for (const zone of layoutWorld(ZONES).zones) test(`the blob can run and jump between all the doors of ${zone.scenery.name}`, () => {
  const { stops } = zone;
  for (const [i, from] of stops.entries()) for (const to of [stops[i - 1], stops[i + 1], stops[0], stops.at(-1)]) {
    if (to && to !== from) assert.ok(travel(from, to).arrived, `${from.id} to ${to.id}`);
  }
  assert.ok(travel(stops[0], stops.at(-1)).seen.has('bounce'));
});

test('each finished level opens the next', () => {
  const list = ['one', 'two', 'three'].map(id => ({ id })), opened = done => [...openStops(list, new Set(done))];
  assert.deepEqual(opened([]), ['one']);
  assert.deepEqual(opened(['one']), ['one', 'two']);
  // A level finished from its own link stays open, even with the way there still locked.
  assert.deepEqual(opened(['three']), ['one', 'three']);
  assert.equal(nextStop(list, openStops(list, new Set(['one'])), new Set(['one'])), 'two');
});
