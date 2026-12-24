import { DEATH_CAUSE, PLAYER, STEP, overlaps, startGame, stepGame } from './engine.js';
import { layoutHandwriting } from './handwriting.js';
import { jelly, sway } from './jelly.js';
import { triggers } from './level.js';
import { waking } from './stage.js';

const EVERY = 4; // 30 Hz poses from the 120 Hz simulation.
export const PLAYER_FIELDS = 6;
export const OBJECT_FIELDS = 3;
export const MAX_SPLAT = 0xffff;
const TRAP_REACH = 1.25;
const HARD_LANDING_SPEED = 20;
const NOTE_OVERLAP = .2;
const START_GAP = .01;
const MAX_STAGGER = .66;
const MAX_PLAYBACK = 12;
const FINISH_GAP = .04;
const DEATH_NOTES = {
  [DEATH_CAUSE.FALL]: ['Splat!', 'Whoops!', 'Bye floor!'],
  [DEATH_CAUSE.EDGE]: ['Off page!', 'Too far!', 'Bye!'],
  [DEATH_CAUSE.CRUSH]: ['Squish!', 'Pancake!', 'Flattened!'],
  [DEATH_CAUSE.SPIKE]: ['Ouch!', 'Poked!', 'Pointy!'],
  [DEATH_CAUSE.BUZZSAW]: ['Buzz!', 'Snip!'],
};
const OTHER_DEATH_NOTES = ['Oops!', 'Oh no!'];
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const pose = (tick, p) => [tick, p.x, p.y, p.facing, p.vy, p.vx];
const playerCenter = player => ({ x: player.x + player.w / 2, y: player.y + player.h / 2 });

export function beginAttempt({ player, level, objects }) {
  const ids = new Set();
  for (const trigger of triggers(level)) for (const target of trigger.targets) ids.add(target.id);
  const tracks = Array.from(ids, id => {
    const object = objects.get(id);
    return { object, x: object.x, y: object.y, frames: [] };
  });
  return { ticks: 0, frames: pose(0, player), tracks, coinPickups: [], triggerHits: [], reaction: null, player: { ...player }, inputs: [] };
}

// Each entry holds the pressed keys, coded 0–5, and how many ticks they were held.
function recordInput(inputs, { left, right, jump }) {
  const pressed = 1 + Number(!!right) - Number(!!left) + (jump ? 3 : 0);
  if (inputs.at(-1)?.[0] === pressed) inputs.at(-1)[1]++;
  else inputs.push([pressed, 1]);
}

export function recordAttempt(attempt, { player, status, events = [] }, input) {
  const previous = attempt.player;
  const landedHard = player.grounded && previous.vy >= HARD_LANDING_SPEED;
  const pickups = events.filter(event => event.type === 'coin');
  attempt.player = { ...player };
  const changed = player.x !== previous.x || player.y !== previous.y || landedHard || pickups.length || status === 'won' || status === 'dead' ||
    attempt.tracks.some(track => track.x !== track.object.x || track.y !== track.object.y);
  // A tick that leaves the game exactly as it was can be left out without affecting the rest of the run.
  if (input && (changed || attempt.tracks.some(track => track.object.motion) ||
      Object.keys(player).some(key => player[key] !== previous[key]))) recordInput(attempt.inputs, input);
  for (const { type, id } of events) {
    if (type === 'trigger' && !attempt.triggerHits.some(([hit]) => hit === id)) attempt.triggerHits.push([id, attempt.ticks]);
  }
  if (!changed) return;
  if (++attempt.ticks % EVERY === 0) attempt.frames.push(...pose(attempt.ticks, player));
  for (const { id } of pickups) attempt.coinPickups.push([id, attempt.ticks]);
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
  if (!attempt.reaction && (landedHard || nearTrap)) {
    attempt.reaction = { text: landedHard ? 'Oof!' : 'Yikes!', time: attempt.ticks * STEP, ...playerCenter(player) };
  }
}

