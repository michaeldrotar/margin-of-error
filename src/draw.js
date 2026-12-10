import { TYPES, SOURCES, STUDIO_VERSION, isSpike, objectKey, triggerKey, destination, triggers } from './level.js';
import { spikeVertices } from './engine.js';

export const CELL = 30;
const PAPER = '#f7f0db', GRAPHITE = '#514c51', INK = '#1e1923', RED = '#b6524c', BLUE = '#365f8d';
const SHEET_TINTS = ['#ad5363', '#3c718a', '#98652d', '#716293', '#42796a', '#9e5840'];
export const sheetTint = index => SHEET_TINTS[index % SHEET_TINTS.length];
const FONT = '"Caveat", "Bradley Hand", "Segoe Print", "Marker Felt", "Comic Sans MS", cursive';
const patterns = new WeakMap();
let paperCache;
const random = seed => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

function graphite(ctx) {
  if (patterns.has(ctx)) return patterns.get(ctx);
  const tile = document.createElement('canvas'); tile.width = tile.height = 96;
  const pen = tile.getContext('2d'), rng = random(49671);
  pen.fillStyle = GRAPHITE; pen.fillRect(0, 0, 96, 96);
  // A seamless, world-aligned graphite grain: tiled pieces have no visible joints.
  for (let i = 0; i < 520; i++) {
    const x = rng() * 96, y = rng() * 96, len = 4 + rng() * 17;
    pen.strokeStyle = rng() > .38 ? `rgba(255,247,224,${.035 + rng() * .13})` : `rgba(21,19,25,${.08 + rng() * .18})`;
    pen.lineWidth = .5 + rng() * 1.2;
    for (let dy = -96; dy <= 96; dy += 96) for (let dx = -96; dx <= 96; dx += 96) {
      pen.beginPath(); pen.moveTo(x + dx, y + dy); pen.lineTo(x + dx + len, y + dy - len * (.55 + rng() * .15)); pen.stroke();
    }
  }
  const pattern = ctx.createPattern(tile, 'repeat'); patterns.set(ctx, pattern); return pattern;
}

function pencilLine(ctx, points, color = GRAPHITE, width = 1.5, seed = 1) {
  const rng = random(seed);
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath(); points.forEach(([x, y], i) => { const dx = (rng() - .5) * .9, dy = (rng() - .5) * .9; if (!i) ctx.moveTo(x + dx, y + dy); else ctx.lineTo(x + dx, y + dy); }); ctx.stroke();
}

function lettering(ctx, text, x, y, size = 13, color = GRAPHITE, align = 'left') {
  ctx.font = `700 ${size}px ${FONT}`; ctx.textAlign = align; ctx.fillStyle = color; ctx.fillText(text, x, y);
}

function drawPaper(ctx, width, height) {
  const w = width * CELL, h = height * CELL;
  if (paperCache?.width === w && paperCache?.height === h) { ctx.drawImage(paperCache, 0, 0); return; }
  const paper = document.createElement('canvas'); paper.width = w; paper.height = h;
  const output = ctx; ctx = paper.getContext('2d');
  ctx.fillStyle = PAPER; ctx.fillRect(0, 0, w, h);
  const rng = random(2033);
  for (let i = 0; i < Math.min(2400, w * h / 350); i++) {
    ctx.fillStyle = rng() < .5 ? '#74644b0a' : '#fffdf549'; ctx.fillRect(rng() * w, rng() * h, 1 + rng() * 2, .8);
  }
  for (let y = CELL; y < h; y += CELL) {
    ctx.strokeStyle = '#8fa9be4d'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, y + .35); ctx.lineTo(w, y + .35); ctx.stroke();
  }
  pencilLine(ctx, [[46, 0], [46.4, h * .32], [45.8, h * .71], [46, h]], '#d3908769', 1.35, 17);
  for (const y of [h * .16, h * .5, h * .84]) {
    ctx.fillStyle = '#b2a58955'; ctx.beginPath(); ctx.ellipse(13.5, y, 5.4, 5.9, -.1, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#8e816b2b'; ctx.lineWidth = 1; ctx.stroke();
  }
  paperCache = paper; output.drawImage(paper, 0, 0);
}

