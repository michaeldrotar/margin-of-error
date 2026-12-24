import { TYPES, BUZZSAW_RADIUS, COIN_RADIUS, isSpike, isSpring, isMovable, rotation, brushType, canRotateTile, objectKey, triggerItemKey, destination } from './level.js';
import doodle, { SAG, SAW_HUB } from './doodle.js';
import { overlaps } from './engine.js';
import { spikeTriangles } from './terrain.js';
import { drawHandwriting, layoutHandwriting } from './handwriting.js';
import { LEAD, PAPER, Pencil, massOf } from './pencil.js';
import { Sprites } from './sprites.js';
import { blinking, doorway, flexed, mood, popAge, puffAge, recoil, sinceBounce, sinceLanding, sprung } from './stage.js';

export const CELL = 30;
const GRAPHITE = '#514c51', INK = '#1e1923', RED = '#b6524c', BLUE = '#365f8d';
const COIN_INK = '#8b631f';
const SHEET_TINTS = ['#ad5363', '#3c718a', '#98652d', '#716293', '#42796a', '#9e5840'];
export const sheetTint = index => SHEET_TINTS[index % SHEET_TINTS.length];
const FONT = '"Caveat", "Bradley Hand", "Segoe Print", "Marker Felt", "Comic Sans MS", cursive';
export const handFont = size => `700 ${size}px ${FONT}`;
let paperCache;
const random = seed => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

function pencilLine(ctx, points, color = GRAPHITE, width = 1.5, seed = 1) {
  const rng = random(seed);
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath(); points.forEach(([x, y], i) => { const dx = (rng() - .5) * .9, dy = (rng() - .5) * .9; if (!i) ctx.moveTo(x + dx, y + dy); else ctx.lineTo(x + dx, y + dy); }); ctx.stroke();
}

function layoutHeading(ctx, { name, note }, width, height) {
  const unit = Math.min(width / 960, height / 315);
  const left = Math.max(58, 64 * unit), available = width - left - 20 * unit;
  let baseline = 43 * unit;
  const rows = [];
  ctx.save();
  for (const [text, size, color] of [[name, 40, BLUE], [note, 33, '#485d73']]) {
    if (!text) continue;
    ctx.font = handFont(size * unit); ctx.fillStyle = color;
    const lines = [];
    let line = '';
    for (const word of text.trim().split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(next).width > available) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    lines.push(line);
    for (const text of lines) {
      rows.push({ text, size: size * unit, color, baseline });
      baseline += size * .88 * unit;
    }
  }
  ctx.restore();
  return { unit, left, available, rows, bottom: baseline };
}

function drawPageHeading(ctx, { unit, left, available, rows }) {
  ctx.save();
  ctx.textAlign = 'left';
  ctx.strokeStyle = PAPER; ctx.lineWidth = 4 * unit; ctx.lineJoin = 'round';
  for (const { text, size, color, baseline } of rows) {
    ctx.font = handFont(size); ctx.fillStyle = color;
    ctx.strokeText(text, left, baseline, available);
    ctx.fillText(text, left, baseline, available);
  }
  ctx.restore();
}

function drawPaper(ctx, width, height, header = 0) {
  const w = width * CELL, h = height * CELL;
  if (paperCache?.canvas.width === w && paperCache.canvas.height === h && paperCache.header === header) {
    ctx.drawImage(paperCache.canvas, 0, 0); return;
  }
  const paper = document.createElement('canvas'); paper.width = w; paper.height = h;
  const output = ctx; ctx = paper.getContext('2d');
  ctx.fillStyle = PAPER; ctx.fillRect(0, 0, w, h);
  const rng = random(2033);
  for (let i = 0; i < Math.min(2400, w * h / 350); i++) {
    ctx.fillStyle = rng() < .5 ? '#74644b0a' : '#fffdf549'; ctx.fillRect(rng() * w, rng() * h, 1 + rng() * 2, .8);
  }
  for (let y = Math.max(CELL, header); y < h; y += CELL) {
    ctx.strokeStyle = '#8fa9be4d'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, y + .35); ctx.lineTo(w, y + .35); ctx.stroke();
  }
  pencilLine(ctx, [[46, 0], [46.4, h * .32], [45.8, h * .71], [46, h]], '#d3908769', 1.35, 17);
  for (const y of [h * .16, h * .5, h * .84]) {
    ctx.fillStyle = '#b2a58955'; ctx.beginPath(); ctx.ellipse(13.5, y, 5.4, 5.9, -.1, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#8e816b2b'; ctx.lineWidth = 1; ctx.stroke();
  }
  paperCache = { canvas: paper, header }; output.drawImage(paper, 0, 0);
}

export function drawLayerThumbnail(canvas, level, layer, index) {
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = PAPER; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.scale(canvas.width / level.width, canvas.height / level.height);
  for (const o of layer.objects) {
    if (isSpike(o.type)) drawSpike(ctx, o, RED, null, 1);
    else if (o.type === TYPES.BUZZSAW || o.type === TYPES.COIN) {
      const coin = o.type === TYPES.COIN;
      ctx.fillStyle = coin ? COIN_INK : RED; ctx.beginPath();
      ctx.arc(o.x + .5, o.y + .5, coin ? COIN_RADIUS : BUZZSAW_RADIUS, 0, 2 * Math.PI); ctx.fill();
    } else {
      const mark = o.type !== TYPES.BLOCK;
      ctx.fillStyle = o.type === TYPES.SPAWN ? INK : o.type === TYPES.EXIT ? BLUE : sheetTint(index);
      ctx.fillRect(o.x - (mark ? .3 : 0), o.y - (mark ? .3 : 0), mark ? 1.6 : 1, mark ? 1.6 : 1);
    }
  }
  ctx.fillStyle = RED;
  for (const trigger of layer.triggers) for (const c of trigger.cells) ctx.fillRect(c.x - .2, c.y - .2, 1.4, 1.4);
}

function registrationMarks(ctx, w, h, sheets) {
  for (let i = 0; i < Math.min(sheets, 5); i++) {
    const offset = 16 + i * 4, color = `${sheetTint(i)}90`;
    for (const [x, y] of [[w - offset, offset], [offset, h - offset]]) {
      pencilLine(ctx, [[x - 5, y], [x + 5, y]], color, 1, i + 9);
      pencilLine(ctx, [[x, y - 5], [x, y + 5]], color, 1, i + 6);
    }
  }
}

function drawSpike(ctx, object, fill, outline = '#48444a', scale = CELL, width = 1.05) {
  for (const triangle of spikeTriangles(object.type)) {
    const points = triangle.map(([x, y]) => [(object.x + x) * scale, (object.y + y) * scale]);
    if (fill) {
      ctx.fillStyle = fill; ctx.beginPath();
      points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
      ctx.closePath(); ctx.fill();
    }
    if (outline) pencilLine(ctx, [...points, points[0]], outline, width, object.id);
  }
}

