import { test, expect } from '@playwright/test';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'vite';
import { encodeLevel } from '../src/format.js';
import { TYPES, emptyLevel, paintObject } from '../src/level.js';

async function buildOffline(testInfo) {
  const outDir = testInfo.outputPath('offline');
  const filename = 'margin-of-error.html';
  await build({ mode: 'offline', logLevel: 'silent', build: { outDir } });
  expect(await readdir(outDir)).toEqual([filename]);
  return pathToFileURL(join(outDir, filename)).href;
}

test('share a playable map between two offline copies of the HTML', async ({ browser, context, page }, testInfo) => {
  const url = await buildOffline(testInfo);
  await context.setOffline(true);
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }));
  await page.goto(url);
  const title = page.getByRole('textbox', { name: 'Page title' });
  await title.fill('A friend’s map');
  await title.press('Tab');
  await page.getByRole('button', { name: 'Copy / paste map' }).click();
  const sender = page.getByRole('dialog', { name: 'Map codes' });
  await sender.getByRole('button', { name: 'Copy this map' }).click();
  await expect(sender.getByRole('status')).toHaveText('Map code selected. Copy it to share.');
  const code = await sender.getByRole('textbox', { name: 'Map code' }).evaluate(input => (
    input.value.slice(input.selectionStart, input.selectionEnd)
  ));
  expect(code).toMatch(/^MOE:[A-Za-z0-9_-]+$/);

  const recipientContext = await browser.newContext({ offline: true });
  try {
    const recipient = await recipientContext.newPage();
    await recipient.goto(url);
    const draftTitle = recipient.getByRole('textbox', { name: 'Page title' });
    await expect(draftTitle).toHaveValue('Mind the margin');
    await recipient.getByRole('button', { name: 'Copy / paste map' }).click();
    const dialog = recipient.getByRole('dialog', { name: 'Map codes' });
    const pastedCode = dialog.getByRole('textbox', { name: 'Map code' });
    const openMap = dialog.getByRole('button', { name: 'Open map' });
    await pastedCode.fill('MOE:broken!');
    await openMap.click();
    await expect(dialog.getByRole('status')).toHaveText('Map code is invalid.');
    await pastedCode.fill(`  ${code.slice(0, 100)}\n${code.slice(100)}  `);
    await openMap.click();
    await expect(dialog).toBeHidden();
    await expect(draftTitle).toHaveValue('A friend’s map');
    await recipient.getByRole('button', { name: 'Play test' }).click();
    await expect(recipient.getByLabel('Level playfield')).toHaveAccessibleDescription(/A friend’s map/);
    await recipient.getByRole('button', { name: 'Edit' }).click();
    await recipient.getByRole('tab', { name: 'Pages', exact: true }).click();
    await recipient.getByRole('tabpanel', { name: 'Pages' }).getByRole('button', { name: 'Mind the margin' }).click();
    await expect(draftTitle).toHaveValue('Mind the margin');
    await recipient.getByRole('link', { name: 'Play game' }).click();
    await recipient.getByRole('link', { name: 'Level editor' }).click();
    await expect(draftTitle).toHaveValue('Mind the margin');
  } finally {
    await recipientContext.close();
  }
});

test('open the same completed replay from a link, a pasted code and a file offline', async ({ browser, context, page }, testInfo) => {
  const url = await buildOffline(testInfo);
  const level = emptyLevel(16, 10, 'A shared run'), { id } = level.layers[0];
  for (let x = 0; x < level.width; x++) paintObject(level, id, TYPES.BLOCK, x, 8);
  paintObject(level, id, TYPES.SPAWN, 3, 7);
  paintObject(level, id, TYPES.EXIT, 6, 7);
  paintObject(level, id, TYPES.SPIKE_UP, 1, 7);
  paintObject(level, id, TYPES.COIN, 4, 7);
  paintObject(level, id, TYPES.COIN, 8, 7);
  await context.setOffline(true);
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }));
  const now = new Date('2026-01-01T12:00:00Z');
  await page.clock.install({ time: now });
  await page.clock.pauseAt(now.getTime() + 1000);
  await page.goto(url);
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
  await share.getByRole('button', { name: 'Copy replay code' }).click();
  await expect(share.getByRole('status')).toHaveText('Replay code selected. Copy it to share.');
  const selected = () => share.getByRole('textbox', { name: 'Replay code' }).evaluate(input => input.value.slice(input.selectionStart, input.selectionEnd));
  const code = await selected();
  expect(code).toMatch(/^MOE-REPLAY:[A-Za-z0-9_-]+$/);
  await share.getByRole('button', { name: 'Copy link' }).click();
  await expect(share.getByRole('status')).toHaveText('Replay link selected. Copy it to share.');
  const link = await selected();
  expect(link).toMatch(/^https:\/\/playmarginoferror\.com\/\?play=1#replay=[A-Za-z0-9_-]+$/);
  const downloaded = page.waitForEvent('download');
  await share.getByRole('button', { name: 'Export replay' }).click();
  const file = await downloaded;
  expect(file.suggestedFilename()).toBe('A-shared-run.moe-replay');
  const bytes = await readFile(await file.path());

  const recipientContext = await browser.newContext({ offline: true });
  try {
    const recipient = await recipientContext.newPage();
    await recipient.goto(url + new URL(link).hash);
    const playfield = recipient.getByLabel('Level playfield');
    await expect(playfield).toHaveAccessibleDescription(level.name);
    await recipient.getByRole('button', { name: 'Close replay' }).click();
    await expect(recipient).toHaveURL(url);
    const open = recipient.getByRole('dialog', { name: 'Open replay' });
    await recipient.goto(`${url}#replay=broken!`);
    await expect(open.getByRole('status')).toHaveText('Replay code is invalid.');
    const input = open.getByRole('textbox', { name: 'Replay code' });
    await input.fill(` ${code.slice(0, 100)}\n${code.slice(100)} `);
    await open.getByRole('button', { name: 'Watch replay' }).click();
    await expect(playfield).toHaveAccessibleDescription(level.name);
    await expect(recipient.locator('#replay-status')).toHaveText('2 runs layered together · 1 ink splat revealed.');
    await recipient.getByRole('button', { name: 'Close replay' }).click();
    await expect(recipient.getByRole('textbox', { name: 'Page title' })).toHaveValue('Mind the margin');

    await recipient.getByRole('link', { name: 'Play game' }).click();
    await recipient.getByRole('button', { name: 'Open replay' }).click();
    await recipient.locator('#replay-file').setInputFiles({ name: file.suggestedFilename(), mimeType: 'application/octet-stream', buffer: bytes });
    await expect(playfield).toHaveAccessibleDescription(level.name);
    await recipient.getByRole('button', { name: 'Close replay' }).click();
    await expect(playfield).toHaveAccessibleDescription(/Mind the margin/);
  } finally {
    await recipientContext.close();
  }
});
