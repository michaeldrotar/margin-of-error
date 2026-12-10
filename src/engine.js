import { TYPES, SOURCES, STUDIO_VERSION, isSpike, cellKey, playabilityIssues, motionBatches } from './level.js';
import { validateLevel } from './format.js';

export const STEP = 1 / 120;
export const PLAYER = Object.freeze({ w: .72, h: .76 });
export const DEATH_CAUSE = Object.freeze({ FALL: 'fall', EDGE: 'edge', CRUSH: 'crush', SPIKE: 'spike' });
const DEATH_MESSAGE = {
  [DEATH_CAUSE.FALL]: 'Fell off the page.',
  [DEATH_CAUSE.EDGE]: 'Went off the page.',
  [DEATH_CAUSE.CRUSH]: 'Pressed between the lines.',
  [DEATH_CAUSE.SPIKE]: 'Point taken.',
};
const SPEED = 8.8, GRAVITY = 46, JUMP = 17.8, MAX_FALL = 27, EPS = 1e-6;
const approach = (value, target, delta) => value < target ? Math.min(target, value + delta) : Math.max(target, value - delta);
export const overlaps = (a, b) => a.x + a.w > b.x + EPS && a.x < b.x + b.w - EPS && a.y + a.h > b.y + EPS && a.y < b.y + b.h - EPS;
const tileRect = o => ({ x: o.x, y: o.y, w: 1, h: 1 });
const centerCell = p => cellKey(Math.floor(p.x + p.w / 2), Math.floor(p.y + p.h / 2));
const solidObjects = state => [...state.objects.values()].filter(o => o.type === TYPES.BLOCK);

export function startGame(level) {
  validateLevel(level);
  const issues = playabilityIssues(level);
  if (issues.length) throw new Error(issues.join(' '));
  const all = level.layers.flatMap(layer => layer.objects.map(o => ({ ...o, layer: layer.id })));
  const spawn = all.find(o => o.type === TYPES.SPAWN);
  const player = { x: spawn.x + (1 - PLAYER.w) / 2, y: spawn.y + 1 - PLAYER.h, ...PLAYER, vx: 0, vy: 0, grounded: false, coyote: 0, facing: 1, jumpHeld: false, jumpBuffer: 0 };
  const byCell = new Map(), triggerOrder = new Map();
  for (const layer of level.layers) for (const trigger of layer.triggers) {
    triggerOrder.set(trigger.id, triggerOrder.size);
    for (const c of trigger.cells) {
      const key = cellKey(c.x, c.y), existing = byCell.get(key) || [];
      existing.push(trigger); byCell.set(key, existing);
    }
  }
  return { level, objects: new Map(all.map(o => [o.id, o])), player, byCell, triggerOrder, sequences: new Map(), previousCell: centerCell(player), fired: new Set(), status: 'playing', reason: '', deathCause: null, events: [] };
}

function finish(state, status, cause = null) {
  if (state.status !== 'playing') return;
  const reason = cause ? DEATH_MESSAGE[cause] : 'Page complete!';
  state.status = status; state.reason = reason; state.deathCause = cause;
  state.events.push({ type: status, reason });
}

function checkPageEdge(state) {
  const { player, level } = state;
  if (player.y + player.h > level.height + EPS) {
    finish(state, 'dead', DEATH_CAUSE.FALL);
  } else if (player.x < -EPS || player.x + player.w > level.width + EPS || player.y < -EPS) {
    finish(state, 'dead', DEATH_CAUSE.EDGE);
  }
  return state.status === 'dead';
}

function assignMotion(state, target, speed) {
  const object = state.objects.get(target.id);
  if (object.motion?.x === target.x && object.motion?.y === target.y) return;
  if (Math.abs(object.x - target.x) < EPS && Math.abs(object.y - target.y) < EPS) {
    delete object.motion; return;
  }
  object.motion = { x: target.x, y: target.y, speed };
}

function startBatch(state, sequence) {
  sequence.targets = new Map();
  for (const clip of sequence.batches[sequence.index]) {
    state.events.push({ type: 'motion-start', triggerId: sequence.id, clipId: clip.id });
    for (const target of clip.targets) {
      assignMotion(state, target, clip.speed);
      sequence.targets.set(target.id, target);
    }
  }
}

function advanceSequences(state) {
  for (const sequence of state.sequences.values()) {
    // An overridden destination counts as interrupted, not something to wait for forever.
    const moving = () => [...sequence.targets.values()].some(t => {
      const motion = state.objects.get(t.id).motion;
      return motion && motion.x === t.x && motion.y === t.y;
    });
    while (!moving()) {
      if (++sequence.index >= sequence.batches.length) {
        state.sequences.delete(sequence.id);
        state.events.push({ type: 'sequence-complete', triggerId: sequence.id });
        break;
      }
      startBatch(state, sequence);
    }
  }
}