function cellOutline(ctx, x, y, color, dashed = false) {
  ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = 1.6; ctx.setLineDash(dashed ? [4, 3] : []); ctx.strokeRect(x * CELL + 1, y * CELL + 1, CELL - 2, CELL - 2); ctx.restore();
}

function triggerIcon(ctx, x, y, active) {
  ctx.save(); ctx.translate(x * CELL, y * CELL);
  ctx.fillStyle = `#bc554b${active ? '30' : '19'}`; ctx.fillRect(2, 2, CELL - 4, CELL - 4);
  stamp(ctx, 'trigger', REST, { tint: RED }, p => doodle.trigger(p.start(5)));
  ctx.restore();
}

function movementArrow(ctx, from, to) {
  if (from.x === to.x && from.y === to.y) return;
  const x = (from.x + .5) * CELL, y = (from.y + .5) * CELL, tx = (to.x + .5) * CELL, ty = (to.y + .5) * CELL;
  const angle = Math.atan2(ty - y, tx - x);
  ctx.save(); ctx.strokeStyle = `${RED}9a`; ctx.lineWidth = 1.4; ctx.setLineDash([4, 5]); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(tx, ty); ctx.stroke(); ctx.setLineDash([]);
  pencilLine(ctx, [[tx - 9 * Math.cos(angle - .45), ty - 9 * Math.sin(angle - .45)], [tx, ty], [tx - 9 * Math.cos(angle + .45), ty - 9 * Math.sin(angle + .45)]], RED, 1.8, 5); ctx.restore();
}

// ---------- hand-drawn tiles ----------
const REST = { x: 0, y: 0 }, OPEN = doorway(Infinity);
const remember = (cache, limit, key, make) => {
  let value = cache.get(key);
  if (value) cache.delete(key);
  else { value = make(); if (cache.size >= limit) cache.delete(cache.keys().next().value); }
  cache.set(key, value); return value;
};

// A replay can show hundreds of attempts at once, so it stamps them from pictures. Whatever moves is posed in steps
// too fine to notice, which lets every attempt share the same few pictures.
const TAU = Math.PI * 2, WAKE_STEPS = 4;
const snap = (value, step) => Math.round(value / step) * step;
// Splits an endless motion into `steps` poses. The lines are redrawn four times on the way round.
const loop = (angle, steps) => {
  const step = Math.floor((angle / TAU - Math.floor(angle / TAU)) * steps) % steps;
  return { step, angle: step / steps * TAU, frame: Math.floor(step / steps * 4) };
};
const sprites = new Sprites();
function stampSprite(key, box, { frame = 0, tint, paper }, draw, warp) {
  sprites.add(`${key}:${frame}:${tint}`, box, (ctx, x, y) => draw(new Pencil(ctx, { cell: sprites.cell, x, y, frame, boil: doodle.boil, color: tint, paper })), warp);
}

// Runs `draw` with a pencil that works in cells. Marks land on the canvas's own pixels, so the paper grain stays crisp.
// A see-through drawing is finished on a scratch sheet first, so its overlapping marks fade as one.
// In a replay, `key` names the pose so the drawing can be reused.
let scratch;
function sketch(ctx, box, style, draw, key) {
  if (style.posed && key) { stampSprite(key, box, style, draw); return; }
  const { frame = 0, tint, paper } = style;
  const { a, e, f } = ctx.getTransform(), cell = a * CELL, options = { cell, frame, boil: doodle.boil, color: tint, paper };
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (ctx.globalAlpha === 1) draw(new Pencil(ctx, { ...options, x: e, y: f }));
  else {
    const x = Math.floor(e + box.x * cell), y = Math.floor(f + box.y * cell), w = Math.ceil(box.w * cell) + 1, h = Math.ceil(box.h * cell) + 1;
    scratch ??= document.createElement('canvas').getContext('2d');
    if (scratch.canvas.width < w || scratch.canvas.height < h) { scratch.canvas.width = Math.max(w, scratch.canvas.width); scratch.canvas.height = Math.max(h, scratch.canvas.height); }
    scratch.clearRect(0, 0, w, h);
    draw(new Pencil(scratch, { ...options, x: e - x, y: f - y }));
    ctx.drawImage(scratch.canvas, 0, 0, w, h, x, y, w, h);
  }
  ctx.restore();
}

// Draws a still picture once and reuses it. `reach` is how far its marks spread past the `w` by `h` cells at x, y.
const pictures = new Map();
function stamp(ctx, key, { x, y, w = 1, h = 1, reach = .5 }, { frame = 0, tint, paper, posed }, draw) {
  if (posed) {
    stampSprite(key, { x: x - reach, y: y - reach, w: w + 2 * reach, h: h + 2 * reach, still: atRest({ x, y }) }, { frame, tint, paper }, p => p.with(x, y, 0, 1, 1, () => draw(p)));
    return;
  }
  const { a, e, f } = ctx.getTransform(), cell = a * CELL;
  const picture = remember(pictures, 600, `${key}:${cell}:${frame}:${tint}:${paper}`, () => {
    const canvas = document.createElement('canvas'); canvas.width = Math.ceil((w + 2 * reach) * cell); canvas.height = Math.ceil((h + 2 * reach) * cell);
    draw(new Pencil(canvas.getContext('2d'), { cell, x: reach * cell, y: reach * cell, frame, boil: doodle.boil, color: tint, paper }));
    return canvas;
  });
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(picture, Math.round(e + (x - reach) * cell), Math.round(f + (y - reach) * cell)); ctx.restore();
}

// Draws one tile in the cell at the origin. `sway` leans and squashes a tile that is moving, or has just stopped.
function tileArt(p, type, { sway = REST, seed = 1, ...state }) {
  if (Math.abs(sway.x) + Math.abs(sway.y) > .004) return p.with(.5, 1, sway.x * .5, 1 + sway.y * .45, 1 - sway.y * .7, () => p.with(-.5, -1, 0, 1, 1, () => tileArt(p, type, { ...state, seed })));
  p.start(seed);
  if (isSpike(type)) doodle.spike(p, spikeTriangles(type), state);
  else if (isSpring(type)) p.with(.5, .5, rotation(type) * Math.PI / 2, 1, 1, () => p.with(-.5, -.5, 0, 1, 1, () => doodle.spring(p, state.ext ?? 0, state)));
  else if (type === TYPES.EXIT) doodle.door(p, state);
  else if (type === TYPES.COIN) doodle.coin(p, state);
  else if (type === TYPES.BUZZSAW) doodle.saw(p, state.angle ?? .2, state);
  else if (type === TYPES.SPAWN) p.with(.5, 1, 0, 1, 1, () => blobArt(p, state));
}
function blobArt(p, { facing = 1, vx = 0, sway, ...pose }) {
  p.start(7);
  p.with(0, 0, 0, facing, 1, () => doodle.blob(p, { vx: vx * facing, vy: 0, grounded: true, run: 0, t: 0, blink: false, ...pose,
    ...(sway && { sway: { x: sway.x * facing, y: sway.y }, sit: sway.sit }) }));
}

