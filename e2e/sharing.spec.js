import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { encodeLevel } from '../src/format.js';
import { TYPES, emptyLevel, paintObject } from '../src/level.js';
import { strollLevel } from './stroll.js';

const mapCode = bytes => `MOE:${Buffer.from(bytes).toString('base64url')}`;

const title = page => page.getByRole('textbox', { name: 'Page title' });
const openDialog = page => page.getByRole('dialog', { name: 'Open' });
const open = page => page.getByRole('button', { name: 'Open', exact: true }).click();
async function openCode(page, code) {
  await openDialog(page).getByText('Have an old code?').click();
  await openDialog(page).getByRole('textbox', { name: 'Map or replay code' }).fill(code);
  await openDialog(page).getByRole('button', { name: 'Open code' }).click();
}
const paste = (page, text) => page.evaluate(text => {
  const clipboardData = new DataTransfer();
  clipboardData.setData('text/plain', text);
  window.dispatchEvent(new ClipboardEvent('paste', { clipboardData, cancelable: true }));
}, text);

test('a map opens from a saved file and from an old code, next to the player’s own pages', async ({ browser, page }) => {
  await page.goto('/editor');
  await title(page).fill('A friend’s map'); await title(page).press('Tab');
  await page.getByRole('button', { name: 'Share' }).click();
  const downloaded = page.waitForEvent('download');
  await page.getByRole('dialog', { name: 'Share “A friend’s map”' }).getByRole('button', { name: 'Save .moe file' }).click();
  const file = await downloaded;
  expect(file.suggestedFilename()).toBe('A-friend-s-map.moe');

  const recipientContext = await browser.newContext();
  try {
    const recipient = await recipientContext.newPage(), dialog = openDialog(recipient);
    await recipient.goto('/editor');
    await open(recipient);
    const chooser = recipient.waitForEvent('filechooser');
    await dialog.getByRole('button', { name: 'Choose file' }).click();
    await (await chooser).setFiles(await file.path());
    await expect(dialog).toBeHidden();
    await expect(title(recipient)).toHaveValue('A friend’s map');

    await open(recipient);
    await dialog.getByRole('button', { name: 'Open link' }).click();
    await expect(dialog.getByRole('status')).toHaveText('Paste a link to a map or a replay.');
    await openCode(recipient, 'MOE:broken!');
    await expect(dialog.getByRole('status')).toHaveText('Map code is invalid.');
    await recipient.keyboard.press('Escape');

    // A code pasted during a play test opens as a page to edit.
    await recipient.getByRole('button', { name: 'Play test' }).click();
    await paste(recipient, mapCode(await encodeLevel(strollLevel('An old map'))));
    await dialog.getByRole('button', { name: 'Open code' }).click();
    await expect(title(recipient)).toHaveValue('An old map');
    await recipient.getByRole('tab', { name: 'Pages', exact: true }).click();
    await expect(recipient.locator('#page-list button')).toHaveText(['Mind the margin', 'A friend’s map', 'An old map']);
  } finally {
    await recipientContext.close();
  }
});

test('a map opened from the game goes to the editor', async ({ page }) => {
  await page.goto('/play/mind-the-margin');
  await open(page);
  await openCode(page, mapCode(await encodeLevel(strollLevel('An old map'))));
  await expect(page).toHaveURL('/editor');
  await expect(title(page)).toHaveValue('An old map');
});

test('open the same completed replay from a link, an old code and a file', async ({ browser, page }) => {
  const level = emptyLevel(16, 10, 'A shared run'), { id } = level.layers[0];
  for (let x = 0; x < level.width; x++) paintObject(level, id, TYPES.BLOCK, x, 8);
  paintObject(level, id, TYPES.SPAWN, 3, 7);
  paintObject(level, id, TYPES.EXIT, 6, 7);
  paintObject(level, id, TYPES.SPIKE_UP, 1, 7);
  paintObject(level, id, TYPES.COIN, 4, 7);
  paintObject(level, id, TYPES.COIN, 8, 7);
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }));
  const now = new Date('2026-01-01T12:00:00Z');
  await page.clock.install({ time: now });
  await page.clock.pauseAt(now.getTime() + 1000);
  await page.goto('/editor');
  await page.locator('#file').setInputFiles({ name: 'shared.moe', mimeType: 'application/octet-stream', buffer: Buffer.from(await encodeLevel(level)) });
  await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue(level.name);
  await page.getByRole('button', { name: 'Play test' }).click();
  const coins = page.locator('#coin-progress');
  await expect(coins).toHaveText('Coins 0/2');
  await page.keyboard.down('ArrowLeft');
  await page.clock.runFor(450);
  await page.keyboard.up('ArrowLeft');
  await expect(page.locator('#deaths')).toHaveText('1');
  await page.clock.runFor(600);
  await page.keyboard.down('ArrowRight');
  await page.clock.runFor(500);
  await expect(coins).toHaveText('Coins 1/2');
  await expect(page.locator('#ending-actions')).toBeHidden();
  await page.clock.runFor(325);
  await page.keyboard.up('ArrowRight');
  await expect(coins).toHaveText('Coins 2/2');
  await expect(page.locator('#message')).toHaveText('Door unlocked.');
  await page.keyboard.down('ArrowLeft');
  await page.clock.runFor(650);
  await page.keyboard.up('ArrowLeft');
  await page.getByRole('button', { name: 'Share replay' }).click();
  const share = page.getByRole('dialog', { name: 'Share replay' });
  await share.getByRole('button', { name: 'Copy link' }).click();
  await expect(share.getByRole('status')).toHaveText('Link selected. Copy it to share.');
  const link = await share.getByRole('textbox', { name: 'Replay link' }).evaluate(input => input.value.slice(input.selectionStart, input.selectionEnd));
  expect(link).toMatch(/\/replays#[A-Za-z0-9_-]+$/);
  const code = `MOE-REPLAY:${new URL(link).hash.slice(1)}`;
  const downloaded = page.waitForEvent('download');
  await share.getByRole('button', { name: 'Export replay' }).click();
  const file = await downloaded;
  expect(file.suggestedFilename()).toBe('A-shared-run.moe-replay');
  const bytes = await readFile(await file.path());

  const recipientContext = await browser.newContext();
  try {
    const recipient = await recipientContext.newPage();
    await recipient.goto(link);
    const playfield = recipient.getByLabel('Level playfield');
    await expect(playfield).toHaveAccessibleDescription(level.name);
    await recipient.goto('about:blank');
    await recipient.goto('/replays#broken!');
    await expect(openDialog(recipient).getByRole('status')).toHaveText('Replay link is invalid.');

    await recipient.goto('/editor');
    await open(recipient);
    await openCode(recipient, ` ${code.slice(0, 100)}\n${code.slice(100)} `);
    await expect(playfield).toHaveAccessibleDescription(level.name);
    await expect(recipient.locator('#replay-status')).toHaveText('2 runs layered together · 1 ink splat revealed.');
    await recipient.getByRole('button', { name: 'Close replay' }).click();
    await expect(recipient.getByRole('textbox', { name: 'Page title' })).toHaveValue('Mind the margin');

    await recipient.goto('/play/mind-the-margin');
    await open(recipient);
    await recipient.locator('#file').setInputFiles({ name: file.suggestedFilename(), mimeType: 'application/octet-stream', buffer: bytes });
    await expect(playfield).toHaveAccessibleDescription(level.name);
    await recipient.getByRole('button', { name: 'Close replay' }).click();
    await expect(playfield).toHaveAccessibleDescription(/Mind the margin/);
  } finally {
    await recipientContext.close();
  }
});
