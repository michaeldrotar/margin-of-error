import { test, expect } from '@playwright/test';
import { build, preview } from 'vite';
import { TYPES, emptyLevel, paintObject } from '../src/level.js';
import { encodeReplay, replayLink } from '../src/replay-format.js';
import { rerunAttempt } from '../src/replay.js';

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
const title = page => page.getByRole('textbox', { name: 'Page title' });

test('the game and the editor open from their own addresses, links and reloads', async ({ page }) => {
  await page.goto(`${site}/editor`);
  await title(page).fill('My route'); await title(page).press('Tab');
  await page.getByRole('link', { name: 'Play game' }).click();
  for (const visit of [() => {}, () => page.reload()]) {
    await visit();
    await expect(page).toHaveURL(`${site}/play`);
    await expect(playfield(page)).toHaveAccessibleDescription(/Mind the margin/);
    await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', /\/play$/);
  }
  await page.getByRole('link', { name: 'Level editor' }).click();
  for (const visit of [() => {}, () => page.reload()]) {
    await visit();
    await expect(page).toHaveURL(`${site}/editor`);
    await expect(title(page)).toHaveValue('My route');
    await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', /\/editor$/);
  }
});

test('the homepage leads to the game and the editor', async ({ page }) => {
  await page.goto(site);
  await page.getByRole('link', { name: 'Play' }).first().click();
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

test('links that name the game in the query open it, along with any replay', async ({ page }) => {
  await page.goto(`${site}/?play=1`);
  await expect(page).toHaveURL(`${site}/play`);
  await expect(playfield(page)).toHaveAccessibleDescription(/Mind the margin/);

  const level = emptyLevel(16, 10, 'A shared run'), { id } = level.layers[0];
  for (let x = 0; x < level.width; x++) paintObject(level, id, TYPES.BLOCK, x, 8);
  paintObject(level, id, TYPES.SPAWN, 3, 7);
  paintObject(level, id, TYPES.EXIT, 6, 7);
  const RIGHT = 2;
  const { hash } = new URL(replayLink(await encodeReplay(level, [rerunAttempt(level, [[RIGHT, 600]], 0, 1)]), site));
  await page.goto('about:blank');
  await page.goto(`${site}/?play=1${hash}`);
  await expect(page).toHaveURL(`${site}/play${hash}`);
  await expect(playfield(page)).toHaveAccessibleDescription(level.name);
  await page.getByRole('button', { name: 'Close replay' }).click();
  await expect(page).toHaveURL(`${site}/play`);
  await expect(playfield(page)).toHaveAccessibleDescription(/Mind the margin/);
});

test('a link that names the example opens it in the editor', async ({ page }) => {
  await page.goto(`${site}/?example=1`);
  await expect(page).toHaveURL(`${site}/editor`);
  await expect(title(page)).toHaveValue('Mind the margin');
});