const cellName = ({ x, y }) => `${x},${y}`;
const atRest = ({ x, y }) => Number.isInteger(x) && Number.isInteger(y);
// Every resting block on the page is one shape on one sheet, so no seam can reveal a concealed trap.
const SPILL = .2, grounds = new Map();
function groundSheet(ctx, cells, { frame = 0, tint, paper }) {
  const { a } = ctx.getTransform(), cell = a * CELL, filled = new Set(cells.map(cellName));
  return remember(grounds, 16, `${cell}:${frame}:${tint}:${paper}:${[...filled].join(' ')}`, () => {
    const xs = cells.map(c => c.x), ys = cells.map(c => c.y), x = Math.min(...xs) - SPILL, y = Math.min(...ys) - SPILL;
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil((Math.max(...xs) + 1 + SPILL - x) * cell); canvas.height = Math.ceil((Math.max(...ys) + 1 + SPILL - y) * cell);
    const unique = [...new Map(cells.map(c => [cellName(c), { x: c.x, y: c.y }])).values()];
    doodle.blocks(new Pencil(canvas.getContext('2d'), { cell, x: -x * cell, y: -y * cell, frame, boil: doodle.boil, color: tint, paper }), massOf(unique));
    return { canvas, x, y, filled };
  });
}
// Copies one layer's blocks from the sheet, cutting along whole pixels where they meet another layer's.
function drawGround(ctx, { canvas, x, y, filled }, cells) {
  const { a, e, f } = ctx.getTransform(), cell = a * CELL, left = Math.round(e + x * cell), top = Math.round(f + y * cell);
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (new Set(cells.map(cellName)).size < filled.size) {
    ctx.beginPath();
    for (const c of cells) {
      const edge = (dx, dy) => filled.has(`${c.x + dx},${c.y + dy}`) ? 0 : SPILL;
      const [x0, x1] = [c.x - edge(-1, 0), c.x + 1 + edge(1, 0)].map(v => left + Math.round((v - x) * cell));
      const [y0, y1] = [c.y - edge(0, -1), c.y + 1 + edge(0, 1)].map(v => top + Math.round((v - y) * cell));
      ctx.rect(x0, y0, x1 - x0, y1 - y0);
    }
    ctx.clip();
  }
  ctx.drawImage(canvas, left, top); ctx.restore();
}

// Tiles that share a motion move as one drawing.
function convoys(list, moodOf) {
  const groups = new Map();
  for (const o of list) {
    const home = o.home ?? { x: Math.floor(o.x), y: Math.floor(o.y) }, off = { x: o.x - home.x, y: o.y - home.y };
    const key = `${off.x.toFixed(3)},${off.y.toFixed(3)},${moodOf(o).wake > 0}`;
    if (!groups.has(key)) groups.set(key, { off, first: o, cells: [] });
    groups.get(key).cells.push({ ...home, id: o.id });
  }
  return groups.values();
}

function drawBlocks(ctx, blocks, style, moodOf, ground) {
  // Blocks on an attempt's own sheet are few, and a ground sheet for each attempt would be too many.
  const still = style.posed && style.tint !== LEAD ? [] : blocks.filter(o => atRest(o) && !moodOf(o).wake);
  if (still.length) {
    if (style.posed) sprites.flush();
    drawGround(ctx, ground ?? groundSheet(ctx, still, style), still);
  }
  for (const { off, first, cells } of convoys(blocks.filter(o => !still.includes(o)), moodOf)) {
    const xs = cells.map(c => c.x), ys = cells.map(c => c.y), left = Math.min(...xs), top = Math.min(...ys), right = Math.max(...xs) + 1, bottom = Math.max(...ys) + 1;
    const { sway = REST, ...state } = moodOf(first), x = (left + right) / 2;
    sketch(ctx, { x: left + off.x - .5, y: top + off.y - .5, w: right - left + 1, h: bottom - top + 1, still: atRest(off) }, style, p => {
      p.with(x + off.x, bottom + off.y, sway.x * .12, 1 + sway.y * .12, 1 - sway.y * .22, () => p.with(-x, -bottom, 0, 1, 1, () => doodle.blocks(p, massOf(cells), state)));
    }, `blocks:${cells.map(cellName).join(' ')}:${state.wake}`);
  }
}

// How fast a waking plank bobs. Its wings beat twice as fast.
const FLAP = 8.5;
// Neighbouring one-way tiles are one plank. Returns how far the blob's plank bends under it.
function drawLedges(ctx, ledges, style, moodOf, { stage, player, clock = 0 }) {
  let ride = 0, moving = style;
  const flap = loop(clock * FLAP, 24);
  if (style.posed) { clock = flap.angle / FLAP; moving = { ...style, frame: flap.frame }; }
  for (const { off, cells } of convoys(ledges, moodOf)) {
    cells.sort((a, b) => a.y - b.y || a.x - b.x);
    for (let i = 0; i < cells.length;) {
      let n = 1; while (cells[i + n]?.y === cells[i].y && cells[i + n].x === cells[i].x + n) n++;
      const plank = cells.slice(i, i += n), { x, y } = plank[0], ids = plank.map(c => c.id), at = { x: x + off.x, y: y + off.y };
      const { wake, sway = REST } = moodOf(ledges.find(o => o.id === ids[0])), seed = x * 7 + y, bend = stage ? flexed(sinceLanding(stage, ids)) * Math.min(1, .4 + n / 5) : 0;
      if (stage && ids.includes(stage.perch)) ride = bend * SAG * Math.sin(Math.max(0, Math.min(1, (player.x + player.w / 2 - at.x) / n)) * Math.PI);
      if (!wake && !bend) stamp(ctx, `plank:${n}:${seed % 4}`, { ...at, w: n, ...(style.posed && { h: .4, reach: .15 }) }, style, p => doodle.platform(p, 0, 0, n, 0, { seed: seed % 4 }));
      else sketch(ctx, { x: at.x - .8, y: at.y - .9, w: n + 1.6, h: 1.65 }, moving, p => p.with(at.x + n / 2, at.y, sway.x * .25, 1, 1, () => doodle.platform(p, -n / 2, 0, n, bend + .25 * wake * Math.sin(clock * FLAP), { wake, t: clock, seed: seed % 4 })),
        `ledge:${n}:${seed % 4}:${wake}:${flap.step}`);
    }
  }
  return ride;
}

