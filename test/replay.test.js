import test from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync, gzipSync } from 'node:zlib';
import { DEATH_CAUSE, PLAYER, STEP, startGame, stepGame } from '../src/engine.js';
import { TYPES, paintObject, triggers } from '../src/level.js';
import { sampleLevel } from '../src/starters.js';
import { beginAttempt, recordAttempt, finishAttempt, planReplay, replayDuration, replayFrame, rerunAttempt } from '../src/replay.js';
import { decodeReplay, decodeReplayCode, encodeReplay, replayLink } from '../src/replay-format.js';
import { decodeCode } from '../src/portable.js';

const RECORDED = 'MOE-REPLAY:TU9SMh-LCAAAAAAAABM9kUloFEEUhq3qTnVNUEREvTYl6MFnnFddNfbMRUTBBQTB7dAMGMmQtEkmYWYQiSiC24AoCu4R9SJqFNGDQjQRETG4JWr0IIhGRRA9aFxAowepmo6Hbur7X9Vb_kcO9wy8ZMPuFrFJ5BBEyf6LIidWxMUmv9JS8NsbS81xUYCoiJxY19jW6lc6bKCpo6PU4K9uaazMLvtxpcFfWepoj8uFBgGi3eYpi1wUSMAwD6JN5KIoALE0bmoqFP1yZ9xaKAuIIgwCQFCZbB4iDEKQaQgyGObzEJkPQSwpNXa2xJWCua0hDUqFoAHTJmo5TI-zNKxRjnNgWalxVva-Ds0xY49ZUNrQfEPZdEKhJUwoa5JIWSOdthQkhIa0Skha0gkFJksmDToAaarPt0JW_heygc2l_guIVtGZRElMkCBWl-Lm5kLJWJa3rpn2pYZIyYwR7GQawrw1LTDjYAiRCnQ-MVkiYJCEzUQoIVJK1sIa5pqECFKP70HVrpsHCsSyYqs_yy9sjiu1pSnIgDKbtY81KKVr3eZBdIqc3Or3rifV1NeTjrvdO8v5wnMvCammXk_zxtjvOjxFcG2vd_gZJdXUo_1k-kc26uBzgoMEwzmV0xQ3YBe2YLGbrp-846FDqqkbe-jEV-yph8tPUxwhuJt8IJ3F0UWkmjq_3XHfsfuc6zd9psiR3477g31gfB99fI2yMfbH4-9dfpHuLJFq6uZlx73LvnM-49sn4p7y_nh81YXZdMQddUbeU7fH-8z4F3L0DKm_y7o9XI4bhig-cIadwVemj13HKbtlij1mfF7fGlJNfT9o9J5B4l5iu1J85tt6d4x1e_wLOTZA2SF2lfOhOv6TDO0wze2-7dRfYm853-tgFy7udxr6_xr9Rzj9Ud01hgcodvVTvEx76cZBgtcJbpvTR7079ARdcPGn8WvClCfsoYeLX1C8QqbeI_iLeLco3qaTntB_mhujqdEDAAA';
const page = { width: 32, height: 18 };
function run(outcome, ticks, direction, index, y = 12, x = 4, deathCause = DEATH_CAUSE.FALL) {
  const player = { ...PLAYER, x, y, facing: direction, vx: 0, vy: 0 };
  const game = { player, level: { ...page, layers: [] }, deathCause: outcome === 'dead' ? deathCause : null };
  const attempt = beginAttempt(game);
  for (let i = 0; i < ticks; i++) { player.x += direction * .04; recordAttempt(attempt, game); }
  return finishAttempt(attempt, game, outcome, index);
}

