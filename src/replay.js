import { PLAYER, STEP } from './engine.js';
import { movements, triggers } from './level.js';

const EVERY = 4; // 30 Hz poses from the 120 Hz simulation.
const PLAYER_FIELDS = 6;
const OBJECT_FIELDS = 3;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const pose = (tick, p) => [tick, p.x, p.y, p.facing, p.vy, p.vx];

export function beginAttempt({ player, level, objects }) {
  const ids = new Set();
  for (const trigger of triggers(level)) {
    for (const movement of movements(trigger)) {
      for (const target of movement.targets) ids.add(target.id);
    }
  }
  const tracks = Array.from(ids, id => {
    const object = objects.get(id);
    return { object, x: object.x, y: object.y, frames: [] };
  });
  return { ticks: 0, frames: pose(0, player), tracks };
}

export function recordAttempt(attempt, { player }) {
  if (++attempt.ticks % EVERY === 0) attempt.frames.push(...pose(attempt.ticks, player));
  for (const track of attempt.tracks) {
    const { x, y } = track.object;
    if (x === track.x && y === track.y) continue;
    // Keep the last stationary tick so interpolation cannot start a trap early.
    if (track.frames.at(-OBJECT_FIELDS) !== attempt.ticks - 1) {
      track.frames.push(attempt.ticks - 1, track.x, track.y);
    }
    track.frames.push(attempt.ticks, x, y);
    track.x = x;
    track.y = y;
  }
}

export function finishAttempt(attempt, { player, level }, outcome, index) {
  if (attempt.ticks % EVERY) attempt.frames.push(...pose(attempt.ticks, player));
  const stain = outcome === 'dead' ? {
    x: clamp(player.x + player.w / 2, .22, level.width - .22),
    y: clamp(player.y + player.h / 2, .22, level.height - .22),
    seed: index + 20,
  } : null;
  const tracks = attempt.tracks.filter(track => track.frames.length).map(({ object, frames }) => ({
    id: object.id,
    frames: Float32Array.from(frames),
  }));
  return { frames: Float32Array.from(attempt.frames), tracks, duration: attempt.ticks * STEP, outcome, stain };
}

function sample(frames, fields, tick) {
  let low = 0, high = frames.length / fields - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (frames[middle * fields] <= tick) low = middle;
    else high = middle - 1;
  }
  const a = low * fields, b = Math.min(frames.length - fields, a + fields);
  const mix = b === a ? 0 : clamp((tick - frames[a]) / (frames[b] - frames[a]), 0, 1);
  return { a, b, mix };
}

function interpolate(frames, { a, b, mix }, offset) {
  return frames[a + offset] + (frames[b + offset] - frames[a + offset]) * mix;
}

export const replayDuration = runs => runs.reduce((max, run) => Math.max(max, run.duration), 0);

// Every attempt starts at the same instant; only ended deaths leave a visible mark.
export function replayFrame(runs, seconds) {
  const ghosts = [], stains = [], terrain = new Map();
  for (const [index, run] of runs.entries()) {
    const tick = Math.min(seconds, run.duration) / STEP;
    const ended = seconds >= run.duration;
    if (ended && run.stain) stains.push({ ...run.stain, index });
    else if (!ended || run.outcome === 'won') {
      const frame = sample(run.frames, PLAYER_FIELDS, tick);
      const lerp = offset => interpolate(run.frames, frame, offset);
      ghosts.push({ x: lerp(1), y: lerp(2), facing: run.frames[frame.a + 3], vy: lerp(4), vx: lerp(5), ...PLAYER, index, won: run.outcome === 'won' });
    }
    for (const { id, frames } of run.tracks) {
      const frame = sample(frames, OBJECT_FIELDS, tick);
      if (!terrain.has(id)) terrain.set(id, new Map());
      terrain.get(id).set(index, { x: interpolate(frames, frame, 1), y: interpolate(frames, frame, 2) });
    }
  }
  return { ghosts, stains, terrain, sheetCount: runs.length };
}