// `tint` recolours the pencil and `paper` whatever it leaves blank. A `stage` acts out a playtest.
function drawObjects(ctx, list, { edit = false, frame = 0, tint = LEAD, paper = PAPER, clock = 0, doorLocked, ground, stage, game, leaving, posed } = {}) {
  const style = { frame, tint, paper, posed }, known = new Map();
  const moodOf = o => { if (!known.has(o)) known.set(o, stage ? mood(stage, game, o) : { wake: posed ? snap(o.wake ?? 0, 1 / WAKE_STEPS) : o.wake ?? 0 }); return known.get(o); };
  const blocks = list.filter(o => o.type === TYPES.BLOCK), ledges = list.filter(o => o.type === TYPES.ONE_WAY);
  if (blocks.length) drawBlocks(ctx, blocks, style, moodOf, ground);
  const ride = ledges.length ? drawLedges(ctx, ledges, style, moodOf, { stage, player: game?.player, clock }) : 0;
  for (const o of list) {
    const { type, x, y, id } = o;
    if (type === TYPES.BLOCK || type === TYPES.ONE_WAY) continue;
    if (type === TYPES.SPAWN) {
      if (!edit) continue;
      ctx.save(); ctx.globalAlpha *= .72; stamp(ctx, 'blob', o, style, p => tileArt(p, type, {})); ctx.restore();
      cellOutline(ctx, x, y, BLUE, true); continue;
    }
    const state = moodOf(o), seed = id % 4;
    let live = state.wake > 0 || Math.abs(state.sway?.x ?? 0) + Math.abs(state.sway?.y ?? 0) > .004, kind = type;
    if (posed && type === TYPES.BUZZSAW) { stampSaw(o, seed, .2 + clock * 7, style); continue; }
    if (type === TYPES.BUZZSAW) { state.angle = .2 + clock * 7; live ||= stage || clock; }
    else if (type === TYPES.COIN) {
      state.spin = clock && clock * 2.6 + home(o).x; live ||= clock;
      if (posed) { const turn = loop(state.spin, 48); state.spin = turn.angle; kind = `coin${turn.step}`; }
    }
    else if (isSpring(type) && stage) { const since = sinceBounce(stage, id); if (since < .95) { Object.assign(state, sprung(since)); live = true; } }
    else if (type === TYPES.EXIT && !edit) {
      if (stage) {
        const { sway: lag = REST } = state, door = doorway(stage.unlocked === null ? -1 : stage.time - stage.unlocked, leaving);
        Object.assign(state, door, { sway: { x: lag.x + door.sway.x, y: lag.y + door.sway.y } }); live = true;
      } else if (doorLocked) { state.locked = true; kind = 'locked'; }
      else { Object.assign(state, OPEN); kind = 'open'; }
    }
    if (posed) stamp(ctx, `${kind}:${seed}:${state.wake}`, o, style, p => tileArt(p, type, { ...state, seed }));
    else if (live) sketch(ctx, { x: x - .7, y: y - .7, w: 2.4, h: 2.4 }, style, p => p.with(x, y, 0, 1, 1, () => tileArt(p, type, { ...state, seed })));
    else stamp(ctx, `${kind}:${seed}`, o, style, p => tileArt(p, type, { ...state, seed }));
  }
  return ride;
}
const home = o => o.home ?? o;
// A saw's blade turns under its face, so a replay keeps one picture of each and leaves a hole in the blade for the face.
function stampSaw({ x, y }, seed, angle, style) {
  const box = { x: x - .1, y: y - .1, w: 1.2, h: 1.2 }, part = (name, turn, draw) => stampSprite(`${name}:${seed}`, box, style, p => p.start(seed).with(x + .5, y + .5, 0, 1, 1, () => draw(p)),
    { x: x + .5, y: y + .5, by: [Math.cos(turn), Math.sin(turn), -Math.sin(turn), Math.cos(turn)] });
  part('blade', angle, p => { doodle.sawBlade(p); p.cut(SAW_HUB); });
  part('face', doodle.sawTilt(angle), p => doodle.sawFace(p, 0));
}

// Before anything moves, a tile buried under a block is left out, so not even a stray mark gives it away.
function withoutBuried(layers) {
  const above = new Set();
  return layers.toReversed().map(list => {
    const seen = list.filter(o => o.type === TYPES.BLOCK || !atRest(o) || o.motion || !above.has(cellName(o)));
    for (const o of list) if (o.type === TYPES.BLOCK && atRest(o) && !o.motion) above.add(cellName(o));
    return seen;
  }).reverse();
}

function drawBlob(ctx, { x, y, w, h, ...pose }, style = {}) {
  sketch(ctx, { x: x + w / 2 - 1.2, y: y + h - 1.6, w: 2.4, h: 2 }, style, p => p.with(x + w / 2, y + h, 0, 1, 1, () => blobArt(p, pose)));
}
// The blob rides a ledge while it bounces, and slips into the door once the page is won.
function drawPlayer(ctx, { player: { x, y, w, h, facing, vx, vy, grounded }, objects }, { frame, stage, ride, leaving, clock }) {
  const pose = { x, y: y + ride, w, h, facing, vx, vy, grounded: grounded || vy === 0, t: clock, blink: blinking(clock) };
  if (!stage) return drawBlob(ctx, pose, { frame });
  Object.assign(pose, { grounded: grounded || stage.time < .1, run: stage.run, sway: stage.body });
  const gone = Math.max(0, Math.min(1, leaving / .32));
  if (gone === 1) return;
  if (gone) {
    const door = [...objects.values()].find(o => o.type === TYPES.EXIT), size = 1 - gone * .45;
    const at = { x: x + w / 2 + (door.x + .5 - x - w / 2) * gone, y: y + h };
    sketch(ctx, REST, { frame }, p => p.faded(1 - gone ** 3, () => p.with(at.x, at.y, 0, size, size, () => blobArt(p, { ...pose, vx: 3 * facing, run: stage.run + gone }))));
  } else drawBlob(ctx, pose, { frame });
}
// Attempts share pictures of a ghost posed in steps. Its lean, squash and facing bend the picture, so they stay smooth.
const STRIDE = 1.5, TALL = .69, WINCE = .25;
function stampGhost({ x, y, w, h, facing, vx, vy, grounded, run, sway }, tint) {
  const walking = grounded && Math.abs(vx) > .5, motion = loop(walking ? run / STRIDE * TAU : 0, 12);
  const sit = snap(sway.sit, .5), crouch = sway.y > .2 ? WINCE : 0, lean = sway.x * (1 - .7 * sway.sit), foot = { x: x + w / 2, y: y + h };
  const pose = { grounded, vx: snap(vx * facing, 2.25), vy: grounded ? 0 : snap(vy, 3), run: motion.angle / TAU * STRIDE, t: 0,
    sway: { x: 0, y: crouch, sit } };
  const wide = (1 + sway.y * .7) / (1 + crouch * .7), tall = (1 - sway.y) / (1 - crouch);
  stampSprite(`ghost:${grounded}:${pose.vx}:${pose.vy}:${motion.step}:${sit}:${crouch}`, { x: foot.x - .66, y: foot.y - 1.1, w: 1.32, h: 1.45 }, { frame: motion.frame, tint },
    p => p.with(foot.x, foot.y, 0, 1, 1, () => blobArt(p, pose)), { ...foot, by: [facing * wide, 0, -lean / TALL * tall, tall] });
}
// Dried ink never changes, so each replay splat joins one running picture of them all.
let driedInk;
function drawStains(ctx, stains) {
  if (!stains.length) return;
  const { a, e, f } = ctx.getTransform(), { width, height } = ctx.canvas;
  if (!driedInk || driedInk.scale !== a || driedInk.canvas.width !== width || driedInk.canvas.height !== height ||
      stains.reduce((count, stain) => count + driedInk.dried.has(stain), 0) < driedInk.dried.size) {
    const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
    driedInk = { canvas, scale: a, dried: new Set(), ink: canvas.getContext('2d') };
    driedInk.ink.setTransform(a, 0, 0, a, 0, 0); driedInk.ink.globalAlpha = .52;
  }
  for (const stain of stains) if (!driedInk.dried.has(stain)) { drawSplat(driedInk.ink, stain, { tint: sheetTint(stain.index) }); driedInk.dried.add(stain); }
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(driedInk.canvas, Math.round(e), Math.round(f)); ctx.restore();
}
function drawSplat(ctx, { x, y, seed, age = 9 }, style = {}) {
  sketch(ctx, { x: x - 2.1, y: y - 2.1, w: 4.2, h: 4.2 }, style, p => p.with(x, y, 0, 1, 1, () => doodle.splat(p, Math.max(.04, age), seed)));
}

