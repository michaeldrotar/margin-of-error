import { test, expect } from '@playwright/test';
import { build, preview } from 'vite';
import { packLevel, parseLevel, stringifyLevel, toWire } from '../src/format.js';
import { TYPES, addLayer, emptyLevel, paintObject, paintTrigger } from '../src/level.js';

const ID = 'abcdefgh12', ADDRESS = '7WHD2XQ-stroll', GUEST = 'margin-of-error:notebook:v1', PLAYER = 'user_ada';

// A walk to the door past a trigger that moves a block.
function publishedLevel() {
  const level = emptyLevel(16, 10, 'Stroll'), [{ id: layer }] = level.layers;
  for (let x = 0; x < level.width; x++) paintObject(level, layer, TYPES.BLOCK, x, 8, 100);
  paintObject(level, layer, TYPES.SPAWN, 3, 7);
  paintObject(level, layer, TYPES.EXIT, 6, 7);
  const block = paintObject(level, layer, TYPES.BLOCK, 10, 3), trigger = paintTrigger(level, layer, 5, 5);
  trigger.targets.push({ id: block.id, x: 12, y: 3 });
  addLayer(level, 'Above');
  return level;
}
const level = publishedLevel();

// The site is built for services that don't exist, so the answers for a published map come from here.
let server, site;
test.beforeAll(async ({}, testInfo) => {
  const settings = { VITE_CONVEX_URL: 'http://127.0.0.1:9', VITE_CLERK_PUBLISHABLE_KEY: `pk_test_${btoa('clerk.invalid$')}` };
  const define = Object.fromEntries(Object.entries(settings).map(([name, value]) => [`import.meta.env.${name}`, JSON.stringify(value)]));
  const options = { logLevel: 'silent', define, build: { outDir: testInfo.outputPath('site') } };
  await build(options);
  server = await preview({ ...options, preview: { host: '127.0.0.1', port: 0 } });
  site = server.resolvedUrls.local[0].replace(/\/$/, '');
});
test.afterAll(() => server?.close());
test.beforeEach(async ({ page }) => {
  await page.route('https://clerk.invalid/**', route => route.abort());
  await page.route('http://127.0.0.1:9/**', route => {
    const { path, args: [{ page: id }] } = route.request().postDataJSON();
    const data = { $bytes: Buffer.from(packLevel(level)).toString('base64') };
    const value = path === 'maps:shared' ? [ID, ADDRESS].includes(id) ? { page: ID, address: ADDRESS, title: level.name, maker: 'Ada', makerAddress: 'M9TQ2CH-ada', data } : null : { page: [], continueCursor: '', isDone: true };
    return route.fulfill({ json: { status: 'success', value, logLines: [] }, headers: { 'access-control-allow-origin': '*' } });
  });
});

const title = page => page.getByRole('textbox', { name: 'Page title' });
const add = page => page.getByRole('button', { name: 'Add to my pages' });
const saved = (page, key = GUEST) => page.evaluate(key => JSON.parse(localStorage.getItem(key)), key);
const storage = page => page.evaluate(() => JSON.stringify(localStorage));
async function cell(page, x, y) {
  return page.locator('#page').evaluate((canvas, { x, y }) => {
    const box = canvas.getBoundingClientRect(), view = canvas.getContext('2d').getTransform();
    return [box.left + (view.e + (x + .5) * 30 * view.a) * box.width / canvas.width, box.top + (view.f + (y + .5) * 30 * view.d) * box.height / canvas.height];
  }, { x, y });
}

test('a shared map can be looked at and beaten, and leaving it saves nothing', async ({ page }) => {
  // This player has a page of their own that plays just like the shared map.
  await page.addInitScript(([key, wire]) => { localStorage[key] ??= JSON.stringify({ pages: [wire], beaten: [false], active: 0 }); }, [GUEST, toWire({ ...level, name: 'Mine' })]);
  await page.goto(`${site}/maps/${ID}`);
  const before = await storage(page);
  await page.getByRole('link', { name: 'View in editor' }).click();
  await expect(page).toHaveURL(`${site}/editor/${ADDRESS}`);
  await expect(page.getByRole('region', { name: 'Shared map' })).toContainText('“Stroll” by Ada');

  await page.getByRole('button', { name: /^Select Trigger 1/ }).dblclick();
  await expect(page.locator('.cue.active')).toBeVisible();
  await expect(page.getByRole('spinbutton', { name: 'Horizontal offset' })).toHaveValue('2');

  await page.getByRole('button', { name: 'Play test' }).click();
  await page.keyboard.down('ArrowRight');
  await expect(page.locator('#ending-actions')).toBeVisible();
  await page.keyboard.up('ArrowRight');
  await page.getByRole('button', { name: 'Look' }).click();
  await page.goto(`${site}/editor`);
  await expect(title(page)).toHaveValue('Mine');
  expect(await storage(page)).toBe(before);
});