function activateEntries(state, entries) {
  const candidates = new Map();
  for (const entry of entries) for (const trigger of state.byCell.get(entry.key) || []) {
    const source = trigger.source ?? SOURCES.PLAYER;
    if (source !== SOURCES.EITHER && source !== entry.source) continue;
    if (!candidates.has(trigger.id)) candidates.set(trigger.id, { trigger, entry });
  }
  // Same-tick activations respect layer order even if multiple objects enter different cells.
  for (const { trigger, entry } of [...candidates.values()].sort((a, b) => state.triggerOrder.get(a.trigger.id) - state.triggerOrder.get(b.trigger.id))) {
    if ((!trigger.repeat && state.fired.has(trigger.id)) || state.sequences.has(trigger.id)) continue;
    if (!trigger.repeat) state.fired.add(trigger.id);
    state.events.push({ type: 'trigger', id: trigger.id, source: entry.source, actorId: entry.actorId });
    if (!trigger.clips) {
      for (const target of trigger.targets) assignMotion(state, target, trigger.speed);
    } else {
      const sequence = { id: trigger.id, batches: motionBatches(trigger), index: 0, targets: new Map() };
      state.sequences.set(trigger.id, sequence);
      startBatch(state, sequence);
    }
  }
}

// Tile movement ignores other tiles. A player can ride a platform, be pushed, or be crushed.
function advanceObjects(state) {
  const p = state.player, moved = [], entries = [];
  for (const object of state.objects.values()) {
    if (!object.motion) continue;
    const { x, y, speed } = object.motion, old = tileRect(object);
    const dx = x - object.x, dy = y - object.y, distance = Math.hypot(dx, dy), travel = speed * STEP;
    if (distance <= travel) { object.x = x; object.y = y; delete object.motion; }
    else { object.x += dx * travel / distance; object.y += dy * travel / distance; }
    if (state.level.version === STUDIO_VERSION) {
      const before = centerCell(old), after = centerCell(tileRect(object));
      if (before !== after) entries.push({ key: after, source: SOURCES.OBJECT, actorId: object.id });
    }
    if (object.type === TYPES.BLOCK) moved.push({ object, old, dx: object.x - old.x, dy: object.y - old.y });
  }
  if (!moved.length) return entries;
  const supportedBy = b => Math.abs(p.y + p.h - b.y) < .015 && p.x < b.x + 1 - EPS && p.x + p.w > b.x + EPS;
  const movingIds = new Set(moved.map(m => m.object.id));
  const fixedSupport = solidObjects(state).some(o => !movingIds.has(o.id) && supportedBy(o));
  const support = p.vy >= 0 && !fixedSupport && moved.filter(({ old }) => supportedBy(old)).sort((a, b) => Math.min(p.x + p.w, b.old.x + 1) - Math.max(p.x, b.old.x) - (Math.min(p.x + p.w, a.old.x + 1) - Math.max(p.x, a.old.x)))[0];
  if (support) { p.x += support.dx; p.y += support.dy; }
  for (const { object, old, dx, dy } of moved) {
    const b = tileRect(object);
    if (!overlaps(p, b)) continue;
    // Push away from the face that approached the player. A diagonal can use either face.
    const options = [];
    if (dx > EPS && p.x >= old.x + 1 - .015) options.push({ axis: 'x', value: b.x + 1 });
    if (dx < -EPS && p.x + p.w <= old.x + .015) options.push({ axis: 'x', value: b.x - p.w });
    if (dy > EPS && p.y >= old.y + 1 - .015) options.push({ axis: 'y', value: b.y + 1 });
    if (dy < -EPS && p.y + p.h <= old.y + .015) options.push({ axis: 'y', value: b.y - p.h });
    if (!options.length) {
      options.push({ axis: 'x', value: b.x - p.w }, { axis: 'x', value: b.x + 1 }, { axis: 'y', value: b.y - p.h }, { axis: 'y', value: b.y + 1 });
    }
    options.sort((a, b) => Math.abs(p[a.axis] - a.value) - Math.abs(p[b.axis] - b.value));
    const best = options[0]; p[best.axis] = best.value;
    if (best.axis === 'x') p.vx = 0;
    else { p.vy = 0; if (p.y + p.h <= b.y + EPS) p.grounded = true; }
  }
  if (!checkPageEdge(state) && solidObjects(state).some(o => overlaps(p, tileRect(o)))) finish(state, 'dead', DEATH_CAUSE.CRUSH);
  return entries;
}