// Traces one outline around an item's cells, so a selected group reads as one shape and separate items keep their own boxes.
function itemOutline(ctx, cells, color, inset = 2) {
  const unique = new Map(cells.map(cell => [`${cell.x},${cell.y}`, cell])), has = (x, y) => unique.has(`${x},${y}`), half = CELL / 2;
  ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = 1.6; ctx.lineCap = 'square'; ctx.beginPath();
  for (const { x, y } of unique.values()) for (const [nx, ny] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
    if (has(x + nx, y + ny)) continue;
    // Each edge stops short at an outer corner, reaches past an inner corner and runs straight into a neighbor's edge.
    const reach = side => {
      const ax = x - side * ny, ay = y + side * nx;
      return !has(ax, ay) ? half - inset : has(ax + nx, ay + ny) ? half + inset : half;
    };
    const cx = (x + .5) * CELL + nx * (half - inset), cy = (y + .5) * CELL + ny * (half - inset);
    ctx.moveTo(cx + ny * reach(-1), cy - nx * reach(-1));
    ctx.lineTo(cx - ny * reach(1), cy + nx * reach(1));
  }
  ctx.stroke(); ctx.restore();
}

const SELECTED = { wash: '#dfeef8da', fill: '#8db9d6', ink: BLUE }, IN_THE_WAY = { wash: '#f8e0dbf0', fill: '#e2a199', ink: RED };
const ACTIVE_TRIGGER = { wash: '#f4d6cedb', fill: '#e2a199', ink: RED };
// Highlighted shapes draw above everything else in their cells so they read through any stack.
function drawSelection(ctx, tiles, triggerCells, { wash, fill, ink } = SELECTED) {
  if (!tiles.length && !triggerCells.length) return;
  const cells = new Map(), items = new Map();
  for (const cell of [...tiles, ...triggerCells]) {
    cells.set(`${cell.x},${cell.y}`, cell);
    const key = cell.trigger ? triggerItemKey(cell.trigger) : objectKey(cell.group);
    items.set(key, [...items.get(key) ?? [], cell]);
  }
  ctx.save();
  ctx.fillStyle = wash;
  for (const { x, y } of cells.values()) ctx.fillRect(x * CELL, y * CELL, CELL, CELL);
  drawObjects(ctx, tiles, { edit: true, tint: ink, paper: fill });
  for (const { x, y } of triggerCells) triggerIcon(ctx, x, y, true);
  for (const itemCells of items.values()) itemOutline(ctx, itemCells, ink);
  ctx.restore();
}

// Icons get a heavier hand and tighter framing than the tiles, so they hold up at button size. `time` animates them.
const ICON_VIEWS = new Map([[TYPES.COIN, [1.35, 0]], [TYPES.SMALL_SPIKE_UP, [1.1, -.24]], [TYPES.SPIKE_LINE_UP, [.96, -.24]], [TYPES.ONE_WAY, [.92, .36]], [TYPES.SPRING, [.94, -.12]], [TYPES.SPAWN, [1.2, -.12]]]);
export function drawBrushIcon(canvas, type, time) {
  const size = canvas.width, live = time !== undefined, now = time ?? 0, turn = canRotateTile(type) ? rotation(type) * Math.PI / 2 : 0;
  const [zoom, drop] = ICON_VIEWS.get(brushType(type)) ?? [.9, 0], dx = -Math.sin(turn) * drop, dy = Math.cos(turn) * drop;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);
  const p = new Pencil(ctx, { cell: size * zoom, x: size * (.5 - zoom / 2 + dx * zoom), y: size * (.5 - zoom / 2 + dy * zoom), frame: live ? Math.floor(now * doodle.fps) % 4 : 0, boil: doodle.boil, bold: 1.45 / zoom });
  p.start(5);
  if (type === 'trigger') { p.color = RED; doodle.trigger(p, live ? .5 + .5 * Math.sin(now * 6) : 0); }
  else if (type === TYPES.BLOCK) doodle.blocks(p, massOf([REST]), live ? { wake: Math.min(1, now / .1), look: { x: Math.cos(now * 3) * 2, y: 0 } } : {});
  else if (type === TYPES.ONE_WAY) doodle.platform(p, 0, 0, 1, live ? flexed(now % 1.1) : 0);
  else tileArt(p, type, {
    seed: 5, angle: .2 + now * 7, spin: now * 3, open: live ? .5 - .5 * Math.cos(now * 3) : 0,
    ...(isSpring(type) && { ...(live && sprung(now % 1)), ext: .15 + (live ? recoil(now % 1) * .5 : 0) }),
    ...(isSpike(type) && live && { wake: Math.min(1, now / .1), look: { x: Math.cos(now * 3) * 2, y: 0 } }),
    ...(type === TYPES.SPAWN && { t: now, vx: live ? 4 : 0, run: now * 4 }),
  });
}

const spot = ({ x, y }) => x * 8192 + y;
function drawReplayLayer(ctx, objects, recap, style) {
  const winner = recap.sheetCount - 1;
  const base = [], divergent = [], sheets = [];
  for (const object of objects) {
    const poses = recap.terrain.get(object.id);
    if (!poses) {
      base.push(object);
      continue;
    }
    const primary = poses.get(winner) ?? object;
    const seen = new Set([spot(primary)]);
    const show = (index, position) => {
      const key = spot(position);
      if (index >= winner || seen.has(key)) return;
      seen.add(key);
      (sheets[index] ??= []).push({ id: object.id, type: object.type, home: object, x: position.x, y: position.y, wake: position.wake });
    };
    // An attempt without a pose left this object at home. The first of them shows it there.
    let atHome = 0;
    while (poses.has(atHome)) atHome++;
    for (const [index, position] of poses) {
      if (index > atHome) { show(atHome, object); atHome = Infinity; }
      show(index, position);
    }
    show(atHome, object);
    (seen.size > 1 ? divergent : base).push({ ...object, home: object, ...primary });
  }
  ctx.globalAlpha = .55;
  drawObjects(ctx, base, style);
  ctx.globalAlpha = .30;
  drawObjects(ctx, divergent, style);
  ctx.globalAlpha = .53;
  sheets.forEach((tiles, index) => drawObjects(ctx, tiles, { ...style, tint: sheetTint(index) }));
}

