import { test, expect } from '@playwright/test';
import { keyIn } from '../src/addresses.js';
import { packLevel } from '../src/format.js';
import { sampleLevel } from '../src/starters.js';
import { screenful, standIn } from './stand-in.js';

const MAKER = 'Ada / Löve?';
const ADA = '7WHD2XQ-ada-love', BEN = 'M9TQ2CH-ben';
const map = (page, address, title, maker, makerAddress) => ({ page, address, title, maker, makerAddress, data: packLevel({ ...sampleLevel(), name: title }).buffer });
const adas = [map('adaadaada1', 'CCCCCCC-stairs', 'Stairs', MAKER, ADA), map('adaadaada2', 'DDDDDDD-pit', 'Pit', MAKER, ADA)], bens = map('benbenben1', 'FFFFFFF-saws', 'Saws', 'Ben', BEN);
const answers = {
  'replayShares:browse': ({ scope, player, first, text }) => screenful(
    scope === 'public' && player === MAKER && first !== false && 'Stairs'.includes(text)
      ? [{ replay: 'walk123456', name: MAKER, address: ADA, title: 'Stairs', tries: 1, date: 123456 }] : []),
  'maps:gallery': () => screenful([bens, ...adas]),
  'maps:shared': ({ page }) => adas.find(map => map.page === page || keyIn(map.address) === keyIn(page)) ?? null,
  'maps:player': ({ name, paginationOpts: { cursor } }) => name !== MAKER && keyIn(name) !== keyIn(ADA) ? null
    : { name: MAKER, address: ADA, ...cursor ? screenful([adas[1]]) : screenful([adas[0]], 'more') },
  'lists:player': ({ address }) => screenful(keyIn(address) === keyIn(ADA) ? [{ address: 'HHHHHHH-favourites', name: 'Favourites', note: 'Mind the gap.', count: 1, maker: MAKER, makerAddress: ADA, cover: bens.data }] : []),
};

const site = standIn(test, answers);

const maps = page => page.locator('#maps li');
const titles = page => page.locator('#maps strong');
const heading = (page, name) => page.getByRole('heading', { name });

test('a maker’s name leads to their page and their maps', async ({ page }) => {
  await page.goto(`${site()}/maps`);
  await page.getByRole('link', { name: MAKER }).first().click();
  await expect(heading(page, MAKER)).toBeVisible();
  await expect(page).toHaveURL(`${site()}/players/${ADA}`);
  await expect(page).toHaveTitle(`${MAKER} — Margin of Error`);
  await expect(titles(page)).toHaveText(['Stairs']);
  await page.getByRole('button', { name: 'Show more' }).click();
  await expect(titles(page)).toHaveText(['Stairs', 'Pit']);
  await expect(page.getByRole('region', { name: 'Lists' }).getByRole('listitem')).toHaveText('FavouritesMind the gap.1 map');
  await page.getByRole('link', { name: 'Stairs' }).click();
  await expect(page).toHaveURL(`${site()}/maps/CCCCCCC-stairs`);
  await page.getByRole('link', { name: `By ${MAKER}` }).click();
  await expect(heading(page, MAKER)).toBeVisible();
});

test('older links and wrong names open the page and show its current address', async ({ page }) => {
  for (const [link, address] of [
    [`/players/${encodeURIComponent(MAKER)}`, `/players/${ADA}`],
    ['/players/7whd2xq-someone-else', `/players/${ADA}`],
    ['/maps/adaadaada1', '/maps/CCCCCCC-stairs'],
    ['/maps/CCCCCCC?from=chat', '/maps/CCCCCCC-stairs?from=chat'],
    ['/editor/CCCCCCC-old-title', '/editor/CCCCCCC-stairs'],
  ]) {
    await page.goto(site() + link);
    await expect(page, link).toHaveURL(site() + address);
  }
});

test('an unknown player leads back to the gallery', async ({ page }) => {
  await page.goto(`${site()}/players/Nobody`);
  await expect(page.getByRole('alert')).toContainText('That player isn’t here');
  await page.getByRole('link', { name: 'See everyone’s maps' }).click();
  await expect(maps(page)).toHaveCount(3);
});

test('a player’s public replays can be searched and filtered by attempts', async ({ page }) => {
  await page.goto(`${site()}/players/${ADA}`);
  await page.getByRole('link', { name: 'Watch public replays' }).click();
  const library = page.getByRole('dialog', { name: 'Replays' });
  await expect(library.getByRole('listitem')).toContainText('Stairs');
  const search = library.getByRole('searchbox', { name: 'Search by level' });
  await search.fill('Pit');
  await expect(library).toContainText('No matching replays.');
  await search.fill('Stairs');
  await expect(library.getByRole('listitem')).toContainText(MAKER);
  await library.getByRole('combobox', { name: 'Attempts' }).selectOption({ label: 'Multiple tries' });
  await expect(library).toContainText('No matching replays.');
});
