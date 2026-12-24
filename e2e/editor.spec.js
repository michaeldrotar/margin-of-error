import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { decodeLevel, encodeLevel, stringifyLevel } from '../src/format.js';
import { TYPES, objects, triggers, emptyLevel, paintObject, paintTrigger, addLayer, nextId, objectKey } from '../src/level.js';

async function cell(page, x, y) {
  return page.locator('#page').evaluate(async (canvas, { x, y }) => {
    await new Promise(resolve => requestAnimationFrame(resolve));
    const box = canvas.getBoundingClientRect(), view = canvas.getContext('2d').getTransform();
    return {
      x: box.left + (view.e + (x + .5) * 30 * view.a) * box.width / canvas.width,
      y: box.top + (view.f + (y + .5) * 30 * view.d) * box.height / canvas.height,
    };
  }, { x, y });
}
async function draw(page, x1, y1, x2 = x1, y2 = y1) {
  const a = await cell(page, x1, y1), b = await cell(page, x2, y2);
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 10 }); await page.mouse.up();
}
const pixels = (page, points) => page.locator('#page').evaluate(async (canvas, positions) => {
  await new Promise(resolve => requestAnimationFrame(resolve));
  const ctx = canvas.getContext('2d'), view = ctx.getTransform();
  return positions.map(([x, y]) => Array.from(ctx.getImageData(
    Math.floor(view.e + x * 30 * view.a), Math.floor(view.f + y * 30 * view.d), 1, 1,
  ).data));
}, points);
// Average colour of a patch, in cells, since single pixels fall on or between pencil strokes.
const patch = (page, x, y, w, h) => page.locator('#page').evaluate(async (canvas, { x, y, w, h }) => {
  await new Promise(resolve => requestAnimationFrame(resolve));
  const ctx = canvas.getContext('2d'), view = ctx.getTransform(), cell = 30 * view.a, size = v => Math.max(1, Math.round(v * cell));
  const { data } = ctx.getImageData(Math.floor(view.e + x * cell), Math.floor(view.f + y * cell), size(w), size(h));
  const sum = [0, 0, 0];
  data.forEach((value, i) => { if (i % 4 < 3) sum[i % 4] += value; });
  return sum.map(value => value / (data.length / 4));
}, { x, y, w, h });
async function addPage(page) {
  await page.getByRole('tab', { name: 'Pages', exact: true }).click();
  await page.getByRole('button', { name: 'Add page' }).click();
  await page.getByRole('tab', { name: 'Layers', exact: true }).click();
}
const palette = (page, name) => page.locator('#palette').getByRole('button', { name, exact: true });
const cue = (page, name) => page.getByRole('region', { name, exact: true });
async function addConnection(page, name) {
  await page.getByRole('button', { name: 'Add connection' }).click();
  await page.getByRole('option', { name, exact: true }).click();
}
const chosenField = (page, name) => page.locator('.cue-row.chosen').getByRole('spinbutton', { name });
const layer = (page, name) => page.locator('.layer-select').filter({ hasText: name });
// The layer list folds once a row starts dragging, so aim at the target only after it folds, as a person would.
async function dragOnto(page, row, target) {
  const from = await row.boundingBox();
  await page.mouse.move(from.x + 20, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 20, from.y + from.height / 2 + 12, { steps: 5 });
  await expect(row).toBeHidden();
  const to = await target.boundingBox();
  await page.mouse.move(to.x + 30, to.y + to.height / 2, { steps: 5 });
  await page.mouse.up();
}

test('example playtest, quick failure, and return to the unchanged editor', async ({ page }) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('/editor');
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

test('author grouped terrain and destinations, then round-trip a compressed file', async ({ page }) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('/editor'); await addPage(page);
  await page.locator('#title').fill('Browser-created page'); await page.locator('#title').press('Tab');
  const note = page.getByRole('textbox', { name: 'Page note' });
  await expect(note).toHaveValue('');
  await note.fill('This floor is completely trustworthy.'); await note.press('Tab');
  await page.reload();
  await expect(note).toHaveValue('This floor is completely trustworthy.');
  await expect(page.locator('.layer-select .name')).toHaveText(['Layer 1']);
  await palette(page, 'Block').click(); await draw(page, 0, 14, 31, 14);
  await palette(page, 'Ink blob').click(); await draw(page, 2, 13);
  await palette(page, 'Door').click(); await draw(page, 28, 13);
  await page.getByRole('button', { name: 'Add layer' }).click();
  await page.getByRole('button', { name: 'Add layer' }).click();
  await layer(page, 'Layer 3').dblclick();
  await page.getByRole('textbox', { name: 'Layer name' }).fill('Moving blocks');
  await page.getByRole('textbox', { name: 'Layer name' }).press('Enter');
  await page.getByRole('button', { name: 'Move layer down' }).click();
  await expect(page.locator('.layer-select').first()).toContainText('Layer 2');
  await page.getByRole('button', { name: 'Move layer up' }).click();
  await expect(page.locator('.layer-select').first()).toContainText('Moving blocks');
  await palette(page, 'Block').click(); await draw(page, 9, 10, 10, 10); await draw(page, 13, 10);
  await page.getByRole('button', { name: 'Undo' }).click(); await page.getByRole('button', { name: 'Redo' }).click();
  await layer(page, 'Layer 2').click(); await palette(page, 'Trigger').click(); await draw(page, 5, 13, 6, 13);
  await page.keyboard.press('t');
  await draw(page, 9, 10, 11, 10);
  await expect(page.locator('.cue-row')).toHaveCount(1);
  await page.keyboard.down('Shift'); await draw(page, 13, 10); await page.keyboard.up('Shift');
  await draw(page, 11, 10, 12, 11);
  await expect(page.locator('.cue-row')).toHaveCount(2);
  await page.getByRole('checkbox', { name: 'Repeatable' }).check();
  const downloaded = page.waitForEvent('download'); await page.getByRole('button', { name: 'Export .moe' }).click();
  const download = await downloaded, bytes = await readFile(await download.path());
  const saved = await decodeLevel(bytes);
  expect(saved.name).toBe('Browser-created page');
  expect(saved.note).toBe('This floor is completely trustworthy.');
  expect(objects(saved).filter(o => o.type === TYPES.BLOCK)).toHaveLength(35);
  const trigger = triggers(saved)[0]; expect(trigger.cells).toHaveLength(2); expect(trigger.repeat).toBe(true);
  expect(trigger.targets.map(t => [t.x,t.y])).toEqual([[12,11],[13,11],[14,11]]);
  await addPage(page); await expect(page.locator('#play-mode')).toBeDisabled();
  await page.locator('#file').setInputFiles({name:'page.moe',mimeType:'application/octet-stream',buffer:bytes});
  await expect(page.locator('#title')).toHaveValue('Browser-created page'); await expect(page.locator('#play-mode')).toBeEnabled();
  await expect(note).toHaveValue('This floor is completely trustworthy.');
  await page.getByRole('button', { name: 'Play test' }).click();
  await expect(page.getByLabel('Level playfield')).toHaveAccessibleDescription(/This floor is completely trustworthy\./);
  await page.keyboard.down('ArrowRight');
  await expect(page.locator('#message')).toContainText('Page complete!', { timeout: 8000 }); await page.keyboard.up('ArrowRight');
  expect(errors).toEqual([]);
});

