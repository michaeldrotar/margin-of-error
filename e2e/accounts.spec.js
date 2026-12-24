import { test, expect } from '@playwright/test';
import { ConvexHttpClient } from 'convex/browser';
import { loadEnv } from 'vite';
import { api } from '../convex/_generated/api.js';
import { encodeLevel, packLevel } from '../src/format.js';
import { strollLevel } from './stroll.js';

// Signs in for real, so it needs a local database (`npx convex dev`). Clerk's development copy accepts this code for test addresses.
const { VITE_CONVEX_URL } = loadEnv('development', process.cwd());
test.skip(!VITE_CONVEX_URL?.includes('127.0.0.1'), 'Accounts are not set up for local testing.');
// Clerk's development copy holds 100 accounts, so each test deletes the ones it makes. Clerk turns away frequent sign-ins,
// so this carries on from the test's own one, unless the test signed out.
const accounts = new Map();
test.afterEach(async ({ browser }) => {
  for (const [email, storageState] of accounts) {
    const context = await browser.newContext({ storageState }), page = await context.newPage();
    await page.goto('/');
    await page.waitForFunction(() => window.Clerk?.loaded);
    if (await page.evaluate(() => !window.Clerk.user)) await signIn(page, email);
    // Signing in can reload the page, so this waits for whichever one has the player.
    await page.waitForFunction(() => window.Clerk?.user?.delete().then(() => true));
    await context.close();
  }
  accounts.clear();
});
test.setTimeout(60_000);
test.use({ actionTimeout: 8_000 });
const CODE = '424242';

const title = page => page.getByRole('textbox', { name: 'Page title' });
const dialog = (page, name) => page.getByRole('dialog', { name });

async function signIn(page, email, button = page.getByRole('button', { name: 'Sign in' })) {
  accounts.set(email);
  await button.click();
  await page.locator('.cl-modalContent input[name=identifier]').fill(email);
  const sent = page.waitForResponse(/\/prepare_(first_factor|verification)/);
  await page.locator('.cl-modalContent .cl-formButtonPrimary').click();
  await sent;
  // Clerk opens the page again once the player is in.
  const reopened = page.waitForEvent('load', { timeout: 20_000 });
  await page.locator('.cl-modalContent input[autocomplete=one-time-code]').first().pressSequentially(CODE);
  await reopened;
  await page.waitForFunction(() => window.Clerk?.user);
  accounts.set(email, await page.context().storageState());
}
async function rename(page, name) { await title(page).fill(name); await title(page).press('Tab'); }
// Adds a page with a short walk to the door.
async function openStroll(page, name) {
  await page.locator('#file').setInputFiles({ name: 'stroll.moe', mimeType: 'application/octet-stream', buffer: Buffer.from(await encodeLevel(strollLevel(name))) });
  await expect(title(page)).toHaveValue(name);
}
async function beat(page, button = page.getByRole('button', { name: 'Play test' })) {
  await button.click();
  await page.keyboard.down('ArrowRight');
  await expect(page.locator('#ending-actions')).toBeVisible();
  await page.keyboard.up('ArrowRight');
  await page.getByRole('button', { name: 'Edit' }).click();
}

