// The game's art: thin wobbly outlines, scribbled-in blocks, and one blob of real ink, all in cells.
// Things keep a straight face until something moves them. Then they wake up.
import { facesOf } from './face.js';
import { arc, clamp, ease, hash, lerp, pulls } from './pencil.js';

// How far a ledge bends under a landing, in cells.
export const SAG = .26;
const TAU = Math.PI * 2, REST = { x: 0, y: 0 };
const star = (r, inner = .45, turn = -Math.PI / 2) => Array.from({ length: 11 }, (_, i) => {
  const a = turn + i * Math.PI / 5, d = i % 2 ? r * inner : r; return [Math.cos(a) * d, Math.sin(a) * d];
});
const dot = (p, x, y, rx, ry = rx, color = p.color) => p.fill(arc(x, y, rx, ry, 0, TAU, 12), color);
// The part of a saw's blade that its face covers.
export const SAW_HUB = arc(0, 0, .29, .29, 0, TAU, 12);
const inColor = (p, color, draw) => { const old = p.color; p.color = color; draw(); p.color = old; };

// A pair of eyes that opens with `wake` and looks along `look`. `mean` lowers the brows.
function eyes(p, x, y, size, { wake = 1, look = REST, mean = 0, gap = 1.25 }) {
  if (wake < .05) return;
  const far = Math.hypot(look.x, look.y) || 1, dx = look.x / Math.max(1, far) * size * .38, dy = look.y / Math.max(1, far) * size * .4;
  for (const s of [-1, 1]) {
    const cx = x + s * size * gap, rx = size * (s < 0 ? 1 : .9), ry = size * 1.15 * wake;
    dot(p, cx, y, rx, ry, p.paper); p.line(arc(cx, y, rx, ry, -1.4, 5.1), { w: .03, tone: .9, wob: .004, taper: .3 });
    dot(p, cx + dx, y + dy * wake, size * .42, size * .48 * wake);
    if (mean) p.line([[cx + s * size * 1.15, y - size * (1.5 * wake + .2)], [cx - s * size * .9, y - size * (1.5 * wake - 1.05 * mean)]], { w: .055, tone: 1, wob: .003, taper: .2 });
  }
}

// Spilled ink: a few pools run together, a finger or two, and a couple of loose drops, all chosen by the seed.
const spills = new Map();
function spill(seed) {
  if (spills.has(seed)) return spills.get(seed);
  let k = 0; const r = (a = 0, b = 1) => lerp(a, b, hash(Math.round(seed * 1e4) + ++k * 7919));
  const polar = (a, d) => [Math.cos(a) * d, Math.sin(a) * d * .86], flung = r(0, TAU), pools = [[0, 0, r(.25, .33)]];
  for (let i = 0, n = 3 + Math.floor(r(0, 2.99)); i < n; i++) pools.push([...polar(flung + i / n * TAU + r(-.7, .7), r(.2, .44)), r(.1, .2)]);
  for (let i = 0, n = Math.floor(r(.4, 2.6)); i < n; i++) {
    const a = flung + r(-1, 1) * (i ? 2.6 : .5), far = r(.55, .86), bend = r(-.25, .25);
    for (const [u, size] of [[.42, .12], [.56, .085], [.68, .062], [.79, .052], [.9, .06], [1, .085]]) pools.push([...polar(a + bend * u * u, far * u), size * r(.85, 1.2)]);
  }
  const wet = (x, y) => pools.reduce((sum, [px, py, pr]) => sum + (pr * pr / ((x - px) ** 2 + (y - py) ** 2 + 1e-4)) ** 2, 0) > 1;
  const edge = Array.from({ length: 200 }, (_, i) => { const a = i / 200 * TAU, c = Math.cos(a), s = Math.sin(a); let d = .1; while (d < 1.2 && wet(c * d, s * d)) d += .012; return [c * d, s * d]; });
  const drops = Array.from({ length: 2 + Math.floor(r(0, 2.7)) }, (_, i) => {
    const a = flung + r(-1, 1) * (i ? 1.9 : .35), size = i ? r(.025, .06) : r(.06, .1); return { at: polar(a, r(.8, 1.25)), a, size, long: r(1, 1.7) };
  });
  const made = { edge, drops, tilt: r(-.5, .5), eyes: polar(r(0, TAU), .06), shine: r(3.3, 4.6), shift: polar(r(0, TAU), r(.02, .2)), size: r(.85, 1.2) };
  spills.set(seed, made); return made;
}

