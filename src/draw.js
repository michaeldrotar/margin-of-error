import { TYPES, SOURCES, STUDIO_VERSION, isSpike, objectKey, triggerKey, destination, triggers } from './level.js';
import { overlaps, spikeVertices } from './engine.js';
import { drawHandwriting, layoutHandwriting } from './handwriting.js';

export const CELL = 30;
const PAPER = '#f7f0db', GRAPHITE = '#514c51', INK = '#1e1923', RED = '#b6524c', BLUE = '#365f8d';
const SHEET_TINTS = ['#ad5363', '#3c718a', '#98652d', '#716293', '#42796a', '#9e5840'];
export const sheetTint = index => SHEET_TINTS[index % SHEET_TINTS.length];
const FONT = '"Caveat", "Bradley Hand", "Segoe Print", "Marker Felt", "Comic Sans MS", cursive';
const handFont = size => `700 ${size}px ${FONT}`;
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
  ctx.font = handFont(size); ctx.textAlign = align; ctx.fillStyle = color; ctx.fillText(text, x, y);
}

function drawPageHeading(ctx, { name, note }, width, height) {
  const unit = Math.min(width / 960, height / 315);
  const left = Math.max(58, 64 * unit), available = width - left - 20 * unit;
  let baseline = 43 * unit;
  ctx.save();
  ctx.textAlign = 'left';
  ctx.strokeStyle = PAPER; ctx.lineWidth = 4 * unit; ctx.lineJoin = 'round';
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
    for (const row of lines) {
      ctx.strokeText(row, left, baseline, available);
      ctx.fillText(row, left, baseline, available);
      baseline += size * .88 * unit;
    }
  }
  ctx.restore();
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
};

export function endingLayout(level, displayWidth) {
  const width = level.width * CELL, height = level.height * CELL;
  const unit = Math.min(width / 820, height / 154);
  const touchHeight = Math.min(height * .42, 44 * width / Math.max(1, displayWidth));
  const primary = { x: width - 221 * unit, y: 14 * unit, w: 194 * unit, h: Math.max(56 * unit, touchHeight) };
  const secondary = { ...primary, y: primary.y + primary.h + 3 * unit, h: Math.max(47 * unit, touchHeight) };
  const stamp = { x: width * .46 - 121 * unit, y: 17 * unit, w: 242 * unit, h: 74 * unit };
  return {
    width, height, unit, stamp,
    staple: { x: 17 * unit, y: 17 * unit, w: 66 * unit, h: 32 * unit },
    actions: { 'watch-replay': primary, 'skip-replay': primary, 'retry-level': secondary },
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
  const { mode = 'edit', game, hidden = new Set(), selected = new Set(), activeLayer, layerView, trigger, movement = trigger, baseline, drag, hover, deathStain, recap, ending } = options;
  const playing = mode === 'play', configuring = mode === 'configure', light = !playing && layerView === 'light';
  const numbers = !playing && level.version === STUDIO_VERSION ? new Map(triggers(level).map((t, i) => [t.id, `T${i + 1}`])) : null;
  const w = level.width * CELL, h = level.height * CELL, scale = ctx.canvas.width / w;
  ctx.setTransform(scale, 0, 0, scale, 0, 0); ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.clip();
  if (ending) {
    const thud = ending.stamp >= .42 ? Math.max(0, 1 - (ending.stamp - .42) / .29) : 0;
    const snap = ending.staple >= .51 ? Math.max(0, 1 - (ending.staple - .51) / .22) : 0;
    ctx.translate(0, ending.layout.unit * (2 * thud + snap));
  }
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
  if (!ending) drawPageHeading(ctx, level, w, h);
  if (playing) {
    const p = game.player;
    if (recap) {
      for (const stain of recap.stains) drawStain(ctx, stain, .52, sheetTint(stain.index));
      for (const ghost of recap.ghosts) {
        ctx.save(); ctx.globalAlpha = ghost.won ? 1 : .49;
        inkBlob(ctx, ghost.x, ghost.y, ghost.w, ghost.h, ghost.facing, ghost.vy, ghost.vx, true, ghost.won ? INK : sheetTint(ghost.index));
        ctx.restore();
      }
      const { layout } = ending;
      const occupied = [layout.stamp, layout.staple, layout.actions['watch-replay'], layout.actions['retry-level']];
      for (const reaction of recap.reactions) drawReaction(ctx, reaction, w, h, occupied);
    } else if (deathStain) drawStain(ctx, deathStain, .94);
    else if (game.status !== 'dead') inkBlob(ctx, p.x, p.y, p.w, p.h, p.facing, p.vy, p.vx);
    if (ending) {
      const { layout, stamp, staple, actions, focused, circle, tries } = ending;
      stampPage(ctx, layout.stamp, layout.unit, stamp, tries);
      staplePages(ctx, layout.staple, layout.unit, staple);
      for (const [id, progress] of actions) drawEndingAction(ctx, id, layout.actions[id], layout.unit, progress, focused === id ? circle : 0);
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