test('a guest follows the steps to publish a page and replaces it with a new version', async ({ browser, page }) => {
  const id = crypto.randomUUID().slice(0, 8), email = `maker-${id}+clerk_test@example.com`, name = `Stroll ${id}`;
  const share = page.locator('#share'), beaten = page.locator('#beaten');
  await page.goto('/editor');
  await openStroll(page, name);
  await expect(beaten).toHaveText('Not beaten');
  const details = page.locator('#publish-dialog'), done = details.locator('li.done');
  await share.click();
  await expect(done).toHaveCount(0);
  // Signing in comes back to the same page, now saved in the account.
  await signIn(page, email, details.getByRole('button', { name: 'Sign in' }));
  await expect(done).toHaveText(['Signed in', 'Saved to your account']);
  await expect(title(page)).toHaveValue(name);
  await expect(details.getByRole('button', { name: 'Publish' })).toBeDisabled();
  await beat(page, details.getByRole('button', { name: 'Play test' }));
  await expect(done).toHaveCount(3);
  await expect(beaten).toHaveText('Beaten');
  await details.getByRole('textbox', { name: 'Your player name' }).fill(`Maker ${id}`);
  await details.getByRole('button', { name: 'Publish' }).click();
  await expect(details.getByRole('status')).toHaveText(/^Published/);
  await expect(details.getByRole('textbox', { name: 'Map link' })).toHaveValue(/\/maps\/\w/);
  await details.getByRole('button', { name: 'Close' }).click();
  await expect(beaten).toHaveText('Published');
  // An edit counts as a change before it is saved.
  await rename(page, `Draft ${name}`);
  await expect(beaten).toHaveText('Unpublished changes');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(beaten).toHaveText('Published');

  // A friend without an account finds it in the gallery.
  const friends = await browser.newContext(), friend = await friends.newPage(), playfield = friend.getByLabel('Level playfield');
  await friend.goto('/maps');
  await friend.getByRole('link', { name, exact: true }).click();
  await expect(playfield).toHaveAccessibleDescription(name);
  await expect(friend).toHaveURL(new RegExp(`/maps/[A-Z0-9]{7}-stroll-${id}$`));
  // The maker's name leads to their page, and the maker gets there from the account menu.
  await friend.getByRole('link', { name: `By Maker ${id}` }).click();
  await expect(friend.getByRole('heading', { name: `Maker ${id}` })).toBeVisible();
  await friend.getByRole('link', { name }).click();
  await expect(playfield).toHaveAccessibleDescription(name);
  const own = await page.context().newPage();
  await own.goto('/maps');
  await own.getByRole('button', { name: /user (menu|button)/i }).click();
  await own.getByText('Your player page').click();
  await expect(own.getByRole('heading', { name: `Maker ${id}` })).toBeVisible();
  await own.close();

  // Another device gets the page and that it was beaten. The map's own address in the editor opens it to edit, once its maker signs in.
  const devices = await browser.newContext(), phone = await devices.newPage();
  await phone.goto(friend.url().replace('/maps/', '/editor/'));
  await expect(phone.getByRole('button', { name: 'Add to my pages' })).toBeVisible();
  await signIn(phone, email);
  await expect(phone).toHaveURL(/\/editor$/, { timeout: 15_000 });
  await expect(title(phone)).toHaveValue(name);
  await expect(phone.locator('#beaten')).toHaveText('Published');

  // A new title arrives once it is saved, and the page stays beaten.
  const save = phone.locator('#save');
  await expect(save).toHaveAccessibleDescription(/^Saves every minute/);
  await expect(save).toHaveText('Saved');
  await rename(phone, `Better ${name}`);
  await expect(save).toHaveText('Save');
  await save.click();
  await expect(save).toHaveText('Saved');
  await expect(title(page)).toHaveValue(`Better ${name}`);
  await expect(beaten).toHaveText('Unpublished changes');

  // A change to the map has to be beaten before it replaces the published version. Undoing it goes back to the beaten one.
  await page.getByRole('button', { name: /^Block/ }).first().click();
  await page.getByLabel(/^Level canvas/).click({ position: { x: 300, y: 200 } });
  await expect(beaten).toHaveText('Not beaten');
  await share.click();
  await details.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(done).toHaveText(['Signed in', 'Saved to your account']);
  await expect(details.getByRole('button', { name: 'Publish changes' })).toBeDisabled();
  await details.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(beaten).toHaveText('Unpublished changes');
  await page.getByRole('button', { name: 'Redo' }).click();
  await expect(beaten).toHaveText('Not beaten');
  await friend.reload();
  await expect(playfield).toHaveAccessibleDescription(name);
  await beat(page);
  await expect(beaten).toHaveText('Unpublished changes');
  await share.click();
  await details.getByRole('button', { name: 'Publish changes' }).click();
  await expect(details.getByRole('status')).toHaveText(/^Published/);
  await friend.reload();
  await expect(playfield).toHaveAccessibleDescription(`Better ${name}`);

  // Unpublishing stops the link and keeps the win.
  await details.getByRole('button', { name: 'Unpublish' }).click();
  await expect(details.getByRole('status')).toHaveText(/^Unpublished/);
  await details.getByRole('button', { name: 'Close' }).click();
  await expect(beaten).toHaveText('Beaten');
  await friend.reload();
  await expect(friend.getByRole('alert')).toHaveText(/That map isn’t here/);

  // A reload opens the account's pages, even with an edit that was only just made.
  await rename(page, `Mine ${id}`);
  await page.reload();
  await expect(title(page)).toHaveValue(`Mine ${id}`);
  await friends.close(); await devices.close();
});

