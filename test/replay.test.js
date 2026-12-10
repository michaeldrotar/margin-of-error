import test from 'node:test';
import assert from 'node:assert/strict';
import { PLAYER, STEP, startGame, stepGame } from '../src/engine.js';
import { sampleLevel, triggers } from '../src/level.js';
import { beginAttempt, recordAttempt, finishAttempt, replayDuration, replayFrame } from '../src/replay.js';

const page = { width: 32, height: 18 };
function run(outcome, ticks, direction, index, y = 12) {
  const player = { ...PLAYER, x: 4, y, facing: direction, vx: 0, vy: 0 };
  const game = { player, level: { ...page, layers: [] } };
  const attempt = beginAttempt(game);
  for (let i = 0; i < ticks; i++) { player.x += direction * .04; recordAttempt(attempt, game); }
  return finishAttempt(attempt, game, outcome, index);
}

test('attempts replay together, and failed ghosts become stains only at their own death time', () => {
  const first = run('dead', 11, -1, 0), second = run('dead', 23, -1, 1, 19), winner = run('won', 41, 1, 2);
  const runs = [first, second, winner];
  const start = replayFrame(runs, 0);
  assert.deepEqual(start.ghosts.map(p => p.x), [4, 4, 4]); assert.equal(start.stains.length, 0);
  const early = replayFrame(runs, 5 * STEP);
  assert.ok(early.ghosts[0].x < 4 && early.ghosts[2].x > 4, 'the paths advance concurrently');
  const middle = replayFrame(runs, 16 * STEP);
  assert.deepEqual(middle.ghosts.map(p => p.index), [1, 2]); assert.deepEqual(middle.stains.map(s => s.index), [0]);
  const final = replayFrame(runs, replayDuration(runs));
  assert.deepEqual(final.stains.map(s => s.index), [0, 1]); assert.ok(final.stains[1].y < page.height, 'off-page deaths still leave a visible edge splat');
  assert.equal(final.ghosts.length, 1); assert.equal(final.ghosts[0].won, true);
});

test('an interrupted run replays but leaves no death stain', () => {
  const aborted = run('aborted', 11, 1, 0), winner = run('won', 18, 1, 1);
  assert.equal(replayFrame([aborted,winner], 0).ghosts.length, 2);
  const final = replayFrame([aborted,winner], winner.duration);
  assert.equal(final.ghosts.length, 1); assert.deepEqual(final.stains, []);
});

test('each sheet reproduces its own falling floor and rising spikes at the recorded times', () => {
  const level = sampleLevel();
  const [drop, raise] = triggers(level);
  const floor = drop.targets[0].id, spike = raise.targets[0].id;
  const capture = (jumps, index, watched) => {
    const game = startGame(level), attempt = beginAttempt(game);
    const initialY = game.objects.get(watched).y;
    let jump = 0, held = 0, motionTick, movedY;
    for (let tick = 1; tick <= 1500 && game.status === 'playing'; tick++) {
      if (jump < jumps.length && game.player.x + game.player.w / 2 >= jumps[jump]) { held = 100; jump++; }
      stepGame(game, { right: true, jump: held-- > 0 });
      recordAttempt(attempt, game);
      const y = game.objects.get(watched).y;
      if (motionTick === undefined && y !== initialY) { motionTick = tick; movedY = y; }
    }
    return { run: finishAttempt(attempt, game, game.status, index), motionTick, initialY, movedY };
  };
  const fall = capture([], 0, floor);
  const spikes = capture([9], 1, spike);
  const win = capture([10, 19.4], 2, floor);
  const runs = [fall.run, spikes.run, win.run];
  assert.equal(win.run.outcome, 'won');
  assert.ok(fall.movedY > fall.initialY && spikes.movedY < spikes.initialY);
  for (const [attempt, index, id] of [[fall, 0, floor], [spikes, 1, spike]]) {
    const yAt = tick => replayFrame(runs, tick * STEP).terrain.get(id).get(index).y;
    assert.equal(yAt(attempt.motionTick - 1), attempt.initialY);
    assert.ok(Math.abs(yAt(attempt.motionTick - .5) - (attempt.initialY + attempt.movedY) / 2) < .0001);
  }
  const final = replayFrame(runs, replayDuration(runs));
  assert.equal(final.terrain.get(floor).get(0).y, drop.targets[0].y);
  assert.equal(final.terrain.get(floor).has(1), false);
  assert.equal(final.terrain.get(spike).has(0), false);
  assert.equal(final.terrain.get(spike).get(1).y, raise.targets[0].y);
});
