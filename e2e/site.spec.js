import { test, expect, devices } from '@playwright/test';
import { packLevel } from '../src/format.js';
import { screenful, standIn } from './stand-in.js';
import { strollLevel } from './stroll.js';

const data = packLevel(strollLevel('Walk')).buffer, map = { page: 'walkwalk00', address: 'CCCCCCC-one', title: 'One', maker: 'Ada', makerAddress: 'M9TQ2CH-ada', data };
const list = { address: '7WHD2XQ-short-walks', name: 'Short walks', note: '', maker: 'Ben', makerAddress: 'N9TQ2CH-ben' };
const site = standIn(test, {
  'lists:gallery': () => screenful([]),
  'lists:player': () => screenful([]),
  'lists:shared': () => ({ ...list, ...screenful([map]) }),
  'lists:step': () => ({ ...list, next: null }),
  'maps:gallery': () => screenful([map]),
  'maps:player': () => ({ name: 'Ada', address: map.makerAddress, ...screenful([map]) }),
  'maps:shared': () => map,
});

const PAGES = ['/', '/play', '/maps', '/lists', `/lists/${list.address}`, `/players/${map.makerAddress}`, '/privacy', '/admin'];
const GAMES = ['/replays', '/editor', `/editor/${map.address}`, '/play/baby-steps', `/maps/${map.address}`, `/maps/${map.address}?list=${list.address}`];
const { defaultBrowserType, ...upright } = devices['iPhone 13'], { defaultBrowserType: _, ...sideways } = devices['iPhone 13 landscape'];

async function expectLinks(page) {
  const links = page.getByRole('navigation', { name: 'Site' }).getByRole('link');
  await expect(links).toHaveText(['Level map', 'Maps', 'Lists', 'Replays', 'Level editor', 'Privacy']);
  for (const link of await links.all()) await expect(link).toBeInViewport({ ratio: 1 });
}

for (const [screen, use] of Object.entries({ 'a wide screen': { viewport: { width: 1600, height: 900 } }, 'a laptop': {}, 'an upright phone': upright, 'a phone held sideways': sideways })) {
  test.describe(`on ${screen}`, () => {
    test.use(use);
    test('every page links to the whole site and to signing in', async ({ page }) => {
      for (const path of [...PAGES, ...GAMES]) {
        await test.step(path, async () => {
          await page.goto(site() + path);
          await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeInViewport({ ratio: 1 });
          if (GAMES.includes(path) && screen !== 'a wide screen') await page.getByRole('button', { name: 'Menu' }).click();
          await expectLinks(page);
        });
      }
    });
  });
}

test('a playtest keeps the menu, and closing it goes back to the playtest', async ({ page }) => {
  await page.goto(`${site()}/editor?example=1`);
  await page.getByRole('button', { name: /Play test/ }).click();
  await page.getByRole('button', { name: 'Menu' }).click();
  await expectLinks(page);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('link', { name: 'Maps' })).toBeHidden();
  await expect(page.getByLabel('Level playfield')).toBeVisible();
});
