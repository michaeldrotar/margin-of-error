import { test, expect } from '@playwright/test';
import { packLevel } from '../src/format.js';
import { screenful, standIn } from './stand-in.js';
import { strollLevel } from './stroll.js';

const ADDRESS = '7WHD2XQ-short-walks', data = packLevel(strollLevel('Walk')).buffer;
const maps = ['One', 'Two', 'Three'].map((title, index) => ({ page: `walkwalk0${index}`, address: `${'CDF'[index].repeat(7)}-${title.toLowerCase()}`, title, maker: 'Ada', makerAddress: 'M9TQ2CH-ada', data }));
const list = { address: ADDRESS, name: 'Short walks', note: 'Bring a coat.', maker: 'Ben', makerAddress: 'N9TQ2CH-ben' };
const site = standIn(test, {
  'lists:gallery': () => screenful([{ ...list, count: 3, cover: data }]),
  'lists:shared': ({ address }) => address.startsWith('7WHD2XQ') ? { ...list, ...screenful(maps) } : null,
  'lists:step': ({ map: address }) => ({ ...list, next: maps[maps.findIndex(map => map.address === address) + 1]?.address ?? null }),
  'maps:gallery': () => screenful(maps),
  'maps:shared': ({ page }) => maps.find(map => map.address === page) ?? null,
});

const cards = page => page.locator('#maps li');
async function win(page, title, next) {
  await expect(page).toHaveTitle(`${title} — Margin of Error`);
  await page.keyboard.down('ArrowRight');
  await expect(page.getByRole('button', { name: next })).toBeVisible();
  await page.keyboard.up('ArrowRight');
}

test('a guest plays through a list, and the browser remembers how far they got', async ({ page }) => {
  await page.goto(`${site()}/lists`);
  await expect(page.locator('#lists li')).toContainText('3 maps');
  await page.getByRole('link', { name: 'Short walks' }).click();
  await expect(cards(page)).toHaveText(['Oneby Ada', 'Twoby Ada', 'Threeby Ada']);
  await expect(page.getByText('Bring a coat.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit list' })).toBeHidden();
  await page.getByRole('link', { name: 'Play', exact: true }).click();
  await win(page, 'One', 'Next map');
  await page.keyboard.press('Enter');
  await expect(page).toHaveTitle(/^Two/);
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(`${site()}/lists/${ADDRESS}`);
  await expect(page.getByRole('img', { name: 'Finished' })).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'Carry on' })).toHaveAttribute('href', /DDDDDDD-two/);

  // Any map can be picked, and the last one leads back to the list.
  await cards(page).getByRole('link', { name: 'Three' }).click();
  await win(page, 'Three', 'To the list');
  await page.getByRole('button', { name: 'To the list' }).click();
  await expect(page.getByRole('img', { name: 'Finished' })).toHaveCount(2);
  await expect(page.getByRole('link', { name: 'Play', exact: true })).toHaveAttribute('href', /CCCCCCC-one/);
});

test('links to things that are gone lead somewhere useful', async ({ page }) => {
  await page.goto(`${site()}/maps/HHHHHHH-gone?list=${ADDRESS}`);
  await expect(page.getByRole('alert')).toContainText('That map isn’t in the list right now');
  await expect(cards(page)).toHaveCount(3);
  await page.goto(`${site()}/lists/JJJJJJJ-gone`);
  await expect(page.getByRole('alert')).toContainText('That list isn’t here');
});

test('a guest who adds a map to a list is asked to sign in', async ({ page }) => {
  await page.goto(`${site()}/maps/CCCCCCC-one`);
  const dialog = page.getByRole('dialog', { name: 'Add to list' });
  await page.getByRole('button', { name: 'Add to list' }).click();
  await expect(dialog).toContainText('“One”');
  await page.goto(`${site()}/maps`);
  await page.getByRole('button', { name: 'Add Two to a list' }).click();
  await expect(dialog).toContainText('“Two”');
});