test('a signed-in player shares a run with a short link', async ({ browser, page }) => {
  const id = crypto.randomUUID().slice(0, 8), name = `Run ${id}`;
  await page.goto('/editor');
  await signIn(page, `runner-${id}+clerk_test@example.com`);
  await openStroll(page, name);
  await page.getByRole('button', { name: 'Play test' }).click();
  await page.keyboard.down('ArrowRight');
  await page.getByRole('button', { name: 'Share replay' }).click();
  const share = dialog(page, 'Share replay'), link = share.getByRole('textbox');
  await share.getByRole('button', { name: 'Copy link' }).click();
  await expect(link).toHaveValue(/\/replays\/[A-Za-z0-9]{10}$/, { timeout: 15_000 });

  const friends = await browser.newContext(), friend = await friends.newPage();
  await friend.goto(await link.inputValue());
  await expect(friend.getByRole('button', { name: 'Play this map' })).toBeVisible();
  await expect(friend.getByLabel('Level playfield')).toHaveAccessibleDescription(name);
  await friends.close();
});

test('guest pages stay on the device until they are added to the account', async ({ page }) => {
  const id = crypto.randomUUID().slice(0, 8);
  await page.goto('/editor');
  await openStroll(page, `First ${id}`);
  await openStroll(page, `Second ${id}`);
  await signIn(page, `leaver-${id}+clerk_test@example.com`);
  await dialog(page, 'Bring your pages?').getByRole('button', { name: 'Not now' }).click();
  await expect(title(page)).toHaveValue('Untitled page');

  await page.getByRole('tab', { name: 'Pages' }).click();
  await page.getByRole('button', { name: `Add First ${id} to account` }).click();
  await expect(title(page)).toHaveValue(`First ${id}`);
  await expect(page.locator('#save')).toHaveText('Saved');
  await expect(page.locator('#device-page-list li')).toHaveText([new RegExp(`Second ${id}`)]);

  // Every page of the site knows who is signed in.
  for (const address of ['/', '/maps', '/play']) {
    await page.goto(address);
    await expect(page.locator('#account').getByRole('button', { name: /user (menu|button)/i })).toBeVisible({ timeout: 15_000 });
  }
  await page.evaluate(() => { window.Clerk.signOut(); });
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeEnabled({ timeout: 15_000 });

  // The page that was added is in the account only.
  await page.goto('/editor');
  await page.getByRole('tab', { name: 'Pages' }).click();
  await expect(page.locator('#page-list')).toContainText(`Second ${id}`);
  await expect(page.locator('#page-list')).not.toContainText(`First ${id}`);
});

