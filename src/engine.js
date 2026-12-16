import { TYPES, SOURCES, STUDIO_VERSION, BUZZSAW_RADIUS, COIN_RADIUS, isSpike, isSpring, cellKey, playabilityIssues, motionBatches, targetSpeed } from './level.js';
import { validateLevel } from './format.js';
import { directionalFace, hasSurface, solidFace, solidRect, spikeTriangles } from './terrain.js';

export const STEP = 1 / 120;
export const PLAYER = Object.freeze({ w: .72, h: .76 });
export const DEATH_CAUSE = Object.freeze({ FALL: 'fall', EDGE: 'edge', CRUSH: 'crush', SPIKE: 'spike', BUZZSAW: 'buzzsaw' });
const DEATH_MESSAGE = {
  [DEATH_CAUSE.FALL]: 'Fell off the page.',
  [DEATH_CAUSE.EDGE]: 'Went off the page.',
  [DEATH_CAUSE.CRUSH]: 'Pressed between the lines.',
  [DEATH_CAUSE.SPIKE]: 'Point taken.',
  [DEATH_CAUSE.BUZZSAW]: 'Cut by the buzzsaw.',
};
const SPEED = 6.75, GRAVITY = 48, JUMP = 10.65, SPRING_JUMP = 19.3, MAX_FALL = 27, EPS = 1e-6;
const EXIT_OVERLAP = .9;
const approach = (value, target, delta) => value < target ? Math.min(target, value + delta) : Math.max(target, value - delta);
export const overlaps = (a, b) => a.x + a.w > b.x + EPS && a.x < b.x + b.w - EPS && a.y + a.h > b.y + EPS && a.y < b.y + b.h - EPS;

function overlapArea(a, b) {
  const width = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const height = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return width * height;
}

const tileRect = o => ({ x: o.x, y: o.y, w: 1, h: 1 });
const bodySize = axis => axis === 'x' ? 'w' : 'h';

function overlapsSolid(state) {
  for (const object of state.objects.values()) {
    const rect = solidRect(object);
    if (rect && overlaps(state.player, rect)) return true;
  }
  return false;
}

function faceOverlap(player, object, face, axis) {
  const other = axis === 'x' ? 'y' : 'x';
  return Math.min(player[other] + player[bodySize(other)], object[other] + face.high)
    - Math.max(player[other], object[other] + face.low);
}

function landOnFace(state, object, axis, direction) {
  const p = state.player, velocity = axis === 'x' ? 'vx' : 'vy';
  const bounce = isSpring(object.type) && directionalFace(object.type);
  if (bounce?.axis === axis && bounce.direction === direction) {
    p[velocity] = -direction * SPRING_JUMP;
    p.grounded = false; p.coyote = 0; p.jumpBuffer = 0;
    state.events.push({ type: 'bounce' });
  } else {
    p[velocity] = 0;
    if (axis === 'y') p.grounded = direction > 0;
  }
}

function contactCells(rect, level) {
  const result = new Set();
  const right = Math.min(level.width, Math.ceil(rect.x + rect.w - EPS));
  const bottom = Math.min(level.height, Math.ceil(rect.y + rect.h - EPS));
  for (let y = Math.max(0, Math.floor(rect.y + EPS)); y < bottom; y++) {
    for (let x = Math.max(0, Math.floor(rect.x + EPS)); x < right; x++) result.add(cellKey(x, y));
  }
  return result;
}

function recordContacts(entries, current, previous, source, actorId) {
  for (const key of current) if (!previous.has(key)) entries.push({ key, source, actorId });
}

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
  const coinsRemaining = new Set(all.filter(o => o.type === TYPES.COIN).map(o => o.id));
  return { level, objects: new Map(all.map(o => [o.id, o])), player, coinsRemaining, coinCount: coinsRemaining.size,
    byCell, triggerOrder, sequences: new Map(), playerContacts: new Set(), fired: new Set(), status: 'playing', reason: '', deathCause: null, events: [] };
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

function assignMotion(state, movement, target) {
  const object = state.objects.get(target.id);
  if (object.type === TYPES.COIN && !state.coinsRemaining.has(object.id)) return;
  const speed = targetSpeed(movement, target);
  if (object.motion?.x === target.x && object.motion?.y === target.y && object.motion?.speed === speed) return object.motion;
  if (Math.abs(object.x - target.x) < EPS && Math.abs(object.y - target.y) < EPS) {
    delete object.motion; return;
  }
  object.motion = { x: target.x, y: target.y, speed };
  return object.motion;
}

