import { DEATH_CAUSE, PHYSICS, STEP } from './engine.js';
import { decodeLevelCode, encodeLevelCode, packLevel, unpackLevel } from './format.js';
import { TYPES, objects } from './level.js';
import { MAX_SPLAT, OBJECT_FIELDS, PLAYER_FIELDS, rerunAttempt } from './replay.js';
import { codeLimit, decodeCode, encodeCode, gunzipFile, gzipFile } from './portable.js';

const POSES_MAGIC = 'MOR1'; // Sampled positions, for runs without recorded key presses.
const INPUTS_MAGIC = 'MOR2'; // Key presses, rerun by the engine when the replay is opened.
const REPLAY_PREFIX = 'MOE-REPLAY:';
// Where a link's replay starts. `#replay=` links came before `/replays`.
const REPLAY_LINK = /#replay=|\/replays#/;
export const REPLAY_EXTENSION = '.moe-replay';
export const MAX_REPLAY_FILE = 2 * 1024 * 1024;
const MAX_REPLAY_DATA = 12 * 1024 * 1024;
const MAX_ATTEMPTS = 1024;
const MAX_TICKS = 60 * 60 / STEP;
const START_TICKS = 6;
const KEY_STATES = 6;
const TOO_LARGE = 'Replay exceeds the size limit.';
const INVALID = 'Replay data is invalid.';
const OTHER_PHYSICS = 'This replay needs a different version of the game.';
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

// Identifies how the runs ended, to notice an engine that plays the same key presses differently.
function endingsHash(runs) {
  const endings = JSON.stringify(runs.map(({ outcome, ending, frames }) => (
    [outcome, ending?.cause, frames.at(1 - PLAYER_FIELDS), frames.at(2 - PLAYER_FIELDS)]
  )));
  let hash = 0x811c9dc5;
  for (let i = 0; i < endings.length; i++) hash = Math.imul(hash ^ endings.charCodeAt(i), 0x01000193) >>> 0;
  return hash;
}

function writeInputs(level, runs) {
  const map = packLevel(level), head = [], tail = [];
  const write = (bytes, value) => {
    for (; value > 127; value = Math.floor(value / 128)) bytes.push(value % 128 + 128);
    bytes.push(value);
  };
  for (const value of [PHYSICS, endingsHash(runs), map.length]) write(head, value);
  write(tail, runs.length);
  for (const { inputs, stain } of runs) {
    write(tail, stain?.seed ?? 0);
    write(tail, inputs.length);
    for (const [pressed, ticks] of inputs) write(tail, ticks * KEY_STATES + pressed);
  }
  const bytes = new Uint8Array(head.length + map.length + tail.length);
  bytes.set(head); bytes.set(map, head.length); bytes.set(tail, head.length + map.length);
  return bytes;
}

// `maxWork` limits how many tiles the engine steps, one tick at a time. Starting an attempt costs about as much as a few ticks.
async function readInputs(bytes, maxWork = Infinity) {
  let offset = 0;
  const read = () => {
    let value = 0, scale = 1, byte;
    do {
      check(offset < bytes.length && scale <= 128 ** 4);
      byte = bytes[offset++];
      value += byte % 128 * scale; scale *= 128;
    } while (byte > 127);
    return value;
  };
  if (read() !== PHYSICS) throw new Error(OTHER_PHYSICS);
  const hash = read(), mapLength = read();
  check(offset + mapLength <= bytes.length);
  const level = unpackLevel(bytes.subarray(offset, offset += mapLength));
  const count = read();
  if (count > MAX_ATTEMPTS) throw new Error(TOO_LARGE);
  const recordings = Array.from({ length: count }, () => {
    const splat = read(), length = read();
    check(splat <= MAX_SPLAT && length <= bytes.length - offset);
    return { splat, inputs: Array.from({ length }, () => {
      const value = read();
      return [value % KEY_STATES, Math.floor(value / KEY_STATES)];
    }) };
  });
  check(offset === bytes.length);
  const ticks = countTicks(recordings);
  if (ticks > MAX_TICKS || objects(level).length * (ticks + START_TICKS * count) > maxWork) throw new Error(TOO_LARGE);
  const runs = [];
  let paused = performance.now();
  for (const [index, { inputs, splat }] of recordings.entries()) {
    runs.push(rerunAttempt(level, inputs, index, splat));
    // Keep the page responsive while a long replay opens.
    if (performance.now() - paused > 50) {
      await new Promise(resolve => setTimeout(resolve));
      paused = performance.now();
    }
  }
  if (endingsHash(runs) !== hash) throw new Error(OTHER_PHYSICS);
  checkRuns(runs);
  return { level, runs };
}

