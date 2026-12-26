import { test, expect } from '@playwright/test';
import { build, preview } from 'vite';
import { recordStroll, strollLevel } from './stroll.js';
import { replayLink } from '../src/replay-format.js';

// The built site is served here, since only a build has a file for each address.
let server, site;
test.beforeAll(async ({}, testInfo) => {
  const options = { logLevel: 'silent', build: { outDir: testInfo.outputPath('site') } };
  await build(options);
  server = await preview({ ...options, preview: { host: '127.0.0.1', port: 0 } });
  site = server.resolvedUrls.local[0].replace(/\/$/, '');
});
test.afterAll(() => server?.close());

const playfield = page => page.getByLabel('Level playfield');
const map = page => page.getByRole('main', { name: 'Level map' });
const title = page => page.getByRole('textbox', { name: 'Page title' });
async function siteLink(page, name) {
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('link', { name }).click();
}

test('the game and the editor open from their own addresses, links and reloads', async ({ page }) => {
  await page.goto(`${site}/editor`);
  await title(page).fill('My route'); await title(page).press('Tab');
  await siteLink(page, 'Level map');
  for (const visit of [() => {}, () => page.reload()]) {
    await visit();
    await expect(page).toHaveURL(`${site}/play`);
    await expect(map(page)).toBeVisible();
    await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', /\/play$/);
  }
  await page.goto(`${site}/play/mind-the-margin`);
  await expect(playfield(page)).toHaveAccessibleDescription(/Mind the margin/);
  await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', /\/play\/mind-the-margin$/);
  await siteLink(page, 'Level editor');
  for (const visit of [() => {}, () => page.reload()]) {
    await visit();
    await expect(page).toHaveURL(`${site}/editor`);
    await expect(title(page)).toHaveValue('My route');
    await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', /\/editor$/);
  }
});

test('the homepage leads to the game and the editor', async ({ page }) => {
  await page.goto(site);
  await page.getByRole('link', { name: 'Play', exact: true }).first().click();
  await expect(page).toHaveURL(`${site}/play`);
  await page.goBack();
  await page.getByRole('link', { name: 'Make a level' }).first().click();
  await expect(page).toHaveURL(`${site}/editor`);
});

test('nested addresses load scripts and styles', async ({ page }) => {
  const loaded = {};
  page.on('response', response => { loaded[response.request().resourceType()] = response.headers()['content-type']; });
  await page.goto(`${site}/maps/some-map`);
  expect(loaded).toMatchObject({ script: expect.stringContaining('javascript'), stylesheet: expect.stringContaining('css') });
});

test('links that name the game in the query open it', async ({ page }) => {
  await page.goto(`${site}/?play=1`);
  await expect(page).toHaveURL(`${site}/play`);
  await expect(map(page)).toBeVisible();
});

test('new and old replay links start the replay, and its map can be played', async ({ page }) => {
  const level = strollLevel('A shared run'), link = replayLink(await recordStroll(level), site), data = new URL(link).hash.slice(1);
  for (const old of [`/?play=1#replay=${data}`, `/play#replay=${data}`]) {
    await page.goto('about:blank');
    await page.goto(site + old);
    await expect(page).toHaveURL(link);
    await expect(playfield(page)).toHaveAccessibleDescription(level.name);
  }
  const status = page.locator('#replay-status'), play = page.getByRole('button', { name: 'Play this map' });
  await expect(status).toHaveText(/^First try! 1 run replayed/);
  await expect(page.getByRole('button', { name: 'Close replay' })).toBeHidden();
  await play.click();
  await expect(play).toBeHidden();
  await expect(playfield(page)).toHaveAccessibleDescription(level.name);
  await page.keyboard.down('ArrowRight');
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
});

test('a link that names the example opens it in the editor', async ({ page }) => {
  await page.goto(`${site}/?example=1`);
  await expect(page).toHaveURL(`${site}/editor`);
  await expect(title(page)).toHaveValue('Mind the margin');
});
