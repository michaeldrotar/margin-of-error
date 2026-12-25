import { test, expect } from '@playwright/test';
import { screenful, standIn } from './stand-in.js';

// test/admin.test.js covers who the real database answers, and what it changes.
const LIMITS = { maps: 200, lists: 50, replays: 200, bytes: 20 * 1024 * 1024 };
const joined = Date.UTC(2026, 11, 20);
const none = { maps: 0, published: 0, lists: 0, publishedLists: 0, replays: 0, bytes: 0, near: [], blockedAt: null, joinedAt: joined };
let ada, paused;
const ben = { ...none, id: 'ben', address: 'M9TQ2CH', name: null, maps: 190, bytes: 5000, near: ['maps'] };
const site = standIn(test, {
  'maps:myAddress': () => null,
  'admin:overview': () => ({ totals: { ...none, players: 2, blocked: 0, near: 1, maps: 193, published: 1, bytes: 9000 }, limits: LIMITS, paused }),
  'admin:pause': change => { ({ paused } = change); return null; },
  'admin:players': ({ sort }) => screenful(sort === 'blocked' ? [] : [ben, ada]),
  'admin:player': ({ address }) => /ada|7WHD2XQ/i.test(address) ? {
    ...ada, limits: LIMITS, account: 'user_ada', privateMaps: { count: 2, bytes: 3000 }, privateLists: 1, publicLists: [], onlineReplays: [],
    publicMaps: ada.published ? [{ address: 'CCCCCCC-stairs', title: 'Stairs', publishedAt: joined, bytes: 1000 }] : [],
  } : null,
  'admin:block': ({ hide }) => { Object.assign(ada, { blockedAt: joined }, hide && { published: 0 }); return null; },
  'admin:unblock': () => { ada.blockedAt = null; return null; },
});

test.beforeEach(async ({ context }) => {
  ada = { ...none, id: 'ada', address: '7WHD2XQ-ada', name: 'Ada', maps: 3, published: 1, lists: 1, bytes: 4000 }; paused = false;
  // Stands in for Clerk, with someone signed in.
  await context.route('https://clerk.test/**', route => route.fulfill({ contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: `window.Clerk = {
    user: { id: 'user_owner' }, session: { getToken: async () => 'e30.e30.e30' }, async load() {}, addListener() {}, mountUserButton() {},
  };` }));
});

test('the owner finds a player, blocks them and hides what they published', async ({ page }) => {
  await page.goto(`${site()}/admin`);
  const players = page.locator('#players li');
  await expect(players).toHaveCount(2);
  await expect(players.first()).toContainText('Player M9TQ2CH');
  await expect(players.first()).toContainText('Near a limit: maps');
  await page.getByRole('button', { name: 'Blocked' }).click();
  await expect(page.getByText('Nobody is blocked.')).toBeVisible();

  await page.getByLabel('Find by name or link').fill('https://playmarginoferror.com/players/7WHD2XQ-ada');
  await page.getByRole('button', { name: 'Find' }).click();
  await expect(page.getByRole('heading', { name: 'Ada' })).toBeVisible();
  await expect(page.getByText('2 private pages')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Stairs' })).toHaveAttribute('href', /\/maps\/CCCCCCC-stairs$/);
  const dialog = page.getByRole('dialog');
  await page.getByRole('button', { name: 'Block', exact: true }).click();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('button', { name: 'Unblock' })).toBeHidden();
  await page.getByRole('button', { name: 'Block', exact: true }).click();
  await dialog.getByLabel('Unpublish their maps and lists too').check();
  await dialog.getByRole('button', { name: 'Block' }).click();
  await expect(page.getByRole('status').first()).toContainText('Blocked');
  await expect(page.getByRole('link', { name: 'Stairs' })).toBeHidden();
  await page.getByRole('button', { name: 'Unblock' }).click();
  await expect(page.getByRole('button', { name: 'Block', exact: true })).toBeVisible();
});

test('the owner pauses saving and turns it back on', async ({ page }) => {
  await page.goto(`${site()}/admin`);
  await page.getByRole('button', { name: 'Pause all saving' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Pause saving' }).click();
  await expect(page.getByText('Saving is paused. Nobody')).toBeVisible();
  await page.getByRole('button', { name: 'Resume saving' }).click();
  await expect(page.getByRole('button', { name: 'Pause all saving' })).toBeVisible();
});