// `splat` picks the shape of the spill a death leaves.
export function finishAttempt(attempt, { player, level, deathCause }, outcome, index, splat = index + 20) {
  if (attempt.ticks % EVERY) attempt.frames.push(...pose(attempt.ticks, player));
  const duration = attempt.ticks * STEP;
  const center = playerCenter(player);
  const x = clamp(center.x, .22, level.width - .22);
  const y = clamp(center.y, .22, level.height - .22);
  const stain = outcome === 'dead' ? { x, y, seed: splat } : null;
  const tracks = attempt.tracks.filter(track => track.frames.length).map(({ object, frames }) => ({
    id: object.id,
    frames: Float32Array.from(frames),
  }));
  const ending = stain || outcome === 'won' ? { time: duration, x, y, cause: deathCause } : null;
  return { frames: Float32Array.from(attempt.frames), tracks, reaction: attempt.reaction, duration, outcome, stain, ending,
    ...(attempt.coinPickups.length ? { coinPickups: attempt.coinPickups } : {}),
    ...(attempt.triggerHits.length ? { triggerHits: attempt.triggerHits } : {}),
    ...(attempt.inputs.length ? { inputs: attempt.inputs } : {}) };
}

// Hands back the recorded keys one tick at a time.
export function* pressedKeys(inputs) {
  for (const [pressed, ticks] of inputs) {
    const input = { left: pressed % 3 === 0, right: pressed % 3 === 2, jump: pressed >= 3 };
    for (let tick = 0; tick < ticks; tick++) yield input;
  }
}