function drawReaction(ctx, { cause, x, y, writing, inkTime, index }, width, height, occupied) {
  const scale = cause ? 1.6 : 1.45;
  const wordWidth = writing.width * scale;
  const anchor = x * CELL;
  const sides = [anchor + 17, anchor - wordWidth - 17];
  if (anchor + wordWidth + 32 >= width) sides.reverse();
  const candidates = [0, -48, 48, -96, 96].flatMap(offset => sides.map(beside => {
    const left = Math.max(14, Math.min(width - wordWidth - 14, beside));
    const baseline = Math.max(42, Math.min(height - 19, y * CELL - 19 + offset));
    const box = { x: left - 4, y: baseline - 40, w: wordWidth + 8, h: 54 };
    return { left, baseline, box };
  }));
  const { left, baseline, box } = candidates.find(option => !occupied.some(other => overlaps(other, option.box))) ?? candidates[0];
  occupied.push(box);
  ctx.save();
  ctx.translate(left, baseline);
  ctx.rotate(index % 2 ? .06 : -.09);
  ctx.scale(scale, scale);
  drawHandwriting(ctx, writing, inkTime, sheetTint(index), PAPER);
  ctx.restore();
}

const ENDING_WORDS = {
  'watch-replay': layoutHandwriting('Replay'),
  'skip-replay': layoutHandwriting('Skip'),
  'retry-level': layoutHandwriting('Try again'),
  'open-map': layoutHandwriting('To the map'),
  'next-map': layoutHandwriting('Next map'),
  'open-list': layoutHandwriting('To the list'),
};

// `onward` leaves room for what comes after the level, such as `next-map`.
export function endingLayout(level, displayWidth, { onward } = {}) {
  const width = level.width * CELL, height = level.height * CELL;
  const unit = Math.min(width / 820, height / 154);
  const touchHeight = Math.min(height * .42, 44 * width / Math.max(1, displayWidth));
  const primary = { x: width - 221 * unit, y: 14 * unit, w: 194 * unit, h: Math.max(56 * unit, touchHeight) };
  const secondary = { ...primary, y: primary.y + primary.h + 3 * unit, h: Math.max(47 * unit, touchHeight) };
  const third = { ...secondary, y: secondary.y + secondary.h + 3 * unit };
  const stamp = { x: width * .46 - 121 * unit, y: 17 * unit, w: 242 * unit, h: 74 * unit };
  return {
    width, height, unit, stamp,
    staple: { x: 17 * unit, y: 17 * unit, w: 66 * unit, h: 32 * unit },
    actions: { 'watch-replay': primary, 'skip-replay': primary, 'retry-level': secondary, ...(onward && { [onward]: third }) },
  };
}

function firstTryStars(ctx, ink, progress) {
  for (const x of [-91, 91]) {
    const star = Array.from({ length: 11 }, (_, i) => {
      const angle = i * Math.PI / 5 - Math.PI / 2;
      const radius = i % 2 ? 3.5 : 8;
      return [x + Math.cos(angle) * radius, -13 + Math.sin(angle) * radius];
    });
    pencilLine(ctx, star, ink, 1.85, x + 100);
  }
  const burst = Math.min(1, (progress - .42) / .43);
  if (burst < 1) {
    ctx.save();
    ctx.globalAlpha *= 1 - burst;
    for (const side of [-1, 1]) for (const y of [-20, 1, 22]) {
      const x = side * (126 + 13 * burst);
      pencilLine(ctx, [[x, y], [x + side * 10, y * 1.3]], ink, 2.4, y + 26);
    }
    ctx.restore();
  }
}

function stampPage(ctx, box, unit, progress, tries) {
  const firstTry = tries === 1, ink = firstTry ? '#98651e' : '#a6453e';
  ctx.save();
  ctx.translate(box.x + box.w / 2, box.y + box.h / 2);
  ctx.scale(unit, unit);
  ctx.rotate(-.105);
  if (progress >= .42) {
    const impact = Math.max(0, 1 - (progress - .42) / .22);
    ctx.save();
    ctx.scale(1 + .06 * impact, 1 - .1 * impact);
    ctx.globalAlpha = .89;
    pencilLine(ctx, [[-120,-30],[-42,-31],[49,-30],[120,-31],[119,29],[30,30],[-63,29],[-120,30],[-120,-30]], ink, 3.7, 21);
    pencilLine(ctx, [[-114,-25],[114,-25],[113,24],[-113,24],[-114,-25]], `${ink}83`, 1.15, 87);
    ctx.font = 'bold 25px ui-monospace, monospace';
    ctx.textAlign = 'center'; ctx.fillStyle = ink; ctx.fillText(firstTry ? 'FIRST TRY!' : 'PAGE COMPLETE', 0, -4);
    pencilLine(ctx, [[-105,2],[105,2]], `${ink}8a`, 1.15, 24);
    ctx.font = 'bold 15px ui-monospace, monospace';
    ctx.fillText(firstTry ? 'PAGE COMPLETE' : `${tries} TRIES`, 0, 19);
    if (firstTry) firstTryStars(ctx, ink, progress);
    const wear = random(624);
    ctx.fillStyle = '#f7f0db70';
    for (let i = 0; i < 150; i++) ctx.fillRect(wear() * 241 - 120, wear() * 62 - 31, .5 + wear() * 3, .7);
    ctx.fillStyle = `${ink}58`;
    for (let i = 0; i < 8; i++) {
      const x = i % 2 ? -122 - wear() * 11 : 122 + wear() * 13;
      ctx.fillRect(x, wear() * 56 - 28, 1 + wear() * 2, 1 + wear() * 1.6);
    }
    ctx.restore();
  }
  if (progress < .93) {
    const lift = Math.max(0, (progress - .5) / .43);
    const distance = 1 - Math.min(1, progress / .42) ** 2 + lift ** 2;
    ctx.fillStyle = `rgba(53,34,34,${.22 * (1 - lift)})`;
    ctx.beginPath(); ctx.ellipse(5 + distance * 26, 7 + distance * 21, 126, 31 + distance * 12, 0, 0, 2 * Math.PI); ctx.fill();
    ctx.translate(-24 * distance, -49 * distance);
    ctx.scale(1 + .22 * distance, 1 + .22 * distance);
    ctx.globalAlpha = Math.min(1, .3 + 5 * progress) * (1 - lift ** 2);
    ctx.fillStyle = '#563b39'; ctx.beginPath(); ctx.roundRect(-125, -18, 250, 53, 5); ctx.fill();
    ctx.fillStyle = '#a47b60'; ctx.beginPath(); ctx.roundRect(-124, -24, 248, 49, 5); ctx.fill();
    pencilLine(ctx, [[-119,18],[-39,17],[23,19],[113,17]], '#c39973', 1.8, 44);
    ctx.fillStyle = '#503d38'; ctx.beginPath(); ctx.ellipse(0, -.5, 30, 17, 0, 0, 2 * Math.PI); ctx.fill();
    ctx.fillStyle = '#765949'; ctx.beginPath(); ctx.ellipse(-3, -5, 26, 14, 0, 0, 2 * Math.PI); ctx.fill();
  }
  ctx.restore();
}

