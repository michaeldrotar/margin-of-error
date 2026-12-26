import { test, expect } from '@playwright/test';
import { stringifyLevel } from '../src/format.js';
import { strollLevel } from './stroll.js';

const library = page => page.getByRole('dialog', { name: 'Replays' });
const button = (place, name) => place.getByRole('button', { name, exact: true });

test('finish, star and share a replay after leaving the level', async ({ page, browser }) => {
  await page.addInitScript(draft => localStorage.setItem('margin-of-error:page:v1', draft), stringifyLevel(strollLevel('Sunday walk')));
  await page.goto('/editor');
  await button(page, '▶ Play test').click();
  await page.keyboard.down('ArrowRight');
  const star = button(page, 'Star replay');
  await star.click();
  await page.keyboard.up('ArrowRight');
  await expect(star).toHaveAttribute('aria-pressed', 'true');
  await page.goto('/play');
  await page.getByRole('link', { name: 'Replays' }).click();
  const shelf = library(page);
  await button(shelf, 'Starred').click();
  await expect(shelf.getByRole('listitem')).toContainText('Sunday walk');
  await button(shelf, 'Watch').click();
  await expect(page.getByLabel('Level playfield')).toHaveAccessibleDescription('Sunday walk');
  await button(page, 'Close replay').click();
  await button(shelf, 'Share').click();
  await expect(page.getByRole('dialog', { name: 'Share replay' })).toBeVisible();
  const fallback = button(page, 'Link or file');
  if (await fallback.isVisible()) await fallback.click();
  const link = page.getByLabel('Replay link', { exact: true });
  await expect(link).toHaveValue(/\/replays#/);
  const friend = await browser.newPage();
  try {
    await friend.goto(await link.inputValue());
    await expect(friend.getByLabel('Level playfield')).toHaveAccessibleDescription('Sunday walk');
    await button(friend, 'Replays').click();
    await expect(library(friend)).toContainText('Finish a level');
  } finally { await friend.close(); }
  await page.keyboard.press('Escape');
  await button(shelf, 'Star replay').click();
  await button(shelf, 'Recent').click();
  await expect(shelf.getByRole('listitem')).toHaveCount(1);
  await expect(button(shelf, 'Star replay')).toHaveAttribute('aria-pressed', 'false');
});

test('only stars survive beyond the last 50 finishes', async ({ page }) => {
  await page.goto('/editor');
  await page.evaluate(async level => {
    const { saveReplay, starReplay } = await import('/src/replay-history.js');
    const { rerunAttempt } = await import('/src/replay.js');
    const runs = [rerunAttempt(level, [[2, 600]], 0, 1)];
    for (let n = 1; n <= 52; n++) {
      const entry = await saveReplay({ ...level, name: 'Walk ' + n }, runs);
      if (n === 1) await starReplay(entry.id, true);
    }
  }, strollLevel('Walk'));
  await page.goto('/replays');
  const shelf = library(page), items = shelf.getByRole('listitem');
  await expect(items).toHaveCount(50);
  await expect(items.first()).toContainText('Walk 52');
  await expect(items.last()).toContainText('Walk 3');
  await button(shelf, 'Starred').click();
  await expect(items).toHaveCount(1);
  await button(shelf, 'Watch').click();
  await expect(page.getByLabel('Level playfield')).toHaveAccessibleDescription('Walk 1');
  await button(page, 'Close replay').click();
  page.once('dialog', prompt => prompt.accept());
  await button(shelf, 'Star replay').click();
  await expect(items).toHaveCount(0);
  await page.reload();
  await button(shelf, 'Starred').click();
  await expect(shelf).toContainText('Star a replay in Recent');
});
