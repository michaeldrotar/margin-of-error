// A graphite pencil for canvas. Every mark is a ribbon of varying pressure filled with paper tooth,
// so light strokes skip over the grain and heavy ones fill it in.
export const PAPER = '#f7f0db', LEAD = '#37343a';
const TOOTH = 256, TONES = 12;

export const hash = n => {
  n = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d); n = Math.imul(n ^ (n >>> 12), 0x297a2d39);
  return ((n ^ (n >>> 15)) >>> 0) / 4294967296;
};
export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const ease = t => 1 - (1 - clamp(t)) ** 3;
const noise = (seed, x) => {
  const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
  return lerp(hash(seed + i * 7919), hash(seed + (i + 1) * 7919), u) * 2 - 1;
};

// Paper height ranked to an even spread, so a tone of .4 covers 40% of the page.
const tooth = (() => {
  const raw = new Float32Array(TOOTH * TOOTH), at = (x, y) => hash(((y + TOOTH) % TOOTH) * TOOTH + (x + TOOTH) % TOOTH + 11);
  for (let y = 0; y < TOOTH; y++) for (let x = 0; x < TOOTH; x++) {
    raw[y * TOOTH + x] = at(x, y) + .8 * (at(x + 1, y) + at(x, y + 1)) + .5 * (at(x + 1, y + 1) + at(x - 1, y) + at(x, y - 1));
  }
  const order = Array.from(raw.keys()).sort((a, b) => raw[a] - raw[b]), out = new Float32Array(raw.length);
  order.forEach((index, rank) => { out[index] = rank / raw.length; });
  return out;
})();

const patterns = new Map(), probe = document.createElement('canvas').getContext('2d');
function lead(color, tone) {
  const level = Math.round(clamp(tone) * TONES), key = color + level;
  if (patterns.has(key)) return patterns.get(key);
  const tile = document.createElement('canvas'); tile.width = tile.height = TOOTH;
  const ctx = tile.getContext('2d'), image = ctx.createImageData(TOOTH, TOOTH), { data } = image, t = level / TONES;
  const [r, g, b] = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
  for (let i = 0; i < tooth.length; i++) {
    const cover = clamp((t * 1.3 - tooth[i]) / .6 + .3);
    data[i * 4] = r; data[i * 4 + 1] = g; data[i * 4 + 2] = b; data[i * 4 + 3] = 255 * cover * (.42 + .56 * t);
  }
  ctx.putImageData(image, 0, 0);
  const pattern = probe.createPattern(tile, 'repeat'); patterns.set(key, pattern); return pattern;
}

export const arc = (cx, cy, rx, ry = rx, from = 0, to = Math.PI * 2, n = 22) =>
  Array.from({ length: n + 1 }, (_, i) => { const a = lerp(from, to, i / n); return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]; });