function staplePages(ctx, box, unit, progress) {
  if (progress === 0) return;
  ctx.save();
  ctx.translate(box.x + box.w * .4, box.y + box.h / 2);
  ctx.rotate(-.44);
  ctx.scale(unit, unit);
  if (progress >= .51) {
    pencilLine(ctx, [[-14,2],[-12,0],[11,0],[14,2]], '#565557', 4.8, 672);
    pencilLine(ctx, [[-12,-.5],[0,-1.3],[12,-.8]], '#e3e5dd', 2, 672);
  }
  if (progress < 1) {
    const leave = Math.max(0, (progress - .55) / .45);
    const distance = (1 - Math.min(1, progress / .5)) ** 2 + leave ** 2;
    ctx.translate(-58 * distance, -29 * distance);
    ctx.rotate(-.12 * distance);
    ctx.globalAlpha = Math.min(1, progress * 9) * (1 - leave ** 2);
    ctx.fillStyle = '#363840'; ctx.beginPath(); ctx.roundRect(-38, -5, 79, 14, [4, 8, 4, 4]); ctx.fill();
    ctx.translate(0, -9 * distance);
    ctx.fillStyle = '#43515b'; ctx.beginPath(); ctx.roundRect(-37, -17, 76, 15, [4, 9, 5, 3]); ctx.fill();
    pencilLine(ctx, [[-29,-14],[4,-15],[28,-14]], '#829197', 1.6, 86);
  }
  ctx.restore();
}

function drawEndingAction(ctx, id, box, unit, progress, circle) {
  const writing = ENDING_WORDS[id], primary = id === 'watch-replay';
  const skip = id === 'skip-replay', color = skip ? '#4f4c52' : '#315778';
  const scale = (skip ? 1.44 : 2.05) * unit;
  ctx.save();
  ctx.translate(box.x + box.w / 2, box.y + box.h / 2);
  ctx.rotate(primary ? -.073 : -.043);
  ctx.save();
  ctx.translate(-writing.width * scale / 2, 8 * unit);
  ctx.scale(scale, scale);
  drawHandwriting(ctx, writing, progress * writing.duration, color, PAPER);
  ctx.restore();
  if (primary && progress === 1) {
    const x = writing.width * scale / 2 + 13 * unit;
    pencilLine(ctx, [[x,2*unit],[x+9*unit,2*unit],[x+13*unit,-3*unit],[x+11*unit,-10*unit],[x,-11*unit],[x+5*unit,-6*unit]], '#315778', 2 * unit, 55);
  } else if (progress === 1) {
    pencilLine(ctx, [[-writing.width * scale * .47,17*unit],[0,16*unit],[writing.width * scale * .51,17*unit]], color, 1.1 * unit, 85);
  }
  if (circle > 0) {
    const rx = writing.width * scale / 2 + (primary ? 25 : 16) * unit;
    const ry = (primary ? 24 : 19) * unit;
    const points = Array.from({ length: 43 }, (_, i) => {
      const t = i / 42 * circle, angle = -.77 + t * 6.65;
      const ripple = 1 + .04 * Math.sin(angle * 4);
      return [Math.cos(angle) * rx * ripple + (primary ? 8 : 0) * unit, Math.sin(angle) * ry * ripple - 3 * unit];
    });
    pencilLine(ctx, points, '#315778', 2.1 * unit, 99);
  }
  ctx.restore();
}

