import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { decodeLevel, encodeLevel } from '../src/format.js';
import { TYPES, objects, triggers, emptyLevel, paintObject, paintTrigger, addLayer, nextId } from '../src/level.js';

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
  await expect(page.getByRole('textbox', { name: 'Page note' })).toHaveValue("Walk to the door. That's it. Promise.");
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
  const note = page.getByRole('textbox', { name: 'Page note' });
  await expect(note).toHaveValue('');
  await note.fill('This floor is completely trustworthy.'); await note.press('Tab');
  await page.reload();
  await expect(note).toHaveValue('This floor is completely trustworthy.');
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
  expect(saved.note).toBe('This floor is completely trustworthy.');
  expect(objects(saved).filter(o => o.type === TYPES.BLOCK)).toHaveLength(35);
  const trigger = triggers(saved)[0]; expect(trigger.cells).toHaveLength(2); expect(trigger.repeat).toBe(true);
  expect(trigger.targets.map(t => [t.x,t.y])).toEqual([[12,11],[13,11],[14,11]]);
  await page.getByRole('button', { name: 'New page' }).click(); await expect(page.locator('#play-mode')).toBeDisabled();
  await page.locator('#file').setInputFiles({name:'page.moe',mimeType:'application/octet-stream',buffer:bytes});
  await expect(page.locator('#title')).toHaveValue('Browser-created page'); await expect(page.locator('#play-mode')).toBeEnabled();
  await expect(note).toHaveValue('This floor is completely trustworthy.');
  await page.getByRole('button', { name: 'Play test' }).click();
  await expect(page.getByLabel('Level playfield')).toHaveAccessibleDescription(/This floor is completely trustworthy\./);
  await page.keyboard.down('ArrowRight');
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

test('layer thumbnails, light table and solo are available in both editors', async ({ page }) => {
  for (const studio of [false, true]) {
    await page.goto(studio ? '/?studio=1' : '/');
    if (studio) await page.getByRole('button', { name: 'Layers', exact: true }).click();
    const hazard = layer(page, studio ? 'Hidden ink teeth' : 'Hidden spikes');
    await expect(hazard).toContainText('3 spikes');
    await expect(hazard.locator('.layer-thumbnail')).toBeVisible();
    await page.getByRole('button', { name: 'Light table' }).click();
    await expect(page.locator('#paper-wrap')).toHaveAttribute('data-view', 'light');
    await hazard.click();
    await page.getByRole('button', { name: 'Solo', exact: true }).click();
    await expect(page.locator('#layer-view-note')).toContainText(studio ? 'Hidden ink teeth' : 'Hidden spikes');
    // The spike is visible, while the neighboring floor on another layer is absent.
    await expect.poll(async () => page.locator('#page').evaluate((c, x) => {
      const ctx = c.getContext('2d'), px = tile => ctx.getImageData(Math.floor(tile * c.width / 32), Math.floor(14.65 * c.height / 18), 1, 1).data[0];
      return px(x - 1) - px(x);
    }, studio ? 19.5 : 21.5)).toBeGreaterThan(100);
    await page.getByRole('button', { name: 'Stack', exact: true }).click();
    await expect(page.locator('#paper-wrap')).toHaveAttribute('data-view', 'stack');
  }
});