test('all ghosts appear at once and start moving 10 ms apart with the winner first', () => {
  const first = run('dead', 54, -1, 0), second = run('dead', 66, -1, 1, 19), winner = run('won', 100, 1, 2);
  const runs = [first, second, winner];
  const plan = planReplay(runs), [firstTiming, secondTiming, winningTiming] = plan.timings;
  const start = replayFrame(runs, 0, plan);
  assert.deepEqual(start.ghosts.map(p => p.x), [4, 4, 4]); assert.equal(start.stains.length, 0);
  assert.deepEqual([winningTiming.start, firstTiming.start, secondTiming.start], [0, .01, .02]);
  const early = replayFrame(runs, .005, plan);
  assert.deepEqual(early.ghosts.slice(0, 2), start.ghosts.slice(0, 2));
  assert.ok(early.ghosts[2].x > 4);
  const released = replayFrame(runs, .015, plan);
  assert.ok(released.ghosts[0].x < 4);
  assert.deepEqual(released.ghosts[1], start.ghosts[1]);
  const middle = replayFrame(runs, firstTiming.end, plan);
  assert.deepEqual(middle.ghosts.map(p => p.index), [1, 2]); assert.deepEqual(middle.stains.map(s => s.index), [0]);
  const final = replayFrame(runs, replayDuration(runs));
  assert.deepEqual(final.stains.map(s => s.index), [0, 1]); assert.ok(final.stains[1].y < page.height, 'off-page deaths still leave a visible edge splat');
  assert.equal(final.ghosts.length, 1); assert.equal(final.ghosts[0].won, true);
});

test('an interrupted run replays but leaves no death stain', () => {
  const aborted = run('aborted', 11, 1, 0), winner = run('won', 18, 1, 1);
  const runs = [aborted, winner], plan = planReplay(runs);
  assert.equal(replayFrame(runs, plan.timings[1].start, plan).ghosts.length, 2);
  const final = replayFrame(runs, plan.playDuration, plan);
  assert.equal(final.ghosts.length, 1); assert.deepEqual(final.stains, []);
});

test('replay cuts stillness before and during movement while preserving a moving trap', () => {
  const game = startGame(sampleLevel()), attempt = beginAttempt(game);
  const trapId = triggers(game.level)[0].targets[0].id, trap = game.objects.get(trapId);
  const startX = game.player.x, startY = trap.y;
  const record = (ticks, action = () => {}) => {
    for (let i = 0; i < ticks; i++) { action(); recordAttempt(attempt, game); }
  };
  record(120);
  record(4, () => { game.player.x += .25; });
  record(120);
  record(4, () => { trap.y += .25; });
  record(120);
  record(4, () => { game.player.x += .25; });
  record(120);
  const racing = finishAttempt(attempt, game, 'aborted', 0);
  assert.equal(racing.duration, 12 * STEP);
  const initial = replayFrame([racing], 2 * STEP);
  assert.ok(Math.abs(initial.ghosts[0].x - (startX + .5)) < .001);
  const movingTrap = replayFrame([racing], 6 * STEP);
  assert.ok(Math.abs(movingTrap.ghosts[0].x - (startX + 1)) < .001);
  assert.equal(movingTrap.terrain.get(trapId).get(0).y, startY + .5);
});

test('a long failed attempt still finishes before the winning ghost', () => {
  const runs = [run('dead', 160, -1, 0), run('won', 2, 1, 1, 12, 20)];
  const plan = planReplay(runs), [failed, winner] = plan.timings;
  assert.ok(winner.start < failed.start && failed.start < failed.end && failed.end < winner.end);
  assert.equal(winner.end - winner.start, runs[1].duration);
  const afterFailure = replayFrame(runs, failed.end, plan);
  assert.deepEqual(afterFailure.stains.map(s => s.index), [0]);
  assert.deepEqual(afterFailure.ghosts.map(ghost => ghost.index), [1]);
  assert.ok(afterFailure.ghosts[0].x < replayFrame(runs, winner.end, plan).ghosts[0].x);
  assert.ok(plan.notes.find(note => note.index === 0).start >= failed.end);
});

test('a fast fall earns a handwritten reaction at landing', () => {
  const player = { ...PLAYER, x: 4, y: 12, facing: 1, vx: 0, vy: 22, grounded: false };
  const game = { player, level: { ...page, layers: [] } };
  const attempt = beginAttempt(game);
  player.y += player.vy * STEP;
  recordAttempt(attempt, game);
  Object.assign(player, { vy: 0, grounded: true });
  recordAttempt(attempt, game);
  const landed = finishAttempt(attempt, game, 'aborted', 0);
  const plan = planReplay([landed]);
  const [note] = plan.notes;
  assert.equal(note.text, 'Oof!');
  assert.ok(note.start > 2 * STEP, 'the writer reacts after the landing');
  assert.deepEqual(replayFrame([landed], 2 * STEP, plan).reactions, []);
});

