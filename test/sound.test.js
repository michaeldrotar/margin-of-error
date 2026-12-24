import test from 'node:test';
import assert from 'node:assert/strict';
import { DEATH_CAUSE, startGame, stepGame } from '../src/engine.js';
import { SONGS, TYPES, emptyLevel, paintObject, paintTrigger } from '../src/level.js';
import { planReplay, rerunAttempt } from '../src/replay.js';
import { replayCues, stepSounds } from '../src/sound.js';
import { MUSIC, SOUNDS } from '../src/soundtrack.js';

const RIGHT = 2;

function hallway() {
  const level = emptyLevel(16, 10), { id } = level.layers[0];
  for (let x = 0; x < 16; x++) paintObject(level, id, TYPES.BLOCK, x, 8);
  paintObject(level, id, TYPES.SPAWN, 3, 7);
  paintObject(level, id, TYPES.COIN, 7, 7);
  paintObject(level, id, TYPES.EXIT, 9, 7);
  paintObject(level, id, TYPES.SPIKE_UP, 1, 7);
  paintTrigger(level, id, 8, 7);
  return level;
}

function heard(level, input, steps = 240) {
  const game = startGame(level), sounds = [];
  for (let i = 0; i < steps; i++) sounds.push(...stepSounds(stepGame(game, input)));
  return sounds;
}

test('playing a page makes the sound of what happens', () => {
  assert.deepEqual(heard(hallway(), { right: true }), ['coin', 'trigger']);
  assert.deepEqual(heard(hallway(), { left: true }), ['spike']);
  assert.deepEqual(heard(hallway(), { jump: true }), ['jump']);
});

test('every song a page can choose has music', () => {
  assert.deepEqual(Object.keys(MUSIC), SONGS);
});

test('every way to die has a sound', () => {
  for (const deathCause of Object.values(DEATH_CAUSE)) {
    const [name] = stepSounds({ events: [{ type: 'dead' }], deathCause });
    assert.ok(SOUNDS[name], deathCause);
  }
});

test('many attempts at once replay as a few spaced sounds', () => {
  const level = hallway(), LEFT = 0, WAIT = 1;
  const deaths = Array.from({ length: 200 }, (_, i) => rerunAttempt(level, [[RIGHT, 1 + i % 20], [WAIT, 10], [LEFT, 200]], i, i));
  const finish = index => rerunAttempt(level, [[RIGHT, 240]], index, index), runs = [...deaths, finish(200), finish(201)];
  const plan = { ...planReplay(runs), runs, intro: .4 }, cues = replayCues(plan);
  assert.deepEqual(new Set(cues.map(cue => cue.sound)), new Set(['coin', 'spike', 'trigger']));
  assert.equal(cues.filter(cue => cue.sound === 'trigger').length, 1, 'a trigger sounds only the first time');
  assert.ok(cues.length < 6, `${cues.length} sounds`);
  const times = cues.filter(cue => cue.sound !== 'trigger').map(cue => cue.time).sort((a, b) => a - b);
  assert.ok(times.every((time, i) => time >= plan.intro && (!i || time - times[i - 1] >= .1)));
});