test('a failed sheet tears away cleanly and its ink and traps return in the completion replay', async ({ page }) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const puzzle = emptyLevel(32, 18, 'Fresh sheet'), [terrain, triggersLayer] = puzzle.layers, group = nextId(puzzle);
  for (let x = 0; x < 32; x++) paintObject(puzzle, terrain.id, TYPES.BLOCK, x, 14, group);
  paintObject(puzzle, terrain.id, TYPES.SPAWN, 4, 13);
  paintObject(puzzle, terrain.id, TYPES.SPIKE_UP, 1, 13);
  paintObject(puzzle, terrain.id, TYPES.EXIT, 8, 13);
  const hazards = addLayer(puzzle, 'Hidden spikes');
  puzzle.layers.unshift(puzzle.layers.pop());
  const floor = terrain.objects.find(o => o.x === 12 && o.y === 14);
  const spikes = paintObject(puzzle, hazards.id, TYPES.SPIKE_UP, 10, 14);
  const trap = paintTrigger(puzzle, triggersLayer.id, 3, 13);
  trap.speed = 20;
  trap.targets = [{ id: floor.id, x: 12, y: 16 }, { id: spikes.id, x: 10, y: 13 }];
  await page.goto('/');
  await page.locator('#file').setInputFiles({ name: 'fresh-sheet.moe', mimeType: 'application/octet-stream', buffer: Buffer.from(await encodeLevel(puzzle)) });
  await expect(page.locator('#title')).toHaveValue('Fresh sheet');
  await page.evaluate(() => document.fonts.ready);
  await page.getByRole('button', { name: 'Play test' }).click();
  await page.mouse.move(0, 0);
  const canvas = page.locator('#page');
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  const stainArea = async () => {
    const pixels = await canvas.evaluate(c => {
      const cell = c.width / 32;
      const ctx = c.getContext('2d');
      return Array.from(ctx.getImageData(1.5 * cell, 12.7 * cell, 1.25 * cell, 1.25 * cell).data);
    });
    return createHash('sha256').update(Buffer.from(pixels)).digest('hex');
  };
  const trapPixels = () => canvas.evaluate(c => {
    const ctx = c.getContext('2d');
    return [[12.5, 16.5], [10.5, 13.65]].map(([x, y]) => (
      ctx.getImageData(Math.floor(x * c.width / 32), Math.floor(y * c.height / 18), 1, 1).data[1]
    ));
  });
  const noteInk = () => canvas.evaluate(c => {
    const cell = c.width / 32;
    const { data } = c.getContext('2d').getImageData(2 * cell, 11.4 * cell, 4 * cell, 1.6 * cell);
    let pixels = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] - data[i + 1] > 65 && data[i] - data[i + 2] > 55) pixels++;
    }
    return pixels;
  });
  const clean = await stainArea();
  const cleanPixels = await trapPixels();
  await page.locator('#discarded-page').evaluate(c => c.addEventListener('animationstart', () => { c.dataset.tearObserved = 'true'; }, { once: true }));
  await page.keyboard.down('ArrowLeft');
  await expect(page.locator('#deaths')).toHaveText('1');
  await page.keyboard.up('ArrowLeft');
  await expect(page.locator('#discarded-page')).toHaveAttribute('data-tear-observed', 'true');
  await expect(page.locator('#message')).toContainText('Fresh page');
  await expect(page.locator('#discarded-page')).toBeHidden();
  await expect(page.locator('#ending-actions')).toBeHidden();
  const replayControls = page.getByRole('group', { name: 'Game screen' }).getByRole('region', { name: 'Attempt replay' });
  const replayButton = replayControls.getByRole('button', { name: 'Replay ending' });
  await expect(replayButton).toBeHidden();
  await expect.poll(stainArea).toBe(clean);
  await expect.poll(trapPixels).toEqual(cleanPixels);
  await page.keyboard.down('ArrowRight');
  await expect(page.locator('#message')).toContainText('Page complete');
  await page.keyboard.up('ArrowRight');
  await expect(replayControls).toBeVisible();
  const replayStatus = page.locator('#replay-status');
  const finalStatus = '2 runs layered together · 1 ink splat revealed.';
  const initialInk = await noteInk();
  await expect(replayStatus).toHaveText(finalStatus);
  const finalInk = await noteInk();
  expect(finalInk).toBeGreaterThan(initialInk + 15);
  await expect(page.locator('#paper-wrap')).toHaveAttribute('data-ending', 'bound');
  const circleInk = () => canvas.evaluate(c => {
    const canvasBox = c.getBoundingClientRect();
    const target = document.getElementById('watch-replay').getBoundingClientRect();
    const scale = c.width / canvasBox.width;
    const x = (target.left - canvasBox.left) * scale, y = (target.top - canvasBox.top) * scale;
    const { data } = c.getContext('2d').getImageData(x, y, target.width * scale, target.height * scale);
    let pixels = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 2] - data[i] > 40) pixels++;
    }
    return pixels;
  });
  const unmarked = await circleInk();
  await replayButton.hover();
  await expect.poll(circleInk).toBeGreaterThan(unmarked + 15);
  await replayButton.press('Space');
  await expect(replayStatus).toContainText('Playing 2 runs together');
  await expect.poll(noteInk).toBeLessThan(finalInk);
  await replayControls.getByRole('button', { name: 'Skip to final sheet' }).click();
  await expect(replayStatus).toHaveText(finalStatus);
  await expect.poll(noteInk).toBe(finalInk);
  await expect.poll(async () => Math.min(...(await trapPixels()).map((value, index) => cleanPixels[index] - value))).toBeGreaterThan(32);
  await replayControls.getByRole('button', { name: 'Try again' }).click();
  await expect(replayControls).toBeHidden();
  await expect(page.locator('#deaths')).toHaveText('0');
  expect(errors).toEqual([]);
});