test('a replay writes one varied note per death cluster and keeps writing after a short run', () => {
  const runs = [
    run('dead', 11, -1, 0),
    run('dead', 15, -1, 1, 12, 5, DEATH_CAUSE.SPIKE),
    run('dead', 19, -1, 2),
    run('dead', 26, -1, 3, 12, 12, DEATH_CAUSE.SPIKE),
    run('dead', 31, -1, 4, 12, 19, DEATH_CAUSE.SPIKE),
    run('dead', 37, -1, 5, 5, 10, DEATH_CAUSE.CRUSH),
    run('dead', 42, -1, 6, 5, 19, DEATH_CAUSE.EDGE),
    run('dead', 46, -1, 7, 5, 27),
    run('won', 60, 1, 8, 12, 28),
  ];
  const plan = planReplay(runs);
  const [first, second, third] = plan.notes;
  assert.deepEqual(plan.notes.map(note => note.index), [0, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(plan.notes.map(note => note.text), ['Splat!', 'Ouch!', 'Poked!', 'Squish!', 'Off page!', 'Whoops!', 'Finally!']);
  assert.ok(first.writing.duration > .3 && first.writing.duration < .4);
  assert.ok(first.start < plan.playDuration && plan.duration > plan.playDuration);
  assert.ok(third.start > second.start + second.writing.duration * .75 && third.start < second.end);
  const overlap = replayFrame(runs, (third.start + second.end) / 2, plan);
  assert.deepEqual(overlap.reactions.filter(note => note.inkTime < note.writing.duration).map(note => note.index), [second.index, third.index]);
  const stopped = replayFrame(runs, plan.playDuration, plan);
  const complete = replayFrame(runs, plan.duration, plan);
  assert.deepEqual(complete.ghosts, stopped.ghosts);
  assert.deepEqual(complete.stains, stopped.stains);
  assert.equal(complete.stains.length, 8);
  const afterFinish = replayFrame(runs, Math.max(plan.playDuration, third.start) + .02, plan);
  const writingAfterFinish = afterFinish.reactions.find(note => note.index === third.index);
  assert.ok(writingAfterFinish.inkTime > 0 && writingAfterFinish.inkTime < third.writing.duration);
  assert.deepEqual(complete.reactions.map(note => note.inkTime), plan.notes.map(note => note.writing.duration));
});

test('shared replays preserve moving traps, coins, stains and handwritten reactions', async () => {
  const level = sampleLevel();
  const coin = paintObject(level, level.layers[0].id, TYPES.COIN, 4, 13);
  const [drop, raise] = triggers(level);
  const floor = drop.targets[0].id, spike = raise.targets[0].id;
  const capture = (jumps, index, watched) => {
    const game = startGame(level), attempt = beginAttempt(game);
    const initialY = game.objects.get(watched).y;
    let jump = 0, held = 0, motionTick, movedY;
    for (let tick = 1; tick <= 1500 && game.status === 'playing'; tick++) {
      if (jump < jumps.length && game.player.x + game.player.w / 2 >= jumps[jump]) { held = 100; jump++; }
      const input = { right: true, jump: held-- > 0 };
      stepGame(game, input);
      recordAttempt(attempt, game, input);
      const y = game.objects.get(watched).y;
      if (motionTick === undefined && y !== initialY) { motionTick = attempt.ticks; movedY = y; }
    }
    return { run: finishAttempt(attempt, game, game.status, index, 4321 + index), motionTick, initialY, movedY };
  };
  const fall = capture([], 0, floor);
  const spikes = capture([9.45], 1, spike);
  const win = capture([9.45, 18.9, 24.6], 2, floor);
  const originalRuns = [fall.run, spikes.run, win.run];
  const bytes = await encodeReplay(level, originalRuns), link = replayLink(bytes, 'https://example.com/editor?example=1#old');
  assert.match(link, /^https:\/\/example\.com\/replays#[\w-]+$/);
  const shared = await decodeReplayCode(link);
  assert.deepEqual(shared, { level, runs: originalRuns });
  const older = link.replace('/replays#', '/play#replay=');
  assert.deepEqual(await decodeReplayCode(` ${older.slice(0, 60)}\n${older.slice(60)} `), shared);
  const posesOnly = originalRuns.map(({ inputs, ...run }) => run);
  assert.deepEqual(await decodeReplay(await encodeReplay(level, posesOnly)), { level, runs: posesOnly });
  const unshaped = posesOnly.map(run => ({ ...run, stain: run.stain && { ...run.stain, seed: undefined } }));
  assert.deepEqual((await decodeReplay(await encodeReplay(level, unshaped))).runs.map(run => run.stain?.seed), [20, 21, undefined]);
  const unknownVersion = bytes.slice(); unknownVersion[3] = 57;
  await assert.rejects(decodeReplay(unknownVersion), /Unsupported replay file format/);
  const { runs } = shared;
  assert.equal(win.run.outcome, 'won');
  assert.ok(fall.movedY > fall.initialY && spikes.movedY < spikes.initialY);
  assert.equal(fall.run.reaction.text, 'Yikes!');
  assert.equal(fall.run.reaction.time, fall.motionTick * STEP);
  const plan = planReplay(runs);
  const [[coinId, collectedTick]] = runs[2].coinPickups;
  const winner = plan.timings[2], pickupTime = winner.start + (winner.end - winner.start) * collectedTick * STEP / win.run.duration;
  assert.equal(coinId, coin.id);
  assert.equal(replayFrame(runs, pickupTime - STEP, plan).collectedCoins.size, 0);
  assert.deepEqual([...replayFrame(runs, pickupTime, plan).collectedCoins], [coin.id]);
  const deathNotes = plan.notes.filter(note => note.cause).map(note => note.text);
  assert.deepEqual(deathNotes, ['Splat!', 'Ouch!']);
  for (const [attempt, index, id] of [[fall, 0, floor], [spikes, 1, spike]]) {
    const { start, end } = plan.timings[index];
    const yAt = tick => replayFrame(runs, start + (end - start) * tick * STEP / attempt.run.duration, plan).terrain.get(id).get(index).y;
    assert.ok(Math.abs(yAt(attempt.motionTick - 1) - attempt.initialY) < .0001);
    assert.ok(Math.abs(yAt(attempt.motionTick - .5) - (attempt.initialY + attempt.movedY) / 2) < .0001);
  }
  const final = replayFrame(runs, replayDuration(runs));
  assert.equal(final.terrain.get(floor).get(0).y, drop.targets[0].y);
  assert.equal(final.terrain.get(floor).get(1).y, drop.targets[0].y);
  assert.equal(final.terrain.get(spike).has(0), false);
  assert.equal(final.terrain.get(spike).get(1).y, raise.targets[0].y);
});

test('waiting adds nothing to a shared replay and does not change the run', () => {
  const play = wait => {
    const game = startGame(sampleLevel()), attempt = beginAttempt(game);
    for (const [input, ticks] of [[{}, wait], [{ right: true }, 60], [{}, wait], [{ left: true, jump: true }, 40], [{}, wait]]) {
      for (let tick = 0; tick < ticks; tick++) { stepGame(game, input); recordAttempt(attempt, game, input); }
    }
    return finishAttempt(attempt, game, 'aborted', 0);
  };
  const patient = play(2000);
  assert.deepEqual(patient, play(500));
  assert.deepEqual(rerunAttempt(sampleLevel(), patient.inputs, 0), patient);
});

// If this fails after an engine change, shared replays no longer play as recorded. Raise PHYSICS and record a new code.
test('a recorded replay still plays out the same way', async () => {
  const { level, runs } = await decodeReplayCode(RECORDED);
  assert.equal(level.name, 'Mind the margin');
  assert.equal(runs.length, 32);
  const endings = {};
  for (const { ending, outcome } of runs) endings[ending.cause ?? outcome] = (endings[ending.cause ?? outcome] ?? 0) + 1;
  assert.deepEqual(endings, { fall: 14, spike: 8, buzzsaw: 8, edge: 1, won: 1 });
});

test('a replay from different physics is refused', async () => {
  const bytes = decodeCode('', RECORDED.slice('MOE-REPLAY:'.length), Infinity, 'Replay');
  // The first byte is the physics version and the next is part of the hash of the endings.
  for (const offset of [0, 1]) {
    const data = gunzipSync(bytes.subarray(4)); data[offset] ^= 2;
    await assert.rejects(decodeReplay(Buffer.concat([bytes.subarray(0, 4), gzipSync(data)])), /different version of the game/);
  }
});
