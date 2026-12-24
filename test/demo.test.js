import test from 'node:test';
import assert from 'node:assert/strict';
import { DEMO } from '../src/demo.js';
import { decodeReplayCode } from '../src/replay-format.js';

test('the homepage replay still plays out, dying a different way each time before it wins', async () => {
  const { runs } = await decodeReplayCode(DEMO);
  assert.equal(runs.pop().outcome, 'won');
  assert.ok(runs.every(run => run.outcome === 'dead'));
  assert.ok(new Set(runs.map(run => run.ending.cause)).size >= 3);
});