test('layer thumbnails, light table and solo show the layers in different ways', async ({ page }) => {
  await page.goto('/editor');
  const hazard = layer(page, 'Hidden spikes');
  await expect(hazard).toContainText('1 spike');
  await expect(hazard.locator('.layer-thumbnail')).toBeVisible();
  await page.getByRole('button', { name: 'Light table' }).click();
  await expect(page.locator('#paper-wrap')).toHaveAttribute('data-view', 'light');
  await hazard.click();
  await page.getByRole('button', { name: 'Solo', exact: true }).click();
  // The spike is visible, while the neighboring floor on another layer is absent.
  const red = async x => (await patch(page, x + .1, 14.1, .8, .8))[0];
  await expect.poll(async () => await red(20) - await red(21)).toBeGreaterThan(15);
  await page.getByRole('button', { name: 'Stack', exact: true }).click();
  await expect(page.locator('#paper-wrap')).toHaveAttribute('data-view', 'stack');
});

test('selecting a covered spike reveals its shape in Stack view', async ({ page }) => {
  const level = emptyLevel(), [below, above] = level.layers;
  paintObject(level, below.id, TYPES.SPIKE_UP, 10, 8);
  paintObject(level, above.id, TYPES.BLOCK, 10, 8);
  paintObject(level, above.id, TYPES.BLOCK, 11, 8);
  await page.goto('/editor');
  await page.locator('#file').setInputFiles({ name: 'stacked.moe', mimeType: 'application/octet-stream', buffer: Buffer.from(await encodeLevel(level)) });
  const spike = page.getByRole('button', { name: 'Select Spike 1, 1 cell' });
  await expect(spike).toBeVisible();
  const colors = () => Promise.all([10.4, 10.12, 11.4].map(x => patch(page, x, 8.45, x === 10.12 ? .08 : .2, .2)));
  const [, , neighbor] = await colors(), blueness = ([r, , b]) => b - r;
  await spike.click();
  await expect(page.locator('#paper-wrap')).toHaveAttribute('data-view', 'stack');
  await expect.poll(async () => blueness((await colors())[0])).toBeGreaterThan(blueness(neighbor) + 40);
  const [blade, backing, adjacent] = await colors();
  expect(backing[0]).toBeGreaterThan(blade[0] + 30);
  expect(adjacent).toEqual(neighbor);
});

test('ungroup and regroup a floor, preview its trigger, and copy a mixed group across layers', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }));
  await page.goto('/editor');
  await addPage(page);
  const size = page.locator('#editor-code-size');
  await expect(size).toContainText('Fits chat');
  const emptySize = await size.textContent();
  await palette(page, 'Block').click();
  const progress = page.locator('#editor-code-size + progress');
  const initial = Number(await progress.getAttribute('value'));
  await draw(page, 4, 13, 9, 13);
  await expect(size).not.toHaveText(emptySize);
  await expect.poll(async () => Number(await progress.getAttribute('value'))).toBeGreaterThan(initial);
  await page.keyboard.press('v');
  await draw(page, 5, 13);
  const seam = async () => (await patch(page, 6 - 2 / 30, 13.2, 1 / 30, .6))[0];
  const groupedSeam = await seam();
  await page.keyboard.press('g');
  await expect(page.locator('#inspector')).toContainText('6 groups selected');
  expect(await seam()).toBeLessThan(groupedSeam - 12);
  await draw(page, 7, 12, 9, 13);
  await page.keyboard.press('g');
  await expect(page.locator('#inspector')).toContainText('3 cells · Layer 1');
  const terrain = page.locator('.layer-sheet').filter({ has: layer(page, 'Layer 1') });
  const floor = terrain.getByRole('button', { name: 'Select Block Group 1, 3 cells', exact: true });
  await expect(floor).toHaveAttribute('aria-pressed', 'true');
  await expect(floor.locator('.layer-item-count')).toHaveText('3 cells');
  await expect(terrain.getByRole('button', { name: 'Select Block 2, 1 cell' })).toBeVisible();
  await floor.dblclick();
  await page.getByRole('textbox', { name: 'Group name' }).fill('Trap floor');
  await page.getByRole('textbox', { name: 'Group name' }).press('Enter');
  await expect(terrain.getByRole('button', { name: 'Select Trap floor, 3 cells' })).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: 'Add layer' }).click();
  await page.keyboard.press('5');
  await draw(page, 7, 12);
  const previewPixel = async () => (await pixels(page, [[7.25, 15.25]]))[0][0];
  const background = await previewPixel();
  await page.getByRole('button', { name: 'Select Trigger 1, 1 cell' }).dblclick();
  await draw(page, 7, 13, 7, 15);
  await expect(page.getByRole('button', { name: 'Edit connection to Trap floor' })).toBeVisible();
  await expect.poll(previewPixel).toBeLessThan(background - 15);

  await page.keyboard.press('v');
  await terrain.getByRole('button', { name: 'Select Trap floor, 3 cells' }).click();
  await page.getByRole('button', { name: 'Select Trigger 1, 1 cell' }).click({ modifiers: ['Shift'] });
  await expect(page.locator('#inspector')).toContainText('2 groups selected across 2 layers');
  await page.keyboard.press('g');
  await expect(page.getByRole('button', { name: 'Select Trap floor, 4 cells' })).toHaveCount(1);
  await page.getByRole('button', { name: 'Copy selection' }).click();
  await page.getByRole('button', { name: 'Paste selection' }).click();
  await expect(page.locator('#message')).toHaveText('Selection pasted.');
  await expect(page.getByRole('button', { name: 'Select Trap floor, 4 cells' })).toHaveCount(2);

  await page.locator('#layer-list').evaluate(list => { list.scrollTop = 0; });
  await page.evaluate(() => window.scrollTo(0, 0));
  await layer(page, 'Layer 1').dragTo(layer(page, 'Layer 2'), {
    scroll: 'none', steps: 12,
    sourcePosition: { x: 30, y: 12 }, targetPosition: { x: 30, y: 12 },
  });
  await expect(page.locator('.layer-select').first()).toContainText('Layer 1');
});

