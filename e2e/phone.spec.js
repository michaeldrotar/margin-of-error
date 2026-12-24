import { test, expect, devices } from '@playwright/test';

const phone = name => { const { defaultBrowserType, ...device } = devices[name]; return device; };

const steering = page => page.getByRole('group', { name: 'Move left or right' });

async function expectFitsScreen(page, playfield, buttons) {
  const { width, height, scrollHeight } = await page.evaluate(() => ({
    width: innerWidth, height: innerHeight, scrollHeight: document.documentElement.scrollHeight,
  }));
  expect(scrollHeight).toBeLessThanOrEqual(height);
  for (const locator of [playfield, ...buttons]) {
    const box = await locator.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(box.y + box.height).toBeLessThanOrEqual(height);
  }
  const level = await playfield.boundingBox();
  expect(Math.max(level.width / width, level.height / height)).toBeGreaterThan(.55);
}

// Chromium's touch emulation holds several fingers at once and lifts the ones a touchEnd lists.
async function fingers(page) {
  const cdp = await page.context().newCDPSession(page), down = new Map();
  let next = 1;
  return {
    async press(control, { x, y } = { x: 0, y: 0 }) {
      const box = await control.boundingBox();
      down.set(control, { id: next++, x: box.x + box.width / 2 + x, y: box.y + box.height / 2 + y });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [...down.values()] });
    },
    async slide(control, x) {
      down.get(control).x += x;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [...down.values()] });
    },
    async release(control) {
      const point = down.get(control);
      down.delete(control);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [point] });
    },
  };
}

test.describe('a phone held sideways', () => {
  test.use(phone('iPhone 13 landscape'));

  test('the standalone game fits and plays while holding a direction and tapping Jump', async ({ page }) => {
    const now = new Date('2026-01-01T12:00:00Z');
    await page.clock.install({ time: now });
    await page.clock.pauseAt(now.getTime() + 1000);
    await page.goto('/play/mind-the-margin');
    const playfield = page.getByLabel('Level playfield');
    const pad = steering(page), jump = page.getByRole('button', { name: 'Jump' });
    await expectFitsScreen(page, playfield, [pad, jump]);

    const touch = await fingers(page);
    await touch.press(pad);
    await touch.slide(pad, 20);
    await page.clock.runFor(1090);
    await touch.press(jump);
    await page.clock.runFor(530);
    await touch.release(jump);
    await page.clock.runFor(770);
    await touch.press(jump);
    await page.clock.runFor(400);
    await touch.release(jump);
    await page.clock.runFor(440);
    await touch.press(jump);
    await page.clock.runFor(900);
    await touch.release(jump);
    await touch.release(pad);
    const replay = page.getByRole('region', { name: 'Attempt replay' });
    await expect(replay).toContainText('Page complete in one try');
    await page.clock.runFor(430);
    await replay.getByRole('button', { name: 'Skip to final sheet' }).tap();
    await page.clock.runFor(600);
    await expectFitsScreen(page, playfield, [replay.getByRole('button', { name: 'Replay ending' }), replay.getByRole('button', { name: 'Try again' })]);
  });

  test('the touch controls hide for a keyboard and come back on touch', async ({ page }) => {
    await page.goto('/play/mind-the-margin');
    const jump = page.getByRole('button', { name: 'Jump' });
    await expect(jump).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await expect(jump).toBeHidden();
    await page.touchscreen.tap(375, 200);
    await expect(jump).toBeVisible();
  });

  test('the pad centers under the thumb and steers by the slide while Jump is held', async ({ page }) => {
    await page.goto('/play/mind-the-margin');
    const pad = steering(page), jump = page.getByRole('button', { name: 'Jump' });
    const fills = () => page.locator('#touch').evaluate(touch => [...touch.querySelectorAll('i,button')].map(part => getComputedStyle(part).backgroundColor));
    const lit = async () => { const now = await fills(); return ['left', 'right', 'jump'].filter((_, part) => now[part] !== resting[part]); };
    const corner = await pad.boundingBox(), resting = await fills(), touch = await fingers(page);
    await touch.press(pad, { x: 120, y: -60 });
    const held = await pad.boundingBox();
    expect(held.x - corner.x).toBeCloseTo(120, 0);
    expect(held.y - corner.y).toBeCloseTo(-60, 0);
    expect(await lit()).toEqual([]);
    await touch.slide(pad, 90);
    await touch.press(jump);
    await expect.poll(lit).toEqual(['right', 'jump']);
    await touch.slide(pad, -50);
    await expect.poll(lit).toEqual(['left', 'jump']);
    await touch.release(jump);
    await touch.release(pad);
    await expect.poll(lit).toEqual([]);
    await expect.poll(() => pad.boundingBox()).toEqual(corner);
  });

  test('holding a control never opens the browser menu', async ({ page }) => {
    await page.goto('/play/mind-the-margin');
    await page.evaluate(() => {
      window.longPresses = [];
      window.addEventListener('contextmenu', event => window.longPresses.push(event.defaultPrevented ? 'blocked' : 'menu'));
    });
    const cdp = await page.context().newCDPSession(page);
    for (const control of [steering(page), page.getByRole('button', { name: 'Retry' })]) {
      const box = await control.boundingBox();
      await cdp.send('Input.synthesizeTapGesture', {
        x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2), duration: 1000, gestureSourceType: 'touch',
      });
    }
    expect(await page.evaluate(() => window.longPresses)).toEqual(['blocked', 'blocked']);
  });
});

for (const name of ['iPhone 13 landscape', 'iPhone 13']) {
  test.describe(name, () => {
    test.use(phone(name));

    test('a play test from the editor fits the screen', async ({ page }) => {
      await page.goto('/editor');
      await page.getByRole('button', { name: 'Play test' }).tap();
      const playfield = page.getByLabel('Level playfield');
      const buttons = [steering(page), ...['Jump', 'Retry', 'Edit'].map(name => page.getByRole('button', { name }))];
      await expectFitsScreen(page, playfield, buttons);
      await page.getByRole('button', { name: 'Edit' }).tap();
      await expect(page.getByRole('textbox', { name: 'Page title' })).toBeVisible();
    });
  });
}