export function drawLayerThumbnail(canvas, level, layer, index) {
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = PAPER; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.scale(canvas.width / level.width, canvas.height / level.height);
  for (const o of layer.objects) {
    if (isSpike(o.type)) {
      ctx.fillStyle = RED; ctx.beginPath();
      spikeVertices(o.type, o.x, o.y).forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
      ctx.closePath(); ctx.fill();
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

function drawDoor(ctx, object, tint = GRAPHITE) {
  const x = object.x * CELL, y = object.y * CELL;
  ctx.save(); ctx.translate(x, y);
  ctx.fillStyle = '#b5a5844d'; ctx.beginPath(); ctx.moveTo(4, 29); ctx.lineTo(4, 5); ctx.lineTo(16, 2); ctx.lineTo(26, 5); ctx.lineTo(25, 29); ctx.closePath(); ctx.fill();
  pencilLine(ctx, [[3, 29], [3, 5], [15, 2], [26, 5], [26, 29]], tint, 2.1, 83);
  pencilLine(ctx, [[7, 29], [7, 8], [16, 5], [22, 8], [22, 29]], '#797071', 1.35, 5);
  pencilLine(ctx, [[7, 8], [15, 10], [15, 28]], GRAPHITE, 1.1, 90);
  ctx.fillStyle = INK; ctx.beginPath(); ctx.arc(19, 18, 1.5, 0, Math.PI * 2); ctx.fill();
  lettering(ctx, 'out', 15, -3, 10, BLUE, 'center'); ctx.restore();
}

function inkBlob(ctx, x, y, w, h, facing = 1, vy = 0, vx = 0, ghost = false, color = INK) {
  const cx = (x + w / 2) * CELL, cy = (y + h / 2) * CELL;
  const width = w * CELL, height = h * CELL, squash = Math.max(-.13, Math.min(.13, vy / 90));
  ctx.save(); ctx.translate(cx, cy); ctx.scale(facing * (1 + squash), 1 - squash);
  ctx.fillStyle = color; ctx.beginPath();
  ctx.moveTo(-width * .47, height * .29);
  ctx.bezierCurveTo(-width * .69, height * .01, -width * .49, -height * .44, -width * .22, -height * .46);
  ctx.bezierCurveTo(width * .04, -height * .68, width * .51, -height * .28, width * .47, -height * .02);
  ctx.bezierCurveTo(width * .65, height * .13, width * .48, height * .48, width * .21, height * .46);
  ctx.bezierCurveTo(width * .07, height * .57, -width * .35, height * .49, -width * .47, height * .29);
  ctx.fill();
  ctx.fillStyle = '#fcf6dd';
  ctx.beginPath(); ctx.ellipse(-width * .11, -height * .09, width * .13, height * .16, -.08, 0, Math.PI * 2); ctx.ellipse(width * .18, -height * .09, width * .11, height * .15, .1, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#262029'; ctx.beginPath(); ctx.arc(-width * .07, -height * .07, width * .053, 0, Math.PI * 2); ctx.arc(width * .22, -height * .07, width * .045, 0, Math.PI * 2); ctx.fill();
  if (Math.abs(vx) > 1 && !ghost) {
    ctx.globalAlpha *= .65; ctx.fillStyle = INK; ctx.beginPath(); ctx.ellipse(-width * .62, height * .37, 1.7, 1, .2, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

function drawStain(ctx, { x, y, seed }, opacity = .22, color = INK) {
  const rng = random(seed || 1), cx = x * CELL, cy = y * CELL;
  ctx.save(); ctx.globalAlpha = opacity; ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 18; i++) {
    const angle = i / 18 * Math.PI * 2, radius = 7 + rng() * 11;
    const px = cx + Math.cos(angle) * radius, py = cy + Math.sin(angle) * radius;
    if (!i) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath(); ctx.fill();
  for (let i = 0; i < 12; i++) {
    const theta = rng() * Math.PI * 2, d = 13 + rng() * 22;
    ctx.beginPath(); ctx.ellipse(cx + d * Math.cos(theta), cy + d * Math.sin(theta), 1 + rng() * 2.5, .8 + rng() * 1.4, theta, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

function drawSpike(ctx, object, fill) {
  const vertices = spikeVertices(object.type, object.x, object.y);
  ctx.fillStyle = fill; ctx.beginPath(); vertices.forEach(([x, y], i) => i ? ctx.lineTo(x * CELL, y * CELL) : ctx.moveTo(x * CELL, y * CELL)); ctx.closePath(); ctx.fill();
  pencilLine(ctx, [...vertices, vertices[0]].map(([x, y]) => [x * CELL, y * CELL]), '#48444a', 1.05, object.id);
}

function cellOutline(ctx, x, y, color, dashed = false) {
  ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = 1.6; ctx.setLineDash(dashed ? [4, 3] : []); ctx.strokeRect(x * CELL + 1, y * CELL + 1, CELL - 2, CELL - 2); ctx.restore();
}

function triggerIcon(ctx, x, y, active, label, source) {
  const color = source === SOURCES.OBJECT ? '#546b99' : source === SOURCES.EITHER ? '#617b48' : RED;
  ctx.save(); ctx.translate(x * CELL, y * CELL);
  ctx.fillStyle = `${source === undefined ? '#bc554b' : color}${active ? '30' : '19'}`; ctx.fillRect(2, 2, CELL - 4, CELL - 4);
  ctx.strokeStyle = color; ctx.lineWidth = 1.3; ctx.setLineDash([3, 2]); ctx.strokeRect(3, 3, CELL - 6, CELL - 6); ctx.setLineDash([]);
  pencilLine(ctx, [[14, 6], [9, 17], [16, 17], [13, 25], [23, 12], [15, 12], [18, 6]], color, 1.4, 8);
  if (label) { ctx.fillStyle = PAPER; ctx.fillRect(3, -10, 20, 13); lettering(ctx, label, 4, 0, 12, color); }
  ctx.restore();
}

function movementArrow(ctx, from, to) {
  if (from.x === to.x && from.y === to.y) return;
  const x = (from.x + .5) * CELL, y = (from.y + .5) * CELL, tx = (to.x + .5) * CELL, ty = (to.y + .5) * CELL;
  const angle = Math.atan2(ty - y, tx - x);
  ctx.save(); ctx.strokeStyle = '#3c709a9a'; ctx.lineWidth = 1.4; ctx.setLineDash([4, 5]); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(tx, ty); ctx.stroke(); ctx.setLineDash([]);
  pencilLine(ctx, [[tx - 9 * Math.cos(angle - .45), ty - 9 * Math.sin(angle - .45)], [tx, ty], [tx - 9 * Math.cos(angle + .45), ty - 9 * Math.sin(angle + .45)]], BLUE, 1.8, 5); ctx.restore();
}

function graphiteTile(ctx, object) {
  const x = object.x * CELL, y = object.y * CELL, rng = random(object.id * 17 + 9001);
  const edge = () => .15 + rng() * .95;
  // The outward pencil edge overlaps adjacent tiles, so no tile seam can reveal a concealed trap.
  ctx.moveTo(x - .5, y - .5);
  for (let d = 6; d < CELL; d += 6) ctx.lineTo(x + d, y - edge());
  ctx.lineTo(x + CELL + .5, y - .5);
  for (let d = 6; d < CELL; d += 6) ctx.lineTo(x + CELL + edge(), y + d);
  ctx.lineTo(x + CELL + .5, y + CELL + .5);
  for (let d = CELL - 6; d > 0; d -= 6) ctx.lineTo(x + d, y + CELL + edge());
  ctx.lineTo(x - .5, y + CELL + .5);
  for (let d = CELL - 6; d > 0; d -= 6) ctx.lineTo(x - edge(), y + d);
  ctx.closePath();
}

function drawObjects(ctx, list, pattern, edit, tint) {
  ctx.fillStyle = pattern; ctx.beginPath();
  for (const o of list) if (o.type === TYPES.BLOCK) graphiteTile(ctx, o);
  ctx.fill();
  for (const o of list) {
    if (isSpike(o.type)) drawSpike(ctx, o, pattern);
    else if (o.type === TYPES.EXIT) drawDoor(ctx, o, tint);
    else if (o.type === TYPES.SPAWN && edit) {
      ctx.save(); ctx.globalAlpha *= .72; inkBlob(ctx, o.x + .14, o.y + .24, .72, .76, 1, 0, 0, true); ctx.restore();
      cellOutline(ctx, o.x, o.y, BLUE, true);
    }
  }
}

function drawReplayLayer(ctx, objects, pattern, recap) {
  const winner = recap.sheetCount - 1;
  const base = [], divergent = [], sheets = [];
  for (const object of objects) {
    const poses = recap.terrain.get(object.id);
    if (!poses) {
      base.push(object);
      continue;
    }
    const primary = poses.get(winner) ?? object;
    const seen = new Set([`${primary.x},${primary.y}`]);
    for (let index = 0; index < winner; index++) {
      const position = poses.get(index) ?? object;
      const key = `${position.x},${position.y}`;
      if (seen.has(key)) continue;
      seen.add(key);
      (sheets[index] ??= []).push({ ...object, ...position });
    }
    (seen.size > 1 ? divergent : base).push({ ...object, ...primary });
  }
  ctx.globalAlpha = .55;
  drawObjects(ctx, base, pattern, false);
  ctx.globalAlpha = .30;
  drawObjects(ctx, divergent, pattern, false);
  ctx.globalAlpha = .53;
  sheets.forEach((tiles, index) => {
    const tint = sheetTint(index);
    drawObjects(ctx, tiles, tint, false, tint);
  });
}

export function drawPage(ctx, level, options = {}) {
  const { mode = 'edit', game, hidden = new Set(), selected = new Set(), activeLayer, layerView, trigger, movement = trigger, baseline, drag, hover, deathStain, recap } = options;
  const playing = mode === 'play', configuring = mode === 'configure', light = !playing && layerView === 'light';
  const numbers = !playing && level.version === STUDIO_VERSION ? new Map(triggers(level).map((t, i) => [t.id, `T${i + 1}`])) : null;
  const w = level.width * CELL, h = level.height * CELL, scale = ctx.canvas.width / w;
  ctx.setTransform(scale, 0, 0, scale, 0, 0); ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.clip();
  drawPaper(ctx, level.width, level.height);
  if (light || recap) { ctx.fillStyle = '#fffdf34d'; ctx.fillRect(0, 0, w, h); }
  const pattern = graphite(ctx);
  const position = o => {
    const staged = configuring ? destination(movement, o, baseline) : o;
    const offset = drag && selected.has(objectKey(o.group)) ? drag : { x: 0, y: 0 };
    return { ...o, x: staged.x + offset.x, y: staged.y + offset.y };
  };
  if (configuring) {
    ctx.save(); ctx.globalAlpha = .25;
    for (const layer of level.layers) if (!hidden.has(layer.id)) drawObjects(ctx, layer.objects.filter(o => movement.targets.some(t => t.id === o.id)).map(o => ({ ...o, ...baseline?.get(o.id) })), pattern, false);
    ctx.restore();
  }
  for (const [index, layer] of level.layers.entries()) {
    if (!playing && hidden.has(layer.id)) continue;
    ctx.save();
    if (recap) drawReplayLayer(ctx, layer.objects, pattern, recap);
    else {
      const list = playing ? layer.objects.map(o => game.objects.get(o.id)) : layer.objects.map(position);
      if (light) ctx.globalAlpha = layer.id === activeLayer ? .60 : .27;
      drawObjects(ctx, list, light ? sheetTint(index) : pattern, !playing);
    }
    ctx.restore();
    if (!playing && !configuring) for (const t of layer.triggers) {
      const offset = drag && selected.has(triggerKey(t.id)) ? drag : { x: 0, y: 0 };
      for (const c of t.cells) triggerIcon(ctx, c.x + offset.x, c.y + offset.y, selected.has(triggerKey(t.id)), numbers?.get(t.id), t.source);
    }
  }
  if (playing) {
    const p = game.player;
    if (recap) {
      registrationMarks(ctx, w, h, recap.sheetCount);
      for (const stain of recap.stains) drawStain(ctx, stain, .52, sheetTint(stain.index));
      for (const ghost of recap.ghosts) {
        ctx.save(); ctx.globalAlpha = ghost.won ? 1 : .49;
        inkBlob(ctx, ghost.x, ghost.y, ghost.w, ghost.h, ghost.facing, ghost.vy, ghost.vx, true, ghost.won ? INK : sheetTint(ghost.index));
        ctx.restore();
      }
    } else if (deathStain) drawStain(ctx, deathStain, .94);
    else if (game.status !== 'dead') inkBlob(ctx, p.x, p.y, p.w, p.h, p.facing, p.vy, p.vx);
    if (game.status === 'won') {
      ctx.save(); ctx.translate(w / 2, recap ? 44 : h * .32); ctx.rotate(-.07); ctx.fillStyle = '#fbf5e8e8'; ctx.fillRect(-121, -27, 242, 53); pencilLine(ctx, [[-121,-27],[121,-27],[121,26],[-121,26],[-121,-27]], RED, 2.4, 81); lettering(ctx, 'PAGE COMPLETE!', 0, 9, 22, RED, 'center'); ctx.restore();
    }
  } else {
    if (!configuring) {
      ctx.strokeStyle = '#5c677326'; ctx.lineWidth = .65; ctx.beginPath();
      for (let x = CELL; x < w; x += CELL) { ctx.moveTo(x, 0); ctx.lineTo(x, h); }
      for (let y = CELL; y < h; y += CELL) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
      ctx.stroke();
    }
    for (const [index, layer] of level.layers.entries()) if (!hidden.has(layer.id)) {
      for (const o of layer.objects) {
        const pos = position(o), chosen = selected.has(objectKey(o.group));
        if (configuring && (movement.targets.some(t => t.id === o.id) || chosen && drag)) movementArrow(ctx, baseline?.get(o.id) || o, pos);
        if (light && isSpike(o.type)) {
          const points = spikeVertices(o.type, pos.x, pos.y).map(([x, y]) => [x * CELL, y * CELL]);
          pencilLine(ctx, [...points, points[0]], sheetTint(index), layer.id === activeLayer ? 2.1 : 1.4, o.id);
        }
        if (light && layer.id === activeLayer && !chosen && o.type === TYPES.BLOCK) cellOutline(ctx, pos.x, pos.y, `${sheetTint(index)}80`);
        if (chosen) cellOutline(ctx, pos.x, pos.y, BLUE, true);
      }
      if (!configuring) for (const t of layer.triggers) if (selected.has(triggerKey(t.id))) for (const c of t.cells) cellOutline(ctx, c.x + (drag?.x || 0), c.y + (drag?.y || 0), BLUE);
    }
    if (light) registrationMarks(ctx, w, h, level.layers.length - hidden.size);
    if (configuring) for (const c of trigger.cells) triggerIcon(ctx, c.x, c.y, true, numbers?.get(trigger.id), trigger.source);
    if (hover && !drag && !configuring) cellOutline(ctx, hover.x, hover.y, '#315a82a0');
  }
  ctx.restore();
}
