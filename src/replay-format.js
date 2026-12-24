import { DEATH_CAUSE, STEP } from './engine.js';
import { decodeLevelCode, encodeLevelCode } from './format.js';
import { TYPES, objects } from './level.js';
import { MAX_SPLAT, OBJECT_FIELDS, PLAYER_FIELDS } from './replay.js';
import { codeLimit, decodeCode, encodeCode, gunzipFile, gzipFile } from './portable.js';

const MAGIC = 'MOR1';
export const REPLAY_PREFIX = 'MOE-REPLAY:';
export const REPLAY_EXTENSION = '.moe-replay';
export const MAX_REPLAY_FILE = 2 * 1024 * 1024;
const MAX_REPLAY_DATA = 12 * 1024 * 1024;
const MAX_ATTEMPTS = 1024;
const TOO_LARGE = 'Replay exceeds the size limit.';
const INVALID = 'Replay data is invalid.';
const causes = new Set(Object.values(DEATH_CAUSE));
const bounded = value => Number.isFinite(value) && Math.abs(value) <= 1024;
const position = value => value && bounded(value.x) && bounded(value.y);

function check(condition) {
  if (!condition) throw new Error(INVALID);
}

function checkRuns(runs) {
  check(Array.isArray(runs) && runs.length > 0);
  if (runs.length > MAX_ATTEMPTS) throw new Error(TOO_LARGE);
  const winner = runs.length - 1;
  check(runs.every((run, index) => run && (index === winner ? run.outcome === 'won' : ['dead', 'aborted'].includes(run.outcome))));
}

export async function encodeReplay(level, runs) {
  checkRuns(runs);
  const map = await encodeLevelCode(level);
  const recordings = runs.map(({ outcome, frames, tracks, ending, stain, reaction, coinPickups }) => ({
    outcome, frames: Array.from(frames), tracks: tracks.map(({ id, frames }) => [id, Array.from(frames)]),
    ending, reaction,
    ...(stain ? { splat: stain.seed } : {}),
    ...(coinPickups?.length ? { coins: coinPickups } : {}),
  }));
  const bytes = new TextEncoder().encode(JSON.stringify({ map, runs: recordings }));
  if (bytes.length > MAX_REPLAY_DATA) throw new Error(TOO_LARGE);
  return gzipFile(MAGIC, bytes, MAX_REPLAY_FILE, TOO_LARGE);
}

function readFrames(frames, stride, lastTick) {
  check(Array.isArray(frames) && frames.length >= stride && frames.length % stride === 0);
  let previous = -1;
  for (let offset = 0; offset < frames.length; offset += stride) {
    const tick = frames[offset];
    check(Number.isSafeInteger(tick) && tick <= lastTick && tick === Math.fround(tick) && tick > previous);
    for (let field = 1; field < stride; field++) check(bounded(frames[offset + field]));
    if (stride === PLAYER_FIELDS) check(frames[offset + 3] === -1 || frames[offset + 3] === 1);
    previous = tick;
  }
  return Float32Array.from(frames);
}

function readPickups(pickups, coinIds, lastTick) {
  check(Array.isArray(pickups) && pickups.length <= coinIds.size);
  const seen = new Set();
  for (const pickup of pickups) {
    check(Array.isArray(pickup) && pickup.length === 2);
    const [id, tick] = pickup;
    check(coinIds.has(id) && !seen.has(id) && Number.isSafeInteger(tick) && tick >= 1 && tick <= lastTick);
    seen.add(id);
  }
  return pickups;
}

function readRun(run, index, ids, coinIds) {
  const { outcome, ending, reaction, splat = index + 20 } = run;
  const frames = readFrames(run.frames, PLAYER_FIELDS, Infinity);
  check(frames[0] === 0);
  const lastTick = frames.at(-PLAYER_FIELDS), duration = lastTick * STEP;
  const coinPickups = run.coins === undefined ? [] : readPickups(run.coins, coinIds, lastTick);
  check(Array.isArray(run.tracks) && run.tracks.length <= ids.size);
  const seen = new Set();
  const tracks = run.tracks.map(track => {
    check(Array.isArray(track) && track.length === 2);
    const [id, frames] = track;
    check(ids.has(id) && !seen.has(id)); seen.add(id);
    return { id, frames: readFrames(frames, OBJECT_FIELDS, lastTick) };
  });
  check(outcome === 'aborted' ? ending === null : position(ending));
  check(outcome !== 'dead' || causes.has(ending.cause));
  check(reaction === null || (position(reaction) && ['Oof!', 'Yikes!'].includes(reaction.text) &&
    Number.isFinite(reaction.time) && reaction.time >= 0 && reaction.time <= duration));
  check(Number.isSafeInteger(splat) && splat >= 0 && splat <= MAX_SPLAT);
  const stain = outcome === 'dead' ? { x: ending.x, y: ending.y, seed: splat } : null;
  return { frames, tracks, outcome, duration, stain, reaction, ending, ...(coinPickups.length ? { coinPickups } : {}) };
}

export async function decodeReplay(input) {
  const bytes = new Uint8Array(input), decoder = new TextDecoder('utf-8', { fatal: true });
  if (bytes.length > MAX_REPLAY_FILE) throw new Error(TOO_LARGE);
  if (new TextDecoder().decode(bytes.subarray(0, MAGIC.length)) !== MAGIC) throw new Error('Unsupported replay file format.');
  let wire;
  try { wire = JSON.parse(decoder.decode(await gunzipFile(bytes, MAGIC.length, MAX_REPLAY_DATA, TOO_LARGE))); }
  catch (error) { if (error.message === TOO_LARGE) throw error; throw new Error(INVALID); }
  check(wire && typeof wire.map === 'string');
  checkRuns(wire.runs);
  const level = await decodeLevelCode(wire.map);
  const tiles = objects(level), ids = new Set(tiles.map(object => object.id));
  const coinIds = new Set(tiles.filter(tile => tile.type === TYPES.COIN).map(tile => tile.id));
  return { level, runs: wire.runs.map((run, index) => readRun(run, index, ids, coinIds)) };
}

export const replayCode = bytes => encodeCode(REPLAY_PREFIX, bytes);
export const decodeReplayCode = async code => decodeReplay(decodeCode(REPLAY_PREFIX, code, codeLimit(REPLAY_PREFIX, MAX_REPLAY_FILE), 'Replay'));