function startBatch(state, sequence) {
  sequence.targets = new Map();
  for (const clip of sequence.batches[sequence.index]) {
    state.events.push({ type: 'motion-start', triggerId: sequence.id, clipId: clip.id });
    for (const target of clip.targets) {
      const motion = assignMotion(state, clip, target);
      if (motion) sequence.targets.set(target.id, motion);
      else sequence.targets.delete(target.id);
    }
  }
}

function advanceSequences(state) {
  for (const sequence of state.sequences.values()) {
    const moving = () => [...sequence.targets].some(([id, motion]) => state.objects.get(id).motion === motion);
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
      for (const target of trigger.targets) assignMotion(state, trigger, target);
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
    const { x, y, speed } = object.motion, old = { ...tileRect(object), type: object.type };
    const dx = x - object.x, dy = y - object.y, distance = Math.hypot(dx, dy), travel = speed * STEP;
    if (distance <= travel) { object.x = x; object.y = y; delete object.motion; }
    else { object.x += dx * travel / distance; object.y += dy * travel / distance; }
    if (state.level.version === STUDIO_VERSION && state.byCell.size) recordContacts(
      entries, contactCells(tileRect(object), state.level), contactCells(old, state.level), SOURCES.OBJECT, object.id,
    );
    if (hasSurface(object.type)) moved.push({ object, old, dx: object.x - old.x, dy: object.y - old.y });
  }
  if (!moved.length) return entries;
  const supportOverlap = object => {
    const face = solidFace(object.type, 'y', 1);
    return face && Math.abs(p.y + p.h - object.y - face.edge) < .015 ? faceOverlap(p, object, face, 'y') : 0;
  };
  const movingIds = new Set(moved.map(m => m.object.id));
  const fixedSupport = [...state.objects.values()].some(o => !movingIds.has(o.id) && supportOverlap(o) > EPS);
  const support = p.vy >= 0 && !fixedSupport && moved.filter(({ old }) => supportOverlap(old) > EPS)
    .sort((a, b) => supportOverlap(b.old) - supportOverlap(a.old))[0];
  if (support) { p.x += support.dx; p.y += support.dy; }
  for (const { object, old, dx, dy } of moved) {
    const b = solidRect(object);
    if (!b) {
      if (object.type === TYPES.ONE_WAY) continue;
      const face = directionalFace(object.type), { axis, direction, edge } = face;
      const offset = direction > 0 ? p[bodySize(axis)] : 0;
      const leading = p[axis] + offset;
      if ((object[axis] - old[axis]) * direction < -EPS &&
          (leading - old[axis] - edge) * direction <= EPS &&
          (leading - object[axis] - edge) * direction > EPS && faceOverlap(p, object, face, axis) > EPS) {
        p[axis] = object[axis] + edge - offset;
        landOnFace(state, object, axis, direction);
      }
      continue;
    }
    if (!overlaps(p, b)) continue;
    const previous = solidRect(old);
    // Push away from the face that approached the player. A diagonal can use either face.
    const options = [];
    const right = { axis: 'x', direction: -1, value: b.x + b.w };
    const left = { axis: 'x', direction: 1, value: b.x - p.w };
    const bottom = { axis: 'y', direction: -1, value: b.y + b.h };
    const top = { axis: 'y', direction: 1, value: b.y - p.h };
    if (dx > EPS && p.x >= previous.x + previous.w - .015) options.push(right);
    if (dx < -EPS && p.x + p.w <= previous.x + .015) options.push(left);
    if (dy > EPS && p.y >= previous.y + previous.h - .015) options.push(bottom);
    if (dy < -EPS && p.y + p.h <= previous.y + .015) options.push(top);
    if (!options.length) {
      options.push(left, right, top, bottom);
    }
    options.sort((a, b) => Math.abs(p[a.axis] - a.value) - Math.abs(p[b.axis] - b.value));
    const best = options[0]; p[best.axis] = best.value;
    landOnFace(state, object, best.axis, best.direction);
  }
  if (!checkPageEdge(state) && overlapsSolid(state)) finish(state, 'dead', DEATH_CAUSE.CRUSH);
  return entries;
}