export class Pencil {
  // `boil` is how far lines wander between redraws, in cells. `frame` picks the redraw.
  constructor(ctx, { cell, x = 0, y = 0, frame = 0, boil = .012, color = LEAD, paper = PAPER, bold = 1 }) {
    Object.assign(this, { ctx, cell, frame, boil, color, paper, bold, m: [cell, 0, 0, cell, x, y], seed: 1, k: 0, ink: 1 });
  }
  start(seed) { this.seed = Math.round(seed * 1013) + 17; this.k = 0; return this; }
  rng() { return hash(this.seed * 31 + ++this.k * 977); }
  jit(amount) { return (this.rng() - .5) * 2 * amount; }
  // Like jit, but redrawn on every boil frame.
  wild(amount) { return (hash(this.seed * 31 + ++this.k * 977 + this.frame * 50021) - .5) * 2 * amount; }
  at([x, y]) { const m = this.m; return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; }
  with(x, y, turn, sx, sy, draw) {
    const old = this.m, c = Math.cos(turn), s = Math.sin(turn), [a, b, d, e] = old, [ox, oy] = this.at([x, y]);
    this.m = [(a * c + d * s) * sx, (b * c + e * s) * sx, (-a * s + d * c) * sy, (-b * s + e * c) * sy, ox, oy];
    draw(this); this.m = old;
  }
  faded(ink, draw) { const old = this.ink; this.ink *= ink; draw(this); this.ink = old; }
  path(pts) {
    this.ctx.beginPath(); pts.forEach((p, i) => { const [x, y] = this.at(p); i ? this.ctx.lineTo(x, y) : this.ctx.moveTo(x, y); }); this.ctx.closePath();
  }
  fill(pts, color = this.paper) { this.path(pts); this.ctx.globalAlpha = this.ink; this.ctx.fillStyle = color; this.ctx.fill(); this.ctx.globalAlpha = 1; }
  shade(pts, tone) { this.path(pts); this.ctx.globalAlpha = this.ink; this.ctx.fillStyle = lead(this.color, tone); this.ctx.fill(); this.ctx.globalAlpha = 1; }
  cut(pts) { this.path(pts); this.ctx.globalCompositeOperation = 'destination-out'; this.ctx.fill(); this.ctx.globalCompositeOperation = 'source-over'; }
  clip(pts, draw) { this.ctx.save(); this.path(pts); this.ctx.clip(); draw(this); this.ctx.restore(); }
  // Outlines the rows of a block mass, with a little spill over their edges.
  outline({ rows }, spill) {
    this.ctx.beginPath();
    for (const { y, start, end } of rows) {
      [[start - spill, y - spill], [end + spill, y - spill], [end + spill, y + 1 + spill], [start - spill, y + 1 + spill]]
        .map(q => this.at(q)).forEach((q, i) => i ? this.ctx.lineTo(...q) : this.ctx.moveTo(...q));
      this.ctx.closePath();
    }
  }
  within(mass, spill, draw) { this.ctx.save(); this.outline(mass, spill); this.ctx.clip(); draw(this); this.ctx.restore(); }
  // Covers a block mass with a repeating picture, `size` cells across, that `draw` makes once. Other colours recolour it.
  cover(mass, spill, size, draw) {
    const { ctx, m, cell } = this, px = Math.max(1, Math.round(size * cell)), key = `${this.color}:${px}`;
    if (!draw.pictures?.has(key)) {
      const blank = () => { const canvas = document.createElement('canvas'); canvas.width = canvas.height = px; return canvas; };
      if (draw.master?.width !== px) { draw.master = blank(); draw(new Pencil(draw.master.getContext('2d'), { cell: px / size })); }
      let canvas = draw.master;
      if (this.color !== LEAD) {
        canvas = blank(); const tinted = canvas.getContext('2d'); tinted.drawImage(draw.master, 0, 0);
        tinted.globalCompositeOperation = 'source-in'; tinted.fillStyle = this.color; tinted.fillRect(0, 0, px, px);
      }
      if (!draw.pictures || draw.pictures.size > 12) draw.pictures = new Map();
      draw.pictures.set(key, probe.createPattern(canvas, 'repeat'));
    }
    const picture = draw.pictures.get(key), k = size / px;
    picture.setTransform(new DOMMatrix([m[0] * k, m[1] * k, m[2] * k, m[3] * k, m[4], m[5]]));
    this.outline(mass, spill); ctx.globalAlpha = this.ink; ctx.fillStyle = picture; ctx.fill(); ctx.globalAlpha = 1;
  }