test('a player puts a private list together, publishes it and deletes it', async ({ browser, page }) => {
  const id = crypto.randomUUID().slice(0, 8), email = `lister-${id}+clerk_test@example.com`;
  await page.goto('/maps');
  await signIn(page, email);
  // The maps are published straight to the database, because the first test covers doing that by hand.
  const database = new ConvexHttpClient(VITE_CONVEX_URL), pages = ['A', 'B', 'C'].map(letter => `${letter}${id}0`);
  database.setAuth(await page.evaluate(() => window.Clerk.session.getToken()));
  for (const map of pages) {
    await database.mutation(api.maps.save, { page: map, data: packLevel(strollLevel(`${map[0]} ${id}`)).buffer, base: 0, beaten: true });
    await database.mutation(api.maps.publish, { page: map, revision: 1, maker: `Lister ${id}` });
  }

  // Signing in from the dialog comes back to it.
  const devices = await browser.newContext(), phone = await devices.newPage(), adding = dialog(phone, 'Add to list');
  await phone.goto('/maps');
  await phone.getByRole('button', { name: `Add A ${id} to a list` }).click();
  await signIn(phone, email, adding.getByRole('button', { name: 'Sign in' }));
  await adding.getByRole('textbox', { name: 'New list' }).fill(`Quick ${id}`);
  await adding.getByRole('button', { name: 'Make list' }).click();
  await expect(adding.getByRole('checkbox', { name: `Quick ${id}` })).toBeChecked();

  // A blank list is filled by searching.
  await phone.goto('/lists');
  await phone.getByRole('link', { name: 'Your lists' }).click();
  await expect(phone.getByRole('listitem')).toContainText(`Quick ${id}1 map · Private`);
  await phone.getByRole('button', { name: 'New list' }).click();
  await phone.getByRole('textbox', { name: 'Name' }).fill(`Picks ${id}`);
  await phone.getByRole('button', { name: 'Make list' }).click();
  for (const letter of ['A', 'B', 'C']) {
    await phone.getByRole('searchbox', { name: 'Add maps' }).fill(`${letter} ${id}`);
    await phone.getByRole('button', { name: `Add ${letter} ${id}`, exact: true }).click();
    await expect(phone.getByRole('button', { name: `Remove ${letter} ${id}` })).toBeVisible();
  }
  const maps = phone.locator('#maps strong'), inOrder = (letters, titles = maps) => expect(titles).toHaveText([...letters].map(letter => `${letter} ${id}`));
  const saved = () => expect(phone.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible();
  await inOrder('ABC');
  await phone.getByRole('button', { name: `Move later: A ${id}` }).click();
  await inOrder('BAC');
  await expect(phone.getByRole('button', { name: `Move later: A ${id}` })).toBeFocused();
  const card = letter => phone.locator('#maps li').filter({ hasText: `${letter} ${id}` });
  await card('C').scrollIntoViewIfNeeded();
  await card('C').locator('.grip').hover();
  const target = await card('B').locator('.sheet').boundingBox();
  await phone.mouse.down();
  await phone.mouse.move(target.x + 20, target.y + 20, { steps: 5 });
  await inOrder('CBA');
  await phone.mouse.up();
  await saved();
  await phone.getByRole('button', { name: `Remove A ${id}` }).click();
  await inOrder('CB');
  await phone.getByRole('textbox', { name: 'Name' }).fill(`Best ${id}`);
  await phone.getByRole('button', { name: 'Done' }).click();
  await expect(phone.getByRole('heading', { name: `Best ${id}` })).toBeVisible();
  await expect(phone).toHaveURL(new RegExp(`-best-${id}$`));
  await phone.reload();
  await inOrder('CB');

  const guest = await (await browser.newContext()).newPage();
  await guest.goto(phone.url());
  await expect(guest.getByRole('alert')).toContainText('That list isn’t here');
  await phone.getByRole('button', { name: 'Publish' }).click();
  await dialog(phone, 'Publish this list?').getByRole('button', { name: 'Publish' }).click();
  await expect(phone.getByText('Everyone can see this list.')).toBeVisible();
  await guest.reload();
  await inOrder('CB', guest.locator('#maps strong'));
  await guest.context().close();

  await phone.getByRole('button', { name: 'Edit list' }).click();
  await phone.getByRole('button', { name: 'Delete list' }).click();
  await dialog(phone, 'Delete this list?').getByRole('button', { name: 'Delete list' }).click();
  await expect(phone.getByRole('heading', { name: 'Your lists' })).toBeVisible();
  await expect(phone.getByRole('listitem')).toHaveCount(1);
  await database.mutation(api.lists.remove, { address: (await database.query(api.lists.around, { page: pages[0] }))[0].address });
  for (const map of pages) await database.mutation(api.maps.remove, { page: map });
  await devices.close();
});
