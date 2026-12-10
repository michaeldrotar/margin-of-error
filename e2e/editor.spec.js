import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { decodeLevel } from '../src/format.js';
import { TYPES, objects, triggers } from '../src/level.js';

async function cell(page, x, y) {
  const box = await page.locator('#page').boundingBox();
  return { x: box.x + (x + .5) * box.width / 32, y: box.y + (y + .5) * box.height / 18 };
}
async function draw(page, x1, y1, x2 = x1, y2 = y1) {
  const a = await cell(page, x1, y1), b = await cell(page, x2, y2);
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 10 }); await page.mouse.up();
}
const palette = (page, name) => page.locator('#palette').getByRole('button', { name, exact: true });
const layer = (page, name) => page.locator('.layer-select').filter({ hasText: name });

test('example playtest, quick failure, and return to the unchanged editor', async ({ page }) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('/');
  await expect(page.locator('#title')).toHaveValue('Mind the margin');
  await expect(page.locator('#play-mode')).toBeEnabled();
  await page.getByRole('button', { name: 'Play test' }).click();
  await page.keyboard.down('ArrowRight');
  await expect(page.locator('#deaths')).toHaveText('1', { timeout: 6000 });
  await page.keyboard.up('ArrowRight');
  await page.getByRole('button', { name: 'Edit' }).click();
  await expect(page.locator('#title')).toHaveValue('Mind the margin');
  await expect(page.locator('.layer-row')).toHaveCount(4);
  expect(errors).toEqual([]);
});

test('author grouped terrain, destinations, layer visibility, and round-trip a compressed file', async ({ page }) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('/'); await page.getByRole('button', { name: 'New page' }).click();
  await page.locator('#title').fill('Browser-created page'); await page.locator('#title').press('Tab');
  await layer(page, 'Graphite').click(); await palette(page, 'Block').click(); await draw(page, 0, 14, 31, 14);
  await palette(page, 'Ink blob').click(); await draw(page, 2, 13);
  await palette(page, 'Door').click(); await draw(page, 28, 13);
  await page.getByRole('button', { name: 'Add layer' }).click();
  await page.locator('#layer-name').fill('Moving blocks'); await page.locator('#layer-name').press('Tab');
  await page.getByRole('button', { name: 'Move layer down' }).click();
  await expect(page.locator('.layer-select').first()).toContainText('Triggers');
  await page.getByRole('button', { name: 'Move layer up' }).click();
  await expect(page.locator('.layer-select').first()).toContainText('Moving blocks');
  await palette(page, 'Block').click(); await draw(page, 9, 10, 10, 10); await draw(page, 13, 10);
  await page.getByRole('button', { name: 'Undo' }).click(); await page.getByRole('button', { name: 'Redo' }).click();
  await page.getByRole('button', { name: 'Hide Moving blocks' }).click();
  await page.getByRole('button', { name: 'Show Moving blocks' }).click();
  await layer(page, 'Triggers').click(); await palette(page, 'Trigger').click(); await draw(page, 5, 13, 6, 13);
  await page.getByRole('button', { name: 'Set destinations' }).click();
  await draw(page, 9, 10, 11, 10);
  await expect(page.locator('#inspector')).toContainText('2 targets');
  await page.keyboard.down('Shift'); await draw(page, 13, 10); await page.keyboard.up('Shift');
  await draw(page, 11, 10, 12, 11);
  await expect(page.locator('#inspector')).toContainText('3 targets');
  await page.getByRole('checkbox', { name: 'Repeatable' }).check();
  await page.getByRole('button', { name: 'Finish trigger' }).click();
  const downloaded = page.waitForEvent('download'); await page.getByRole('button', { name: 'Export .moe' }).click();
  const download = await downloaded, bytes = await readFile(await download.path());
  const saved = await decodeLevel(bytes);
  expect(saved.name).toBe('Browser-created page');
  expect(objects(saved).filter(o => o.type === TYPES.BLOCK)).toHaveLength(35);
  const trigger = triggers(saved)[0]; expect(trigger.cells).toHaveLength(2); expect(trigger.repeat).toBe(true);
  expect(trigger.targets.map(t => [t.x,t.y])).toEqual([[12,11],[13,11],[14,11]]);
  await page.getByRole('button', { name: 'New page' }).click(); await expect(page.locator('#play-mode')).toBeDisabled();
  await page.locator('#file').setInputFiles({name:'page.moe',mimeType:'application/octet-stream',buffer:bytes});
  await expect(page.locator('#title')).toHaveValue('Browser-created page'); await expect(page.locator('#play-mode')).toBeEnabled();
  await page.getByRole('button', { name: 'Play test' }).click(); await page.keyboard.down('ArrowRight');
  await expect(page.locator('#message')).toContainText('Page complete!', { timeout: 8000 }); await page.keyboard.up('ArrowRight');
  expect(errors).toEqual([]);
});

test('motion studio edits a sequence, preserves classic drafts, and plays an object-triggered chain', async ({ page }) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('/?studio=1');
  await expect(page.locator('#title')).toHaveValue('Chain reaction');
  await expect(page.locator('.sequence-card')).toHaveCount(2);
  await page.getByRole('button', { name: 'Edit T1 movement 2, After previous' }).click();
  await expect(page.locator('#config-banner')).toBeVisible();
  await draw(page, 17, 8, 17, 9); // the current clip begins at the preceding movement's destination
  await page.getByRole('button', { name: 'Finish movement' }).click();
  await page.getByRole('button', { name: 'Add movement' }).click();
  await page.getByRole('combobox', { name: 'Start movement' }).selectOption('1');
  await page.getByRole('button', { name: 'Edit T1 movement 3, With previous' }).click();
  await draw(page, 29, 13, 28, 13);
  await page.getByRole('button', { name: 'Finish movement' }).click();
  const downloaded = page.waitForEvent('download'); await page.getByRole('button', { name: 'Export .moe' }).click();
  const bytes = await readFile(await (await downloaded).path()), exported = await decodeLevel(bytes);
  expect(exported.version).toBe(2);
  const sequence = triggers(exported)[0];
  expect(sequence.clips).toHaveLength(3);
  expect(sequence.clips[1].targets.map(t => [t.x,t.y])).toEqual([[17,9],[18,9]]);
  expect(sequence.clips[2].start).toBe(1);
  expect(sequence.clips[2].targets.map(t => [t.x,t.y])).toEqual([[28,13]]);
  await page.getByRole('link', { name: 'Classic editor' }).click();
  await expect(page.locator('#title')).toHaveValue('Mind the margin');
  await expect(page.locator('#animation-pane')).toBeHidden();
  await page.locator('#file').setInputFiles({name:'advanced.moe',mimeType:'application/octet-stream',buffer:bytes});
  await expect(page.locator('#message')).toContainText('Open this v2 level in Motion Studio');
  await page.getByRole('link', { name: 'Motion Studio' }).click();
  await expect(page.locator('.clip-row')).toHaveCount(6);
  await page.getByRole('button', { name: 'Example' }).click();
  await page.getByRole('button', { name: 'Play test' }).click();
  await page.keyboard.down('ArrowRight');
  await expect(page.locator('#motion-events')).toContainText('T2 object activated', { timeout: 5000 });
  await page.keyboard.up('ArrowRight');
  await expect(page.locator('#motion-events')).toContainText('T2 move 2');
  expect(errors).toEqual([]);
});