function moveAxis(state, axis, amount, surfaces) {
  if (Math.abs(amount) < EPS) return null;
  const p = state.player, direction = Math.sign(amount), offset = direction > 0 ? p[bodySize(axis)] : 0;
  const old = p[axis]; let next = old + amount, hit = null;
  for (const object of surfaces) {
    const face = solidFace(object.type, axis, direction);
    if (!face || faceOverlap(p, object, face, axis) <= EPS) continue;
    const boundary = object[axis] + face.edge - offset;
    if ((old - boundary) * direction <= EPS && (next - boundary) * direction > 0) {
      next = boundary; hit = object;
    }
  }
  p[axis] = next;
  if (hit) landOnFace(state, hit, axis, direction);
}

function movePlayer(state, input) {
  const p = state.player, surfaces = [...state.objects.values()].filter(o => hasSurface(o.type)), direction = Number(!!input.right) - Number(!!input.left);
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
  p.vy = Math.min(MAX_FALL, p.vy + GRAVITY * STEP);
  moveAxis(state, 'x', p.vx * STEP, surfaces);
  p.grounded = false;
  moveAxis(state, 'y', p.vy * STEP, surfaces);
}

function triangleHits(vertices, corners) {
  const axes = [[1, 0], [0, 1], ...vertices.map((v, i) => { const n = vertices[(i + 1) % 3]; return [n[1] - v[1], v[0] - n[0]]; })];
  return axes.every(([x, y]) => {
    const a = vertices.map(v => v[0] * x + v[1] * y), b = corners.map(v => v[0] * x + v[1] * y);
    return Math.max(...a) > Math.min(...b) + EPS && Math.max(...b) > Math.min(...a) + EPS;
  });
}

function spikeHits(player, spike) {
  const p = { x: player.x + .055 - spike.x, y: player.y + .045 - spike.y, w: player.w - .11, h: player.h - .09 };
  if (!overlaps(p, { x: 0, y: 0, w: 1, h: 1 })) return false;
  const corners = [[p.x, p.y], [p.x + p.w, p.y], [p.x + p.w, p.y + p.h], [p.x, p.y + p.h]];
  return spikeTriangles(spike.type).some(vertices => triangleHits(vertices, corners));
}

function touchesCircle(player, object, radius) {
  const x = object.x + .5, y = object.y + .5;
  const dx = x - Math.max(player.x, Math.min(x, player.x + player.w));
  const dy = y - Math.max(player.y, Math.min(y, player.y + player.h));
  return dx * dx + dy * dy < radius * radius;
}

export function stepGame(state, input = {}) {
  state.events = [];
  if (state.status !== 'playing') return state;
  const entries = advanceObjects(state);
  if (state.status !== 'playing') return state;
  advanceSequences(state);
  movePlayer(state, input);
  if (checkPageEdge(state)) return state;
  if (state.byCell.size) {
    const current = contactCells(state.player, state.level);
    recordContacts(entries, current, state.playerContacts, SOURCES.PLAYER);
    state.playerContacts = current;
    activateEntries(state, entries);
  }
  const p = state.player;
  if (overlapsSolid(state)) { finish(state, 'dead', DEATH_CAUSE.CRUSH); return state; }
  for (const object of state.objects.values()) {
    if (isSpike(object.type) && spikeHits(p, object)) { finish(state, 'dead', DEATH_CAUSE.SPIKE); return state; }
    if (object.type === TYPES.BUZZSAW && touchesCircle(p, object, BUZZSAW_RADIUS)) { finish(state, 'dead', DEATH_CAUSE.BUZZSAW); return state; }
  }
  for (const id of state.coinsRemaining) {
    const coin = state.objects.get(id);
    if (!touchesCircle(p, coin, COIN_RADIUS)) continue;
    state.coinsRemaining.delete(id);
    delete coin.motion;
    state.events.push({ type: 'coin', id });
  }
  const exit = [...state.objects.values()].find(o => o.type === TYPES.EXIT);
  if (!state.coinsRemaining.size && !exit.motion && overlapArea(p, tileRect(exit)) + EPS >= EXIT_OVERLAP * p.w * p.h) finish(state, 'won');
  return state;
}
