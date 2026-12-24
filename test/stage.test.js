import test from 'node:test';
import assert from 'node:assert/strict';
import { startGame, stepGame, STEP } from '../src/engine.js';
import { TYPES, emptyLevel, paintObject, paintTrigger } from '../src/level.js';
import { beforeStep, mood, openStage, sinceBounce, sinceLanding, watchStep } from '../src/stage.js';

function page(spawnY, ...tiles) {
  const level = emptyLevel(), [terrain, triggers] = level.layers;
  const [, , ...made] = [[TYPES.SPAWN, 4, spawnY], [TYPES.EXIT, 30, 13], ...tiles].map(tile => paintObject(level, terrain.id, ...tile));
  for (let x = 0; x < 32; x++) paintObject(level, terrain.id, TYPES.BLOCK, x, 14);
  return { level, triggers, made };
}
function act(level, seconds, input = {}, each = () => {}) {
  const game = startGame(level), stage = openStage(game);
  for (let i = 0; i < seconds / STEP; i++) {
    const before = beforeStep(game);
    stepGame(game, input); watchStep(stage, game, before); each(game, stage);
  }
  return { game, stage };
}

test('a trap keeps a straight face until it moves and settles again afterwards', () => {
  const { level, triggers, made: [trap, bystander] } = page(13, [TYPES.SPIKE_UP, 12, 13], [TYPES.SPIKE_UP, 14, 13]);
  const trigger = paintTrigger(level, triggers.id, 4, 13);
  trigger.speed = 4; trigger.targets = [{ id: trap.id, x: 12, y: 12 }];
  let widest = 0;
  const { game, stage } = act(level, 2, {}, (game, stage) => {
    widest = Math.max(widest, mood(stage, game, game.objects.get(trap.id)).wake);
    assert.equal(mood(stage, game, game.objects.get(bystander.id)).wake, 0);
  });
  assert.equal(widest, 1);
  assert.equal(game.objects.get(trap.id).y, 12);
  assert.equal(mood(stage, game, game.objects.get(trap.id)).wake, 0);
});

test('a spring and a ledge know when the blob hit them', () => {
  const { level, made: [spring, ledge, idle] } = page(12, [TYPES.SPRING, 4, 13], [TYPES.ONE_WAY, 4, 11], [TYPES.ONE_WAY, 9, 11]);
  const { stage } = act(level, 2);
  assert.ok(Number.isFinite(sinceBounce(stage, spring.id)));
  assert.ok(Number.isFinite(sinceLanding(stage, [ledge.id])));
  assert.ok(!Number.isFinite(sinceLanding(stage, [idle.id])));
});