const countTicks = runs => runs.reduce((total, { inputs }) => total + inputs.reduce((sum, [, ticks]) => sum + ticks, 0), 0);

export async function encodeReplay(level, runs) {
  checkRuns(runs);
  if (runs.every(run => run.inputs) && countTicks(runs) <= MAX_TICKS) {
    return gzipFile(INPUTS_MAGIC, writeInputs(level, runs), MAX_REPLAY_FILE, TOO_LARGE);
  }
  const map = await encodeLevelCode(level);
  const recordings = runs.map(({ outcome, frames, tracks, ending, stain, reaction, coinPickups }) => ({
    outcome, frames: Array.from(frames), tracks: tracks.map(({ id, frames }) => [id, Array.from(frames)]),
    ending, reaction,
    ...(stain ? { splat: stain.seed } : {}),
    ...(coinPickups?.length ? { coins: coinPickups } : {}),
  }));
  const bytes = new TextEncoder().encode(JSON.stringify({ map, runs: recordings }));
  if (bytes.length > MAX_REPLAY_DATA) throw new Error(TOO_LARGE);
  return gzipFile(POSES_MAGIC, bytes, MAX_REPLAY_FILE, TOO_LARGE);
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

async function unzipReplay(input) {
  const bytes = new Uint8Array(input);
  if (bytes.length > MAX_REPLAY_FILE) throw new Error(TOO_LARGE);
  const magic = new TextDecoder().decode(bytes.subarray(0, POSES_MAGIC.length));
  if (magic !== POSES_MAGIC && magic !== INPUTS_MAGIC) throw new Error('Unsupported replay file format.');
  try { return { magic, data: await gunzipFile(bytes, magic.length, MAX_REPLAY_DATA, TOO_LARGE) }; }
  catch (error) { throw error.message === TOO_LARGE ? error : new Error(INVALID); }
}

// Opens a replay only if rerunning its key presses wins, for a server that can't take the player's word for it.
export async function confirmReplay(input, maxWork) {
  const { magic, data } = await unzipReplay(input);
  if (magic !== INPUTS_MAGIC) throw new Error('This replay doesn’t hold the key presses that would prove the win.');
  return readInputs(data, maxWork);
}

export async function decodeReplay(input) {
  const { magic, data } = await unzipReplay(input);
  if (magic === INPUTS_MAGIC) return readInputs(data);
  let wire;
  try { wire = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data)); }
  catch { throw new Error(INVALID); }
  check(wire && typeof wire.map === 'string');
  checkRuns(wire.runs);
  const level = await decodeLevelCode(wire.map);
  const tiles = objects(level), ids = new Set(tiles.map(object => object.id));
  const coinIds = new Set(tiles.filter(tile => tile.type === TYPES.COIN).map(tile => tile.id));
  return { level, runs: wire.runs.map((run, index) => readRun(run, index, ids, coinIds)) };
}

export const isReplayText = text => text.trimStart().startsWith(REPLAY_PREFIX) || REPLAY_LINK.test(text) || text.includes('/replays/');

// The fragment stays in the browser, so a long replay never reaches the server's URL limit.
export function replayLink(bytes, page) {
  const url = new URL('/replays', page);
  url.hash = encodeCode('', bytes);
  return url.href;
}

export async function decodeReplayCode(text) {
  const [link] = text.match(REPLAY_LINK) ?? [];
  const code = link ? REPLAY_PREFIX + text.slice(text.indexOf(link) + link.length) : text;
  return decodeReplay(decodeCode(REPLAY_PREFIX, code, codeLimit(REPLAY_PREFIX, MAX_REPLAY_FILE), 'Replay'));
}
