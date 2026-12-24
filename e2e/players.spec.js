import { test, expect } from '@playwright/test';
import { convexToJson } from 'convex/values';
import { build, preview } from 'vite';
import { keyIn } from '../src/addresses.js';
import { packLevel } from '../src/format.js';
import { sampleLevel } from '../src/starters.js';

// The built site runs here with a stand-in for the database, so this needs no accounts. test/maps.test.js covers what the real one answers.
const DATABASE = 'https://database.test', MAKER = 'Ada / Löve?';
const ADA = '7WHD2XQ-ada-love', BEN = 'M9TQ2CH-ben';
const map = (page, address, title, maker, makerAddress) => ({ page, address, title, maker, makerAddress, data: packLevel({ ...sampleLevel(), name: title }).buffer });
const adas = [map('adaadaada1', 'CCCCCCC-stairs', 'Stairs', MAKER, ADA), map('adaadaada2', 'DDDDDDD-pit', 'Pit', MAKER, ADA)], bens = map('benbenben1', 'FFFFFFF-saws', 'Saws', 'Ben', BEN);
const page = (maps, next) => ({ page: maps, isDone: !next, continueCursor: next ?? '' });
const answers = {
  'maps:gallery': () => page([bens, ...adas]),
  'maps:shared': ({ page }) => adas.find(map => map.page === page || keyIn(map.address) === keyIn(page)) ?? null,
  'maps:player': ({ name, paginationOpts: { cursor } }) => name !== MAKER && keyIn(name) !== keyIn(ADA) ? null
    : { name: MAKER, address: ADA, ...cursor ? page([adas[1]]) : page([adas[0]], 'more') },
};

let server, site;
test.beforeAll(async ({}, testInfo) => {
  const settings = { VITE_CONVEX_URL: DATABASE, VITE_CLERK_PUBLISHABLE_KEY: `pk_test_${btoa('clerk.test$')}` };
  const define = Object.fromEntries(Object.entries(settings).map(([name, value]) => [`import.meta.env.${name}`, JSON.stringify(value)]));
  const options = { logLevel: 'silent', define, build: { outDir: testInfo.outputPath('site') } };
  await build(options);
  server = await preview({ ...options, preview: { host: '127.0.0.1', port: 0 } });
  site = server.resolvedUrls.local[0].replace(/\/$/, '');
});
test.afterAll(() => server?.close());
test.beforeEach(async ({ context }) => {
  await context.route('https://clerk.test/**', route => route.abort());
  await context.route(`${DATABASE}/**`, route => {
    const { path, args: [args] } = route.request().postDataJSON();
    return route.fulfill({ json: { status: 'success', value: convexToJson(answers[path](args)), logLines: [] }, headers: { 'access-control-allow-origin': '*' } });
  });
});

const maps = page => page.locator('#maps li');
const heading = (page, name) => page.getByRole('heading', { name });

test('a maker’s name leads to their page and their maps', async ({ page }) => {
  await page.goto(`${site}/maps`);
  await page.getByRole('link', { name: MAKER }).first().click();
  await expect(heading(page, MAKER)).toBeVisible();
  await expect(page).toHaveURL(`${site}/players/${ADA}`);
  await expect(page).toHaveTitle(`${MAKER} — Margin of Error`);
  await expect(maps(page)).toHaveText(['Stairs']);
  await page.getByRole('button', { name: 'Show more' }).click();
  await expect(maps(page)).toHaveText(['Stairs', 'Pit']);
  await page.getByRole('link', { name: 'Stairs' }).click();
  await expect(page).toHaveURL(`${site}/maps/CCCCCCC-stairs`);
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
    await page.goto(site + link);
    await expect(page, link).toHaveURL(site + address);
  }
});

test('an unknown player leads back to the gallery', async ({ page }) => {
  await page.goto(`${site}/players/Nobody`);
  await expect(page.getByRole('alert')).toContainText('That player isn’t here');
  await page.getByRole('link', { name: 'See everyone’s maps' }).click();
  await expect(maps(page)).toHaveCount(3);
});