test('a shared map can’t be changed, and a copy of it can', async ({ page }) => {
  await page.goto(`${site}/editor/${ID}`);
  const block = page.getByRole('button', { name: /^Select Block 1,/ }), floor = await cell(page, 10, 3), empty = await cell(page, 8, 1);
  const drag = async (from, to) => { await page.mouse.move(...from); await page.mouse.down(); await page.mouse.move(...to, { steps: 4 }); await page.mouse.up(); };

  const pasted = emptyLevel(16, 10, 'Pasted');
  paintObject(pasted, pasted.layers[0].id, TYPES.COIN, 1, 1);
  const contents = page.locator('#layer-list'), before = await contents.innerText();

  // Every way to draw, erase, move, rotate, group, reorder, rename, paste and delete.
  await page.mouse.click(...floor);
  await expect(block).toHaveAttribute('aria-pressed', 'true');
  await drag(floor, empty);
  for (const key of ['ArrowUp', 'g', 'r', 'ControlOrMeta+]', 'ControlOrMeta+a', 'g', 'Delete', 'ControlOrMeta+z']) await page.keyboard.press(key);
  for (const key of ['1', 'e']) { await page.keyboard.press(key); await drag(empty, floor); }
  await page.mouse.click(...floor);
  await page.evaluate(text => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', text);
    window.dispatchEvent(new ClipboardEvent('paste', { clipboardData, cancelable: true }));
  }, `MOE-SELECTION:${stringifyLevel(pasted)}`);
  await block.press('F2');
  await expect(page.locator('.inline-name')).toHaveCount(0);
  await block.click({ button: 'right' });
  await expect(page.getByRole('menu')).toHaveCount(0);
  expect(await page.locator('[draggable=true]').count()).toBe(0);
  // The Trigger tool shows where a block goes without letting it be dragged elsewhere.
  await page.getByRole('button', { name: /^Select Trigger 1/ }).dblclick();
  await drag(await cell(page, 12, 3), empty);
  await expect(title(page)).not.toBeEditable();
  for (const field of await page.locator('#cue-list input').all()) await expect(field).toBeDisabled();
  await expect(page.locator('#cue-list').getByRole('button', { name: /Add connection|Remove/ })).toHaveCount(0);
  const lane = await page.locator('.lane').boundingBox();
  await drag([lane.x + 10, lane.y + 10], [lane.x + 200, lane.y + 10]);
  expect(await contents.innerText()).toBe(before);
  expect(await saved(page)).toBeNull();

  // The copy is what was published, as a new page that hasn't been beaten.
  await add(page).click();
  await expect(page).toHaveURL(`${site}/editor`);
  await expect(title(page)).toHaveValue('Stroll');
  const { pages, active, beaten } = await saved(page);
  expect(pages[active]).toEqual(toWire(parseLevel(stringifyLevel(level))));
  expect(beaten[active]).toBe(false);
  await title(page).fill('My stroll'); await title(page).press('Tab');
  await page.reload();
  await expect(title(page)).toHaveValue('My stroll');
});

test('a signed-in player adds a copy to their account’s pages, and opens their own map to edit it', async ({ page }) => {
  const key = `${GUEST}:${PLAYER}`;
  await page.addInitScript(([player, key, wire]) => {
    localStorage['margin-of-error:account'] ??= player;
    localStorage[key] ??= JSON.stringify({ pages: [wire], beaten: [true], active: 0, cloud: [{ id: 'otherpage1', revision: 3, beaten: true }], removed: [] });
  }, [PLAYER, key, toWire(level)]);
  await page.goto(`${site}/editor/${ID}`);
  await add(page).click();
  await expect(title(page)).toHaveValue('Stroll copy');
  const { cloud, beaten } = await saved(page, key);
  expect(beaten).toEqual([true, false]);
  expect(cloud[1]).toMatchObject({ id: expect.stringMatching(/^[A-Za-z0-9]{10}$/), revision: 0 });
  expect(cloud[1].id).not.toBe(ID);
  expect(await saved(page)).toBeNull();

  await page.evaluate(([key, id]) => {
    const notebook = JSON.parse(localStorage[key]);
    notebook.cloud[0].id = id;
    localStorage[key] = JSON.stringify(notebook);
  }, [key, ID]);
  for (const link of [ID, ADDRESS]) {
    await page.goto(`${site}/editor/${link}`);
    await expect(page).toHaveURL(`${site}/editor`);
    await expect(title(page)).toHaveValue('Stroll');
    await expect(title(page)).toBeEditable();
  }
});

test('a pasted map link opens in the editor or the game, wherever it was pasted', async ({ page }) => {
  const openLink = async text => {
    await page.getByRole('button', { name: 'Open', exact: true }).click();
    await page.getByRole('textbox', { name: 'Map or replay link' }).fill(text);
    await page.keyboard.press('Enter');
  };
  await page.goto(`${site}/editor`);
  await openLink(`Try this: https://playmarginoferror.com/maps/${ID}`);
  await expect(page).toHaveURL(`${site}/editor/${ID}`);
  await expect(add(page)).toBeVisible();
  await page.goto(`${site}/play/mind-the-margin`);
  await openLink(`${site}/maps/${ID}`);
  await expect(page).toHaveURL(`${site}/maps/${ID}`);
  await expect(page.getByLabel('Level playfield')).toHaveAccessibleDescription('Stroll');
});

test('a map that is missing leads to the gallery with a message', async ({ page }) => {
  await page.goto(`${site}/editor/gonegonego`);
  await expect(page).toHaveURL(`${site}/maps?missing=1`);
  await expect(page.getByRole('alert')).toHaveText(/That map isn’t here/);
});
