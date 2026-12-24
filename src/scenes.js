// The moving pictures on the homepage. Each one plays the real game or draws with the real editor.
// A scene has a `poster`, the still it holds without motion, and `advance`, which returns true each time it comes round.
import { drawPage, endingLayout } from './draw.js';
import { drawEnding, planEnding } from './ending.js';
import { startGame, stepGame, STEP } from './engine.js';
import { TYPES, emptyLevel, paintObject, paintTrigger } from './level.js';
import { pressedKeys } from './replay.js';
import { beforeStep, openStage, watchStep } from './stage.js';

const LEAD_IN = .5, TEAR_AFTER = .7, SPLAT_HOLD = 1.3, ENDING_HOLD = 4;
const RIGHT = 2;

// One attempt, acted out from its recorded key presses.
export function openTake(level, inputs) {
  const game = startGame(level), stage = openStage(game), keys = pressedKeys(inputs);
  let owed = 0, over = 0;
  return {
    game, stage,
    // Seconds since the attempt ended.
    get over() { return over; },
    advance(elapsed) {
      if (game.status !== 'playing') { over += elapsed; return; }
      for (owed += elapsed; owed >= STEP && game.status === 'playing'; owed -= STEP) {
        const input = keys.next().value, before = beforeStep(game);
        stepGame(game, input); watchStep(stage, game, before);
      }
    },
  };
}

function drawTake(ctx, level, { game, stage, over }, { view, clock, stain, still }) {
  drawPage(ctx, level, {
    mode: 'play', view, game, ...(!still && { stage }), animationTime: still ? 0 : clock,
    ...(game.status === 'dead' && { deathStain: still ? stain : { ...stain, age: over } }),
  });
}

// The whole game, from the first mistake to every attempt replaying at once.
export function playthrough({ level, runs }, { onTear }) {
  const plan = planEnding(runs), view = { x: 0, y: 0, width: level.width, height: level.height };
  let index, take, clock = 0, still;
  const begin = next => { index = next; take = openTake(level, runs[index].inputs); };
  begin(0);
  return {
    view,
    poster() { begin(0); still = true; },
    advance(elapsed) {
      still = false; clock += elapsed; take.advance(elapsed);
      if (take.game.status === 'dead' && take.over >= TEAR_AFTER) { onTear(); begin(index + 1); }
      else if (take.game.status === 'won' && take.over >= plan.total + ENDING_HOLD) { onTear(); begin(0); return true; }
    },
    draw(ctx) {
      if (take.game.status === 'won') {
        drawEnding(ctx, level, plan, take.over, { ...take, layout: endingLayout(level, ctx.canvas.clientWidth) });
      } else drawTake(ctx, level, take, { view, clock, still, stain: runs[index].stain });
    },
  };
}

// A close look at one attempt, from just before its trap goes off. `sprung` is when the poster freezes.
export function closeUp({ level, runs }, { run, view, from, sprung }) {
  const { inputs, stain } = runs[run];
  let take, waited, clock = 0, still;
  const begin = time => { take = openTake(level, inputs); take.advance(time); waited = 0; };
  begin(from);
  return {
    view,
    poster() { begin(sprung); still = true; },
    advance(elapsed) {
      still = false; clock += elapsed; waited += elapsed;
      if (waited > LEAD_IN) take.advance(elapsed);
      if (take.over < SPLAT_HOLD) return false;
      begin(from); return true;
    },
    draw(ctx) { drawTake(ctx, level, take, { view, clock, stain, still }); },
  };
}

// Every attempt on the light table. `seek` moves to any moment, from 0 to 1.
export function lightTable({ level, runs }) {
  const plan = planEnding(runs, { stamped: false }), view = { x: 0, y: 0, width: level.width, height: level.height };
  let time = 0, still;
  return {
    view,
    get at() { return Math.min(1, time / plan.total); },
    seek(at) { time = at * plan.total; },
    poster() { time = plan.total; still = true; },
    advance(elapsed) {
      still = false; time += elapsed;
      if (time < plan.total + ENDING_HOLD) return false;
      time = 0; return true;
    },
    draw(ctx) { drawEnding(ctx, level, plan, Math.min(time, plan.total), { still, layout: endingLayout(level, ctx.canvas.clientWidth) }); },
  };
}

// The editor, drawing a small trap and then trying it out.
const LESSON = { width: 18, height: 9, floor: 7, spikes: [9, 10], trigger: 8 };
const CELL_TIME = .05, PAUSE = .45, AIM_TIME = 1.7;
export function lesson() {
  const { width, height, floor, spikes, trigger } = LESSON, view = { x: 0, y: 0, width, height };
  const row = (type, layer, xs, y) => xs.map(x => ({ type, layer, x, y }));
  const columns = Array.from({ length: width }, (_, x) => x);
  const strokes = [
    [...row(TYPES.BLOCK, 2, columns, floor), ...row(TYPES.BLOCK, 2, columns.toReversed(), floor + 1)],
    row(TYPES.SPAWN, 2, [2], floor - 1), row(TYPES.EXIT, 2, [15], floor - 1),
    row(TYPES.SPIKE_UP, 1, spikes, floor),
    [floor - 3, floor - 2, floor - 1].map(y => ({ type: 'trigger', layer: 3, x: trigger, y })),
  ];
  let start = PAUSE;
  const marks = strokes.flatMap((cells, stroke) => {
    const timed = cells.map((cell, i) => ({ ...cell, stroke, time: start + i * CELL_TIME }));
    start = timed.at(-1).time + PAUSE; return timed;
  });
  const aimed = start, tried = aimed + AIM_TIME;

  function sketch(time) {
    const level = emptyLevel(width, height, 'Easy one', ['Spikes', 'Floor', 'Trigger']), groups = new Map();
    let cue;
    for (const { type, layer, x, y, stroke, time: drawn } of marks) {
      if (drawn > time) break;
      if (type === 'trigger') cue = paintTrigger(level, layer, x, y, cue?.id);
      else groups.set(stroke, paintObject(level, layer, type, x, y, groups.get(stroke)).group);
    }
    if (time >= aimed) cue.targets = level.layers[0].objects.map(({ id, x, y }) => ({ id, x, y: y - 1 }));
    // Whatever is under the pencil shows as selected, and the spikes stay that way so they can be seen in the floor.
    return { level, cue, selected: new Set(time > tried ? [] : [groups.get(3)].filter(Boolean).map(group => `o:${group}`)) };
  }

  const finished = sketch(tried).level;
  let time = 0, clock = 0, take = null, still;
  return {
    view,
    poster() { time = tried; take = null; still = true; },
    advance(elapsed) {
      still = false; clock += elapsed;
      if (take) take.advance(elapsed);
      else if ((time += elapsed) >= tried) take = openTake(finished, [[RIGHT, 10 / STEP]]);
      if (!take || take.over < SPLAT_HOLD) return false;
      time = 0; take = null; return true;
    },
    draw(ctx) {
      if (take) {
        const { player } = take.game;
        drawTake(ctx, finished, take, { view, clock, still, stain: { x: player.x + player.w / 2, y: player.y + player.h / 2, seed: 4021 } });
        return;
      }
      const { level, cue, selected } = sketch(time);
      drawPage(ctx, level, { mode: 'edit', view, selected, trigger: cue, triggerTool: time >= aimed, showPath: true });
    },
  };
}
