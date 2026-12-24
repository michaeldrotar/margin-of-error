import { TYPES, emptyLevel, paintObject } from '../src/level.js';
import { encodeReplay } from '../src/replay-format.js';
import { rerunAttempt } from '../src/replay.js';

const RIGHT = 2;
// A level that holding right beats, and a replay of doing so.
export function strollLevel(name) {
  const level = emptyLevel(16, 10, name), [{ id: layer }] = level.layers;
  for (let x = 0; x < level.width; x++) paintObject(level, layer, TYPES.BLOCK, x, 8);
  paintObject(level, layer, TYPES.SPAWN, 3, 7);
  paintObject(level, layer, TYPES.EXIT, 6, 7);
  return level;
}
export async function recordStroll(name) {
  const level = strollLevel(name);
  return { level, bytes: await encodeReplay(level, [rerunAttempt(level, [[RIGHT, 600]], 0, 1)]) };
}
