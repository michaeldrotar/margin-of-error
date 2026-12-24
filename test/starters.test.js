import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { decodeLevel, stringifyLevel } from '../src/format.js';
import { rerunAttempt } from '../src/replay.js';
import { decodeReplay } from '../src/replay-format.js';
import { ZONES } from '../src/routes.js';
import { sampleLevel, starterLevel } from '../src/starters.js';
import runs from './starter-runs.json' with { type: 'json' };

for (const { id } of ZONES.flatMap(zone => zone.levels)) {
  test(`${id} opens like any map file and can be beaten`, async () => {
    const file = await readFile(new URL(`../src/levels/${id}.json`, import.meta.url)), level = await decodeLevel(file);
    assert.equal(stringifyLevel(level), file.toString().trim());
    assert.deepEqual(starterLevel(id), level);
    assert.equal(rerunAttempt(level, runs[id], 0).outcome, 'won');
  });
}

test('the homepage replay plays the example page as it is now', async () => {
  const { level } = await decodeReplay(await readFile(new URL('../src/demo.moe-replay', import.meta.url)));
  assert.equal(stringifyLevel(level), stringifyLevel(sampleLevel()));
});