  // One pencil stroke through the points. `dense` splits it so crossings build up darker.
  line(pts, { w = .05, tone = .75, wob = .014, taper = .6, smooth = true, over = 0, dense = 0, boil = 1 } = {}) {
    const seed = this.seed + ++this.k * 131, live = seed + this.frame * 7001 + 3, shake = this.boil * boil;
    let p = pts;
    if (over) {
      const push = (a, b) => { const d = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, o = over * (.5 + hash(seed + a[0] * 90)); return [a[0] + (a[0] - b[0]) / d * o, a[1] + (a[1] - b[1]) / d * o]; };
      p = [push(p[0], p[1]), ...p.slice(1, -1), push(p.at(-1), p.at(-2))];
    }
    const mid = [], step = .06;
    for (let i = 0; i < p.length - 1; i++) {
      const a = p[Math.max(0, i - 1)], b = p[i], c = p[i + 1], d = p[Math.min(p.length - 1, i + 2)];
      const n = Math.max(1, Math.min(60, Math.round(Math.hypot(c[0] - b[0], c[1] - b[1]) / step)));
      for (let j = 0; j < n; j++) {
        const t = j / n;
        mid.push(smooth && p.length > 2 ? [0, 1].map(k => .5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t ** 3)) : [lerp(b[0], c[0], t), lerp(b[1], c[1], t)]);
      }
    }
    mid.push(p.at(-1));
    let run = 0;
    const dev = mid.map(([x, y], i) => {
      if (i) run += Math.hypot(x - mid[i - 1][0], y - mid[i - 1][1]);
      const q = run * 3.1;
      return this.at([x + noise(seed, q) * wob + noise(live, q) * shake, y + noise(seed + 53, q) * wob + noise(live + 53, q) * shake]);
    });
    const total = run || 1, left = [], right = []; run = 0;
    dev.forEach(([x, y], i) => {
      const a = dev[Math.max(0, i - 1)], b = dev[Math.min(dev.length - 1, i + 1)];
      if (i) run += Math.hypot(mid[i][0] - mid[i - 1][0], mid[i][1] - mid[i - 1][1]);
      const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 1, end = Math.min(run, total - run) / Math.min(.3, total / 2);
      const press = (1 - taper * (1 - clamp(end))) * (.86 + .3 * noise(seed + 97, run * 4)), half = Math.max(.35, w * this.bold * this.cell * press / 2);
      left.push([x - dy / d * half, y + dx / d * half]); right.push([x + dy / d * half, y - dx / d * half]);
    });
    const { ctx } = this; ctx.fillStyle = lead(this.color, tone); ctx.globalAlpha = this.ink;
    const size = dense || dev.length;
    for (let s = 0; s < dev.length - 1; s += size) {
      const e = Math.min(dev.length - 1, s + size);
      ctx.beginPath(); ctx.moveTo(...left[s]);
      for (let i = s + 1; i <= e; i++) ctx.lineTo(...left[i]);
      for (let i = e; i >= s; i--) ctx.lineTo(...right[i]);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // Where parallel strokes cross a convex shape. `part` keeps a slice of each stroke, for shading one side.
  strokes(poly, angle, gap, part = [0, 1], loose = .02) {
    const c = Math.cos(angle), s = Math.sin(angle), across = poly.map(([x, y]) => -x * s + y * c), out = [];
    for (let d = Math.min(...across) + gap * .5; d < Math.max(...across); d += gap) {
      const q = d + this.jit(gap * .22), hits = [];
      poly.forEach((a, i) => {
        const j = (i + 1) % poly.length, da = across[i] - q, db = across[j] - q;
        if ((da < 0) !== (db < 0)) { const t = da / (da - db), x = lerp(a[0], poly[j][0], t), y = lerp(a[1], poly[j][1], t); hits.push(x * c + y * s); }
      });
      if (hits.length < 2) continue;
      const lo = Math.min(...hits), hi = Math.max(...hits), u = lerp(lo, hi, part[0]) + this.jit(loose), v = lerp(lo, hi, part[1]) + this.jit(loose);
      if (v - u > .02) out.push([[u * c - q * s, u * s + q * c], [v * c - q * s, v * s + q * c]]);
    }
    return out;
  }
  hatch(poly, angle, gap, { part, loose, ...stroke } = {}) {
    for (const s of this.strokes(poly, angle, gap, part, loose)) this.line(s, { w: .028, tone: .5, wob: .006, taper: .5, ...stroke });
  }
  // The same strokes without lifting the pencil.
  scrub(poly, angle, gap, { part, loose, ...stroke } = {}) {
    const pts = this.strokes(poly, angle, gap, part, loose).flatMap((s, i) => i % 2 ? [s[1], s[0]] : s);
    if (pts.length > 1) this.line(pts, { w: .045, tone: .6, wob: .008, taper: .2, smooth: false, dense: 7, ...stroke });
  }
  // Fills a block mass with slanted swathes of hatching, `wide` by `tall` cells each, each row `lean` further along.
  // They are cut from one endless sheet, which repeats every `repeat` [columns, rows].
  swathes({ rows }, { wide, tall, shift = 0, lean = .7, repeat, angle, gap, ...stroke }) {
    const x0 = Math.min(...rows.map(r => r.start)), x1 = Math.max(...rows.map(r => r.end)), y0 = Math.min(...rows.map(r => r.y)), y1 = Math.max(...rows.map(r => r.y)) + 1;
    const slant = tall / Math.tan(angle), wrap = (n, size) => ((n % size) + size) % size;
    for (let row = Math.floor((y0 + shift) / tall) - 1; row * tall - shift < y1; row++) for (let col = Math.floor((x0 - row * lean) / wide) - 1; col * wide + row * lean + slant < x1; col++) {
      const x = col * wide + row * lean, y = row * tall - shift;
      const [c, r] = repeat ? [wrap(col + repeat[0] * Math.floor(row / repeat[1]), repeat[0]), wrap(row, repeat[1])] : [col, row];
      this.start(c * 53 + r * 211 + tall * 10);
      this.hatch([[x, y], [x + wide, y], [x + wide + slant, y + tall], [x + slant, y + tall]], angle, gap, { taper: .35, dense: 7, ...stroke });
    }
  }
}

// A block mass is one shape, however many tiles or groups it is made of, so a trap never shows its outline.
export function massOf(cells) {
  const has = new Set(cells.map(({ x, y }) => `${x},${y}`)), filled = (x, y) => has.has(`${x},${y}`), runs = [], rows = [];
  const scan = (list, open, make) => {
    let run = null;
    for (const c of list) if (open(c)) {
      const next = make(c);
      if (run?.line === next.line && run.end === next.start) run.end++; else runs.push(run = next);
    }
  };
  const byRow = [...cells].sort((a, b) => a.y - b.y || a.x - b.x), byCol = [...cells].sort((a, b) => a.x - b.x || a.y - b.y);
  for (const [side, dy] of [['top', -1], ['bottom', 1]]) scan(byRow, c => !filled(c.x, c.y + dy), c => ({ side, at: c.y + (dy > 0), start: c.x, end: c.x + 1, line: c.y }));
  for (const [side, dx] of [['left', -1], ['right', 1]]) scan(byCol, c => !filled(c.x + dx, c.y), c => ({ side, at: c.x + (dx > 0), start: c.y, end: c.y + 1, line: c.x }));
  let row = null;
  for (const c of byRow) if (row && row.y === c.y && row.end === c.x) row.end++; else rows.push(row = { y: c.y, start: c.x, end: c.x + 1 });
  const depth = ({ x, y }) => { let d = 0; while (d < 3 && filled(x, y - d - 1)) d++; return d; };
  return { cells, runs, rows, depth };
}
// Long edges are drawn the way a hand does it, in overlapping pulls.
export function pulls({ side, at, start, end }, reach = 5) {
  const out = [], flat = side === 'top' || side === 'bottom';
  for (let a = start; a < end - .01;) {
    const left = end - a, n = left <= reach * 1.4 ? left : reach * (.7 + .5 * hash(a * 37 + at * 101)), b = Math.min(end, a + n);
    const from = a === start ? a : a - .12;
    out.push(flat ? [[from, at], [(from + b) / 2, at], [b, at]] : [[at, from], [at, (from + b) / 2], [at, b]]); a = b;
  }
  return out;
}
