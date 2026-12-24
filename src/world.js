// The starter map: pages that the blob really runs and jumps across, driven through the game's own engine.
import { PLAYER, STEP, startGame, stepGame } from './engine.js';
import { fromWire } from './format.js';
import { TYPES, addLayer, cloneLevel, paintObject } from './level.js';
import { beforeStep, openStage, watchStep } from './stage.js';

const COASTING = 105, CLOSE = .05, LONGEST_RUN = 60;
export const middle = stop => stop.x + .5;

// Each zone is a page of scenery with a line of doors. Its `jumps` say where the blob jumps on the way right and left.
export function layoutWorld(zones) {
  const stops = [];
  return { stops, zones: zones.map(({ page, levels, jumps }) => {
    const zone = { scenery: fromWire(page), jumps, stops: levels.map(level => ({ ...level })) };
    for (const stop of zone.stops) Object.assign(stop, { zone, number: stops.push(stop) });
    return zone;
  }) };
}

// Puts the blob in front of a door. `step` then plays one tick of the game, heading for a stop when it is given one,
// and tells whether the blob has come to rest there.
export function standAt(stop) {
  const { scenery, jumps } = stop.zone, level = cloneLevel(scenery), layer = addLayer(level);
  paintObject(level, layer.id, TYPES.SPAWN, stop.x, stop.y);
  // The game needs a door on the page. It waits in a corner until the blob goes in at one of the map's own.
  const exit = paintObject(level, layer.id, TYPES.EXIT, level.width - 1, 0);
  const game = startGame(level), stage = openStage(game), { player } = game;
  let before;
  return {
    game, stage,
    get x() { return player.x + PLAYER.w / 2; },
    get y() { return player.y + PLAYER.h; },
    step(goal) {
      const { x } = this, input = {};
      if (goal) {
        const away = middle(goal) - x, way = Math.sign(away), coast = player.vx * way > 0 ? player.vx ** 2 / (2 * COASTING) : 0;
        if (Math.abs(away) <= CLOSE && !player.vx && player.grounded) return true;
        input.right = away > Math.max(coast, CLOSE); input.left = -away > Math.max(coast, CLOSE);
        input.jump = jumps[way > 0 ? 'right' : 'left'].some(jump => (jump - before) * way > 0 && (jump - x) * way <= 0);
      }
      before = x;
      const was = beforeStep(game);
      stepGame(game, input); watchStep(stage, game, was);
      return false;
    },
    goIn({ x, y }) { Object.assign(game.objects.get(exit.id), { x, y }); },
  };
}

// The way the blob really goes from each door to the next, as points.
export function trails({ stops }) {
  const blob = standAt(stops[0]), last = stops.at(-1), paths = stops.slice(1).map((to, i) => ({ from: stops[i], to, marks: [{ x: middle(stops[i]), y: stops[i].y + 1 }] }));
  let leg = 0;
  for (let time = 0; time < LONGEST_RUN && !blob.step(last); time += STEP) {
    paths[leg].marks.push({ x: blob.x, y: blob.y });
    if (paths[leg + 1] && blob.x >= middle(paths[leg].to)) leg++;
  }
  return paths;
}

// A level opens once the one before it is finished. The first is always open, and a finished one stays open.
export const openStops = (stops, done) => new Set(stops.filter(({ id }, i) => !i || done.has(id) || done.has(stops[i - 1].id)).map(({ id }) => id));
// Where to carry on: the first open level that is not finished yet.
export const nextStop = (stops, open, done) => stops.find(({ id }) => open.has(id) && !done.has(id))?.id;
