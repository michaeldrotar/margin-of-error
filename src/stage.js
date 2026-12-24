// Watches a playtest and remembers what the drawing needs to act it out: what is awake, what just bounced and how
// the blob is wobbling. It never changes the game.
import { STEP } from './engine.js';
import { jelly, sway } from './jelly.js';
import { TYPES } from './level.js';

const PUFF_TIME = .42, POP_TIME = .6, HARD_LANDING = 3;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const ease = t => 1 - (1 - clamp(t)) ** 3;

// Eyes open as something sets off and shut a moment after it stops.
export const waking = (started, stopped = null) => clamp(started / .09) * (stopped === null ? 1 : 1 - clamp((stopped - .55) / .15));
// A spring's plate shoots out, then rings down to rest.
export const recoil = since => since < 0 || since > .9 ? 0 : Math.exp(-since * 5.5) * Math.cos(since * 21) * .5 * clamp(since / .03);
export const sprung = since => since < 0 || since > .95 ? {}
  : { ext: recoil(since), wake: clamp((.95 - since) / .12), wag: Math.exp(-since * 4) * Math.sin(since * 27) * .13 };
export const flexed = since => since < 0 || since > .9 ? 0 : Math.exp(-since * 6) * Math.cos(since * 23) * clamp(since / .04);
export const blinking = t => t % 3.1 > 2.96;
// The padlock pops, the door swings past its stop, and it gulps once it has swallowed the blob.
export function doorway(unlocked, leaving = -1) {
  const swing = clamp((unlocked - .55) / .5), shut = ease((leaving - .3) / .1), gulp = leaving - .38;
  return {
    locked: unlocked < .6, unlock: clamp(unlocked / .6), wake: 1, open: swing && (1 + 1.6 * (swing - 1) ** 3 + .6 * (swing - 1) ** 2) * (1 - shut),
    sway: { x: unlocked > 0 && unlocked < .35 ? Math.sin(unlocked * 75) * .06 : 0, y: gulp > 0 ? -Math.exp(-gulp * 5) * Math.sin(gulp * 19) * .3 : 0 },
  };
}

export function openStage(game) {
  return { time: 0, run: 0, body: { ...jelly(), sit: 1 }, puffs: [], pops: [], movers: new Map(), bounces: new Map(), landings: new Map(),
    perch: null, unlocked: game.coinCount ? null : -Infinity };
}

// Call after every engine step. `before` is the player as it was, from `beforeStep`.
export const beforeStep = ({ player: { x, vy, grounded } }) => ({ x, vy, grounded });
export function watchStep(stage, game, before) {
  const { player, objects } = game, feet = { x: player.x + player.w / 2, y: player.y + player.h };
  stage.time += STEP;
  const flick = power => stage.puffs.push({ ...feet, at: stage.time, power });
  if (player.grounded) stage.run += Math.abs(player.x - before.x);
  // The blob starts a page hanging a hair above its floor, so the first moments count as standing.
  sway(stage.body, player.vx, player.vy, STEP, { grounded: player.grounded || stage.time < .1 });
  stage.perch = null;
  for (const o of objects.values()) {
    if (player.grounded && o.type === TYPES.ONE_WAY && Math.abs(o.y - feet.y) < .015 && o.x < player.x + player.w && o.x + 1 > player.x) {
      stage.perch ??= o.id;
      if (!before.grounded && before.vy > HARD_LANDING) stage.landings.set(o.id, stage.time);
    }
    let seen = stage.movers.get(o.id);
    if (!seen && !o.motion) continue;
    if (!seen) stage.movers.set(o.id, seen = { x: o.x, y: o.y, lag: jelly(), from: stage.time, to: null });
    const vx = (o.x - seen.x) / STEP, vy = (o.y - seen.y) / STEP;
    if (!vx && !vy && !o.motion) seen.to ??= stage.time;
    else if (seen.to !== null) { seen.from = stage.time; seen.to = null; }
    sway(seen.lag, vx, vy, STEP, { give: .7 });
    Object.assign(seen, { x: o.x, y: o.y, vx, vy });
  }
  if (player.grounded && !before.grounded && before.vy > HARD_LANDING) flick(clamp(before.vy / 16));
  for (const event of game.events) {
    if (event.type === 'jump') flick(.3);
    if (event.type === 'bounce') { flick(1); stage.bounces.set(event.id, stage.time); }
    if (event.type === 'coin') { const { id, x, y } = objects.get(event.id); stage.pops.push({ id, x, y, at: stage.time }); }
  }
  if (!game.coinsRemaining.size) stage.unlocked ??= stage.time;
  stage.puffs = stage.puffs.filter(puff => stage.time - puff.at < PUFF_TIME);
  stage.pops = stage.pops.filter(pop => stage.time - pop.at < POP_TIME);
}

export const puffAge = (stage, puff) => (stage.time - puff.at) / PUFF_TIME;
export const popAge = (stage, pop) => (stage.time - pop.at) / POP_TIME;
export const sinceBounce = (stage, id) => stage.time - (stage.bounces.get(id) ?? Infinity);
export const sinceLanding = (stage, ids) => stage.time - Math.max(...ids.map(id => stage.landings.get(id) ?? -Infinity));

// How a tile is behaving: how wide awake it is, how it leans, how fast it moves and which way the blob is.
export function mood(stage, game, o) {
  const seen = stage.movers.get(o.id), { player } = game;
  const look = { x: player.x + player.w / 2 - o.x - .5, y: player.y + player.h / 2 - o.y - .5 };
  if (!seen) return { wake: 0, look };
  const { lag, vx, vy, from, to } = seen;
  return { wake: waking(stage.time - from + STEP, to === null ? null : stage.time - to), sway: lag, move: { x: vx, y: vy }, look };
}
