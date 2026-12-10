import { DEATH_CAUSE, PLAYER, STEP, overlaps } from './engine.js';
import { layoutHandwriting } from './handwriting.js';
import { movements, triggers } from './level.js';

const EVERY = 4; // 30 Hz poses from the 120 Hz simulation.
const PLAYER_FIELDS = 6;
const OBJECT_FIELDS = 3;
const TRAP_REACH = 1.25;
const HARD_LANDING_SPEED = 20;
const NOTE_OVERLAP = .2;
const DEATH_NOTES = {
  [DEATH_CAUSE.FALL]: ['Splat!', 'Whoops!', 'Bye floor!'],
  [DEATH_CAUSE.EDGE]: ['Off page!', 'Too far!', 'Bye!'],
  [DEATH_CAUSE.CRUSH]: ['Squish!', 'Pancake!', 'Flattened!'],
  [DEATH_CAUSE.SPIKE]: ['Ouch!', 'Poked!', 'Pointy!'],
};
const OTHER_DEATH_NOTES = ['Oops!', 'Oh no!'];
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const pose = (tick, p) => [tick, p.x, p.y, p.facing, p.vy, p.vx];
const playerCenter = player => ({ x: player.x + player.w / 2, y: player.y + player.h / 2 });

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
  return { ticks: 0, frames: pose(0, player), tracks, reaction: null, fallSpeed: player.vy };
}

export function recordAttempt(attempt, { player }) {
  if (++attempt.ticks % EVERY === 0) attempt.frames.push(...pose(attempt.ticks, player));
  const nearby = {
    x: player.x - TRAP_REACH,
    y: player.y - TRAP_REACH,
    w: player.w + 2 * TRAP_REACH,
    h: player.h + 2 * TRAP_REACH,
  };
  let nearTrap = false;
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
    if (!nearTrap) nearTrap = overlaps(nearby, { x, y, w: 1, h: 1 });
  }
  const landedHard = player.grounded && attempt.fallSpeed >= HARD_LANDING_SPEED;
  if (!attempt.reaction && (landedHard || nearTrap)) {
    attempt.reaction = { text: landedHard ? 'Oof!' : 'Yikes!', time: attempt.ticks * STEP, ...playerCenter(player) };
  }
  attempt.fallSpeed = player.vy;
}

export function finishAttempt(attempt, { player, level, deathCause }, outcome, index) {
  if (attempt.ticks % EVERY) attempt.frames.push(...pose(attempt.ticks, player));
  const duration = attempt.ticks * STEP;
  const center = playerCenter(player);
  const x = clamp(center.x, .22, level.width - .22);
  const y = clamp(center.y, .22, level.height - .22);
  const stain = outcome === 'dead' ? { x, y, seed: index + 20 } : null;
  const tracks = attempt.tracks.filter(track => track.frames.length).map(({ object, frames }) => ({
    id: object.id,
    frames: Float32Array.from(frames),
  }));
  const ending = stain || outcome === 'won' ? { time: duration, x, y, cause: deathCause } : null;
  return { frames: Float32Array.from(attempt.frames), tracks, reaction: attempt.reaction, duration, outcome, stain, ending };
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

function chooseNotes(runs) {
  const deaths = [], reactions = [], moments = [];
  let finish;
  for (const [index, run] of runs.entries()) {
    if (run.stain) deaths.push({ ...run.ending, index });
    if (run.reaction) reactions.push({ ...run.reaction, index });
    if (run.outcome === 'won') finish = { ...run.ending, index };
  }
  const byTime = (a, b) => a.time - b.time;
  const nearby = spot => moments.some(note => Math.abs(note.x - spot.x) < 5 && Math.abs(note.y - spot.y) < 2.5);
  const wordIndex = new Map();
  for (const death of deaths.sort(byTime)) {
    if (nearby(death)) continue;
    const options = DEATH_NOTES[death.cause] ?? OTHER_DEATH_NOTES;
    const next = wordIndex.get(options) ?? 0;
    moments.push({ ...death, text: options[next % options.length] });
    wordIndex.set(options, next + 1);
  }
  if (finish && !nearby(finish)) moments.push({ ...finish, text: deaths.length > 1 ? 'Finally!' : 'Made it!' });
  for (const reaction of reactions.sort(byTime)) {
    if (!nearby(reaction) && !moments.some(note => note.text === reaction.text)) moments.push(reaction);
  }
  return moments.sort(byTime);
}

export function planReplay(runs) {
  const runTime = replayDuration(runs);
  const speed = Math.max(1, runTime / 12), playDuration = runTime / speed;
  let nextNoteStart = 0;
  const notes = chooseNotes(runs).map(moment => {
    const writing = layoutHandwriting(moment.text);
    const start = Math.max(moment.time / speed + .12, nextNoteStart);
    const end = start + writing.duration;
    nextNoteStart = end - writing.duration * NOTE_OVERLAP;
    return { ...moment, start, end, writing };
  });
  const duration = notes.reduce((latest, note) => Math.max(latest, note.end), playDuration);
  return { speed, playDuration, duration, notes };
}

// Every attempt starts at the same instant; only ended deaths leave a visible mark.
export function replayFrame(runs, elapsed, { speed = 1, notes = [] } = {}) {
  const seconds = elapsed * speed;
  const ghosts = [], stains = [], terrain = new Map();
  for (const [index, run] of runs.entries()) {
    const tick = Math.min(seconds, run.duration) / STEP;
    const ended = elapsed >= run.duration / speed;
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
  const reactions = notes.filter(note => elapsed >= note.start).map(note => ({
    ...note, inkTime: elapsed >= note.end ? note.writing.duration : elapsed - note.start,
  }));
  return { ghosts, stains, terrain, reactions, sheetCount: runs.length };
}