test('select all targets the active layer, shift-click adds a range, and cmd/ctrl-click toggles items', async ({ page }) => {
  await page.goto('/editor');
  await addPage(page);
  await palette(page, 'Block').click();
  for (let x = 4; x < 9; x++) await draw(page, x, 10);
  await page.getByRole('button', { name: 'Add layer' }).click();
  await palette(page, 'Trigger').click();
  await draw(page, 6, 9);
  await layer(page, 'Layer 1').click();

  const terrain = page.locator('.layer-sheet').filter({ has: layer(page, 'Layer 1') });
  const row = number => terrain.getByRole('button', { name: `Select Block ${number}, 1 cell`, exact: true });
  const selected = terrain.locator('.layer-item[aria-pressed=true] .layer-item-name');
  await page.keyboard.press('Control+a');
  await expect(selected).toHaveCount(5);
  await expect(page.getByRole('button', { name: 'Select Trigger 1, 1 cell' })).toHaveAttribute('aria-pressed', 'false');

  await row(4).click();
  await row(2).click({ modifiers: ['Shift'] });
  await expect(selected).toHaveText(['Block 4', 'Block 3', 'Block 2']);
  await page.keyboard.press('g');
  await expect(terrain.getByRole('button', { name: 'Select Block Group 1, 3 cells' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('g');
  await expect(selected).toHaveCount(3);
  await page.keyboard.press('Meta+a');
  await expect(selected).toHaveCount(5);

  await row(3).click({ modifiers: ['ControlOrMeta'] });
  await expect(selected).toHaveCount(4);
  await page.keyboard.down('ControlOrMeta'); await draw(page, 6, 9); await page.keyboard.up('ControlOrMeta');
  await expect(page.getByRole('button', { name: 'Select Trigger 1, 1 cell' })).toHaveAttribute('aria-pressed', 'true');
  await expect(selected).toHaveCount(4);
});

test('items move between layers from the menu, shortcuts or by dragging, and keep their trigger links', async ({ page }) => {
  const level = emptyLevel(32, 18, 'Layer moves', ['Back', 'Low', 'High', 'Front']), [back, , , front] = level.layers;
  const step = paintObject(level, back.id, TYPES.BLOCK, 10, 14), ledge = paintObject(level, back.id, TYPES.BLOCK, 14, 14);
  paintTrigger(level, front.id, 6, 13).targets = [{ id: step.id, x: 10, y: 16 }];
  level.names = { [objectKey(step.group)]: 'Step', [objectKey(ledge.group)]: 'Ledge' };
  const buffer = Buffer.from(await encodeLevel(level));
  const sheet = name => page.locator('.layer-sheet').filter({ has: layer(page, name) });
  const row = (item, name) => sheet(name).getByRole('button', { name: `Select ${item}, 1 cell` });
  const menuItem = name => page.getByRole('menu').getByRole('menuitem', { name, exact: true });
  // Starting from the bottom, each route reaches a different layer with every move, so a wrong move type is caught.
  const moves = [
    ['Bring to front', 'Front'], ['ControlOrMeta+BracketLeft', 'High'], ['Send to back', 'Back'], ['ControlOrMeta+BracketRight', 'Low'],
    ['ControlOrMeta+Shift+BracketRight', 'Front'], ['Send backward', 'High'], ['ControlOrMeta+Shift+BracketLeft', 'Back'], ['Bring forward', 'Low'],
  ];
  await page.goto('/editor');
  await page.locator('#file').setInputFiles({ name: 'layers.moe', mimeType: 'application/octet-stream', buffer });
  let at = 'Back';
  await row('Step', at).click();
  await row('Step', at).click({ button: 'right' });
  await expect(menuItem('Send backward')).toBeDisabled();
  await page.keyboard.press('Escape');
  for (const [input, to] of moves) {
    if (input.startsWith('ControlOrMeta')) await page.keyboard.press(input);
    else {
      await row('Step', at).click({ button: 'right' });
      await menuItem(input).click();
    }
    await expect(row('Step', to)).toHaveAttribute('aria-pressed', 'true');
    at = to;
  }
  await expect(page.getByRole('button', { name: 'Edit connection to Step' })).toBeVisible();

  // Dragging a selection that spans layers moves it by the same number of layers and keeps the spacing.
  await row('Ledge', 'Back').click({ modifiers: ['ControlOrMeta'] });
  await dragOnto(page, row('Step', 'Low'), layer(page, 'High'));
  await expect(row('Step', 'High')).toHaveAttribute('aria-pressed', 'true');
  await expect(row('Ledge', 'Low')).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(row('Step', 'Low')).toBeVisible();
  await expect(row('Ledge', 'Back')).toBeVisible();
});

test('a blocked layer move changes nothing, shows an error and highlights the cells in the way', async ({ page }) => {
  const level = emptyLevel(32, 18, 'Blocked move', ['Back', 'Middle', 'Front']), [, middle, front] = level.layers;
  const group = nextId(level);
  for (const x of [10, 11]) paintObject(level, front.id, TYPES.BLOCK, x, 14, group);
  paintObject(level, middle.id, TYPES.SPIKE_UP, 11, 14);
  level.names = { [objectKey(group)]: 'Step' };
  await page.goto('/editor');
  await page.locator('#file').setInputFiles({ name: 'blocked.moe', mimeType: 'application/octet-stream', buffer: Buffer.from(await encodeLevel(level)) });
  const step = page.locator('.layer-sheet').filter({ has: layer(page, 'Front') }).getByRole('button', { name: 'Select Step, 2 cells' });
  const redness = async (x, y) => {
    const [r, g, b] = await patch(page, x + .2, y + .2, .6, .6);
    return r - (g + b) / 2;
  };
  await step.click();
  await step.click({ button: 'right' });
  await page.getByRole('menu').getByRole('menuitem', { name: 'Send backward', exact: true }).click();
  await expect(page.locator('#message')).toHaveText("Can't move there. The highlighted cell on Middle is already taken.");
  await expect.poll(() => redness(11, 14)).toBeGreaterThan(35);
  expect(await redness(10, 14)).toBeLessThan(0);
  await expect(step).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect.poll(() => redness(11, 14)).toBeLessThan(20);
});

test('layers list their newest items first', async ({ page }) => {
  await page.goto('/editor');
  await addPage(page);
  await palette(page, 'Block').click(); await draw(page, 4, 13, 5, 13);
  await palette(page, 'Trigger').click(); await draw(page, 7, 12);
  await palette(page, 'Spike').click(); await draw(page, 9, 13);
  await expect(page.locator('.layer-item-name')).toHaveText(['Spike 1', 'Trigger 1', 'Block Group 1']);
});

test('triggers list their newest connections first', async ({ page }) => {
  await page.goto('/editor');
  await addPage(page);
  await palette(page, 'Block').click();
  for (const x of [4, 8, 12]) await draw(page, x, 14);
  await palette(page, 'Trigger').click(); await draw(page, 2, 12);
  await page.getByRole('button', { name: 'Select Trigger 1, 1 cell' }).click();
  await addConnection(page, 'Block 1');
  await draw(page, 12, 14, 12, 16);
  await addConnection(page, 'Block 2');
  const newestFirst = ['Block 2', 'Block 3', 'Block 1'];
  await expect(page.locator('.cue-item')).toHaveText(newestFirst);
  // Moving an existing destination keeps its place in the list.
  await draw(page, 4, 14, 4, 16);
  await expect(chosenField(page, 'Vertical offset')).toHaveValue('2');
  await expect(page.locator('.cue-item')).toHaveText(newestFirst);
});

test('Add connection filters by name and stays open to add more', async ({ page }) => {
  await page.goto('/editor');
  await addPage(page);
  await palette(page, 'Block').click();
  for (let x = 4; x < 28; x += 2) await draw(page, x, 14);
  await palette(page, 'Trigger').click(); await draw(page, 2, 12);
  const add = page.getByRole('button', { name: 'Add connection' }), box = page.getByRole('combobox', { name: 'Add connection' });
  const options = page.getByRole('option'), highlighted = page.getByRole('option', { selected: true }), connected = page.locator('.cue-item');
  const places = () => page.locator('.topbar, #page, #cue-sheet, .cue-list, .cue header > *').evaluateAll(nodes => nodes.map(node => JSON.stringify(node.getBoundingClientRect())));
  const before = await places();
  await add.click();
  await expect(box).toBeFocused();
  await expect(options).toHaveCount(12);
  expect(await places()).toEqual(before);
  // The whole list is on top of the page and inside the window.
  const seen = await page.getByRole('listbox').evaluate(list => {
    const { left, right, top, bottom } = list.getBoundingClientRect();
    return [top + 2, bottom - 2].every(y => list.contains(document.elementFromPoint((left + right) / 2, y)));
  });
  expect(seen).toBe(true);

  await page.keyboard.type('BLOCK 1');
  await expect(options).toHaveText([/^Block 1/, /^Block 1/, /^Block 1/, /^Block 1/]);
  await expect(palette(page, 'Trigger')).toHaveClass('active');
  await page.keyboard.press('ArrowDown');
  const second = await options.nth(1).textContent();
  await expect(highlighted).toHaveText(second);
  await expect(box).toHaveAttribute('aria-activedescendant', await highlighted.getAttribute('id'));
  await page.keyboard.press('Enter');
  await expect(connected).toHaveText([second]);

  await expect(box).toBeFocused();
  await expect(box).toHaveValue('');
  await expect(options).toHaveCount(11);
  await box.fill('zzz');
  await expect(page.getByRole('status').filter({ hasText: 'No items match' })).toBeVisible();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect(box).toBeHidden();
  await expect(add).toBeFocused();
  await expect(connected).toHaveText([second]);
  await expect(page.locator('.cue-row.chosen')).toHaveCount(1);
});

test('the item highlighted in Add connection stands out on the page', async ({ page }) => {
  await page.goto('/editor');
  await addPage(page);
  await palette(page, 'Block').click();
  for (const x of [6, 12]) await draw(page, x, 10);
  await palette(page, 'Trigger').click(); await draw(page, 2, 12);
  const highlighted = () => Promise.all([6, 12].map(async x => {
    const [r, g, b] = await patch(page, x + .2, 10.2, .6, .6);
    return r - (g + b) / 2 > 35;
  }));
  await page.getByRole('button', { name: 'Add connection' }).click();
  await page.getByRole('option', { name: 'Block 1' }).hover();
  await expect.poll(highlighted).toEqual([true, false]);
  await page.getByRole('option', { name: 'Block 2' }).hover();
  await expect.poll(highlighted).toEqual([false, true]);
  await page.keyboard.press('Escape');
  await expect.poll(highlighted).toEqual([false, false]);
});

test('erase removes the cells under the cursor and Delete removes the selected group', async ({ page }) => {
  await page.goto('/editor');
  await addPage(page);
  await palette(page, 'Block').click();
  await draw(page, 4, 10, 7, 10);
  const group = count => page.getByRole('button', { name: `Select Block Group 1, ${count} cells` });
  await expect(group(4)).toBeVisible();
  await page.keyboard.press('e');
  await draw(page, 5, 10, 6, 10);
  await expect(group(2)).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(group(4)).toBeVisible();
  await page.getByRole('button', { name: 'Redo' }).click();
  await page.keyboard.press('v');
  await draw(page, 7, 10);
  await expect(group(2)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Delete');
  await expect(page.locator('.layer-item')).toHaveCount(0);
});

test('erase follows the visible stack and leaves items beneath the stroke', async ({ page }) => {
  const level = emptyLevel(32, 18, 'Erase across layers');
  const [terrain, events] = level.layers;
  const marks = addLayer(level, 'Ink & exit');
  paintObject(level, terrain.id, TYPES.BLOCK, 6, 10);
  paintTrigger(level, events.id, 6, 10);
  paintObject(level, marks.id, TYPES.SPAWN, 5, 10);
  paintObject(level, marks.id, TYPES.EXIT, 8, 10);
  await page.goto('/editor');
  await page.locator('#file').setInputFiles({ name: 'erase.moe', mimeType: 'application/octet-stream', buffer: Buffer.from(await encodeLevel(level)) });
  await expect(page.locator('#title')).toHaveValue(level.name);

  const ink = page.getByRole('button', { name: 'Select Ink blob, 1 cell', exact: true });
  const block = page.getByRole('button', { name: 'Select Block 1, 1 cell', exact: true });
  const play = page.getByRole('button', { name: 'Play test' });
  await page.keyboard.press('e');
  await page.getByRole('button', { name: 'Solo', exact: true }).click();
  await draw(page, 5, 10);
  await expect(ink).toHaveCount(1);

  await page.getByRole('button', { name: 'Stack', exact: true }).click();
  await draw(page, 5, 10, 8, 10);
  await expect(page.locator('.layer-item')).toHaveCount(1);
  await expect(block).toHaveCount(1);
  await expect(play).toBeDisabled();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('.layer-item')).toHaveCount(4);
  await expect(play).toBeEnabled();
});

test('a brush stroke joins matching groups, replaces different tiles, and can be undone in one step, and triggers ungroup by cell', async ({ page }) => {
  await page.goto('/editor');
  await addPage(page);
  await palette(page, 'Block').click();
  await draw(page, 5, 10, 6, 10);
  await draw(page, 9, 10, 10, 10);
  await page.getByRole('button', { name: 'Select Block Group 1, 2 cells', exact: true }).dblclick();
  const name = page.getByRole('textbox', { name: 'Group name' });
  await name.fill('Landing');
  await name.press('Enter');
  await palette(page, 'Spike').click();
  await draw(page, 12, 10, 12, 11);
  await palette(page, 'Block').click();
  await draw(page, 3, 10, 13, 10);

  const merged = page.getByRole('button', { name: 'Select Landing, 11 cells' });
  await expect(merged).toBeVisible();
  await expect(page.getByRole('button', { name: 'Select Spike 1, 1 cell' })).toBeVisible();
  await expect(page.locator('.layer-item')).toHaveCount(2);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('button', { name: 'Select Landing, 2 cells' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Select Block Group 2, 2 cells' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Select Spike Group 1, 2 cells' })).toBeVisible();
  await page.getByRole('button', { name: 'Redo' }).click();
  await expect(merged).toBeVisible();

  await draw(page, 3, 9);
  await palette(page, 'Trigger').click();
  await draw(page, 5, 9, 6, 9);
  const repeatable = page.getByRole('checkbox', { name: 'Repeatable' });
  await repeatable.check();
  await palette(page, 'Trigger').click();
  await draw(page, 3, 9, 7, 9);
  const zone = page.getByRole('button', { name: 'Select Trigger Group 1, 5 cells' });
  await expect(zone).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Select Block 1, 1 cell' })).toHaveCount(0);
  await expect(repeatable).toBeChecked();
  await palette(page, 'Block').click(); await draw(page, 7, 9);
  await expect(page.getByRole('button', { name: 'Select Trigger Group 1, 4 cells' })).toBeVisible();

  const singleTriggers = page.getByRole('button', { name: /^Select Trigger \d, 1 cell$/ });
  await page.getByRole('button', { name: 'Select Trigger Group 1, 4 cells' }).click();
  await page.keyboard.press('g');
  await expect(singleTriggers).toHaveCount(4);
  await palette(page, 'Trigger').click();
  await draw(page, 3, 9, 4, 9);
  await expect(page.getByRole('button', { name: 'Select Trigger Group 1, 2 cells' })).toHaveAttribute('aria-pressed', 'true');
  await expect(singleTriggers).toHaveCount(2);
  await expect(cue(page, 'Trigger 2').getByRole('checkbox', { name: 'Repeatable' })).toBeChecked();
});

test('trigger connections move groups off the page and save individual connection settings', async ({ page }) => {
  await page.goto('/editor');
  await addPage(page);
  await palette(page, 'Block').click(); await draw(page, 4, 14, 5, 14);
  await palette(page, 'Door').click(); await draw(page, 10, 13);
  await palette(page, 'Ink blob').click(); await draw(page, 2, 13);
  await expect(page.getByRole('button', { name: 'Select Door, 1 cell', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Select Ink blob, 1 cell', exact: true })).toBeVisible();
  await palette(page, 'Trigger').click(); await draw(page, 3, 12);
  const triggerCell = await cell(page, 3, 12);
  await page.mouse.dblclick(triggerCell.x, triggerCell.y);
  await expect(page.getByRole('tab', { name: 'Layers' })).toBeVisible();

  await draw(page, 4, 14, 4, 19);
  const vertical = chosenField(page, 'Vertical offset');
  await expect(vertical).toHaveValue('5');
  await page.keyboard.press('ArrowDown');
  await expect(vertical).toHaveValue('6');
  await draw(page, 4, 14, 4, 19);
  await expect(vertical).toHaveValue('5');
  await page.keyboard.press('ArrowDown');
  const speed = chosenField(page, 'Speed (cells/s)');
  await speed.fill('27'); await speed.press('Enter');
  await addConnection(page, 'Door');
  await expect(speed).toHaveValue('12');
  await page.getByRole('button', { name: 'Remove connection to Door' }).click();
  await expect(page.getByRole('button', { name: 'Remove connection to Door' })).toHaveCount(0);
  await addConnection(page, 'Door');
  await chosenField(page, 'Horizontal offset').fill('2');
  await page.keyboard.press('Escape');

  await expect(page.getByRole('tab', { name: 'Layers' })).toBeVisible();
  await page.getByRole('button', { name: 'Edit connection to Block Group 1' }).click();
  await expect(vertical).toHaveValue('6');
  await expect(speed).toHaveValue('27');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Select Door, 1 cell', exact: true }).click();
  await page.keyboard.press('ArrowRight');
  const downloaded = page.waitForEvent('download'); await page.getByRole('button', { name: 'Export .moe' }).click();
  const saved = await decodeLevel(await readFile(await (await downloaded).path()));
  expect(triggers(saved)[0].targets.map(({ x, y, speed }) => [x, y, speed])).toEqual([[4, 20, 27], [5, 20, 27], [12, 13, undefined]]);
  expect(objects(saved).find(o => o.type === TYPES.EXIT).x).toBe(11);
});

test('the cue sheet sets speeds by preset, number or bar without disturbing the page', async ({ page }) => {
  await page.goto('/editor');
  const [fall, pop] = [cue(page, 'Trigger 1'), cue(page, 'Trigger Group 1')];
  const speed = fall.getByRole('spinbutton', { name: 'Speed (cells/s)' });
  const drawing = async () => JSON.stringify(await pixels(page, [[10.5, 14.5], [10.5, 16.5], [10.5, 18.5], [10.5, 19.5]]));
  await fall.getByRole('button', { name: 'Edit connection to Block Group 2' }).click();
  await page.mouse.move(0, 0);
  const before = await drawing();
  await fall.getByRole('button', { name: 'Creep, 3 cells per second' }).click();
  await expect(speed).toHaveValue('3');
  // The bar is full length at 3 cells/s, so halving it doubles the speed.
  const bar = await fall.locator('.bar').boundingBox();
  await page.mouse.move(bar.x + bar.width, bar.y + 5); await page.mouse.down();
  await page.mouse.move(bar.x + bar.width / 2, bar.y + 5, { steps: 4 }); await page.mouse.up();
  await expect(speed).toHaveValue('6');
  expect(await drawing()).toBe(before);
  await speed.fill('101'); await speed.press('Enter');
  await expect(speed).toHaveValue('6');
  await expect(page.locator('#message')).toHaveText('Enter a speed from 1 to 100 cells/s.');
  // Clicking another control commits the typed number and still counts as a click.
  await speed.fill('73');
  await pop.getByRole('button', { name: 'Normal, 12 cells per second (default)' }).click();
  await expect(speed).toHaveValue('73');
  await expect(pop.getByRole('spinbutton', { name: 'Speed (cells/s)' })).toHaveValue('12');
});

test('previewing a trigger plays its movement until a click returns to editing', async ({ page }) => {
  await page.goto('/editor');
  const fall = cue(page, 'Trigger 1'), preview = fall.getByRole('button', { name: 'Preview Trigger 1' });
  const connection = fall.getByRole('button', { name: 'Edit connection to Block Group 2' });
  await fall.getByRole('spinbutton', { name: 'Speed (cells/s)' }).fill('1');
  await connection.click();
  await page.mouse.move(0, 0);
  // At rest the selected blocks are drawn at their destination, and the floor above it is still solid.
  const colors = () => pixels(page, [[10.5, 14.3], [10.5, 21.5]]);
  const editing = await colors();
  await preview.click();
  await expect.poll(async () => (await colors())[0][0]).toBeGreaterThan(editing[0][0] + 60);
  await connection.click();
  await page.mouse.move(0, 0);
  expect(await colors()).toEqual(editing);

  await preview.click();
  await expect.poll(async () => (await colors())[0][0]).toBeGreaterThan(editing[0][0] + 60);
  await draw(page, 10, 19, 10, 20);
  await expect(fall.getByRole('spinbutton', { name: 'Vertical offset' })).toHaveValue('6');
});

test('switch triggers on the canvas and pull newly painted tiles in from the margin', async ({ page }) => {
  await page.goto('/editor');
  await addPage(page);
  await palette(page, 'Trigger').click();
  await draw(page, 4, 12);
  await draw(page, 6, 12);
  await palette(page, 'Block').click();
  await draw(page, -2, 8, -1, 8);
  await page.keyboard.press('t');
  await draw(page, 4, 12);
  await draw(page, -2, 8, 8, 8);
  const repeatable = name => cue(page, name).getByRole('checkbox', { name: 'Repeatable' });
  await repeatable('Trigger 1').check();

  await draw(page, 6, 12);
  await expect(repeatable('Trigger 2')).not.toBeChecked();
  await palette(page, 'Spike').click();
  await draw(page, 12, 19);
  await page.keyboard.press('t');
  await draw(page, 12, 19, 12, 13);

  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export .moe' }).click();
  const level = await decodeLevel(await readFile(await (await downloaded).path()));
  const [left, right, spike] = objects(level);
  expect(objects(level).map(({ x, y }) => [x, y])).toEqual([[-2, 8], [-1, 8], [12, 19]]);
  expect(triggers(level).map(t => t.targets)).toEqual([
    [{ id: left.id, x: 8, y: 8 }, { id: right.id, x: 9, y: 8 }],
    [{ id: spike.id, x: 12, y: 13 }],
  ]);
  await page.reload();
  await expect(repeatable('Trigger 1')).toBeChecked();
  await expect(cue(page, 'Trigger 1').getByRole('button', { name: 'Remove connection to Block Group 1' })).toBeVisible();
});

test('the Trigger tool distinguishes destination edits from normal moves and clears on an empty click or Escape', async ({ page }) => {
  const draft = emptyLevel(), [terrain, events] = draft.layers;
  const group = nextId(draft);
  paintObject(draft, terrain.id, TYPES.BLOCK, 10, 8, group);
  paintObject(draft, terrain.id, TYPES.BLOCK, 11, 8, group);
  paintTrigger(draft, events.id, 4, 12);
  await page.addInitScript(level => localStorage.setItem('margin-of-error:page:v1', level), stringifyLevel(draft));
  await page.goto('/editor');
  const selectTool = page.getByRole('button', { name: 'Select (V)' });
  const triggerTool = page.getByRole('button', { name: 'Trigger tool (T)' });
  const triggerRow = page.getByRole('button', { name: 'Select Trigger 1, 1 cell' });
  await triggerRow.click();
  await expect(selectTool).toHaveAttribute('aria-pressed', 'true');
  await draw(page, 10, 8, 11, 8);

  await page.keyboard.press('t');
  await expect(triggerTool).toHaveAttribute('aria-pressed', 'true');
  await draw(page, 4, 12);
  const triggerColor = () => pixels(page, [[4 + 2 / 30, 12.8]]);
  const highlight = await triggerColor();
  expect(highlight[0][0] - highlight[0][1]).toBeGreaterThan(50);
  const groupColors = () => pixels(page, [[11 - 1 / 30, 8.5], [13 + 1 / 30, 8.5], [12, 8.5], [11.5, 8.5]]);
  const tile = await cell(page, 11, 8), blank = await cell(page, 22, 10);
  const restingColors = await groupColors();
  await page.mouse.move(tile.x, tile.y);
  await expect.poll(async () => {
    const [left, right] = await groupColors();
    return Math.min(left[0] - left[1], right[0] - right[1]);
  }).toBeGreaterThan(30);
  expect((await groupColors()).slice(2)).toEqual(restingColors.slice(2));

  await draw(page, 11, 8, 14, 8);
  await expect(triggerRow).toHaveAttribute('aria-current', 'true');
  expect(await triggerColor()).toEqual(highlight);
  const [[red, , blue]] = await pixels(page, [[14.15, 8.8]]);
  expect(blue - red).toBeGreaterThan(40);
  await page.mouse.move(blank.x, blank.y);
  const connectedColors = await groupColors();
  await page.mouse.move(tile.x, tile.y);
  expect(await groupColors()).toEqual(connectedColors);

  await page.mouse.click(blank.x, blank.y);
  await expect(selectTool).toHaveAttribute('aria-pressed', 'true');
  await expect(triggerRow).not.toHaveAttribute('aria-current', 'true');
  expect(await triggerColor()).not.toEqual(highlight);

  const marked = await cell(page, 4, 12);
  await page.mouse.dblclick(marked.x, marked.y);
  await expect(triggerTool).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(selectTool).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.cue.active')).toHaveCount(0);

  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export .moe' }).click();
  const saved = await decodeLevel(await readFile(await (await downloaded).path()));
  const blocks = objects(saved);
  expect(blocks.map(({ x, y }) => [x, y])).toEqual([[11, 8], [12, 8]]);
  expect(triggers(saved)[0].targets).toEqual(blocks.map(({ id }, index) => ({ id, x: 14 + index, y: 8 })));
});

test('box-selecting a single trigger marks it on the cue sheet', async ({ page }) => {
  await page.goto('/editor');
  await addPage(page);
  await palette(page, 'Trigger').click(); await draw(page, 5, 8, 9, 8);
  await page.keyboard.press('v');
  const empty = await cell(page, 4, 6), end = await cell(page, 8, 8);
  await page.mouse.click(empty.x, empty.y);
  await page.mouse.down({ clickCount: 2 }); await page.mouse.move(end.x, end.y, { steps: 5 }); await page.mouse.up({ clickCount: 2 });
  await expect(page.getByRole('button', { name: 'Select Trigger Group 1, 5 cells' })).toHaveAttribute('aria-pressed', 'true');
  await expect(cue(page, 'Trigger Group 1').getByRole('button', { name: 'Trigger Group 1', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('tab', { name: 'Layers' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Select (V)' })).toHaveAttribute('aria-pressed', 'true');
});

test('dragging an unselected item moves it, and stacked items can be picked on the canvas and in trigger Layers', async ({ page }) => {
  await page.goto('/editor');
  await addPage(page);
  await palette(page, 'Block').click(); await draw(page, 4, 10);
  await page.getByRole('button', { name: 'Add layer' }).click();
  await page.keyboard.press('0'); await draw(page, 4, 10);
  await palette(page, 'Trigger').click(); await draw(page, 3, 12);
  const saw = page.getByRole('button', { name: 'Select Buzzsaw 1, 1 cell', exact: true });
  const block = page.getByRole('button', { name: 'Select Block 1, 1 cell', exact: true });

  await page.keyboard.press('v');
  await page.keyboard.press('Escape');
  await page.keyboard.down('Shift'); await draw(page, 4, 10, 5, 10); await page.keyboard.up('Shift');
  await expect(saw).toHaveAttribute('aria-pressed', 'true');
  await expect(block).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await draw(page, 4, 10, 5, 10);
  await expect(saw).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#message')).toHaveText('Selection moved.');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.down('Alt'); await draw(page, 4, 10); await page.keyboard.up('Alt');
  await expect(block).toHaveAttribute('aria-pressed', 'true');
  await expect(saw).toHaveAttribute('aria-pressed', 'false');
  await draw(page, 4, 10, 6, 10);
  await expect(page.locator('#message')).toHaveText('Selection moved.');
  await page.getByRole('button', { name: 'Undo' }).click();

  await page.getByRole('button', { name: 'Select Trigger 1, 1 cell' }).dblclick();
  const layers = page.getByRole('tabpanel', { name: 'Layers' });
  await expect(layers).toBeVisible();
  await layers.getByRole('button', { name: 'Select Block 1, 1 cell' }).click();
  await page.keyboard.press('ArrowRight');
  await layers.getByRole('button', { name: 'Select Buzzsaw 1, 1 cell' }).click();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Escape');

  const downloaded = page.waitForEvent('download'); await page.getByRole('button', { name: 'Export .moe' }).click();
  const saved = await decodeLevel(await readFile(await (await downloaded).path()));
  const [lower, upper] = objects(saved);
  expect([lower, upper].map(({ type, x, y }) => [type, x, y])).toEqual([[TYPES.BLOCK, 4, 10], [TYPES.BUZZSAW, 4, 10]]);
  expect(triggers(saved)[0].targets).toEqual([{ id: lower.id, x: 5, y: 10 }, { id: upper.id, x: 4, y: 11 }]);
});

test('spike brushes and springs rotate before and after drawing', async ({ page }) => {
  await page.goto('/editor');
  await addPage(page);
  const spike = palette(page, 'Spike');
  await spike.click();
  const sample = async () => (await pixels(page, [[12.2, 10.5]]))[0][0];
  const blank = await sample();
  await page.keyboard.press('r');
  const at = await cell(page, 12, 10);
  await page.mouse.move(at.x, at.y);
  await expect.poll(sample).toBeLessThan(blank - 15);
  await page.mouse.click(at.x, at.y);
  await page.keyboard.press('v');
  await draw(page, 12, 10);
  await page.keyboard.press('r');
  await expect(page.locator('#message')).toHaveText('Selected tiles rotated.');
  await palette(page, 'One-way platform').click();
  await draw(page, 14, 10);
  await palette(page, 'Spring').click();
  await page.getByRole('button', { name: 'Rotate (R)' }).click();
  await draw(page, 16, 10);
  await page.keyboard.press('8');
  await page.keyboard.press('r');
  await draw(page, 18, 10);
  await page.keyboard.press('9');
  await draw(page, 20, 10);
  await page.keyboard.press('c');
  await draw(page, 22, 10);
  await page.keyboard.press('v');
  await draw(page, 15, 9, 20, 11);
  await page.keyboard.press('g');
  const mixed = page.getByRole('button', { name: 'Select Group 1, 3 cells' });
  await expect(mixed).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('r');
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export .moe' }).click();
  const saved = await decodeLevel(await readFile(await (await downloaded).path()));
  expect(objects(saved).map(object => object.type)).toEqual([
    TYPES.SPIKE_DOWN, TYPES.ONE_WAY, TYPES.SPRING_DOWN, TYPES.SMALL_SPIKE_DOWN, TYPES.SPIKE_LINE_RIGHT, TYPES.COIN,
  ]);
});

test('page tabs preserve each level, its layers and its undo history', async ({ page }) => {
  const first = emptyLevel(32, 18, 'First route');
  paintObject(first, first.layers[0].id, TYPES.BLOCK, 8, 10);
  await page.addInitScript(draft => localStorage.setItem('margin-of-error:page:v1', draft), stringifyLevel(first));
  await page.goto('/editor');
  const title = page.getByRole('textbox', { name: 'Page title' });
  const pages = page.getByRole('tab', { name: 'Pages', exact: true }), layers = page.getByRole('tab', { name: 'Layers', exact: true });
  const pageList = page.getByRole('tabpanel', { name: 'Pages' });
  const firstPage = pageList.getByRole('button', { name: 'First route' });
  const secondPage = pageList.getByRole('button', { name: 'Second route' });
  await expect(page.getByRole('button', { name: 'Select Block 1, 1 cell' })).toBeVisible();
  await pages.click();
  await pageList.getByRole('button', { name: 'Add page' }).click();
  await title.fill('Second route');
  await firstPage.click();
  await expect(title).toHaveValue('First route');
  await expect(firstPage).toHaveAttribute('aria-pressed', 'true');
  await secondPage.click();
  await layers.click();
  await expect(page.locator('.layer-select .name')).toHaveText(['Layer 1']);
  await expect(page.getByRole('button', { name: 'Select Block 1, 1 cell' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Add layer' }).click();
  await pages.click();
  await firstPage.click();
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
  await secondPage.click();
  await layers.click();
  await expect(page.locator('.layer-select .name')).toHaveText(['Layer 2', 'Layer 1']);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('.layer-select .name')).toHaveText(['Layer 1']);
  await page.reload();
  await expect(title).toHaveValue('Second route');
  await pages.click();
  await firstPage.click();
  await layers.click();
  await expect(page.getByRole('button', { name: 'Select Block 1, 1 cell' })).toBeVisible();
});

test('right-clicking a page renames or deletes it, and deletions survive a reload', async ({ page }) => {
  await page.goto('/editor');
  const title = page.getByRole('textbox', { name: 'Page title' }), pageList = page.locator('#page-list');
  const pagesTab = page.getByRole('tab', { name: 'Pages', exact: true }), dialog = page.getByRole('dialog');
  const menuItem = name => page.getByRole('menu').getByRole('menuitem', { name });
  await pagesTab.click();
  await page.getByRole('button', { name: 'Add page' }).click();
  await pageList.getByRole('button', { name: 'Mind the margin' }).click({ button: 'right' });
  await expect(title).toHaveValue('Mind the margin');
  await menuItem('Rename page').click();
  await page.getByRole('textbox', { name: 'Page name' }).fill('First route');
  await page.getByRole('textbox', { name: 'Page name' }).press('Enter');
  await expect(title).toHaveValue('First route');
  await pageList.getByRole('button', { name: 'Untitled page' }).click({ button: 'right' });
  await menuItem('Delete page…').click();
  await expect(dialog.getByRole('heading')).toHaveText('Delete “Untitled page”?');
  await dialog.getByRole('button', { name: 'Keep page' }).click();
  await expect(pageList.getByRole('button')).toHaveText(['First route', 'Untitled page']);
  await pageList.getByRole('button', { name: 'Untitled page' }).click({ button: 'right' });
  await menuItem('Delete page…').click();
  await dialog.getByRole('button', { name: 'Delete page' }).click();
  await expect(title).toHaveValue('First route');
  await page.reload();
  await pagesTab.click();
  await expect(pageList.getByRole('button')).toHaveText(['First route']);
  await pageList.getByRole('button', { name: 'First route' }).click({ button: 'right' });
  await menuItem('Delete page…').click();
  await expect(dialog).toContainText('A blank page will take its place.');
  await dialog.getByRole('button', { name: 'Delete page' }).click();
  await expect(pageList.getByRole('button')).toHaveText(['Untitled page']);
});

test('duplicating a page opens a separate copy right after it', async ({ page }) => {
  await page.goto('/editor');
  const title = page.getByRole('textbox', { name: 'Page title' }), pageList = page.locator('#page-list');
  await addPage(page);
  await page.getByRole('tab', { name: 'Pages', exact: true }).click();
  await pageList.getByRole('button', { name: 'Mind the margin' }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Duplicate page' }).click();
  await expect(title).toHaveValue('Mind the margin copy');
  await page.getByRole('textbox', { name: 'Page note' }).fill('Only on the copy');
  await page.getByRole('textbox', { name: 'Page note' }).press('Tab');
  await page.reload();
  await expect(title).toHaveValue('Mind the margin copy');
  await page.getByRole('tab', { name: 'Pages', exact: true }).click();
  await expect(pageList.getByRole('button')).toHaveText(['Mind the margin', 'Mind the margin copy', 'Untitled page']);
  await pageList.getByRole('button', { name: 'Mind the margin', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Page note' })).not.toHaveValue('Only on the copy');
});

test('the example link opens the bundled page beside the others without piling up copies', async ({ page }) => {
  await page.goto('/editor');
  const title = page.getByRole('textbox', { name: 'Page title' }), pages = page.locator('#page-list').getByRole('button');
  await title.fill('My route'); await title.press('Tab');
  for (let visit = 0; visit < 2; visit++) {
    await page.goto('/?example=1');
    await expect(page).toHaveURL('/editor');
    await expect(title).toHaveValue('Mind the margin');
    await page.getByRole('tab', { name: 'Pages', exact: true }).click();
    await expect(pages).toHaveText(['My route', 'Mind the margin']);
  }
  await title.fill('My version'); await title.press('Tab');
  await page.reload();
  await expect(title).toHaveValue('My version');
  await page.getByRole('tab', { name: 'Pages', exact: true }).click();
  await expect(pages).toHaveText(['My route', 'My version']);
});

test('right-clicking a layer renames and moves it', async ({ page }) => {
  await page.goto('/editor');
  await addPage(page);
  const menuItem = name => page.getByRole('menu').getByRole('menuitem', { name });
  await layer(page, 'Layer 1').click({ button: 'right' });
  await menuItem('Rename layer').click();
  await page.getByRole('textbox', { name: 'Layer name' }).fill('Ground');
  await page.getByRole('textbox', { name: 'Layer name' }).press('Enter');
  await layer(page, 'Ground').click({ button: 'right' });
  await menuItem('Add layer').click();
  await expect(page.locator('.layer-select .name')).toHaveText(['Layer 2', 'Ground']);
  await layer(page, 'Ground').click({ button: 'right' });
  await expect(menuItem('Move layer down')).toBeDisabled();
  await menuItem('Move layer up').click();
  await expect(page.locator('.layer-select .name')).toHaveText(['Ground', 'Layer 2']);
});

test('right-clicking an item in Layers or on the paper renames or deletes it', async ({ page }) => {
  await page.goto('/editor');
  await addPage(page);
  const menuItem = name => page.getByRole('menu').getByRole('menuitem', { name, exact: true });
  await draw(page, 4, 13); await draw(page, 8, 13);
  await page.getByRole('button', { name: 'Select Block 1, 1 cell' }).click({ button: 'right' });
  await menuItem('Rename').click();
  await page.getByRole('textbox', { name: 'Group name' }).fill('Ledge');
  await page.getByRole('textbox', { name: 'Group name' }).press('Enter');
  const second = await cell(page, 8, 13);
  await page.mouse.click(second.x, second.y, { button: 'right' });
  await expect(page.getByRole('button', { name: 'Select Block 2, 1 cell' })).toHaveAttribute('aria-pressed', 'true');
  await menuItem('Delete').click();
  await expect(page.locator('.layer-item-name')).toHaveText(['Ledge']);
});

test('dragging a layer folds the item lists so it can drop between busy layers', async ({ page }) => {
  const stacked = emptyLevel(32, 18, 'Stacked', ['Bottom', 'Busy', 'Top']);
  for (let x = 0; x < 12; x++) paintObject(stacked, stacked.layers[1].id, TYPES.BLOCK, x * 2, 10);
  await page.addInitScript(draft => localStorage.setItem('margin-of-error:page:v1', draft), stringifyLevel(stacked));
  await page.goto('/editor');
  const names = page.locator('.layer-select .name'), firstBlock = page.getByRole('button', { name: 'Select Block 1, 1 cell' });
  await expect(names).toHaveText(['Top', 'Busy', 'Bottom']);
  const top = await layer(page, 'Top').boundingBox();
  await page.mouse.move(top.x + 30, top.y + 12);
  await page.mouse.down();
  await page.mouse.move(top.x + 30, top.y + 30, { steps: 5 });
  await expect(firstBlock).toBeHidden();
  const bottom = await layer(page, 'Bottom').boundingBox();
  await page.mouse.move(bottom.x + 30, bottom.y + 6, { steps: 5 });
  await page.mouse.up();
  await expect(names).toHaveText(['Busy', 'Top', 'Bottom']);
  await expect(firstBlock).toBeVisible();
});

test('adding a layer reveals it and dragging to the bottom scrolls past the last layer', async ({ page }) => {
  const stacked = emptyLevel(32, 18, 'Stacked', Array.from({ length: 14 }, (_, i) => `Sheet ${i + 1}`));
  await page.addInitScript(draft => localStorage.setItem('margin-of-error:page:v1', draft), stringifyLevel(stacked));
  await page.goto('/editor');
  const list = page.locator('#layer-list');
  await list.evaluate(el => { el.scrollTop = el.scrollHeight; });
  await expect(layer(page, 'Sheet 14')).not.toBeInViewport();
  await page.getByRole('button', { name: 'Add layer' }).click();
  const added = layer(page, 'Layer 15');
  await expect(added).toBeInViewport({ ratio: 1 });

  const top = await added.boundingBox(), pane = await list.boundingBox();
  await page.mouse.move(top.x + 30, top.y + 12);
  await page.mouse.down();
  await page.mouse.move(top.x + 30, pane.y + pane.height - 5, { steps: 12 });
  const bottom = list.locator('.layer-sheet').last();
  await expect(bottom).toHaveAttribute('data-drop', 'below');
  await page.mouse.up();
  await expect(list.locator('.layer-select .name').last()).toHaveText('Layer 15');
});

test('opening a map adds a page and keeps the current page', async ({ page }) => {
  const open = async level => page.locator('#file').setInputFiles({ name: 'map.moe', mimeType: 'application/octet-stream', buffer: Buffer.from(await encodeLevel(level)) });
  await page.goto('/editor');
  const title = page.getByRole('textbox', { name: 'Page title' });
  const pagesTab = page.getByRole('tab', { name: 'Pages', exact: true }), pageList = page.locator('#page-list');
  await title.fill('My draft'); await title.press('Tab');
  await pagesTab.click();
  await page.locator('#file').setInputFiles({ name: 'other.json', mimeType: 'application/json', buffer: Buffer.from(stringifyLevel(emptyLevel()).replace('"v":1', '"v":2')) });
  await expect(page.locator('#message')).toContainText('Unsupported level format version: 2');
  await expect(pageList.getByRole('button')).toHaveText(['My draft']);
  await open(emptyLevel(32, 18, 'Friend map'));
  await expect(title).toHaveValue('Friend map');
  await expect(pageList.getByRole('button')).toHaveText(['My draft', 'Friend map']);
  await pageList.getByRole('button', { name: 'My draft' }).click();
  await expect(title).toHaveValue('My draft');
  await expect(page.locator('.layer-row')).toHaveCount(4);
  await page.reload();
  await pagesTab.click();
  await expect(title).toHaveValue('My draft');
  await expect(pageList.getByRole('button')).toHaveText(['My draft', 'Friend map']);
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
  await page.goto('/editor');
  await page.locator('#file').setInputFiles({ name: 'fresh-sheet.moe', mimeType: 'application/octet-stream', buffer: Buffer.from(await encodeLevel(puzzle)) });
  await expect(page.locator('#title')).toHaveValue('Fresh sheet');
  await page.evaluate(() => document.fonts.ready);
  await page.getByRole('button', { name: 'Play test' }).click();
  await page.mouse.move(0, 0);
  const canvas = page.locator('#page');
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  // The pencil lines wobble from frame to frame, so compare how much ink is on the paper.
  const stainArea = async () => (await patch(page, 1.5, 12.7, 1.25, 1.25))[1];
  const trapInk = () => Promise.all([[12.2, 16.2], [10.2, 13.2]].map(async ([x, y]) => (await patch(page, x, y, .6, .6))[1]));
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
  const cleanTraps = await trapInk();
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
  await expect.poll(async () => Math.abs(await stainArea() - clean)).toBeLessThan(4);
  await expect.poll(async () => Math.max(...(await trapInk()).map((value, index) => Math.abs(value - cleanTraps[index])))).toBeLessThan(4);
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
  await expect.poll(async () => Math.min(...(await trapInk()).map((value, index) => cleanTraps[index] - value))).toBeGreaterThan(12);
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
  await page.goto('/editor');
  await addPage(page);
  await page.getByRole('link', { name: 'Play game' }).click();
  await expect(page).toHaveURL('/play');
  await expect(page.getByRole('button', { name: 'Play test' })).toBeHidden();
  await expect(page.getByRole('link', { name: 'Level editor' })).toBeVisible();
  const screen = page.getByRole('group', { name: 'Game screen' });
  const replay = screen.getByRole('region', { name: 'Attempt replay' });
  await expect(replay).toBeHidden();
  await expect(screen.getByLabel('Level playfield')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Jump' })).toBeHidden();

  await page.keyboard.down('ArrowRight');
  await page.clock.runFor(1090);
  await page.keyboard.down('Space');
  await page.clock.runFor(530);
  await page.keyboard.up('Space');
  await page.clock.runFor(770);
  await page.keyboard.down('Space');
  await page.clock.runFor(400);
  await page.keyboard.up('Space');
  await page.clock.runFor(440);
  await page.keyboard.down('Space');
  await page.clock.runFor(900);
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
  const reloadShortcutsAllowed = await page.evaluate(() => [
    { ctrlKey: true }, { ctrlKey: true, shiftKey: true }, { metaKey: true },
  ].map(modifiers => document.body.dispatchEvent(new KeyboardEvent('keydown', {
    code: 'KeyR', key: 'r', bubbles: true, cancelable: true, ...modifiers,
  }))));
  expect(reloadShortcutsAllowed).toEqual([true, true, true]);
  await expect(replay).toBeVisible();
  await page.keyboard.press('r');
  await expect(replay).toBeHidden();
  await expect(page.locator('#message')).toHaveText('Try again.');
  await page.getByRole('link', { name: 'Level editor' }).click();
  await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue('Untitled page');
});