test('the standalone game opens the bundled page and replays inside the game screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const now = new Date('2026-01-01T12:00:00Z');
  await page.clock.install({ time: now });
  await page.clock.pauseAt(now.getTime() + 1000);
  await page.goto('/');
  await page.getByRole('button', { name: 'New page' }).click();
  await page.getByRole('link', { name: 'Play game' }).click();
  await expect(page).toHaveURL(/\?play=1$/);
  await expect(page.getByRole('button', { name: 'Play test' })).toBeHidden();
  await expect(page.getByRole('link', { name: 'Level editor' })).toBeVisible();
  const screen = page.getByRole('group', { name: 'Game screen' });
  const replay = screen.getByRole('region', { name: 'Attempt replay' });
  await expect(replay).toBeHidden();
  await expect(screen.getByLabel('Level playfield')).toBeVisible();

  await page.keyboard.down('ArrowRight');
  await page.clock.runFor(910);
  await page.keyboard.down('Space');
  await page.clock.runFor(840);
  await page.keyboard.up('Space');
  await page.clock.runFor(225);
  await page.keyboard.down('Space');
  await page.clock.runFor(1100);
  await page.keyboard.up('ArrowRight');
  await page.keyboard.up('Space');
  await expect(replay).toContainText('Page complete in one try');
  await page.clock.runFor(430);
  await expect(replay).toContainText('Replaying your run.');
  await replay.getByRole('button', { name: 'Skip to final sheet' }).click();
  await page.clock.runFor(600);
  await expect(replay).toContainText('First try! 1 run replayed');
  const ink = await screen.getByLabel('Level playfield').evaluate(canvas => {
    const { width, height } = canvas;
    const ctx = canvas.getContext('2d');
    const count = (x, y, w, h, isInk) => {
      const { data } = ctx.getImageData(x, y, w, h);
      let pixels = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (isInk(data[i], data[i + 1], data[i + 2])) pixels++;
      }
      return pixels;
    };
    return {
      gold: count(width * .3, 0, width * .32, height * .19, (r, g, b) => r - g > 30 && g - b > 35),
      corner: count(width - 24, 7, 18, 19, (r, g) => r - g > 22),
    };
  });
  expect(ink.gold).toBeGreaterThan(120);
  expect(ink.corner).toBe(0);
  const replayButton = replay.getByRole('button', { name: 'Replay ending' });
  expect((await replayButton.boundingBox()).height).toBeGreaterThanOrEqual(43);
  expect((await screen.boundingBox()).height).toBeLessThan((await screen.getByLabel('Level playfield').boundingBox()).height + 3);
  await replayButton.click();
  await expect(replay).toContainText('Replaying your run.');
  await page.getByRole('link', { name: 'Level editor' }).click();
  await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue('Untitled page');
});