export function rerunAttempt(level, inputs, index, splat) {
  const game = startGame(level), attempt = beginAttempt(game);
  for (const input of pressedKeys(inputs)) {
    if (game.status !== 'playing') break;
    stepGame(game, input);
    recordAttempt(attempt, game, input);
  }
  return finishAttempt(attempt, game, game.status === 'playing' ? 'aborted' : game.status, index, splat);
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

// How far the blob has run and how it wobbles at each recorded pose, worked out once per attempt.
const BODY_FIELDS = 4, bodies = new WeakMap();
function bodyFrames({ frames }) {
  if (bodies.has(frames)) return bodies.get(frames);
  const body = { ...jelly(), sit: 1 }, out = new Float32Array(frames.length / PLAYER_FIELDS * BODY_FIELDS);
  let run = 0;
  for (let i = 0; i * PLAYER_FIELDS < frames.length; i++) {
    const [tick, x, , , vy, vx] = frames.subarray(i * PLAYER_FIELDS), grounded = vy === 0;
    if (i) {
      if (grounded) run += Math.abs(x - frames[(i - 1) * PLAYER_FIELDS + 1]);
      for (let step = frames[(i - 1) * PLAYER_FIELDS]; step < tick; step++) sway(body, vx, vy, STEP, { grounded });
    }
    out.set([run, body.x, body.y, body.sit], i * BODY_FIELDS);
  }
  bodies.set(frames, out);
  return out;
}

// A trap opens its eyes while it moves and shuts them after it stops.
function trapWake(frames, { a, b, mix }, tick) {
  const moving = mix > 0 && (frames[a + 1] !== frames[b + 1] || frames[a + 2] !== frames[b + 2]);
  const since = (tick - frames[a]) * STEP;
  return moving ? waking(a ? 1 : since) : a ? waking(1, since) : 0;
}

function scheduleAttempts(runs) {
  const winner = runs.findLastIndex(run => run.outcome === 'won');
  const order = [...runs.keys()].filter(index => index !== winner);
  if (winner >= 0) order.unshift(winner);
  const longest = runs.reduce((max, run) => Math.max(max, run.duration), 0);
  const intervals = Math.max(0, runs.length - 1);
  const maxGap = Math.min(START_GAP, MAX_STAGGER / Math.max(1, intervals));
  const speed = Math.max(1, longest / (MAX_PLAYBACK - maxGap * intervals));
  const finish = winner >= 0 ? runs[winner].duration / speed : Infinity;
  // Leave time for the other attempts to finish even on a very short winning run.
  const gap = Math.min(maxGap, finish / (2 * Math.max(1, intervals)));
  const timings = [];
  for (const [slot, index] of order.entries()) {
    const start = slot * gap;
    const end = start + runs[index].duration / speed;
    const lead = Math.min(FINISH_GAP, (finish - start) / 2);
    const { stain } = runs[index];
    timings[index] = { start, end: index === winner ? end : Math.min(end, finish - lead), stain: stain && { ...stain, index } };
  }
  return timings;
}

const finalTime = timings => timings.reduce((max, timing) => Math.max(max, timing.end), 0);
export const timeOnReplay = (run, timing, time) => run.duration ? timing.start + (timing.end - timing.start) * time / run.duration : timing.start;
export const replayDuration = runs => finalTime(scheduleAttempts(runs));

function chooseNotes(runs, timings) {
  const deaths = [], reactions = [], moments = [];
  let finish;
  for (const [index, run] of runs.entries()) {
    const stamp = moment => ({ ...moment, index, time: timeOnReplay(run, timings[index], moment.time) });
    if (run.stain) deaths.push(stamp(run.ending));
    if (run.reaction) reactions.push(stamp(run.reaction));
    if (run.outcome === 'won') finish = stamp(run.ending);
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
  const timings = scheduleAttempts(runs), playDuration = finalTime(timings);
  let nextNoteStart = 0;
  const notes = chooseNotes(runs, timings).map(moment => {
    const writing = layoutHandwriting(moment.text);
    const start = Math.max(moment.time + .12, nextNoteStart);
    const end = start + writing.duration;
    nextNoteStart = end - writing.duration * NOTE_OVERLAP;
    return { ...moment, start, end, writing };
  });
  const duration = notes.reduce((latest, note) => Math.max(latest, note.end), playDuration);
  return { timings, playDuration, duration, notes };
}

export function replayFrame(runs, elapsed, { timings = scheduleAttempts(runs), notes = [] } = {}) {
  const ghosts = [], stains = [], terrain = new Map(), collectedCoins = new Set();
  for (const [index, run] of runs.entries()) {
    const { start, end } = timings[index];
    const ended = elapsed >= end;
    const time = ended ? run.duration : elapsed <= start ? 0 : (elapsed - start) / (end - start) * run.duration;
    const tick = time / STEP;
    if (index === runs.length - 1) for (const [id, pickedUpAt] of run.coinPickups ?? []) {
      if (tick >= pickedUpAt - 1e-6) collectedCoins.add(id);
    }
    if (ended && run.stain) stains.push(timings[index].stain);
    else if (!ended || run.outcome === 'won') {
      const frame = sample(run.frames, PLAYER_FIELDS, tick), bodies = bodyFrames(run);
      const lerp = offset => interpolate(run.frames, frame, offset);
      const bodyFrame = { a: frame.a / PLAYER_FIELDS * BODY_FIELDS, b: frame.b / PLAYER_FIELDS * BODY_FIELDS, mix: frame.mix };
      const body = field => interpolate(bodies, bodyFrame, field);
      ghosts.push({ x: lerp(1), y: lerp(2), facing: run.frames[frame.a + 3], vy: lerp(4), vx: lerp(5), w: PLAYER.w, h: PLAYER.h, index, won: run.outcome === 'won',
        grounded: run.frames[frame.a + 4] === 0, run: body(0), sway: { x: body(1), y: body(2), sit: body(3) }, t: time });
    }
    for (const { id, frames } of run.tracks) {
      const frame = sample(frames, OBJECT_FIELDS, tick);
      if (!terrain.has(id)) terrain.set(id, new Map());
      terrain.get(id).set(index, { x: interpolate(frames, frame, 1), y: interpolate(frames, frame, 2), wake: trapWake(frames, frame, tick) });
    }
  }
  const reactions = notes.filter(note => elapsed >= note.start).map(note => ({
    ...note, inkTime: elapsed >= note.end ? note.writing.duration : elapsed - note.start,
  }));
  return { ghosts, stains, terrain, reactions, collectedCoins, sheetCount: runs.length };
}