// The scribble inside blocks. Both layers of hatching come back to their start after SCRIBBLE cells either way.
const SCRIBBLE = 13;
function scribble(p) {
  p.shade([[0, 0], [SCRIBBLE, 0], [SCRIBBLE, SCRIBBLE], [0, SCRIBBLE]], .27);
  const sheet = { rows: Array.from({ length: SCRIBBLE }, (_, y) => ({ y, start: 0, end: SCRIBBLE })) };
  const layer = (cols, rows, stroke) => p.swathes(sheet, { wide: SCRIBBLE / cols, tall: SCRIBBLE / rows, lean: SCRIBBLE / rows, repeat: [cols, rows], ...stroke });
  layer(5, 10, { angle: 2.08, gap: .1, w: .05, tone: .62, loose: .12, wob: .018 });
  layer(4, 6, { angle: 2.25, gap: .31, w: .042, tone: .6, loose: .3, wob: .03 });
}

export default {
  fps: 6, boil: .013,
  blocks(p, mass, { wake = 0, look } = {}) {
    const { runs, rows } = mass;
    for (const { y, start, end } of rows) p.fill([[start, y], [end, y], [end, y + 1.02], [start, y + 1.02]]);
    p.cover(mass, .015, SCRIBBLE, scribble);
    for (const run of runs) {
      p.start(run.at * 71 + run.start * 13 + run.side.length);
      if (run.side === 'top') p.scrub([[run.start + .03, run.at + .03], [run.end - .03, run.at + .03], [run.end - .03, run.at + .24], [run.start + .03, run.at + .24]], 2.05, .07, { w: .04, tone: .75, loose: .04 });
      for (const pull of pulls(run)) p.line(pull, { w: run.side === 'top' ? .072 : .054, tone: .95, over: .05, wob: .02 });
      if (run.side === 'top') for (const pull of pulls(run, 7)) p.line(pull.map(([x, y]) => [x, y + .035]), { w: .036, tone: .75, wob: .03 });
    }
    if (wake) for (const { x, y } of facesOf(mass.cells)) eyes(p, x + .5, y + .52, .16, { wake, look, mean: .8 });
  },
  // `flex` bends the middle down. `wake` unfolds a pair of wings that beat with `t`.
  platform(p, x, y, n, flex = 0, { wake = 0, t = 0, seed = x * 7 + y } = {}) {
    p.start(seed);
    const sag = u => y + flex * SAG * Math.sin(clamp((u - x) / n) * Math.PI), along = Array.from({ length: n * 2 + 1 }, (_, i) => x + i / 2);
    if (wake) for (const s of [-1, 1]) p.with(s < 0 ? x : x + n, y + .08, 0, s * wake, wake, () => {
      const beat = Math.sin(t * 17) * .3, wing = [[-.04, 0], [.2, -.2 - beat], [.55, -.27 - beat * 1.5], [.5, -.12 - beat * 1.1], [.4, -.1 - beat * .9], [.38, .01 - beat * .6], [.26, 0 - beat * .4], [.2, .08 - beat * .1], [-.04, .06]];
      p.fill(wing); p.line(wing, { w: .038, tone: .85, wob: .006 });
    });
    p.fill([...along.map(u => [u, sag(u)]), ...along.toReversed().map(u => [u, sag(u) + .16])]);
    p.shade([...along.map(u => [u, sag(u)]), ...along.toReversed().map(u => [u, sag(u) + .16])], .3);
    p.line(along.map(u => [u, sag(u)]), { w: .066, tone: .95, over: .04, wob: .016 });
    p.line(along.map(u => [u, sag(u) + .16]), { w: .042, tone: .75, wob: .018 });
    for (const u of [x, x + n]) p.line([[u, y], [u, y + .17]], { w: .045, tone: .8 });
    for (let i = 0; i < n * 4; i++) { const u = x + .1 + i * .25; p.line([[u, sag(u) + .13], [u + .1, sag(u) + .035]], { w: .028, tone: .5 }); }
    for (let i = 0; i < n; i++) { const u = x + i + .5, d = sag(u); p.line([[u - .1, d + .33], [u, d + .24], [u + .1, d + .33]], { w: .03, tone: .5, smooth: false }); }
  },
  spike(p, tris, { wake = 0, look } = {}) {
    for (const [a, t, b] of tris) {
      const size = Math.hypot(b[0] - a[0], b[1] - a[1]), mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], ang = Math.atan2(t[1] - mid[1], t[0] - mid[0]);
      p.fill([a, t, b]);
      p.hatch([mid, t, b], ang + .55, .045 + size * .03, { w: .032, tone: .7, loose: .015 });
      p.line([a, t], { w: .054, tone: .95, over: .05 * size + .015, taper: .35, wob: .01 });
      p.line([t, b], { w: .054, tone: .95, over: .04 * size + .015, taper: .35, wob: .01 });
      p.line([a, b], { w: .032, tone: .55, wob: .01 });
      if (wake && size > .8) p.with(lerp(mid[0], t[0], .3), lerp(mid[1], t[1], .3), 0, 1, 1, () => {
        eyes(p, 0, -.01, .088, { wake, look, mean: 1, gap: 1.12 });
        p.line([[-.13, .17], [-.06, .21], [.05, .21], [.14, .15]], { w: .036, tone: 1, wob: .004 });
      });
    }
  },
  // `ext` is how far the plate has shot out and `wag` how far the coil swings aside.
  spring(p, ext, { wake = 0, wag = 0 } = {}) {
    const top = .65 - ext, side = v => wag * Math.sin(clamp((.93 - v) / (.93 - top)) * Math.PI), turns = 5, coil = Array.from({ length: turns + 1 }, (_, i) => { const v = lerp(.93, top + .1, i / turns); return [(i % 2 ? .8 : .2) + side(v), v]; });
    p.fill([[.2, top], [.8, top], [.8, .96], [.2, .96]]);
    p.line(coil, { w: .04, tone: .95, taper: .1, wob: .005 });
    if (wake) eyes(p, .5 + side((top + .93) / 2), lerp(top, .97, .46), .095, { wake: wake * clamp(.5 + ext * 1.8, .3, 1.2), look: { x: 0, y: -1 } });
    p.fill([[.05, top], [.95, top], [.95, top + .08], [.05, top + .08]]);
    p.shade([[.05, top], [.95, top], [.95, top + .08], [.05, top + .08]], .55);
    p.line([[.04, top + .01], [.96, top], [.95, top + .09], [.05, top + .085], [.045, top]], { w: .045, tone: .95, smooth: false, taper: .2, wob: .01 });
    p.line([[.06, .975], [.94, .97]], { w: .05, tone: .85, over: .03 });
  },
  door(p, { open = 0, locked = false, unlock = 0, wake = 0, look }) {
    const frame = [[.15, 1], [.14, .3], [.24, .1], [.5, .035], [.77, .1], [.86, .3], [.85, 1]], swing = Math.cos(open * 1.25), hinge = .21, reach = .58 * swing, tilt = .1 * Math.sin(open * 1.25);
    p.fill(frame);
    if (open > .02) {
      p.shade([[.2, .98], [.2, .28], [.5, .1], [.8, .28], [.8, .98]], .5); p.scrub([[.22, .98], [.22, .24], [.5, .12], [.78, .24], [.78, .98]], 1.9, .06, { w: .045, tone: .8 });
      eyes(p, .57, .46, .07, { wake: wake * clamp(open * 2 - 1), look });
    }
    p.line(frame, { w: .06, tone: .95, wob: .014, taper: .3 }); p.line([[.08, .985], [.93, .98]], { w: .045, tone: .75 });
    const x = hinge + reach, leaf = [[hinge, .985], [hinge, .28], [hinge + reach * .45, .13 - tilt * .3], [x, .28 - tilt], [x, .985 + tilt * .3]];
    p.fill(leaf); p.shade(leaf, .16); p.line([...leaf, leaf[0]], { w: .036, tone: .8, taper: .2, wob: .008 });
    if (swing > .5) for (const [u, v] of [[.28, .4], [.28, .68]]) p.line([[hinge + reach * u, v], [hinge + reach * .72, v], [hinge + reach * .72, v + .17], [hinge + reach * u, v + .17], [hinge + reach * u, v]], { w: .026, tone: .55, smooth: false, taper: .1 });
    p.line(arc(hinge + reach * .86, .63, .032, .036, 0, 6.8, 9), { w: .032, tone: .95, wob: .003 });
    // The padlock strains, pops its shackle and drops off.
    const strain = clamp(unlock / .5), drop = clamp((unlock - .5) / .5);
    if (locked) p.faded(1 - drop ** 3, () => p.with(.5 + drop * .12, .6 - Math.sin(drop * 2.4) * .16 + drop * drop * .6, Math.sin(unlock * 70) * .16 * strain * (1 - drop) + drop * 1.4, 1, 1, () => {
      const body = [[-.17, -.02], [.17, -.03], [.16, .24], [-.16, .24]], up = strain ** 3 * .1;
      p.line(arc(0, -.03 - up, .1, .15, Math.PI, TAU, 10), { w: .05, tone: .95, wob: .005 });
      p.fill(body); p.shade(body, .45); p.line([...body, body[0]], { w: .045, tone: .95, smooth: false, over: .02 });
      dot(p, 0, .08, .03, .035); p.line([[0, .09], [0, .17]], { w: .035, tone: .95 });
    }));
  },
  coin(p, { spin = 0, pop }) {
    if (pop !== undefined) {
      const r = .2 + ease(pop) * .34, size = .2 + .1 * Math.sin(clamp(pop * 1.6) * Math.PI);
      p.faded(1 - pop ** 4, () => {
        for (let i = 0; i < 7; i++) { const a = i / 7 * TAU + .2; p.line([[.5 + Math.cos(a) * r, .5 + Math.sin(a) * r], [.5 + Math.cos(a) * (r + .13), .5 + Math.sin(a) * (r + .13)]], { w: .042, tone: .85 }); }
        p.with(.5, .5 - ease(pop) * .6, Math.sin(pop * 9) * .3, 1, 1, () => {
          p.fill(star(size, .55)); p.line(star(size, .55), { w: .042, tone: .95, smooth: false });
          for (const s of [-1, 1]) p.line(arc(s * .055, .005, .032, .035, Math.PI, TAU, 6), { w: .032, tone: 1, wob: .002, taper: .1 });
          p.line(arc(0, .04, .035, .035, .2, 2.9, 6), { w: .028, tone: 1, wob: .002, taper: .1 });
        });
      });
      return;
    }
    // It hops a little each time it shows its face.
    const face = Math.cos(spin), wide = Math.max(.12, Math.abs(face)), hop = Math.abs(face) ** 3 * .045;
    p.with(.5, .5 + .02 - hop, -.08 + Math.sin(spin) * .07, 1, 1, () => {
      p.fill(arc(0, 0, .3 * wide, .3)); p.shade(arc(0, 0, .29 * wide, .29), .14);
      p.line(arc(0, 0, .29 * wide, .29, -1.9, 10.2, 40), { w: .042, tone: .9, wob: .02, taper: .5 });
      if (wide > .3) p.with(0, 0, 0, wide, 1, () => { p.fill(star(.17)); p.line(star(.17), { w: .036, tone: .9, smooth: false, wob: .008 }); });
    });
  },
  // `look` is where the blob is. `move` is the saw's own velocity.
  saw(p, angle, { look = REST, move = REST } = {}) {
    const speed = Math.hypot(move.x, move.y), rush = clamp(speed / 4), back = Math.atan2(-move.y, -move.x);
    if (rush) for (const [off, long] of [[-.55, .3], [-.1, .5], [.4, .36]]) p.with(.5, .5, back, 1, 1, () => p.line([[.52, off * .62], [.54 + long * rush, off * .62 + p.wild(.02)]], { w: .042, tone: .7 }));
    p.with(.5, .5, angle, 1, 1, () => this.sawBlade(p));
    p.with(.5, .5, this.sawTilt(angle) + clamp(move.x / 30, -.25, .25), 1, 1, () => this.sawFace(p, angle, { look, rush }));
  },
  sawTilt: angle => Math.sin(angle * 2) * .06,
  sawBlade(p) {
    const teeth = 11, rim = Array.from({ length: teeth * 2 + 1 }, (_, i) => { const a = i / 2 / teeth * TAU + (i % 2 ? .16 : 0), r = i % 2 ? .36 : .49; return [Math.cos(a) * r, Math.sin(a) * r]; });
    p.fill(rim); p.shade(rim, .4); p.line(rim, { w: .05, tone: .95, smooth: false, taper: .1, wob: .008 });
    for (let i = 0; i < teeth; i++) { const a = (i + .1) / teeth * TAU; p.line([[Math.cos(a) * .33, Math.sin(a) * .33], [Math.cos(a) * .4, Math.sin(a) * .4]], { w: .025, tone: .55 }); }
  },
  sawFace(p, angle, { look = REST, rush = 0 } = {}) {
    p.fill(SAW_HUB); p.line(arc(0, 0, .285, .285, -.5, 6.2), { w: .034, tone: .75, wob: .012 });
    eyes(p, 0, -.04, .078, { look, mean: 1, gap: 1.3 });
    const bite = .02 + .035 * rush * (1 + Math.sin(angle * 5)), jaw = [-.15, -.09, -.03, .03, .09, .15];
    for (const s of rush ? [-1, 1] : [1]) p.line(jaw.map((x, i) => [x, .145 + s * bite * (i % 5 ? (s < 0 ? .45 : 1) : .3) + (i % 2 ? -.018 : .018)]), { w: .034, tone: .95, smooth: false, wob: .003 });
  },
  trigger(p, lit = 0) {
    for (const [a, b] of [[[.1, .1], [.9, .1]], [[.9, .1], [.9, .9]], [[.9, .9], [.1, .9]], [[.1, .9], [.1, .1]]]) for (let i = 0; i < 4; i++) { const u = i / 4 + .03, v = u + .15, q = t => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)]; p.line([q(u), q(v)], { w: .038, tone: .8, wob: .008, taper: .15 }); }
    const bolt = [[.56, .18], [.3, .55], [.49, .54], [.41, .84], [.71, .42], [.52, .43], [.56, .18]];
    if (lit) p.shade(bolt, .45 * lit); p.line(bolt, { w: .045, tone: .9, smooth: false, taper: .1, wob: .008 });
  },
  // Feet at the origin, facing right. Everything on the blob goes through `bend`, so the eyes ride the ink.
  blob(p, { vx, vy, grounded, run, t, blink, sway: lag = REST, sit = Number(grounded) }) {
    const TALL = .69, HALF = TALL / 2, pace = clamp(Math.abs(vx) / 5) * sit, wave = run / 1.5 * TAU;
    // It keeps its poise on the ground and only lets go in the air.
    const sway = { x: lag.x * (1 - .7 * sit), y: lag.y };
    const peek = grounded && !pace ? Math.max(0, Math.sin(t * 1.35)) ** 12 : 0, squash = clamp(sway.y, -.3, .46) + Math.sin(t * 2.7) * .022 * (1 - pace) - peek * .14;
    const speed = Math.hypot(vx, vy), air = 1 - sit, pull = clamp((speed - 2) / 16) * air, ux = vx / (speed || 1), uy = -vy / (speed || 1), wag = Math.sin(t * 19) * .05 * pull;
    const bend = ([x, h]) => {
      const low = clamp(1 - h / TALL);
      // Walking: the body glides with a slight lean while small ripples run back along its hem, like shuffling feet.
      h += pace * (.085 * low ** 3 * Math.max(0, Math.sin(x / .4 * TAU + wave)) + .008 * Math.sin(wave * 2) * (1 - low));
      x += pace * .05 * (1 - low);
      x *= (1 + squash * .7) * (1 + Math.max(0, squash) * .8 * low); h *= 1 - squash;
      if (pull) {
        const dy = h - HALF, behind = -(x * ux + dy * uy) / HALF;
        if (behind > 0) { const across = dy * ux - x * uy, tail = pull * .3 * behind ** 2.6, pinch = -across * .55 * Math.min(1, behind ** 2) * pull + wag * behind ** 2; x += -ux * tail - uy * pinch; h += -uy * tail + ux * pinch; }
      }
      return [x + sway.x * (1 - low) ** 1.4, -h];
    };
    const fuss = 1 + Math.min(2.5, Math.abs(sway.y) * 8 + Math.abs(sway.x) * 6), signed = (v, k) => Math.sign(v) * Math.abs(v) ** k;
    const body = Array.from({ length: 45 }, (_, i) => {
      const a = i / 44 * TAU - Math.PI / 2, c = Math.cos(a), s = Math.sin(a), flat = s < 0 ? lerp(1, .62, sit) : 1;
      const r = 1 + fuss * (.013 * Math.sin(a * 3 + t * 3.4) + .011 * Math.sin(a * 5 - t * 5.1)), tip = Math.exp(-(((a - Math.PI / 2 - .12) / .3) ** 2));
      const [x, y] = bend([signed(c, flat) * .355 * r, HALF + signed(s, flat) * HALF * (s < 0 ? 1 : r) + tip * .035]);
      return [x + tip * sway.x * .35, grounded ? Math.min(0, y) : y];
    });
    p.fill(body, p.color); p.line([...body, ...body.slice(1, 4)], { w: .045, tone: 1, taper: .2, wob: .003, boil: .4 }); p.line(body.slice(8, 38), { w: .035, tone: .85, taper: .6, wob: .03 });
    const shine = arc(-.06, HALF, .24, .25, 2.2, 3, 7).map(bend); inColor(p, p.paper, () => p.line(shine, { w: .042, tone: .75, wob: .004 }));

    const falling = !grounded && vy > 3, wide = falling ? 1.18 : 1, wince = squash > .2, short = clamp(1 - squash * .9, .5, 1.25);
    const look = pace ? [.032, .005] : falling ? [.012, .045] : !grounded ? [.02, -.045] : peek ? [Math.sin(t * 5) * .035, -.02] : [.022, .012];
    for (const [ex, eh, size] of [[.02, .43, .092], [.205, .435, .076]]) {
      const [x, y] = bend([ex, eh]), rx = size * wide, ry = size * 1.2 * wide * short;
      if (blink || wince) inColor(p, p.paper, () => {
        const s = ex < .1 ? 1 : -1; p.line(wince ? [[x - s * rx * .8, y - ry * .7], [x + s * rx * .7, y], [x - s * rx * .8, y + ry * .7]] : [[x - rx, y], [x, y + .02], [x + rx, y]], { w: .042, tone: 1, wob: .003, smooth: false, taper: .2 });
      }); else { dot(p, x, y, rx, ry, p.paper); dot(p, x + look[0], y + look[1] * short, falling ? .029 : .038, (falling ? .034 : .046) * short); }
    }
    const [mx, my] = bend([.125, .27]);
    if (falling) dot(p, mx, my, .038, .05, p.paper);
    else inColor(p, p.paper, () => p.line(wince ? [[mx - .06, my], [mx - .02, my - .02], [mx + .02, my + .01], [mx + .06, my - .01]] : [[mx - .045, my - .012], [mx, my + .014], [mx + .05, my - .016]], { w: .03, tone: 1, wob: .003, taper: .2 }));
  },
  // Each `seed` spills differently, and a little off centre. After a second only the stain is left.
  splat(p, t, seed = 1) { const { shift, size } = spill(seed); p.with(...shift, 0, size, size, () => this.spilled(p, t, seed)); },
  spilled(p, t, seed) {
    const { edge, drops, tilt, eyes: middle, shine } = spill(seed), u = clamp(t / .17), burst = 1 + 2.2 * (u - 1) ** 3 + 1.2 * (u - 1) ** 2, seep = burst * (.95 + .06 * ease(t / 1.4)), fly = ease(t / .24), fresh = 1 - clamp((t - .85) / .35);
    p.start(seed * 97);
    const pool = edge.map(([x, y]) => [x * seep, y * seep]);
    p.fill(pool, p.color); p.line([...pool, ...pool.slice(0, 2)], { w: .032, tone: 1, taper: .1, wob: .006, boil: .5 });
    for (const { at: [x, y], a, size, long } of drops) p.with(x * fly, y * fly, a, 1 + (long - 1) * (2 - fly), 1, () => { dot(p, 0, 0, size, size * .92); p.line(arc(0, 0, size, size * .92, 0, 6.8, 9), { w: .02, tone: 1, wob: .006, boil: .5 }); });
    if (!fresh) return;
    p.faded(fresh, () => inColor(p, p.paper, () => {
      p.line(arc(0, 0, .2 * burst, .18 * burst, shine - .4, shine + .4, 6), { w: .032, tone: .7 });
      p.with(...middle, tilt, 1, 1, () => { for (const s of [-1, 1]) for (const q of [-1, 1]) p.line([[s * .1 - .048, q * -.05], [s * .1 + .048, q * .05]], { w: .04, tone: 1, wob: .004, taper: .1 }); });
    }));
  },
  // Ink flicked off by a jump or a landing.
  puff(p, t, { seed = 1, power = .5 } = {}) {
    p.start(seed * 31);
    const n = 2 + Math.round(power * 4), time = t * .42;
    for (let i = 0; i < n; i++) {
      const s = i % 2 ? 1 : -1, x = s * (.3 + (1 + p.rng() * 1.6) * time), up = 1.6 + p.rng() * 2.2 * (.5 + power), y = Math.min(0, -(up * time - 9 * time * time)), r = (.022 + p.rng() * .03) * (1 - t ** 3);
      dot(p, x, y, r * (y === 0 ? 1.7 : 1), r * (y === 0 ? .6 : 1.15));
    }
  },
};
