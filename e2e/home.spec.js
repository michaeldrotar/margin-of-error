import { test, expect, devices } from '@playwright/test';

const picture = (page, id) => page.locator(id).evaluate(canvas => canvas.toDataURL());
const rewind = page => page.getByRole('slider', { name: 'Rewind the attempts' });

test('the game plays by itself until it is paused', async ({ page }) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  const pause = page.getByRole('button', { name: 'Pause' });
  const before = await picture(page, '#playthrough');
  await expect.poll(() => picture(page, '#playthrough')).not.toBe(before);
  await pause.click();
  const paused = await picture(page, '#playthrough');
  await page.waitForTimeout(300);
  expect(await picture(page, '#playthrough')).toBe(paused);
  await page.getByRole('button', { name: 'Play the demo' }).click();
  await expect.poll(() => picture(page, '#playthrough')).not.toBe(paused);
  expect(errors).toEqual([]);
});

test('scrolling to the editor picture draws a trap and tries it out', async ({ page }) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.clock.install();
  await page.goto('/');
  await expect(rewind(page)).toBeVisible();
  await page.locator('#lesson').evaluate(canvas => canvas.scrollIntoView({ block: 'center' }));
  const blank = await picture(page, '#lesson');
  await page.clock.runFor(5000);
  const drawn = await picture(page, '#lesson');
  expect(drawn).not.toBe(blank);
  await page.clock.runFor(3000);
  expect(await picture(page, '#lesson')).not.toBe(drawn);
  expect(errors).toEqual([]);
});

test.describe('a phone with reduced motion', () => {
  const { defaultBrowserType, ...phone } = devices['iPhone 13'];
  test.use({ ...phone, contextOptions: { reducedMotion: 'reduce' } });

  test('the page fits, holds still and can still be rewound', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Play the demo' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(await page.evaluate(() => innerWidth));
    const finished = await picture(page, '#attempts');
    await page.waitForTimeout(300);
    expect(await picture(page, '#attempts')).toBe(finished);
    await rewind(page).fill('0');
    expect(await picture(page, '#attempts')).not.toBe(finished);
  });
});
