import { test, expect } from '@playwright/test';

// 120 fps allows 8.3 ms a frame. Test browsers draw without a graphics card, which takes several times longer.
const FRAME_LIMIT = 40;

test('a replay of 1,000 attempts with moving traps stays quick to draw', async ({ page }) => {
  await page.goto('/');
  const times = await page.evaluate(async () => {
    const load = name => import(`/src/${name}.js`);
    const [{ TYPES, emptyLevel, paintObject, paintTrigger }, { rerunAttempt, planReplay, replayFrame }, { drawPage, endingLayout }] = await Promise.all(['level', 'replay', 'draw'].map(load));
    const level = emptyLevel(32, 18), [terrain, events] = level.layers, paint = (type, x, y) => paintObject(level, terrain.id, type, x, y);
    for (let x = 0; x < 32; x++) paint(TYPES.BLOCK, x, 16);
    paint(TYPES.SPAWN, 2, 15); paint(TYPES.EXIT, 29, 15);
    const traps = [TYPES.ONE_WAY, TYPES.ONE_WAY, TYPES.BUZZSAW].map((type, i) => paint(type, 8 + 6 * i, 3));
    const trigger = paintTrigger(level, events.id, 5, 15);
    trigger.targets = traps.map(({ id, x, y }) => ({ id, x, y: y + 7, speed: 12 }));
    const RIGHT = 2, RIGHT_JUMP = 5;
    // Every attempt runs and hops at its own times, so no two match.
    const attempt = i => [[RIGHT, 60 + i % 37], ...Array.from({ length: 3 + i % 4 }, (_, hop) => [[RIGHT_JUMP, 12 + (i * 7 + hop) % 25], [RIGHT, 30 + (i * 13 + hop * 5) % 41]]).flat()];
    const runs = Array.from({ length: 1000 }, (_, i) => rerunAttempt(level, attempt(i), i, i));
    const canvas = document.createElement('canvas'); canvas.width = 1920; canvas.height = 1080; document.body.replaceChildren(canvas);
    const ctx = canvas.getContext('2d'), plan = planReplay(runs), ending = { layout: endingLayout(level, 960), stamp: 1, staple: 0, actions: [], tries: runs.length };
    const nextFrame = () => new Promise(requestAnimationFrame), times = [];
    for (let i = 0; i <= 60; i++) {
      await nextFrame();
      const time = plan.playDuration * i / 60, start = performance.now();
      drawPage(ctx, level, { mode: 'play', recap: replayFrame(runs, time, plan), animationTime: time, ending });
      times.push(performance.now() - start);
    }
    return times.sort((a, b) => a - b);
  });
  const median = times[Math.floor(times.length / 2)];
  expect(median).toBeLessThan(FRAME_LIMIT);
});