function moveAxis(p, axis, amount, solids) {
  if (Math.abs(amount) < EPS) return false;
  const size = axis === 'x' ? 'w' : 'h', perpendicular = axis === 'x' ? 'y' : 'x', otherSize = axis === 'x' ? 'h' : 'w';
  const old = p[axis]; let next = old + amount;
  for (const object of solids) {
    const b = tileRect(object);
    if (p[perpendicular] + p[otherSize] <= b[perpendicular] + EPS || p[perpendicular] >= b[perpendicular] + b[otherSize] - EPS) continue;
    if (amount > 0 && old + p[size] <= b[axis] + EPS && next + p[size] > b[axis]) next = Math.min(next, b[axis] - p[size]);
    if (amount < 0 && old >= b[axis] + b[size] - EPS && next < b[axis] + b[size]) next = Math.max(next, b[axis] + b[size]);
  }
  p[axis] = next;
  return Math.abs(next - old - amount) > EPS;
}

function movePlayer(state, input) {
  const p = state.player, solids = solidObjects(state), direction = Number(!!input.right) - Number(!!input.left);
  if (direction) p.facing = direction;
  p.vx = approach(p.vx, direction * SPEED, (direction ? 75 : 105) * STEP);
  p.coyote = p.grounded ? .11 : Math.max(0, p.coyote - STEP);
  if (input.jump && !p.jumpHeld) p.jumpBuffer = .11;
  p.jumpHeld = !!input.jump;
  p.jumpBuffer = Math.max(0, p.jumpBuffer - STEP);
  if (p.jumpBuffer > 0 && p.coyote > 0) {
    p.vy = -JUMP; p.jumpBuffer = 0; p.coyote = 0; p.grounded = false;
    state.events.push({ type: 'jump' });
  }
  if (!input.jump && p.vy < -7) p.vy = approach(p.vy, -7, 65 * STEP);
  p.vy = Math.min(MAX_FALL, p.vy + GRAVITY * STEP);
  if (moveAxis(p, 'x', p.vx * STEP, solids)) p.vx = 0;
  p.grounded = false;
  if (moveAxis(p, 'y', p.vy * STEP, solids)) { p.grounded = p.vy > 0; p.vy = 0; }
}

export function spikeVertices(type, x = 0, y = 0) {
  const v = [[.05, 1], [.5, .06], [.95, 1]];
  const turns = type - TYPES.SPIKE_UP;
  return v.map(([a, b]) => {
    for (let i = 0; i < turns; i++) [a, b] = [1 - b, a];
    return [x + a, y + b];
  });
}

function spikeHits(player, spike) {
  const p = { x: player.x + .055, y: player.y + .045, w: player.w - .11, h: player.h - .09 };
  if (!overlaps(p, tileRect(spike))) return false;
  const vertices = spikeVertices(spike.type, spike.x, spike.y);
  const corners = [[p.x, p.y], [p.x + p.w, p.y], [p.x + p.w, p.y + p.h], [p.x, p.y + p.h]];
  const axes = [[1, 0], [0, 1], ...vertices.map((v, i) => { const n = vertices[(i + 1) % 3]; return [n[1] - v[1], v[0] - n[0]]; })];
  return axes.every(([x, y]) => {
    const a = vertices.map(v => v[0] * x + v[1] * y), b = corners.map(v => v[0] * x + v[1] * y);
    return Math.max(...a) > Math.min(...b) + EPS && Math.max(...b) > Math.min(...a) + EPS;
  });
}

export function stepGame(state, input = {}) {
  state.events = [];
  if (state.status !== 'playing') return state;
  const entries = advanceObjects(state);
  if (state.status !== 'playing') return state;
  advanceSequences(state);
  movePlayer(state, input);
  if (checkPageEdge(state)) return state;
  const key = centerCell(state.player);
  if (key !== state.previousCell) { state.previousCell = key; entries.push({ key, source: SOURCES.PLAYER }); }
  activateEntries(state, entries);
  const p = state.player;
  if (solidObjects(state).some(o => overlaps(p, tileRect(o)))) { finish(state, 'dead', DEATH_CAUSE.CRUSH); return state; }
  for (const object of state.objects.values()) {
    if (isSpike(object.type) && spikeHits(p, object)) { finish(state, 'dead', DEATH_CAUSE.SPIKE); return state; }
  }
  const exit = [...state.objects.values()].find(o => o.type === TYPES.EXIT);
  if (!exit.motion && overlaps(p, { x: exit.x + .15, y: exit.y + .03, w: .7, h: .97 })) finish(state, 'won');
  return state;
}