export function drawPage(ctx, level, options = {}) {
  const { mode = 'edit', game, hidden = new Set(), selected = new Set(), activeLayer, layerView, trigger, triggerTool, showPath,
    drag, draggingTargets, hover, connectionOutline, brushPreview, marquee, inTheWay = [], suggested = [], deathStain, stage, leaving = -1, recap, ending, behindBlob, animationTime = 0,
    view = { x: 0, y: 0, width: level.width, height: level.height } } = options;
  const playing = mode === 'play', light = !playing && layerView === 'light';
  const frame = Math.floor(animationTime * doodle.fps) % 4;
  const w = level.width * CELL, h = level.height * CELL, scale = ctx.canvas.width / (view.width * CELL);
  ctx.setTransform(scale, 0, 0, scale, -view.x * CELL * scale, -view.y * CELL * scale); ctx.save();
  if (playing) { ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.clip(); }
  if (ending) {
    const thud = ending.stamp >= .42 ? Math.max(0, 1 - (ending.stamp - .42) / .29) : 0;
    const snap = ending.staple >= .51 ? Math.max(0, 1 - (ending.staple - .51) / .22) : 0;
    ctx.translate(0, ending.layout.unit * (2 * thud + snap));
  }
  const heading = layoutHeading(ctx, level, w, h);
  const left = view.x * CELL, top = view.y * CELL, right = left + view.width * CELL, bottom = top + view.height * CELL;
  if (!playing) { ctx.fillStyle = '#ded8cc'; ctx.fillRect(left, top, right - left, bottom - top); }
  drawPaper(ctx, level.width, level.height, playing ? Math.ceil(heading.bottom / CELL) * CELL : 0);
  if (!playing) {
    ctx.strokeStyle = '#5c677326'; ctx.lineWidth = .65; ctx.beginPath();
    for (let x = left + CELL; x < right; x += CELL) { ctx.moveTo(x, top); ctx.lineTo(x, bottom); }
    for (let y = top + CELL; y < bottom; y += CELL) { ctx.moveTo(left, y); ctx.lineTo(right, y); }
    ctx.stroke();
    ctx.strokeStyle = '#8b7b69'; ctx.lineWidth = 1.3; ctx.strokeRect(0, 0, w, h);
  }
  if (light || recap) { ctx.fillStyle = '#fffdf34d'; ctx.fillRect(0, 0, w, h); }
  const coinVisible = object => object.type !== TYPES.COIN || (recap ? !recap.collectedCoins.has(object.id) : game.coinsRemaining.has(object.id));
  const doorLocked = playing && (recap
    ? level.layers.some(layer => layer.objects.some(o => o.type === TYPES.COIN && coinVisible(o))) : game.coinsRemaining.size > 0);
  const offsetTile = (tile, position, offset) => ({ ...tile, x: position.x + (offset?.x ?? 0), y: position.y + (offset?.y ?? 0) });
  const authored = tile => offsetTile(tile, tile, !draggingTargets && selected.has(objectKey(tile.group)) ? drag : null);
  const sheets = level.layers.filter(layer => playing || !hidden.has(layer.id)), style = { edit: !playing, frame, clock: animationTime, doorLocked, stage, game, leaving };
  let lists = sheets.map(({ objects }) => recap ? objects.filter(coinVisible)
    : playing ? objects.filter(coinVisible).map(o => ({ ...game.objects.get(o.id), home: o })) : objects.map(authored));
  if (playing && !recap) lists = withoutBuried(lists);
  if (!light && !recap) {
    const still = lists.flat().filter(o => o.type === TYPES.BLOCK && atRest(o) && !(stage ? mood(stage, game, o).wake : o.wake));
    if (still.length) style.ground = groundSheet(ctx, still, style);
  }
  if (recap) { style.posed = true; sprites.begin(ctx, CELL); }
  else if (sprites.sheets.length) { sprites.clear(); driedInk = undefined; }
  let ride = 0;
  for (const [row, layer] of sheets.entries()) {
    ctx.save();
    if (recap) drawReplayLayer(ctx, lists[row], recap, style);
    else {
      if (light) ctx.globalAlpha = layer.id === activeLayer ? .60 : .27;
      ride += drawObjects(ctx, lists[row], light ? { ...style, tint: sheetTint(level.layers.indexOf(layer)) } : style);
    }
    ctx.restore();
    if (!playing) for (const t of layer.triggers) {
      const chosen = selected.has(triggerItemKey(t));
      const offset = !draggingTargets && chosen ? drag : null;
      for (const c of t.cells) triggerIcon(ctx, c.x + (offset?.x ?? 0), c.y + (offset?.y ?? 0), chosen || trigger?.id === t.id);
    }
  }
  if (recap) sprites.flush();
  if (!ending) drawPageHeading(ctx, heading);
  if (playing) {
    if (recap) {
      drawStains(ctx, recap.stains);
      ctx.save(); ctx.globalAlpha = .49;
      for (const ghost of recap.ghosts) if (!ghost.won) stampGhost(ghost, sheetTint(ghost.index));
      ctx.restore(); sprites.flush();
      for (const ghost of recap.ghosts) if (ghost.won) drawBlob(ctx, ghost, { frame });
      const { layout } = ending;
      const occupied = [layout.stamp, layout.staple, ...Object.values(layout.actions)];
      for (const reaction of recap.reactions) drawReaction(ctx, reaction, w, h, occupied);
    } else {
      for (const pop of stage?.pops ?? []) sketch(ctx, REST, { frame }, p => p.with(pop.x, pop.y, 0, 1, 1, () => tileArt(p, TYPES.COIN, { seed: pop.id % 4, pop: popAge(stage, pop) })));
      for (const puff of stage?.puffs ?? []) sketch(ctx, REST, { frame }, p => p.with(puff.x, puff.y, 0, 1, 1, () => doodle.puff(p, puffAge(stage, puff), { seed: puff.at * 50, power: puff.power })));
      if (behindBlob) { ctx.save(); behindBlob(); ctx.restore(); }
      if (deathStain) drawSplat(ctx, deathStain, { frame });
      else if (game.status !== 'dead') drawPlayer(ctx, game, { frame, stage, ride, leaving, clock: animationTime });
    }
    if (ending) {
      const { layout, stamp, staple, actions, focused, circle, tries } = ending;
      stampPage(ctx, layout.stamp, layout.unit, stamp, tries);
      staplePages(ctx, layout.staple, layout.unit, staple);
      for (const [id, progress] of actions) drawEndingAction(ctx, id, layout.actions[id], layout.unit, progress, focused === id ? circle : 0);
    }
  } else {
    const selectedTiles = [], selectedTriggerCells = [], visible = new Map();
    for (const [index, layer] of level.layers.entries()) if (!hidden.has(layer.id)) {
      for (const o of layer.objects) {
        visible.set(o.id, o);
        const pos = authored(o), chosen = selected.has(objectKey(o.group));
        if (light && isSpike(o.type)) drawSpike(ctx, { ...o, ...pos }, null, sheetTint(index), CELL, layer.id === activeLayer ? 2.1 : 1.4);
        if (light && layer.id === activeLayer && !chosen && o.type === TYPES.BLOCK) cellOutline(ctx, pos.x, pos.y, `${sheetTint(index)}80`);
        if (chosen) selectedTiles.push(triggerTool && trigger && isMovable(o.type)
          ? offsetTile(o, destination(trigger, o), draggingTargets ? drag : null) : pos);
      }
      for (const t of layer.triggers) {
        if ((triggerTool && t === trigger) || !selected.has(triggerItemKey(t))) continue;
        const offset = draggingTargets ? null : drag;
        for (const c of t.cells) selectedTriggerCells.push({ x: c.x + (offset?.x ?? 0), y: c.y + (offset?.y ?? 0), trigger: t });
      }
    }
    if (trigger && showPath) {
      const targets = new Map(trigger.targets.map(target => [target.id, target]));
      const moves = [];
      for (const tile of visible.values()) {
        const offset = draggingTargets && isMovable(tile.type) && selected.has(objectKey(tile.group)) ? drag : null;
        const target = targets.get(tile.id);
        if (!target && !offset) continue;
        const to = offsetTile(tile, target ?? tile, offset);
        if (tile.x !== to.x || tile.y !== to.y) moves.push({ from: tile, to });
      }
      ctx.save(); ctx.globalAlpha = .31;
      drawObjects(ctx, moves.map(move => move.to));
      ctx.restore();
      for (const { from, to } of moves) movementArrow(ctx, from, to);
    }
    if (light) registrationMarks(ctx, w, h, level.layers.length - hidden.size);
    drawSelection(ctx, selectedTiles, selectedTriggerCells);
    drawSelection(ctx, inTheWay.filter(item => !item.trigger), inTheWay.filter(item => item.trigger), IN_THE_WAY);
    drawSelection(ctx, suggested, [], ACTIVE_TRIGGER);
    if (triggerTool && trigger) drawSelection(ctx, [], trigger.cells.map(cell => ({ ...cell, trigger })), ACTIVE_TRIGGER);
    if (marquee) {
      const { left, top, right, bottom } = marquee;
      const x = left * CELL, y = top * CELL, width = (right - left + 1) * CELL, height = (bottom - top + 1) * CELL;
      ctx.save();
      ctx.fillStyle = '#386e9d2b'; ctx.fillRect(x, y, width, height);
      ctx.lineWidth = 2; ctx.strokeStyle = BLUE; ctx.setLineDash([5, 3]); ctx.strokeRect(x, y, width, height);
      ctx.restore();
    } else if (brushPreview) {
      const { x, y, type } = brushPreview;
      ctx.save(); ctx.globalAlpha = .4;
      if (type === 'trigger') triggerIcon(ctx, x, y, true);
      else drawObjects(ctx, [{ id: 1, type, x, y }], { edit: true });
      ctx.restore();
    } else if (connectionOutline) {
      const { groups, position } = connectionOutline;
      const outlines = new Map();
      for (const tile of visible.values()) {
        if (!groups.has(tile.group) || !isMovable(tile.type)) continue;
        if (!outlines.has(tile.group)) outlines.set(tile.group, []);
        outlines.get(tile.group).push(position(tile));
      }
      for (const cells of outlines.values()) itemOutline(ctx, cells, `${RED}a0`, -1);
    } else if (hover && !drag && !triggerTool) cellOutline(ctx, hover.x, hover.y, '#315a82a0');
  }
  ctx.restore();
}
