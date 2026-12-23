import '@fontsource/caveat/latin-700.css';
import './style.css';
import {
  TYPES, TYPE_NAMES, VERSION, STUDIO_VERSION, SOURCES, START, MAX_DIMENSION, MAX_ITEM_NAME, MAX_LAYERS, MAX_PAGE_NOTE, emptyLevel, sampleLevel, sampleStudioLevel, cloneLevel, nextId, addLayer,
  layerById, triggers, occupied, objectKey, triggerKey, triggerItemKey, cellKey,
  isMovable, brushType, canRotateTile, rotation, turnTile, paintObject, paintTrigger, extendTrigger, eraseCell, removeSelection, moveSelection, selectedObjects, layerShift, moveSelectionLayers,
  findTrigger, destination, moveDestinations, connectSelection, validDestination, validPlacement, MIN_SPEED, MAX_SPEED, playabilityIssues, triggerConflicts,
  movements, addClip, moveClip, removeClip, motionBaseline, upgradeToStudio, layerSummary,
} from './level.js';
import { validateLevel, stringifyLevel, parseLevel, toWire, fromWire, encodeLevel, decodeLevel, encodeLevelCode, decodeLevelCode, MAP_FORMAT, MAX_COMPRESSED, MAX_CODE_LENGTH } from './format.js';
import { layerItems, namedItems, newestFirst, connectionIndex, movementConnections, box, itemsInBox, groupingAction, regroup, mergePaintedGroups, copyItems, pasteItems } from './selection.js';
import { startGame, stepGame, STEP } from './engine.js';
import { CELL, drawPage, drawBrushIcon, drawLayerThumbnail, endingLayout, sheetTint } from './draw.js';
import { beginAttempt, recordAttempt, finishAttempt, planReplay, replayFrame } from './replay.js';
import { decodeReplay, decodeReplayCode, encodeReplay, MAX_REPLAY_FILE, REPLAY_EXTENSION, REPLAY_PREFIX, replayCode } from './replay-format.js';

const $ = id => document.getElementById(id);
const canvas = $('page'), ctx = canvas.getContext('2d');
const pageNote = $('page-note');
pageNote.maxLength = MAX_PAGE_NOTE;
const discarded = $('discarded-page'), reducedMotion = matchMedia('(prefers-reduced-motion: reduce)'), canHover = matchMedia('(hover: hover)');
const SPLASH_TIME = .17, TEAR_TIME = .28;
const STAMP_TIME = .4, STAPLE_TIME = .38, WRITE_TIME = .18, SKIP_WRITE_TIME = .09, CIRCLE_TIME = .21;
const skipEnding = $('skip-replay'), watchEnding = $('watch-replay'), retryLevel = $('retry-level');
const endingButtons = [skipEnding, watchEnding, retryLevel];
const params = new URLSearchParams(location.search);
const studio = params.get('studio') === '1', standalone = params.get('play') === '1';
const motionDebug = studio && !standalone;
const edition = studio ? STUDIO_VERSION : VERSION;
const DRAFT = `margin-of-error:page:v${edition}`;
const NOTEBOOK = `margin-of-error:notebook:v${edition}`;
const exampleLevel = studio ? sampleStudioLevel : sampleLevel;
const sourceLabels = ['Player enters', 'Moving object enters', 'Either enters'];
const keys = new Set(), brushDirections = new Map();
const { pages, active } = standalone ? { pages: [pageDraft(exampleLevel())], active: 0 } : loadNotebook();
let pageIndex = active;
let { level, activeLayer, undo, redo } = pages[pageIndex];
let tool = 'paint', brush = TYPES.BLOCK, mode = 'edit', selection = new Set(), layerView = 'stack';
let triggerId = null, clipId = null, gesture = null, drag = null, hover = null, game = null, deaths = 0, dirty = true;
let marquee = null, layerDrag = null, itemDrag = null, layerRangeAnchor = null, treeRevision = 0, renderedTree = -1;
let clickedTrigger = null;
let canvasView = { x: 0, y: 0, width: level.width, height: level.height };
let attempt = null, attempts = [], tear = null, recap = null, replayReturn = null;
let motionLog = [];
let sidePanel = studio ? 'animations' : 'layers';
let message = 'Draw a group, select it, or play-test the example.', fileBusy = false;
let inTheWay = [];

function loadDraft() {
  try { const saved = localStorage.getItem(DRAFT); if (saved) { const level = parseLevel(saved); if (level.version === edition) return level; } }
  catch { /* An unsupported or damaged local draft leaves the example available. */ }
  return exampleLevel();
}

function pageDraft(level) {
  const activeLayer = level.layers.find(layer => layer.name === 'Graphite')?.id ?? level.layers[0].id;
  return { level, activeLayer, undo: [], redo: [] };
}

function loadNotebook() {
  try {
    const saved = JSON.parse(localStorage.getItem(NOTEBOOK));
    if (Array.isArray(saved?.pages)) {
      const pages = [];
      let active = 0;
      for (const [index, wire] of saved.pages.entries()) {
        try {
          const level = fromWire(wire);
          if (level.version !== edition) continue;
          if (index === saved.active) active = pages.length;
          pages.push(pageDraft(level));
        } catch { /* Keep the other valid pages available. */ }
      }
      if (pages.length) return { pages, active };
    }
  } catch { /* A notebook that cannot be read leaves the single-page draft available. */ }
  return { pages: [pageDraft(loadDraft())], active: 0 };
}

function syncPage() {
  Object.assign(pages[pageIndex], { level, activeLayer });
}

function storeDraft() {
  syncPage();
  try { localStorage.setItem(NOTEBOOK, JSON.stringify({ active: pageIndex, pages: pages.map(page => toWire(page.level)) })); }
  catch { message = 'Could not save the notebook on this device. Export your page to keep it.'; }
}
function setMessage(text) { message = text; $('message').textContent = text; }
function invalidate() { dirty = true; }
function currentTrigger() { return triggerId === null ? null : findTrigger(level, triggerId); }
function activeMovement(trigger) { return trigger && (studio ? trigger.clips.find(c => c.id === clipId) || trigger.clips[0] : trigger); }
function movementBaseline(trigger, movement) { return studio && trigger ? motionBaseline(trigger, movement.id) : undefined; }
function triggerNumber(id) { return triggers(level).findIndex(t => t.id === id) + 1; }
function selectedTrigger() {
  if (selection.size !== 1) return null;
  const chosen = triggers(level).filter(trigger => selection.has(triggerItemKey(trigger)));
  return chosen.length === 1 ? chosen[0] : null;
}
function setActiveTrigger(trigger, movementId) {
  if (trigger?.id !== triggerId) clipId = null;
  triggerId = trigger?.id ?? null;
  if (studio && movementId !== undefined) clipId = movementId;
}
function updateActiveTrigger() {
  const chosen = selectedTrigger();
  if (chosen || tool !== 'trigger') setActiveTrigger(chosen);
}
function resetSelection() {
  selection.clear(); setActiveTrigger(null); mode = 'edit';
  if (tool === 'trigger') tool = 'select';
  drag = null; gesture = null; hover = null; marquee = null; layerRangeAnchor = null;
}
function validLayer() {
  if (!layerById(level, activeLayer)) activeLayer = level.layers[0].id;
}
function hiddenInView() {
  return new Set(layerView === 'solo' ? level.layers.filter(l => l.id !== activeLayer).map(l => l.id) : []);
}
function resizeCanvas(page) {
  let x = 0, y = 0, right = page.width, bottom = page.height;
  if (mode === 'edit') {
    const margin = 4;
    x -= margin; y -= margin; right += margin; bottom += margin;
    const include = ({ x: column, y: row }) => {
      x = Math.min(x, column - 1); y = Math.min(y, row - 1);
      right = Math.max(right, column + 2); bottom = Math.max(bottom, row + 2);
    };
    for (const layer of page.layers) {
      for (const object of layer.objects) include(object);
      for (const trigger of layer.triggers) for (const movement of movements(trigger)) {
        for (const target of movement.targets) include(target);
      }
    }
  }
  canvasView = { x, y, width: right - x, height: bottom - y };
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const pixelsPerCell = CELL * dpr * Math.min(1, MAX_DIMENSION / Math.max(canvasView.width, canvasView.height));
  const w = canvasView.width * pixelsPerCell, h = canvasView.height * pixelsPerCell;
  if (canvas.width !== Math.round(w) || canvas.height !== Math.round(h)) { canvas.width = Math.round(w); canvas.height = Math.round(h); }
  canvas.style.aspectRatio = `${canvasView.width} / ${canvasView.height}`;
  $('paper-wrap').style.setProperty('--aspect', canvasView.width / canvasView.height);
  invalidate();
}
function recordChange(before, text, refreshOptions) {
  if (JSON.stringify(before) === JSON.stringify(level)) return false;
  undo.push(before); if (undo.length > 80) undo.shift(); redo.length = 0;
  if (text) message = text;
  treeRevision++;
  storeDraft(); updateCodeSize(); refresh(refreshOptions); return true;
}
function change(action, resultMessage, refreshOptions) {
  const before = cloneLevel(level); action(); return recordChange(before, resultMessage, refreshOptions);
}
function replaceLevel(next, text) {
  const before = cloneLevel(level); level = next; resetSelection(); validLayer();
  if (!recordChange(before, text)) { treeRevision++; message = text; refresh(); }
}
function restoreHistory(source, target) {
  if (!source.length || mode === 'play') return;
  const previousTriggerId = triggerId, movementId = clipId, selected = [...selection], previousTool = tool;
  target.push(cloneLevel(level)); level = source.pop(); resetSelection(); validLayer();
  const trigger = findTrigger(level, previousTriggerId);
  if (trigger) {
    tool = previousTool;
    setActiveTrigger(trigger, movementId);
    const keys = new Set(namedItems(level).map(item => item.key));
    selection = new Set([...selected].filter(key => keys.has(key)));
  }
  treeRevision++;
  message = source === undo ? 'Undone.' : 'Redone.'; storeDraft(); updateCodeSize(); refresh();
}

function switchPage(index, text) {
  if (mode !== 'edit' || fileBusy || gesture || index === pageIndex || !pages[index]) return;
  showPage(index, text);
}

function showPage(index, text) {
  syncPage();
  openPage(index, text);
}

function openPage(index, text) {
  pageIndex = index;
  ({ level, activeLayer, undo, redo } = pages[index]);
  resetSelection();
  treeRevision++;
  message = text ?? `Opened ${level.name}.`;
  storeDraft(); updateCodeSize(); refresh();
}

function appendPage(next, text) {
  pages.push(pageDraft(next));
  showPage(pages.length - 1, text);
}

const blankPage = () => emptyLevel(32, 18, 'Untitled page', edition, ['Layer 1']);

function addPage() {
  if (mode !== 'edit' || fileBusy || gesture) return;
  appendPage(blankPage(), 'Blank page. Draw a floor, place the ink blob and a door.');
}

function deletePage() {
  if (mode !== 'edit' || fileBusy || gesture) return;
  const { name } = level;
  pages.splice(pageIndex, 1);
  if (!pages.length) pages.push(pageDraft(blankPage()));
  openPage(Math.min(pageIndex, pages.length - 1), `Deleted ${name}.`);
}

function refreshPages() {
  const list = $('page-list');
  for (const [index, page] of pages.entries()) {
    let button = list.children[index];
    if (!button) {
      button = document.createElement('button');
      button.type = 'button';
      button.addEventListener('click', () => switchPage(index));
      button.addEventListener('contextmenu', event => {
        if (mode !== 'edit') return;
        switchPage(index);
        if (index !== pageIndex) return;
        showContextMenu(event, [
          { label: 'Rename page', action: () => renameInline(button, level.name, 'Page name', renamePage, false, $('title').maxLength) },
          { label: 'Delete page…', action: confirmDeletePage, danger: true },
        ]);
      });
      list.append(button);
    }
    button.title = index === pageIndex ? level.name : page.level.name;
    if (button.textContent !== button.title) button.textContent = button.title;
    button.setAttribute('aria-pressed', String(index === pageIndex));
    button.disabled = mode !== 'edit' || fileBusy;
  }
  while (list.children.length > pages.length) list.lastElementChild.remove();
  $('add-page').disabled = mode !== 'edit' || fileBusy;
}

const palette = [
  [TYPES.BLOCK, 'Block'],
  [TYPES.SPIKE_UP, 'Spike'],
  [TYPES.EXIT, 'Door'],
  [TYPES.SPAWN, 'Ink blob'],
  ['trigger', 'Trigger'],
  [TYPES.ONE_WAY, 'One-way platform'],
  [TYPES.SPRING, 'Spring'],
  [TYPES.SMALL_SPIKE_UP, 'Small Spike'],
  [TYPES.SPIKE_LINE_UP, 'Spike Line'],
  [TYPES.BUZZSAW, 'Buzzsaw'],
  [TYPES.COIN, 'Coin', 'C'],
];
const paletteButtons = new Map(), paletteKeys = new Map();
for (const [value, label, shortcut = String((paletteButtons.size + 1) % 10)] of palette) {
  const button = document.createElement('button');
  button.type = 'button';
  const icon = document.createElement('canvas');
  icon.width = icon.height = 60;
  icon.className = 'brush-icon';
  icon.setAttribute('aria-hidden', 'true');
  drawBrushIcon(icon, value);
  const text = document.createElement('span');
  text.textContent = label;
  button.title = `${label} (${shortcut})`;
  button.setAttribute('aria-keyshortcuts', shortcut);
  const key = document.createElement('kbd');
  key.textContent = shortcut;
  key.setAttribute('aria-hidden', 'true');
  button.append(icon, text, key);
  button.addEventListener('click', () => {
    brush = brushDirections.get(value) ?? value;
    tool = 'paint';
    selection.clear();
    message = `Draw ${label.toLowerCase()} on ${layerById(level, activeLayer).name}.`;
    refresh();
  });
  $('palette').append(button);
  paletteButtons.set(value, button);
  paletteKeys.set(shortcut.toLowerCase(), button);
}

const contextMenu = $('context-menu');
let contextMenuSource = null;
function showContextMenu(event, items) {
  event.preventDefault();
  contextMenuSource = event.currentTarget;
  contextMenu.replaceChildren(...items.map(({ label, action, disabled = false, danger = false }) => {
    const item = document.createElement('button');
    item.type = 'button';
    item.setAttribute('role', 'menuitem');
    item.textContent = label;
    item.disabled = disabled;
    item.classList.toggle('danger', danger);
    item.addEventListener('click', () => { contextMenu.hidePopover(); action(); });
    return item;
  }));
  contextMenu.showPopover();
  const source = contextMenuSource.getBoundingClientRect(), menu = contextMenu.getBoundingClientRect();
  const x = event.clientX || event.clientY ? event.clientX : source.left, y = event.clientX || event.clientY ? event.clientY : source.bottom;
  contextMenu.style.left = `${Math.max(4, Math.min(x, innerWidth - menu.width - 4))}px`;
  contextMenu.style.top = `${Math.max(4, Math.min(y, innerHeight - menu.height - 4))}px`;
  contextMenu.querySelector('button:not(:disabled)')?.focus();
}
// A menu item that mirrors an editor button, including whether it is available.
const buttonMenuItem = (label, id, danger) => ({ label, danger, disabled: $(id).disabled, action: () => $(id).click() });
contextMenu.addEventListener('beforetoggle', event => {
  if (event.newState === 'closed' && contextMenu.contains(document.activeElement)) contextMenuSource?.focus({ preventScroll: true });
});
contextMenu.addEventListener('keydown', event => {
  event.stopPropagation();
  if (event.key === 'Tab') { event.preventDefault(); contextMenu.hidePopover(); return; }
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  event.preventDefault();
  const items = [...contextMenu.querySelectorAll('button:not(:disabled)')];
  items.at((items.indexOf(document.activeElement) + (event.key === 'ArrowDown' ? 1 : -1)) % items.length)?.focus();
});

function renameInline(button, value, label, save, allowEmpty = false, maxLength = MAX_ITEM_NAME) {
  const input = document.createElement('input');
  input.className = 'inline-name';
  input.value = value;
  input.maxLength = maxLength;
  input.autocomplete = 'off';
  input.setAttribute('aria-label', label);
  const header = button.closest('.layer-row, .layer-child');
  if (header) header.draggable = false;
  button.replaceWith(input);
  input.focus();
  input.select();
  let finished = false;
  const finish = apply => {
    if (finished || !input.isConnected) return;
    finished = true;
    const name = input.value.trim(), focused = document.activeElement === input;
    input.replaceWith(button);
    if (header) header.draggable = mode === 'edit';
    if (focused) button.focus({ preventScroll: true });
    if (apply && name !== value && (name || allowEmpty)) save(name);
  };
  input.addEventListener('blur', () => finish(true));
  input.addEventListener('keydown', event => {
    if (event.key !== 'Enter' && event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    finish(event.key === 'Enter');
  });
}

function renameOnDoubleClick(button, rename, doubleClick = rename) {
  button.addEventListener('dblclick', event => {
    event.preventDefault();
    if (mode === 'edit') doubleClick();
  });
  button.addEventListener('keydown', event => {
    if (event.key !== 'F2' || mode !== 'edit') return;
    event.preventDefault();
    rename();
  });
}

const addsToSelection = event => event.shiftKey || event.metaKey || event.ctrlKey;
function selectItems(items, action = 'replace') {
  layerRangeAnchor = null;
  if (action === 'replace') selection.clear();
  const remove = action === 'toggle' && items.every(key => selection.has(key));
  for (const key of items) {
    if (remove) selection.delete(key);
    else selection.add(key);
  }
  if (tool !== 'trigger') tool = 'select';
  updateActiveTrigger();
}

function reorderLayer(id, targetId, above) {
  if (id === targetId) return;
  change(() => {
    const layer = layerById(level, id);
    level.layers.splice(level.layers.indexOf(layer), 1);
    const index = level.layers.findIndex(candidate => candidate.id === targetId);
    level.layers.splice(index + Number(above), 0, layer);
  }, 'Layer order updated.');
}

const layerList = $('layer-list');
let layerDragY = null, layerScrollFrame = 0;
function attachLayerReorder(row, id) {
  row.addEventListener('dragstart', event => {
    if (mode !== 'edit' || typing(event.target)) return;
    layerDrag = id;
    event.dataTransfer.setData('text/plain', String(id));
    event.dataTransfer.effectAllowed = 'move';
    foldLayerList();
  });
  row.addEventListener('dragend', endLayerDrag);
}
// Fold the item lists during a drag so only the layer rows remain.
const foldLayerList = () => requestAnimationFrame(() => {
  layerList.classList.toggle('reordering', dragging());
  layerList.classList.toggle('dragging-layer', layerDrag !== null);
});
// Dragging an item row carries the selection, or just that item when it is not selected.
function attachItemDrag(child, item, layerId) {
  child.addEventListener('dragstart', event => {
    if (mode !== 'edit' || typing(event.target)) return;
    if (!selection.has(item.key)) selectItems([item.key]);
    activeLayer = itemDrag = layerId;
    event.dataTransfer.setData('text/plain', item.name);
    event.dataTransfer.effectAllowed = 'move';
    refresh();
    foldLayerList();
  });
  child.addEventListener('dragend', endLayerDrag);
}
function endLayerDrag() {
  layerDrag = itemDrag = null;
  layerDragY = null;
  layerList.classList.remove('reordering', 'dragging-layer');
  markLayerDrop(null);
}
// The dragged layer lands in the gap between sheets nearest the pointer.
function layerDropTarget(y) {
  const from = treeRows.findIndex(({ id }) => id === layerDrag);
  let gap = treeRows.findIndex(({ row }) => {
    const rect = row.getBoundingClientRect();
    return y < rect.top + rect.height / 2;
  });
  if (gap < 0) gap = treeRows.length;
  if (from < 0 || gap === from || gap === from + 1) return null;
  const above = gap < treeRows.length;
  return { ...treeRows[above ? gap : gap - 1], above, drop: above ? 'above' : 'below' };
}
// Dropped items land on the sheet under the pointer, and the rest of the selection keeps its spacing.
function itemDropTarget(event) {
  const target = treeRows.find(({ sheet }) => sheet.contains(event.target));
  const index = id => level.layers.findIndex(layer => layer.id === id);
  return target && target.id !== itemDrag ? { ...target, drop: 'onto', shift: index(target.id) - index(itemDrag) } : null;
}
function markLayerDrop(target) {
  for (const { sheet } of treeRows) {
    if (sheet === target?.sheet) sheet.dataset.drop = target.drop;
    else delete sheet.dataset.drop;
  }
}
const dragging = () => layerDrag !== null || itemDrag !== null;
const dropTarget = event => itemDrag === null ? layerDropTarget(event.clientY) : itemDropTarget(event);
function scrollLayerDrag() {
  layerScrollFrame = 0;
  if (layerDrag === null || layerDragY === null) return;
  const { top, bottom } = layerList.getBoundingClientRect();
  const edge = 24;
  const step = Math.max(0, layerDragY - (bottom - edge)) - Math.max(0, top + edge - layerDragY);
  const before = layerList.scrollTop;
  layerList.scrollTop += step / 2;
  if (layerList.scrollTop === before) return;
  layerScrollFrame = requestAnimationFrame(scrollLayerDrag);
}
function trackLayerDrag(event) {
  if (!dragging() || mode !== 'edit') return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'move';
  markLayerDrop(dropTarget(event));
  if (layerDrag !== null) {
    layerDragY = event.clientY;
    if (!layerScrollFrame) layerScrollFrame = requestAnimationFrame(scrollLayerDrag);
  }
}
layerList.addEventListener('dragenter', trackLayerDrag);
layerList.addEventListener('dragover', trackLayerDrag);
layerList.addEventListener('scroll', () => {
  if (layerDrag !== null && layerDragY !== null) markLayerDrop(layerDropTarget(layerDragY));
});
layerList.addEventListener('dragleave', event => {
  if (!layerList.contains(event.relatedTarget)) {
    layerDragY = null;
    markLayerDrop(null);
  }
});
layerList.addEventListener('drop', event => {
  if (!dragging() || mode !== 'edit') return;
  event.preventDefault();
  const id = layerDrag, target = dropTarget(event);
  endLayerDrag();
  if (!target) return;
  if (id === null) moveSelectionLayer(target.shift);
  else reorderLayer(id, target.id, target.above);
});

let treeRows = [], treeItems = [];

function selectLayerItems(items, action) {
  selectItems(items.map(item => item.key), action);
}

function buildLayerTree() {
  const list = $('layer-list'), scroll = list.scrollTop;
  const focus = list.contains(document.activeElement) ? document.activeElement.dataset.layerFocus : null;
  list.replaceChildren();
  treeItems = namedItems(level);
  const targetItems = connectionIndex(treeItems);
  treeRows = [];
  const childrenByOwner = new Map();
  for (const item of newestFirst(treeItems)) {
    if (!childrenByOwner.has(item.owner)) childrenByOwner.set(item.owner, []);
    childrenByOwner.get(item.owner).push(item);
  }
  for (const [index, layer] of [...level.layers.entries()].reverse()) {
    const sheet = document.createElement('section'), row = document.createElement('div');
    sheet.className = 'layer-sheet';
    row.className = 'layer-row';
    const localItems = layerItems(layer);
    const select = document.createElement('button');
    select.type = 'button';
    select.className = 'layer-select';
    select.dataset.layerFocus = `layer-${layer.id}`;
    select.title = 'Double-click to rename. Drag to reorder. Right-click for more.';
    const preview = document.createElement('canvas');
    preview.width = 120;
    preview.height = 68;
    preview.className = 'layer-thumbnail';
    preview.setAttribute('aria-hidden', 'true');
    preview.style.borderColor = sheetTint(index);
    drawLayerThumbnail(preview, level, layer, index);
    const copy = document.createElement('span');
    copy.className = 'layer-copy';
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = layer.name;
    const contents = document.createElement('span');
    contents.className = 'layer-contents';
    contents.textContent = layerSummary(layer);
    copy.append(name, contents);
    select.append(preview, copy);
    select.addEventListener('click', event => {
      activeLayer = layer.id;
      if (tool === 'select' || addsToSelection(event)) {
        selectLayerItems(localItems, addsToSelection(event) ? 'toggle' : 'replace');
      } else layerRangeAnchor = null;
      refresh();
    });
    const renameLayer = () => renameInline(select, layerById(level, layer.id).name, 'Layer name', value => {
      change(() => { layerById(level, layer.id).name = value; }, 'Layer renamed.');
    });
    renameOnDoubleClick(select, renameLayer);
    select.addEventListener('contextmenu', event => {
      if (mode !== 'edit') return;
      activeLayer = layer.id;
      refresh();
      showContextMenu(event, [
        { label: 'Rename layer', action: renameLayer },
        buttonMenuItem('Add layer', 'add-layer'),
        buttonMenuItem('Move layer up', 'layer-up'),
        buttonMenuItem('Move layer down', 'layer-down'),
        buttonMenuItem('Delete layer', 'remove-layer', true),
      ]);
    });
    attachLayerReorder(row, layer.id);
    row.append(select);
    sheet.append(row);
    const children = document.createElement('div'), childRows = [];
    const layerChildren = childrenByOwner.get(layer.id) ?? [];
    children.className = 'layer-children';
    for (const [itemIndex, item] of layerChildren.entries()) {
      const itemName = item.name;
      const suffix = `${item.cells.length} ${item.cells.length === 1 ? 'cell' : 'cells'}`;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'layer-item';
      button.setAttribute('aria-label', `Select ${itemName}, ${suffix}`);
      const [trigger] = item.triggers;
      const singleTrigger = item.triggers.length === 1 ? trigger : null;
      button.title = `${itemName} · ${suffix}. ${singleTrigger ? 'Double-click for the Trigger tool. F2 to rename.' : 'Double-click to rename.'} Right-click for more.`;
      button.dataset.layerFocus = `item-${item.key}`;
      const child = document.createElement('div');
      child.className = 'layer-child';
      const title = document.createElement('span');
      title.className = 'layer-item-name';
      title.textContent = itemName;
      const count = document.createElement('span');
      count.className = 'layer-item-count';
      count.textContent = item.layers.size > 1 ? `${suffix} · ${item.layers.size} layers` : suffix;
      count.setAttribute('aria-hidden', 'true');
      button.addEventListener('click', event => {
        activeLayer = layer.id;
        const anchor = layerRangeAnchor;
        const start = event.shiftKey && selection.has(anchor) ? layerChildren.findIndex(candidate => candidate.key === anchor) : -1;
        if (start >= 0) {
          const range = layerChildren.slice(Math.min(start, itemIndex), Math.max(start, itemIndex) + 1);
          selectLayerItems(range, 'extend');
          layerRangeAnchor = anchor;
        } else {
          const multi = addsToSelection(event);
          selectItems([item.key], multi ? 'toggle' : 'replace');
          if (selection.has(item.key)) layerRangeAnchor = item.key;
        }
        refresh();
      });
      const rename = () => renameInline(button, level.names?.[item.key] ?? '', 'Group name', value => {
        change(() => {
          if (value) {
            level.names ??= {};
            level.names[item.key] = value;
          } else if (level.names) {
            delete level.names[item.key];
            if (!Object.keys(level.names).length) delete level.names;
          }
        }, 'Group name updated.');
      }, true);
      renameOnDoubleClick(button, rename, singleTrigger ? () => focusTrigger(singleTrigger.id) : undefined);
      button.addEventListener('contextmenu', event => {
        if (mode !== 'edit') return;
        activeLayer = layer.id;
        showSelectionMenu(event, item.key);
      });
      attachItemDrag(child, item, layer.id);
      button.append(title, count);
      child.append(button);
      children.append(child);
      if (trigger) appendTriggerLinks(children, item.triggers, targetItems);
      childRows.push({ item, button, child, rename });
    }
    if (childRows.length) sheet.append(children);
    list.append(sheet);
    treeRows.push({ id: layer.id, sheet, row, select, localItems, childRows });
  }
  renderedTree = treeRevision;
  list.scrollTop = scroll;
  if (focus) list.querySelector(`[data-layer-focus="${focus}"]`)?.focus({ preventScroll: true });
}

function refreshLayers(trigger) {
  if (renderedTree !== treeRevision) buildLayerTree();
  for (const { id, row, select, localItems, childRows } of treeRows) {
    row.classList.toggle('active', id === activeLayer);
    row.draggable = mode === 'edit' && !row.querySelector('input');
    select.setAttribute('aria-pressed', String(localItems.length > 0 && localItems.every(item => selection.has(item.key))));
    for (const { item, button, child } of childRows) {
      child.draggable = mode === 'edit' && !child.querySelector('input');
      button.setAttribute('aria-pressed', String(selection.has(item.key)));
      if (tool === 'trigger' && trigger && item.triggers.includes(trigger)) button.setAttribute('aria-current', 'true');
      else button.removeAttribute('aria-current');
    }
  }
  const index = level.layers.findIndex(layer => layer.id === activeLayer);
  $('layer-up').disabled = index === level.layers.length - 1;
  $('layer-down').disabled = index === 0;
  $('remove-layer').disabled = level.layers.length <= 1;
  $('add-layer').disabled = level.layers.length >= MAX_LAYERS;
}

const editorItems = () => renderedTree === treeRevision ? treeItems : namedItems(level);
const selectedItems = () => editorItems().filter(item => selection.has(item.key));

function groupSelection() {
  if (mode !== 'edit') return;
  const chosen = selectedItems(), action = groupingAction(chosen);
  if (!action) return;
  change(() => { selection = regroup(level, chosen); updateActiveTrigger(); }, action === 'Group' ? 'Selection grouped.' : 'Selection ungrouped.');
}

function rotateTiles() {
  if (mode !== 'edit') return;
  if (tool === 'paint' && canRotateTile(brush)) {
    const type = brushType(brush), button = paletteButtons.get(type);
    brush = turnTile(brush);
    brushDirections.set(type, brush);
    drawBrushIcon(button.querySelector('canvas'), brush);
    const direction = ['up', 'right', 'down', 'left'][rotation(brush)];
    button.title = `${TYPE_NAMES[type]} pointing ${direction} (R to rotate)`;
    message = `${TYPE_NAMES[type]} points ${direction}.`;
    refresh();
    return;
  }
  const tiles = selectedObjects(level, selection).filter(tile => canRotateTile(tile.type));
  if (tiles.length) change(() => {
    for (const tile of tiles) tile.type = turnTile(tile.type);
  }, 'Selected tiles rotated.');
}
$('rotate-tiles').addEventListener('click', rotateTiles);
$('group-items').addEventListener('click', groupSelection);

function inspectorButton(text, handler, className = '') {
  const button = document.createElement('button'); button.type = 'button'; button.className = `action ${className}`; button.textContent = text; button.addEventListener('click', handler); return button;
}
function inspectorText(parent, text) { const p = document.createElement('p'); p.textContent = text; parent.append(p); }
function selectSetting(parent, name, options, value, onChange, disabled = false) {
  const label = document.createElement('label'); label.textContent = name;
  const select = document.createElement('select'); select.setAttribute('aria-label', name); select.disabled = disabled;
  for (const [id, text] of options) { const option = document.createElement('option'); option.value = id; option.textContent = text; select.append(option); }
  select.value = value; select.addEventListener('change', () => onChange(Number(select.value)));
  parent.append(label, select);
}
function triggerSettings(parent, trigger, movement) {
  const label = document.createElement('label'); label.className = 'check';
  const repeat = document.createElement('input'); repeat.type = 'checkbox'; repeat.checked = trigger.repeat; repeat.addEventListener('change', () => change(() => { trigger.repeat = repeat.checked; }, repeat.checked ? (studio ? 'Sequence can run again after it completes.' : 'Trigger repeats each time a cell is entered.') : 'Trigger fires once per attempt.', { keepTriggerSettings: true }));
  label.append(repeat, ' Repeatable'); parent.append(label);
  if (studio) {
    selectSetting(parent, 'Activated by', sourceLabels.map((text, id) => [id, text]), trigger.source, value => change(() => { trigger.source = value; }, 'Trigger source updated.'));
    const index = trigger.clips.indexOf(movement);
    selectSetting(parent, 'Start movement', index === 0 ? [[START.AFTER, 'On trigger']] : [[START.AFTER, 'After previous'], [START.WITH, 'With previous']], movement.start, value => change(() => { movement.start = value; }, 'Animation timing updated.'), index === 0);
  }
}

function connectionSummary({ dx, dy, speed }) {
  const horizontal = dx ? `${Math.abs(dx)} ${dx < 0 ? 'left' : 'right'}` : '';
  const vertical = dy ? `${Math.abs(dy)} ${dy < 0 ? 'up' : 'down'}` : '';
  const distance = dx === null || dy === null ? 'Mixed offsets' : [horizontal, vertical].filter(Boolean).join(', ') || 'At start';
  return `${distance} · ${speed === null ? 'Mixed speeds' : `${speed} cells/s`}`;
}

function appendTriggerLinks(parent, targets, byId) {
  const links = document.createElement('div'); links.className = 'trigger-links';
  for (const trigger of targets) for (const [index, movement] of movements(trigger).entries()) {
    const prefix = trigger.clips ? `Movement ${index + 1} · ` : '';
    if (targets.length > 1 && index === 0) {
      links.append(inspectorButton(`Select trigger ${triggerNumber(trigger.id)}`, () => focusTrigger(trigger.id)));
    }
    const baseline = trigger.clips ? motionBaseline(trigger, movement.id) : undefined;
    for (const connection of movementConnections(movement, byId, baseline)) {
      const { item } = connection;
      const link = inspectorButton(item.name, () => focusTrigger(trigger.id, movement.id, item.key), 'trigger-link');
      link.setAttribute('aria-label', `${prefix}Edit connection to ${item.name}`);
      const detail = document.createElement('small'); detail.textContent = prefix + connectionSummary(connection);
      link.append(detail); links.append(link);
    }
  }
  if (links.childElementCount) parent.append(links);
}

function editConnection(connection, field, value) {
  if (!Number.isInteger(value) || (field === 'speed' && (value < MIN_SPEED || value > MAX_SPEED))) {
    setMessage(field === 'speed' ? `Enter a speed from ${MIN_SPEED} to ${MAX_SPEED} cells/s.` : 'Enter a whole number of cells.');
    return false;
  }
  const edited = new Map(connection.tiles.map(({ target, origin }) => [target.id, {
    ...target, [field]: field === 'speed' ? value : origin[field] + value,
  }]));
  if ([...edited.values()].some(target => !validDestination(level, target.x, target.y))) {
    setMessage('That destination is too far outside the page.');
    return false;
  }
  const changed = change(() => {
    for (const { target } of connection.tiles) Object.assign(target, edited.get(target.id));
  }, 'Connection updated.', { keepTriggerSettings: true });
  if (changed) connection[field === 'speed' ? 'speed' : `d${field}`] = value;
  return changed;
}

function renderConnectionFields(card, connection, summary) {
  const fields = document.createElement('div'); fields.className = 'connection-fields';
  for (const [field, title, current] of [
    ['x', 'Horizontal offset', connection.dx], ['y', 'Vertical offset', connection.dy], ['speed', 'Speed (cells/s)', connection.speed],
  ]) {
    const label = document.createElement('label'); label.textContent = title;
    const input = document.createElement('input'); input.type = 'number'; input.step = 1;
    input.id = `connection-${connection.item.key}-${field}`;
    if (field === 'speed') { input.min = MIN_SPEED; input.max = MAX_SPEED; }
    if (current === null) input.placeholder = 'Mixed';
    else input.value = current;
    input.addEventListener('change', () => {
      if (editConnection(connection, field, input.valueAsNumber)) summary.textContent = connectionSummary(connection);
      else input.value = connection[field === 'speed' ? 'speed' : `d${field}`] ?? '';
    });
    input.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); input.blur(); } });
    label.append(input); fields.append(label);
  }
  card.append(fields);
}

function selectConnectionItem(item) {
  selection = new Set([item.key]);
  layerRangeAnchor = null; tool = 'trigger';
  if (layerView === 'solo' && !item.layers.has(activeLayer)) activeLayer = item.owner;
}

function refreshTriggerSettings(trigger) {
  const movement = activeMovement(trigger);
  const panel = $('trigger-settings'), controls = $('trigger-controls'), rows = $('trigger-connections');
  const focused = panel.contains(document.activeElement) ? document.activeElement.id : '';
  const items = editorItems(), baseline = movementBaseline(trigger, movement);
  $('trigger-settings-title').textContent = items.find(item => item.key === triggerItemKey(trigger))?.name ?? `Trigger ${triggerNumber(trigger.id)}`;
  controls.replaceChildren(); rows.replaceChildren();
  triggerSettings(controls, trigger, movement);
  if (studio) {
    selectSetting(controls, 'Movement', trigger.clips.map((clip, index) => [clip.id, `Movement ${index + 1}`]), movement.id,
      id => focusTrigger(trigger.id, id));
    clipControls(controls, trigger, movement);
    const add = inspectorButton('Add movement', () => appendMovement(trigger));
    add.disabled = trigger.clips.length >= 64; controls.append(add);
  }

  const connectedIds = new Set(movement.targets.map(target => target.id));
  const available = items.filter(item => item.tiles.some(tile => isMovable(tile.type) && !connectedIds.has(tile.id)));
  const add = document.createElement('select'); add.setAttribute('aria-label', 'Add connection');
  const prompt = document.createElement('option'); prompt.value = ''; prompt.textContent = 'Add connection…'; add.append(prompt);
  for (const item of available) {
    const option = document.createElement('option'); option.value = item.key; option.textContent = item.name; add.append(option);
  }
  add.disabled = !available.length;
  add.addEventListener('change', () => {
    const item = available.find(candidate => candidate.key === add.value);
    if (!item) return;
    selectConnectionItem(item);
    change(() => connectSelection(level, movement, selection, baseline), 'Connection added.');
    $(`select-connection-${item.key}`)?.focus({ preventScroll: true });
  });
  rows.append(add);
  if (!movement.targets.length) inspectorText(rows, 'Use the Trigger tool (T) to drag a tile to its destination.');
  for (const connection of movementConnections(movement, connectionIndex(items), baseline)) {
    const { item, tiles } = connection;
    const card = document.createElement('section'); card.className = 'connection-card';
    const head = document.createElement('div'); head.className = 'connection-head';
    const select = inspectorButton(item.name, () => { selectConnectionItem(item); refresh(); }, 'connection-select');
    const selected = selection.has(item.key);
    select.id = `select-connection-${item.key}`;
    select.setAttribute('aria-pressed', String(selected));
    const summary = document.createElement('small'); summary.textContent = connectionSummary(connection);
    select.append(summary);
    const remove = inspectorButton('Remove', () => change(() => {
      const ids = new Set(tiles.map(({ target }) => target.id));
      movement.targets = movement.targets.filter(target => !ids.has(target.id));
    }, 'Connection removed.'), 'danger');
    remove.setAttribute('aria-label', `Remove connection to ${item.name}`);
    head.append(select, remove); card.append(head);
    if (selected && selection.size === 1) renderConnectionFields(card, connection, summary);
    rows.append(card);
  }
  if (focused) $(focused)?.focus({ preventScroll: true });
}

function selectSequence(trigger, clip) {
  sidePanel = 'animations';
  focusTrigger(trigger.id, clip?.id ?? null, undefined, clip || tool === 'trigger' ? 'trigger' : 'select');
}

function appendMovement(trigger) {
  let clip;
  change(() => { clip = addClip(level, trigger); }, 'Movement added after the previous animation.');
  if (clip) focusTrigger(trigger.id, clip.id);
}

function refreshAnimationPane() {
  if (!studio) return;
  const pane = $('sequence-list'), chosen = currentTrigger(), scroll = pane.scrollTop; pane.replaceChildren();
  const all = triggers(level);
  if (!all.length) { inspectorText(pane, 'Draw a Trigger on the page to start an animation sequence.'); return; }
  for (const [number, trigger] of all.entries()) {
    const active = chosen?.id === trigger.id, selected = activeMovement(trigger);
    const card = document.createElement('div'); card.className = `sequence-card${active ? ' active' : ''}`;
    const head = document.createElement('button'); head.type = 'button'; head.className = 'sequence-head'; head.setAttribute('aria-label', `Select trigger T${number + 1}`);
    const id = document.createElement('span'); id.className = 'identifier';
    const named = level.names?.[triggerItemKey(trigger)];
    id.textContent = named ? `ϟ T${number + 1} · ${named}` : `ϟ T${number + 1}`;
    const source = document.createElement('span'); source.className = 'source'; source.textContent = sourceLabels[trigger.source];
    head.append(id, source); head.addEventListener('click', () => selectSequence(trigger)); card.append(head);
    const list = document.createElement('div'); list.className = 'clip-list';
    for (const [index, clip] of trigger.clips.entries()) {
      const row = document.createElement('button'); row.type = 'button'; row.className = `clip-row${active && selected.id === clip.id ? ' active' : ''}${index && clip.start === START.WITH ? ' parallel' : ''}`;
      const number = document.createElement('span'); number.className = 'clip-index'; number.textContent = String(index + 1).padStart(2, '0');
      const label = document.createElement('span'); label.className = 'clip-label'; label.textContent = clip.targets.length ? `Move ${clip.targets.length} ${clip.targets.length === 1 ? 'tile' : 'tiles'}` : 'Choose targets';
      const timing = document.createElement('span'); timing.className = 'clip-timing'; timing.textContent = index === 0 ? 'On trigger' : clip.start === START.WITH ? 'With previous' : 'After previous';
      row.setAttribute('aria-label', `Edit T${all.indexOf(trigger) + 1} movement ${index + 1}, ${timing.textContent}`);
      row.append(number, label, timing); row.addEventListener('click', () => selectSequence(trigger, clip)); list.append(row);
    }
    card.append(list);
    pane.append(card);
  }
  pane.scrollTop = scroll;
}

function clipControls(parent, trigger, movement) {
  const index = trigger.clips.indexOf(movement), row = document.createElement('div'); row.className = 'clip-actions';
  const earlier = inspectorButton('↑ Earlier', () => change(() => moveClip(trigger, movement.id, -1), 'Animation moved earlier.'));
  const later = inspectorButton('↓ Later', () => change(() => moveClip(trigger, movement.id, 1), 'Animation moved later.'));
  const remove = inspectorButton('Remove', () => change(() => { if (removeClip(trigger, movement.id)) clipId = trigger.clips[Math.min(index, trigger.clips.length - 1)].id; }, 'Animation removed.'));
  earlier.disabled = index === 0; later.disabled = index === trigger.clips.length - 1; remove.disabled = trigger.clips.length <= 1;
  row.append(earlier, later, remove); parent.append(row);
}
function refreshInspector() {
  const parent = $('inspector'); parent.replaceChildren();
  if (selection.size) {
    const chosen = selectedItems();
    const layerCount = new Set(chosen.flatMap(item => [...item.layers])).size;
    inspectorText(parent, `${chosen.length} group${chosen.length === 1 ? '' : 's'} selected across ${layerCount} layer${layerCount === 1 ? '' : 's'}.`);
    const list = document.createElement('ul');
    list.className = 'selection-summary';
    for (const item of chosen.slice(0, 6)) {
      const row = document.createElement('li');
      const layerNames = Array.from(item.layers, id => layerById(level, id).name);
      row.textContent = `${item.name} · ${item.cells.length} cells · ${layerNames.join(', ')}`;
      list.append(row);
    }
    if (chosen.length > 6) {
      const rest = document.createElement('li');
      rest.textContent = `+${chosen.length - 6} groups`;
      list.append(rest);
    }
    parent.append(list);
  } else inspectorText(parent, 'Click a group, drag a selection box, or choose an item from Layers.');
}
function refresh({ keepTriggerSettings = false } = {}) {
  const playing = mode === 'play', page = recap?.level ?? level;
  validLayer(); resizeCanvas(page);
  const layer = layerById(level, activeLayer);
  if (layerView === 'solo') {
    const onSheet = new Set(layerItems(layer).map(item => item.key));
    selection = new Set([...selection].filter(key => onSheet.has(key)));
  }
  const trigger = currentTrigger();
  document.body.classList.toggle('playing', playing);
  $('selection-panel').hidden = !!trigger;
  $('trigger-settings').hidden = !trigger;
  canvas.setAttribute('aria-label', playing ? 'Level playfield' : 'Level canvas. Draw or select grid cells.');
  $('title').value = level.name;
  pageNote.value = level.note ?? '';
  const heading = $('page-heading');
  heading.hidden = !playing;
  if (heading.hidden) canvas.removeAttribute('aria-describedby');
  else {
    heading.textContent = page.note ? `${page.name}\n${page.note}` : page.name;
    canvas.setAttribute('aria-describedby', heading.id);
  }
  $('edit-mode').classList.toggle('active', mode !== 'play'); $('edit-mode').setAttribute('aria-pressed', String(mode !== 'play'));
  $('play-mode').classList.toggle('active', mode === 'play'); $('play-mode').setAttribute('aria-pressed', String(mode === 'play'));
  $('edit-mode').hidden = $('play-mode').hidden = !!replayReturn;
  $('open-replay').disabled = fileBusy;
  $('share-replay').hidden = !recap; $('close-replay').hidden = !replayReturn;
  $('play-mode').textContent = mode === 'play' ? '▶ Playing' : '▶ Play test';
  const issues = playabilityIssues(level), conflicts = triggerConflicts(level);
  $('play-mode').disabled = issues.length > 0;
  $('warnings').textContent = mode === 'play' ? '' : [...issues, ...(conflicts.length ? [`${conflicts.length} conflicting target assignment${conflicts.length === 1 ? '' : 's'}. ${studio ? 'Last concurrent assignment wins.' : 'Top layer wins.'}`] : []), ...(triggers(level).some(t => movements(t).some(c => !c.targets.length)) ? [studio ? 'Some movements have no targets.' : 'Some triggers have no targets.'] : [])].join(' ');
  $('play-stats').hidden = !playing; $('touch').hidden = !playing || !!recap; $('deaths').textContent = deaths;
  refreshCoinProgress();
  $('motion-log').hidden = !motionDebug || !playing || !!recap; $('animation-pane').hidden = !studio || sidePanel !== 'animations';
  $('layer-view').hidden = playing;
  $('paper-wrap').dataset.view = playing ? (recap ? 'light' : 'stack') : layerView;
  for (const button of document.querySelectorAll('[data-layer-view]')) button.setAttribute('aria-pressed', String(button.dataset.layerView === layerView));
  $('layer-view-note').textContent = layerView === 'light' ? 'See through overlapping sheets.' : layerView === 'solo' ? `Only ${layer.name}.` : 'Normal layer order.';
  $('layer-section').hidden = sidePanel !== 'layers';
  $('page-section').hidden = sidePanel !== 'pages';
  $('movements-tab').hidden = !studio;
  $('active-layer-label').hidden = playing; $('active-layer-label').textContent = `Draw on ${layer.name}`;
  for (const button of document.querySelectorAll('[data-side-panel]')) {
    const active = button.dataset.sidePanel === sidePanel;
    button.setAttribute('aria-selected', String(active));
    button.tabIndex = active ? 0 : -1;
  }
  $('coords').textContent = `${level.width} × ${level.height}`;
  $('message').textContent = message; $('format-badge').textContent = `${MAP_FORMAT} · schema ${level.version} · rules ${level.rules}`;
  $('undo').disabled = !undo.length || mode === 'play'; $('redo').disabled = !redo.length || mode === 'play';
  $('copy-items').disabled = !selection.size || mode !== 'edit';
  $('paste-items').disabled = mode !== 'edit';
  const hints = {
    paint: 'Overlap matching tiles to join groups. Paint over other tiles to replace them.',
    select: 'Drag an item to move it, or start in empty space to box-select. Alt/Option-click to cycle through overlaps.',
    trigger: trigger ? 'Drag tiles to set their destinations. Click another trigger to switch, or click empty space to return to Select.' : 'Click a trigger to edit its destinations.',
    erase: 'Erase the top visible item in each cell. Use Solo to erase on one layer.',
  };
  $('tool-hint').textContent = hints[tool];
  for (const button of document.querySelectorAll('[data-tool]')) {
    const active = button.dataset.tool === tool;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  }
  const selectedBrush = brushType(brush);
  for (const [type, button] of paletteButtons) {
    button.classList.toggle('active', mode === 'edit' && tool === 'paint' && selectedBrush === type);
  }
  for (const id of ['new', 'example', 'import', 'export', 'map-codes']) $(id).disabled = fileBusy;
  if (!playing) {
    refreshLayers(trigger);
    if (trigger && !keepTriggerSettings) refreshTriggerSettings(trigger);
    if (!trigger) refreshInspector();
    if (sidePanel === 'animations') refreshAnimationPane();
    if (sidePanel === 'pages') refreshPages();
    const action = groupingAction(selectedItems());
    $('group-action').textContent = action || 'Group';
    $('group-items').disabled = mode !== 'edit' || !action;
    $('rotate-tiles').disabled = mode !== 'edit' || !(tool === 'paint' && canRotateTile(brush)) && !selectedObjects(level, selection).some(tile => canRotateTile(tile.type));
  }
  refreshRecap();
  invalidate();
}

function focusTrigger(id, movementId, itemKey, nextTool = 'trigger') {
  if (mode !== 'edit' || fileBusy || gesture) return;
  const trigger = findTrigger(level, id); if (!trigger) return;
  const item = itemKey && editorItems().find(candidate => candidate.key === itemKey);
  setActiveTrigger(trigger, movementId);
  if (item) selectConnectionItem(item);
  else {
    activeLayer = level.layers.find(layer => layer.triggers.includes(trigger)).id;
    selection = new Set([triggerItemKey(trigger)]);
    tool = nextTool; layerRangeAnchor = null;
  }
  refresh();
  if (item) $(`select-connection-${item.key}`)?.focus();
}
function deleteSelection() {
  if (!selection.size || mode !== 'edit') return;
  change(() => { removeSelection(level, selection); selection.clear(); setActiveTrigger(null); }, 'Selection removed.');
}
// Right-clicking an item selects it unless it is already selected; empty space clears the selection.
function showSelectionMenu(event, key) {
  if (!key) clearSelection();
  else if (!selection.has(key)) selectItems([key]);
  else if (tool !== 'trigger') tool = 'select';
  refresh();
  const chosen = selectedItems();
  const renameItem = () => {
    sidePanel = 'layers';
    refresh();
    treeRows.flatMap(row => row.childRows).find(row => row.item.key === chosen[0].key)?.rename();
  };
  showContextMenu(event, [
    { label: 'Rename', disabled: chosen.length !== 1, action: renameItem },
    buttonMenuItem(groupingAction(chosen) || 'Group', 'group-items'),
    buttonMenuItem('Rotate', 'rotate-tiles'),
    ...layerMoves.map(([direction, label]) => {
      const shift = layerShift(level, selection, direction);
      return { label, disabled: !shift, action: () => moveSelectionLayer(shift) };
    }),
    buttonMenuItem('Copy', 'copy-items'),
    buttonMenuItem('Paste', 'paste-items'),
    { label: 'Delete', disabled: !selection.size, action: deleteSelection, danger: true },
  ]);
}
const layerMoves = [['front', 'Bring to front'], ['forward', 'Bring forward'], ['backward', 'Send backward'], ['back', 'Send to back']];
// Moves the selection by whole layers with its spacing intact. The active layer follows it.
function moveSelectionLayer(shift) {
  if (!selection.size || mode !== 'edit' || gesture) return;
  const before = cloneLevel(level), result = moveSelectionLayers(level, selection, shift);
  if (result?.moved) {
    const destinations = [...result.moved.values()];
    activeLayer = result.moved.get(activeLayer) ?? destinations.at(-1);
    recordChange(before, `Selection moved to ${new Intl.ListFormat('en').format(destinations.map(id => layerById(level, id).name))}.`);
  } else if (result) {
    const blockers = result.blocked.flatMap(blocked => blocked.inTheWay), one = blockers.length === 1;
    const layers = new Intl.ListFormat('en').format(result.blocked.map(blocked => blocked.layer.name));
    showMoveError(`Can't move there. ${one ? 'The highlighted cell' : `${blockers.length} highlighted cells`} on ${layers} ${one ? 'is' : 'are'} already taken.`, blockers);
  } else showMoveError(`The selection can't move past the ${shift > 0 ? 'top' : 'bottom'} layer.`);
}
// A failed layer move shows as an error, with whatever is in the way highlighted, until the next click or key press.
function showMoveError(text, blockers = []) {
  inTheWay = blockers;
  setMessage(text);
  $('message').classList.add('error');
  invalidate();
}
function clearMoveError() {
  if (!$('message').classList.contains('error')) return;
  inTheWay = [];
  $('message').classList.remove('error');
  invalidate();
}
window.addEventListener('pointerdown', clearMoveError, true);
window.addEventListener('keydown', clearMoveError, true);
function setTool(next) {
  if (mode !== 'edit' || gesture) return;
  tool = next;
  if (next === 'erase') { selection.clear(); setActiveTrigger(null); }
  refresh();
}
function clearSelection() {
  selection.clear(); setActiveTrigger(null);
  if (tool === 'trigger') tool = 'select';
}
for (const b of document.querySelectorAll('[data-tool]')) b.addEventListener('click', () => setTool(b.dataset.tool));
for (const button of document.querySelectorAll('[data-side-panel]')) {
  button.addEventListener('click', () => { sidePanel = button.dataset.sidePanel; refresh(); });
  button.addEventListener('keydown', event => {
    const tabs = [...button.parentElement.querySelectorAll('button:not([hidden])')], index = tabs.indexOf(button);
    const target = { ArrowLeft: (index + tabs.length - 1) % tabs.length, ArrowRight: (index + 1) % tabs.length, Home: 0, End: tabs.length - 1 }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    tabs[target].click();
    tabs[target].focus();
  });
}
for (const b of document.querySelectorAll('[data-layer-view]')) b.addEventListener('click', () => { layerView = b.dataset.layerView; refresh(); });

function cellFromPointer(event) {
  const r = canvas.getBoundingClientRect();
  return {
    x: canvasView.x + Math.floor((event.clientX - r.left) / r.width * canvasView.width),
    y: canvasView.y + Math.floor((event.clientY - r.top) / r.height * canvasView.height),
  };
}
function cellsAlong(from, to, visit) {
  let x = from.x, y = from.y; const dx = Math.abs(to.x - x), dy = -Math.abs(to.y - y), sx = x < to.x ? 1 : -1, sy = y < to.y ? 1 : -1;
  let error = dx + dy;
  // Cap the work if pointer capture takes the cursor far outside the page.
  for (let n = 0; n < 256; n++) {
    visit(x, y); if (x === to.x && y === to.y) break;
    const e = 2 * error; if (e >= dy) { error += dy; x += sx; } if (e <= dx) { error += dx; y += sy; }
  }
}
const matchesBrush = (item, brush) => item && brushType(item.type ?? 'trigger') === brushType(brush);

function paintCell(x, y) {
  if (gesture.kind === 'erase') {
    if (!validDestination(level, x, y)) return;
    const key = cellKey(x, y);
    if (gesture.erasedCells.has(key)) return;
    gesture.erasedCells.add(key);
    const [hit] = editHitsAt(visibleLayersTopDown(), x, y);
    if (hit) eraseCell(level, hit.layer, x, y);
  } else {
    const { layerId, brush, group, overlaps } = gesture;
    if (!validPlacement(level, x, y, brush)) return;
    const layer = layerById(level, layerId);
    if (!layer) return;
    const existing = occupied(layer, x, y);
    if (matchesBrush(existing, brush)) {
      const key = brush === 'trigger' ? triggerItemKey(existing) : objectKey(existing.group);
      if (key !== strokeKey(gesture)) { overlaps.add(key); gesture.joined ??= existing.id; }
    } else {
      if (existing) eraseCell(level, layerId, x, y);
      if (brush === 'trigger') selectPaintedTrigger(paintTrigger(level, layerId, x, y, group));
      else paintObject(level, layerId, brush, x, y, group);
    }
  }
  invalidate();
}
const strokeKey = ({ brush, group }) => brush === 'trigger' ? triggerKey(group) : objectKey(group);
function selectPaintedTrigger(trigger) {
  if (!trigger) return;
  selection = new Set([triggerItemKey(trigger)]);
  setActiveTrigger(trigger);
}
function visibleLayersTopDown() {
  const excluded = hiddenInView();
  return [...level.layers].reverse().filter(layer => !excluded.has(layer.id));
}
function* editHitsAt(layers, x, y) {
  for (const layer of layers) {
    const item = occupied(layer, x, y);
    if (!item) continue;
    yield item.type === undefined
      ? { key: triggerItemKey(item), layer: layer.id, trigger: item }
      : { key: objectKey(item.group), layer: layer.id, tile: item };
  }
}
function hitsAt(x, y) {
  const layers = visibleLayersTopDown();
  const hits = new Map();
  const add = hit => { if (!hits.has(hit.key)) hits.set(hit.key, hit); };
  const authored = [...editHitsAt(layers, x, y)];
  const trigger = tool === 'trigger' ? currentTrigger() : null, movement = activeMovement(trigger);
  if (movement) {
    if (layerView === 'solo' && trigger.cells.some(cell => cell.x === x && cell.y === y)) {
      const layer = level.layers.find(layer => layer.triggers.includes(trigger));
      if (layer.id !== activeLayer) authored.unshift({ key: triggerItemKey(trigger), layer: layer.id, trigger });
    }
    const baseline = movementBaseline(trigger, movement);
    const targets = new Map(movement.targets.map(target => [target.id, target]));
    if (authored[0]?.trigger) add(authored[0]);
    for (const position of [tile => targets.get(tile.id), tile => baseline?.get(tile.id)]) {
      for (const layer of layers) for (const object of [...layer.objects].reverse()) {
        const at = position(object);
        if (!isMovable(object.type) || at?.x !== x || at.y !== y) continue;
        const end = targets.get(object.id) ?? at;
        add({ key: objectKey(object.group), layer: layer.id, tile: object, offset: { x: x - end.x, y: y - end.y } });
      }
    }
    for (const hit of authored) {
      const tile = hit.tile, end = tile && (targets.get(tile.id) ?? baseline?.get(tile.id));
      add(end ? { ...hit, offset: { x: x - end.x, y: y - end.y } } : hit);
    }
  } else for (const hit of authored) add(hit);
  return [...hits.values()];
}
function pick(x, y, cycle = false) {
  const hits = hitsAt(x, y);
  if (!hits.length) return null;
  if (!cycle && tool === 'trigger' && hits[0].trigger) return hits[0];
  const index = hits.findIndex(hit => selection.has(hit.key));
  return cycle ? hits[(index + 1) % hits.length] : hits[index] ?? hits[0];
}
canvas.addEventListener('pointerdown', event => {
  if (mode === 'play' || event.button !== 0 || gesture) return;
  event.preventDefault();
  clickedTrigger = null;
  layerRangeAnchor = null;
  if (typing(document.activeElement)) document.activeElement.blur();
  const c = cellFromPointer(event);
  canvas.setPointerCapture(event.pointerId);
  if (tool === 'paint' || tool === 'erase') {
    selection.clear();
    gesture = { kind: tool, pointer: event.pointerId, before: cloneLevel(level), start: c, last: c };
    if (tool === 'erase') gesture.erasedCells = new Set();
    else Object.assign(gesture, { layerId: activeLayer, brush, group: nextId(level), overlaps: new Set() });
    paintCell(c.x, c.y); return;
  }
  const cycle = event.altKey, hit = pick(c.x, c.y, cycle), multi = !cycle && addsToSelection(event);
  const connect = tool === 'trigger';
  if (connect && hit?.trigger) { focusTrigger(hit.trigger.id); return; }
  if (connect && hit && (!currentTrigger() || !hit.tile || !isMovable(hit.tile.type))) return;
  if (!hit || multi) {
    gesture = { kind: 'box', pointer: event.pointerId, start: c, multi, hit };
    invalidate();
    return;
  }
  activeLayer = hit.layer;
  if (cycle || !selection.has(hit.key)) selection.clear();
  selection.add(hit.key);
  if (hit.trigger && selection.size === 1) setActiveTrigger(hit.trigger);
  else updateActiveTrigger();
  gesture = { kind: 'move', pointer: event.pointerId, before: cloneLevel(level), start: c, offset: hit.offset, connect, trigger: hit.trigger };
  drag = null; refresh();
});
canvas.addEventListener('dblclick', event => {
  if (clickedTrigger === null || addsToSelection(event)) return;
  const { x, y } = cellFromPointer(event);
  if (findTrigger(level, clickedTrigger)?.cells.some(cell => cell.x === x && cell.y === y)) focusTrigger(clickedTrigger);
});
canvas.addEventListener('contextmenu', event => {
  if (mode !== 'edit' || gesture) return;
  const { x, y } = cellFromPointer(event), hit = pick(x, y);
  if (hit) activeLayer = hit.layer;
  showSelectionMenu(event, hit?.key);
});
canvas.addEventListener('pointermove', event => {
  if (mode === 'play') return;
  const c = cellFromPointer(event); hover = validDestination(level, c.x, c.y) ? c : null;
  if (gesture?.pointer === event.pointerId) {
    if (gesture.kind === 'move') {
      const { start, offset } = gesture, dx = c.x - start.x, dy = c.y - start.y;
      gesture.travelled ||= !!(dx || dy);
      drag = dx || dy ? { x: dx + (offset?.x ?? 0), y: dy + (offset?.y ?? 0) } : null;
    }
    else if (gesture.kind === 'box') marquee = box(gesture.start, c);
    else {
      gesture.travelled ||= c.x !== gesture.start.x || c.y !== gesture.start.y;
      cellsAlong(gesture.last, c, paintCell); gesture.last = c;
    }
  }
  $('coords').textContent = hover ? `${hover.x + 1}, ${hover.y + 1} · ${level.width} × ${level.height}` : `${level.width} × ${level.height}`;
  invalidate();
});
function endGesture(event, cancelled = false) {
  if (!gesture || gesture.pointer !== event.pointerId) return;
  const current = gesture; gesture = null;
  if (current.kind === 'box') {
    const area = box(current.start, cellFromPointer(event));
    marquee = null;
    if (cancelled) { invalidate(); return; }
    if (area.left === area.right && area.top === area.bottom) {
      if (current.hit) {
        activeLayer = current.hit.layer;
        selectItems([current.hit.key], 'toggle');
      } else if (!current.multi || tool === 'trigger') clearSelection();
      refresh();
      return;
    }
    const trigger = tool === 'trigger' ? currentTrigger() : null, movement = activeMovement(trigger), baseline = movementBaseline(trigger, movement);
    const hidden = hiddenInView();
    const chosen = itemsInBox(level, area, hidden, undefined, tool === 'trigger');
    if (movement) for (const key of itemsInBox(level, area, hidden, tile => destination(movement, tile, baseline), true)) chosen.add(key);
    selection = current.multi ? new Set([...selection, ...chosen]) : chosen;
    updateActiveTrigger();
    refresh();
    return;
  }
  if (cancelled) {
    drag = null;
    if (current.kind !== 'move') { level = current.before; treeRevision++; clearSelection(); }
    refresh(); return;
  }
  if (current.kind === 'paint' && current.overlaps.size) {
    const trigger = current.brush === 'trigger' && extendTrigger(level, current.layerId, current.group, current.joined);
    mergePaintedGroups(level, new Set([...current.overlaps, strokeKey(current)]));
    selectPaintedTrigger(trigger);
    if (trigger && !current.travelled) { clickedTrigger = trigger.id; tool = 'select'; }
  }
  if (current.kind === 'move') {
    const { x, y } = drag ?? {}; drag = null;
    if (x || y) {
      moveSelected(x, y, current.before, current.connect); return;
    }
    if (!current.travelled && current.trigger) clickedTrigger = current.trigger.id;
  }
  const result = {
    erase: 'Cells erased.',
    paint: current.overlaps?.size ? 'Stroke joined the existing group.' : 'Group drawn.',
    move: 'Selection moved.',
  };
  if (!recordChange(current.before, result[current.kind])) refresh();
}
function moveSelected(x, y, before = cloneLevel(level), connect = tool === 'trigger') {
  const trigger = connect && currentTrigger(), movement = activeMovement(trigger);
  if (connect && (!movement || !selectedObjects(level, selection).some(tile => isMovable(tile.type)))) return;
  const changed = movement ? moveDestinations(level, movement, selection, x, y, movementBaseline(trigger, movement)) : moveSelection(level, selection, x, y);
  if (changed) recordChange(before, movement ? 'Connection destinations updated.' : 'Selection moved.');
  else { message = movement ? 'That destination is too far outside the page.' : 'That space is occupied or outside the allowed area.'; refresh(); }
}
canvas.addEventListener('pointerup', event => endGesture(event)); canvas.addEventListener('pointercancel', event => endGesture(event, true));
canvas.addEventListener('lostpointercapture', event => { if (gesture) endGesture(event, true); });
canvas.addEventListener('pointerleave', () => { if (!gesture) { hover = null; invalidate(); } });

$('new').addEventListener('click', addPage);
$('add-page').addEventListener('click', addPage);
const deleteDialog = $('delete-page-dialog');
function confirmDeletePage() {
  if (mode !== 'edit' || fileBusy || gesture) return;
  $('delete-page-heading').textContent = `Delete “${level.name}”?`;
  $('delete-page-help').textContent = `This page and everything on it will be erased from this device. You can’t undo this.${pages.length === 1 ? ' A blank page will take its place.' : ''}`;
  deleteDialog.returnValue = '';
  deleteDialog.showModal();
}
deleteDialog.addEventListener('close', () => { if (deleteDialog.returnValue === 'delete') deletePage(); });
$('example').addEventListener('click', () => {
  replaceLevel(exampleLevel(), 'Example page loaded. Select a trigger to inspect it, or play-test.');
  if (studio) selectSequence(triggers(level)[0]);
});
const renamePage = name => change(() => { level.name = name; }, 'Page renamed.');
$('title').addEventListener('change', () => { const name = $('title').value.trim(); if (name) renamePage(name); else refresh(); });
pageNote.addEventListener('change', () => {
  const note = pageNote.value.trim();
  pageNote.value = note;
  change(() => {
    if (note) level.note = note;
    else delete level.note;
  }, 'Page note updated.');
});
$('add-layer').addEventListener('click', () => {
  if (change(() => {
    const layer = addLayer(level, `Layer ${level.layers.length + 1}`);
    if (layer) activeLayer = layer.id;
  }, 'Layer added.')) layerList.scrollTop = 0;
});
function nudgeLayer(delta) {
  const index = level.layers.findIndex(layer => layer.id === activeLayer);
  const target = level.layers[index + delta];
  if (target) reorderLayer(activeLayer, target.id, delta > 0);
}
$('layer-up').addEventListener('click', () => nudgeLayer(1)); $('layer-down').addEventListener('click', () => nudgeLayer(-1));
$('remove-layer').addEventListener('click', () => {
  const layer = layerById(level, activeLayer); if (!layer || level.layers.length <= 1 || mode !== 'edit') return;
  if ((layer.objects.length || layer.triggers.length) && !confirm(`Remove “${layer.name}” and its contents? You can undo this.`)) return;
  change(() => {
    removeSelection(level, new Set(layerItems(layer).map(item => item.key)), layer.id);
    level.layers = level.layers.filter(sheet => sheet !== layer);
    activeLayer = level.layers[0].id;
    selection.clear();
  }, 'Layer removed.');
});
$('undo').addEventListener('click', () => restoreHistory(undo, redo)); $('redo').addEventListener('click', () => restoreHistory(redo, undo));

function openLevel(loaded) {
  if (!studio && loaded.version === STUDIO_VERSION) throw new Error('Open this v2 level in Motion Studio.');
  const upgraded = studio && loaded.version === VERSION;
  const next = upgraded ? upgradeToStudio(loaded) : loaded;
  appendPage(next, upgraded ? `Opened ${next.name} as a Studio copy.` : `Opened ${next.name}.`);
}

function downloadFile(bytes, title, extension) {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
  const name = title.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'page';
  const link = document.createElement('a'); link.href = url; link.download = name + extension;
  link.click(); setTimeout(() => URL.revokeObjectURL(url), 3000);
}

$('import').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', async () => {
  const file = $('file').files[0]; $('file').value = ''; if (!file) return;
  fileBusy = true; refresh();
  try {
    if (file.size > MAX_COMPRESSED) throw new Error('Level file exceeds the size limit.');
    openLevel(await decodeLevel(await file.arrayBuffer()));
  }
  catch (error) { setMessage(`Could not open level: ${error.message}`); }
  finally { fileBusy = false; refresh(); }
});
$('export').addEventListener('click', async () => {
  fileBusy = true; refresh();
  try {
    const bytes = await encodeLevel(level);
    downloadFile(bytes, level.name, '.moe');
    setMessage(`Exported compressed level · ${bytes.length.toLocaleString()} bytes.`);
  } catch (error) { setMessage(`Could not export level: ${error.message}`); }
  finally { fileBusy = false; refresh(); }
});

const codeDialog = $('map-code-dialog'), codeInput = $('map-code'), codeStatus = $('map-code-status');
const copyCode = $('copy-map-code'), openCode = $('open-map-code');
let mapCode = '', sizeRevision = 0, sizeTimer;
const CHAT_BUDGET = 1900;
const codeProgress = document.querySelectorAll('[data-code-progress]');
$('dialog-code-limit').textContent = `Paste limit ${MAX_CODE_LENGTH.toLocaleString(undefined, { notation: 'compact', maximumFractionDigits: 1 })} characters`;

function updateCodeSize() {
  if (standalone) return;
  const revision = ++sizeRevision;
  clearTimeout(sizeTimer);
  mapCode = '';
  copyCode.disabled = true;
  const display = (text, details = text, length = 0) => {
    $('editor-code-size').textContent = text;
    $('dialog-code-size').textContent = details;
    for (const progress of codeProgress) {
      progress.value = Math.min(length, CHAT_BUDGET);
      progress.classList.toggle('over-budget', length > CHAT_BUDGET);
      progress.setAttribute('aria-valuetext', `${length.toLocaleString()} of ${CHAT_BUDGET.toLocaleString()} characters for chat`);
    }
  };
  display('Measuring…');
  sizeTimer = setTimeout(async () => {
    try {
      const code = await encodeLevelCode(level);
      if (revision !== sizeRevision) return;
      mapCode = code;
      copyCode.disabled = fileBusy;
      const size = `${code.length.toLocaleString()} chars`;
      const fits = code.length <= CHAT_BUDGET;
      display(`${size} · ${fits ? 'Fits chat' : 'Over chat budget'}`, `${size} · ${CHAT_BUDGET.toLocaleString()} character chat budget`, code.length);
    } catch (error) {
      if (revision === sizeRevision) display('Map code unavailable', error.message);
    }
  }, 80);
}

function showMapCodes(text = '') {
  codeInput.value = text;
  codeStatus.textContent = '';
  if (!codeDialog.open) codeDialog.showModal();
}
$('map-codes').addEventListener('click', () => showMapCodes());

async function withMapCode(action) {
  fileBusy = codeInput.readOnly = copyCode.disabled = openCode.disabled = true;
  codeStatus.textContent = '';
  refresh();
  try { await action(); }
  catch (error) { codeStatus.textContent = error.message; }
  finally {
    fileBusy = codeInput.readOnly = openCode.disabled = false;
    copyCode.disabled = !mapCode;
    refresh();
  }
}

async function copyField(field) {
  field.focus();
  field.select();
  try {
    await navigator.clipboard.writeText(field.value);
    return true;
  } catch { return false; }
}

copyCode.addEventListener('click', () => withMapCode(async () => {
  codeInput.value = mapCode;
  codeStatus.textContent = await copyField(codeInput) ? 'Map code copied.' : 'Map code selected. Copy it to share.';
}));

openCode.addEventListener('click', () => withMapCode(async () => {
  const loaded = await decodeLevelCode(codeInput.value);
  if (!codeDialog.open) return;
  openLevel(loaded);
  codeDialog.close();
}));

const replayDialog = $('replay-dialog'), replayInput = $('replay-code'), replayShareStatus = $('replay-share-status');
const replayExport = $('export-replay'), replayCopy = $('copy-replay-code');
const replayOpenFile = $('open-replay-file'), replayWatch = $('watch-replay-code'), replayFile = $('replay-file');
let replayDialogRevision = 0, replayBytes = null;

const currentReplayDialog = revision => replayDialog.open && revision === replayDialogRevision;

async function showReplayDialog({ share = false, text = '' } = {}) {
  if (replayDialog.open || codeDialog.open || fileBusy || gesture) return;
  const source = recap, revision = ++replayDialogRevision;
  if (share && !source) return;
  replayBytes = null;
  $('replay-dialog-title').textContent = share ? 'Share replay' : 'Open replay';
  $('replay-dialog-help').textContent = share ? 'Send the replay file or paste the code into a message.' : 'Paste a replay code or open a .moe-replay file.';
  replayInput.value = text;
  replayInput.readOnly = share;
  replayInput.placeholder = share ? '' : 'MOE-REPLAY:…';
  replayCopy.hidden = replayExport.hidden = !share;
  replayOpenFile.hidden = replayWatch.hidden = share;
  replayCopy.disabled = replayExport.disabled = true;
  replayOpenFile.disabled = replayWatch.disabled = false;
  $('replay-code-size').hidden = true;
  replayShareStatus.textContent = share ? 'Preparing replay…' : '';
  keys.clear();
  replayDialog.showModal();
  if (!share) return;
  try {
    const bytes = await encodeReplay(source.level, source.runs);
    if (!currentReplayDialog(revision)) return;
    replayBytes = bytes;
    replayInput.value = replayCode(bytes);
    const size = $('replay-code-size');
    size.textContent = `${replayInput.value.length.toLocaleString()} characters · ${bytes.length.toLocaleString()} bytes as a file`;
    size.hidden = false;
    replayCopy.disabled = replayExport.disabled = false;
    replayShareStatus.textContent = '';
  } catch (error) { if (currentReplayDialog(revision)) replayShareStatus.textContent = error.message; }
}

async function receiveReplay(read) {
  const revision = replayDialogRevision;
  if (!currentReplayDialog(revision) || replayWatch.disabled) return;
  replayOpenFile.disabled = replayWatch.disabled = replayInput.readOnly = true;
  replayShareStatus.textContent = 'Opening replay…';
  try {
    const playback = await read();
    if (!currentReplayDialog(revision)) return;
    replayDialog.close();
    openSharedReplay(playback);
  } catch (error) { if (currentReplayDialog(revision)) replayShareStatus.textContent = error.message; }
  finally {
    if (currentReplayDialog(revision)) replayOpenFile.disabled = replayWatch.disabled = replayInput.readOnly = false;
  }
}

$('open-replay').addEventListener('click', () => showReplayDialog());
$('share-replay').addEventListener('click', () => showReplayDialog({ share: true }));
$('close-replay').addEventListener('click', closeSharedReplay);
replayOpenFile.addEventListener('click', () => replayFile.click());
replayFile.addEventListener('change', () => {
  const file = replayFile.files[0]; replayFile.value = '';
  if (file) receiveReplay(async () => {
    if (file.size > MAX_REPLAY_FILE) throw new Error('Replay exceeds the size limit.');
    return decodeReplay(await file.arrayBuffer());
  });
});
replayWatch.addEventListener('click', () => receiveReplay(() => decodeReplayCode(replayInput.value)));
replayCopy.addEventListener('click', async () => {
  const revision = replayDialogRevision;
  const copied = await copyField(replayInput);
  if (currentReplayDialog(revision)) replayShareStatus.textContent = copied ? 'Replay code copied.' : 'Replay code selected. Copy it to share.';
});
replayExport.addEventListener('click', () => {
  if (replayBytes && recap) downloadFile(replayBytes, recap.level.name, REPLAY_EXTENSION);
});

const SELECTION_PREFIX = 'MOE-SELECTION:';
let copiedItems = '';
const typing = target => target instanceof Element && !!target.closest('input, textarea, select, [contenteditable]');

function selectionText() {
  return SELECTION_PREFIX + stringifyLevel(copyItems(level, selection));
}

function pasteText(text) {
  if (mode !== 'edit' || fileBusy || codeDialog.open) return;
  if (text.trimStart().startsWith('MOE:')) {
    showMapCodes(text);
    return;
  }
  if (!text.startsWith(SELECTION_PREFIX)) return;
  try {
    let copied = parseLevel(text.slice(SELECTION_PREFIX.length));
    if (!studio && copied.version === STUDIO_VERSION) throw new Error('Paste this selection in Motion Studio.');
    if (studio && copied.version === VERSION) copied = upgradeToStudio(copied);
    const next = pasteItems(level, copied, activeLayer);
    validateLevel(next.level);
    const before = level;
    level = next.level;
    selection = next.selection;
    tool = 'select'; updateActiveTrigger();
    if (next.layers.length > 1 && layerView === 'solo') layerView = 'stack';
    recordChange(before, 'Selection pasted.');
  } catch (error) { setMessage(error.message); }
}

window.addEventListener('copy', event => {
  if (mode !== 'edit' || codeDialog.open || typing(event.target) || !selection.size ||
      !event.clipboardData || !window.getSelection()?.isCollapsed) return;
  try {
    copiedItems = selectionText();
    event.clipboardData.setData('text/plain', copiedItems);
    event.preventDefault();
    setMessage('Selection copied.');
  } catch (error) { setMessage(error.message); }
});

window.addEventListener('paste', event => {
  if (codeDialog.open || replayDialog.open || typing(event.target)) return;
  const text = event.clipboardData?.getData('text/plain') ?? '';
  if (text.trimStart().startsWith(REPLAY_PREFIX) && !fileBusy && !gesture) {
    event.preventDefault(); showReplayDialog({ text }); return;
  }
  if (mode !== 'edit') return;
  if (!text.startsWith(SELECTION_PREFIX) && !text.trimStart().startsWith('MOE:')) return;
  event.preventDefault();
  pasteText(text);
});

$('copy-items').addEventListener('click', async () => {
  try { copiedItems = selectionText(); }
  catch (error) { setMessage(error.message); return; }
  try {
    await navigator.clipboard.writeText(copiedItems);
    setMessage('Selection copied.');
  } catch { setMessage('Selection copied in this editor. Use the copy shortcut to send it to another window.'); }
});

$('paste-items').addEventListener('click', async () => {
  let text;
  try { text = await navigator.clipboard.readText(); }
  catch { text = copiedItems; }
  if (text?.startsWith(SELECTION_PREFIX) || text?.trimStart().startsWith('MOE:')) pasteText(text);
  else setMessage('Use the paste shortcut to paste a copied selection.');
});

function enterPlay() {
  if (mode === 'play') return;
  try { validateLevel(level); game = startGame(level); }
  catch (error) { setMessage(error.message); return; }
  mode = 'play'; setActiveTrigger(null); gesture = null; drag = null; hover = null; deaths = 0; keys.clear();
  if (tool === 'trigger') tool = 'select';
  attempts = []; attempt = beginAttempt(game); recap = null; tear = null; discarded.hidden = true;
  resetMotionLog();
  const goal = game.coinCount ? 'Collect every coin to unlock the door.' : 'Reach the door.';
  message = `${goal} ← → / A D · Space / ↑ / W jump · R retry.`; refresh(); $('play-mode').blur();
}
function exitPlay() {
  if (replayReturn) { closeSharedReplay(); return; }
  if (standalone) return;
  if (mode !== 'play') return;
  mode = 'edit'; game = null; attempt = null; attempts = []; recap = null; tear = null; discarded.hidden = true;
  keys.clear(); selection.clear(); message = 'Back to the page. Your authored objects are unchanged.'; refresh(); $('edit-mode').blur();
}
function resetMotionLog() { motionLog = []; $('motion-events').textContent = 'Move into a trigger to see the chain.'; }
function logMotionEvents(events) {
  for (const event of events) {
    if (event.type === 'trigger') motionLog.push(`T${triggerNumber(event.id)} ${event.source === SOURCES.OBJECT ? 'object activated' : 'player activated'}`);
    if (event.type === 'motion-start') {
      const trigger = findTrigger(level, event.triggerId), index = trigger.clips.findIndex(c => c.id === event.clipId) + 1;
      motionLog.push(`T${triggerNumber(event.triggerId)} move ${index}`);
    }
    if (event.type === 'sequence-complete') motionLog.push(`T${triggerNumber(event.triggerId)} complete`);
  }
  motionLog = motionLog.slice(-8);
  if (motionLog.length) $('motion-events').textContent = motionLog.join('  →  ');
}
function endAttempt(outcome) {
  const run = finishAttempt(attempt, game, outcome, attempts.length);
  attempts.push(run); attempt = null; return run;
}
function refreshCoinProgress() {
  const progress = $('coin-progress');
  progress.hidden = mode !== 'play' || !!recap || !game?.coinCount;
  if (!progress.hidden) {
    const text = `Coins ${game.coinCount - game.coinsRemaining.size}/${game.coinCount}`;
    if (progress.textContent !== text) progress.textContent = text;
  }
}
function freshPage() {
  game = startGame(level); attempt = beginAttempt(game); accumulator = 0;
  resetMotionLog(); refreshCoinProgress();
}
function retry() {
  if (mode !== 'play' || replayReturn) return;
  if (recap && !reducedMotion.matches) discardPage();
  else { tear = null; discarded.hidden = true; }
  if (recap) { recap = null; attempts = []; deaths = 0; }
  else if (attempt?.ticks) endAttempt('aborted');
  freshPage();
  message = 'Try again.'; refresh();
}
function refreshRecap() {
  $('ending-actions').hidden = !recap;
  $('page-footer').hidden = !!recap;
  const paper = $('paper-wrap');
  if (!recap) { delete paper.dataset.ending; return; }
  const { time, intro, replayEnd, contact, total } = recap;
  const finished = time >= total;
  const playbackTime = time - intro;
  paper.dataset.view = playbackTime < 0 ? 'stack' : 'light';
  const runs = recap.runs.length, deaths = recap.runs.filter(run => run.stain).length;
  paper.dataset.ending = runs > 1 && time >= contact ? 'bound' : 'loose';
  const splats = `${deaths} ink splat${deaths === 1 ? '' : 's'}`;
  const result = runs === 1 ? 'First try! 1 run replayed' : `${runs} runs layered together`;
  const playing = runs === 1 ? 'Replaying your run.' : `Playing ${runs} runs together on transparent sheets.`;
  const ending = time < replayEnd ? ' Finishing the handwriting…' : finished ? '' : ' Finishing the page…';
  $('replay-status').textContent = playbackTime < 0 ? `Page complete in ${runs === 1 ? 'one try' : `${runs} tries`}.`
    : playbackTime < recap.playDuration ? playing : `${result} · ${splats} revealed.${ending}`;
  if (time >= replayEnd && skipEnding.matches(':focus-visible')) recap.focusReplay = true;
  watchEnding.hidden = !finished;
  retryLevel.hidden = !finished || !!replayReturn;
  skipEnding.hidden = playbackTime < 0 || time >= replayEnd;
  if (finished && recap.focusReplay) {
    recap.focusReplay = false;
    watchEnding.focus({ preventScroll: true });
  }
  updateEndingFocus();
}
function placeEndingButtons() {
  if (!recap) return;
  recap.layout = endingLayout(recap.level, canvas.clientWidth);
  const { width, height, actions } = recap.layout;
  for (const button of endingButtons) {
    const { x, y, w, h } = actions[button.id];
    Object.assign(button.style, {
      left: `${x / width * 100}%`, top: `${y / height * 100}%`,
      width: `${w / width * 100}%`, height: `${h / height * 100}%`,
    });
  }
  invalidate();
}
function updateEndingFocus() {
  if (!recap) return;
  const visible = endingButtons.filter(button => !button.hidden);
  const target = visible.find(button => button.matches(':focus-visible'))
    ?? (canHover.matches ? visible.find(button => button.matches(':hover')) : undefined);
  const focused = target?.id;
  if (focused === recap.focused) return;
  recap.focused = focused;
  recap.circle = reducedMotion.matches ? 1 : 0;
  invalidate();
}
function startRecap() {
  endAttempt('won');
  message = 'Page complete! All runs are on the light table.';
  showRecap(level, attempts);
}
function showRecap(page, runs) {
  const plan = planReplay(runs);
  const quiet = reducedMotion.matches;
  const intro = quiet || replayReturn ? 0 : STAMP_TIME;
  const bind = runs.length > 1 && !quiet ? STAPLE_TIME : 0;
  const replayEnd = intro + plan.duration, contact = replayEnd + bind * .51;
  const bound = replayEnd + bind, total = bound + (quiet ? 0 : WRITE_TIME);
  const beats = [intro, intro + plan.playDuration, replayEnd, contact, total];
  recap = { ...plan, level: page, runs, time: quiet && !replayReturn ? total : 0, intro, replayEnd, contact, bound, total, beats, circle: 0, holdStartFrame: !!replayReturn };
  refresh(); placeEndingButtons();
}
function openSharedReplay({ level: page, runs }) {
  replayReturn ??= { mode, recap, discardedHidden: discarded.hidden };
  mode = 'play'; discarded.hidden = true; keys.clear();
  showRecap(page, runs);
}
function closeSharedReplay() {
  if (!replayReturn) return;
  ({ mode, recap } = replayReturn);
  discarded.hidden = replayReturn.discardedHidden;
  replayReturn = null; keys.clear();
  refresh(); placeEndingButtons(); $('open-replay').focus({ preventScroll: true });
}
function drawRecap() {
  const { level: page, runs, time, intro, replayEnd, bound, total, layout, focused, circle } = recap;
  const progress = (start, end) => time >= end ? 1 : time <= start ? 0 : (time - start) / (end - start);
  const stamp = progress(0, intro);
  const staple = runs.length > 1 ? progress(replayEnd, bound) : 0;
  const actions = [];
  if (time >= bound) {
    const writing = total - bound;
    actions.push([watchEnding.id, progress(bound, bound + .68 * writing)]);
    if (!replayReturn) actions.push([retryLevel.id, progress(bound + .32 * writing, total)]);
  } else if (time >= intro && time < replayEnd) {
    actions.push([skipEnding.id, progress(intro, Math.min(replayEnd, intro + SKIP_WRITE_TIME))]);
  }
  drawPage(ctx, page, {
    mode, game, recap: time >= intro ? replayFrame(runs, time - intro, recap) : null,
    animationTime: reducedMotion.matches ? 0 : Math.max(0, time - intro),
    ending: { layout, stamp, staple, actions, focused, circle, tries: runs.length },
  });
}
watchEnding.addEventListener('click', () => {
  if (!recap) return;
  const transferFocus = watchEnding.matches(':focus-visible');
  recap.holdStartFrame = true;
  recap.time = recap.intro; refreshRecap(); invalidate();
  if (transferFocus) skipEnding.focus({ preventScroll: true });
});
function showFinalSheet() {
  if (!recap || skipEnding.hidden) return;
  recap.time = recap.replayEnd; refreshRecap(); invalidate();
}
skipEnding.addEventListener('click', showFinalSheet);
retryLevel.addEventListener('click', retry);
for (const button of endingButtons) {
  for (const event of ['pointerenter', 'pointerleave', 'focus', 'blur']) {
    button.addEventListener(event, () => queueMicrotask(updateEndingFocus));
  }
}
window.addEventListener('resize', placeEndingButtons);
$('play-mode').addEventListener('click', enterPlay); $('edit-mode').addEventListener('click', exitPlay); $('retry').addEventListener('click', () => { retry(); $('retry').blur(); });
const bindings = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'jump', KeyW: 'jump', Space: 'jump' };
const toolShortcuts = { KeyV: 'select', KeyT: 'trigger', KeyE: 'erase' };
const nudges = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const layerSteps = { BracketRight: 1, BracketLeft: -1 };
window.addEventListener('keydown', event => {
  if (event.defaultPrevented || codeDialog.open || replayDialog.open || deleteDialog.open) return;
  if (typing(event.target)) {
    if (event.code !== 'Escape' || !$('trigger-settings').contains(event.target) && tool !== 'trigger') return;
    event.target.blur();
  }
  const browserModifier = event.metaKey || event.ctrlKey || event.altKey;
  if (mode === 'play') {
    if (browserModifier) return;
    if (!recap && bindings[event.code]) { event.preventDefault(); keys.add(event.code); }
    if (recap && event.target === document.body && (event.code === 'Space' || event.code === 'Enter')) {
      event.preventDefault();
      if (!event.repeat) showFinalSheet();
    }
    if (event.code === 'KeyR' && !event.repeat && !replayReturn) { event.preventDefault(); retry(); }
    if (event.code === 'Escape') exitPlay(); return;
  }
  if (event.code === 'Escape') {
    if (tool === 'trigger' && gesture) {
      const pointer = gesture.pointer;
      gesture = null; drag = null; marquee = null;
      if (canvas.hasPointerCapture(pointer)) canvas.releasePointerCapture(pointer);
    }
    clearSelection(); refresh(); return;
  }
  if ((event.metaKey || event.ctrlKey) && event.code === 'KeyZ') { event.preventDefault(); event.shiftKey ? restoreHistory(redo, undo) : restoreHistory(undo, redo); return; }
  if ((event.metaKey || event.ctrlKey) && event.code === 'KeyY') { event.preventDefault(); restoreHistory(redo, undo); return; }
  if ((event.metaKey || event.ctrlKey) && event.code === 'KeyA' && !event.shiftKey && !event.altKey) {
    event.preventDefault();
    if (!gesture && !fileBusy) {
      selectLayerItems(layerItems(layerById(level, activeLayer)));
      refresh();
    }
    return;
  }
  if ((event.metaKey || event.ctrlKey) && !event.altKey && layerSteps[event.code]) {
    // Without this, the browser would go back or forward in its history.
    event.preventDefault();
    if (mode !== 'edit' || !selection.size) return;
    const step = layerSteps[event.code];
    // At the top or bottom, the single step reports why nothing moved.
    moveSelectionLayer((event.shiftKey && layerShift(level, selection, step > 0 ? 'front' : 'back')) || step);
    return;
  }
  if (browserModifier) return;
  if (nudges[event.code] && selection.size && !gesture) {
    event.preventDefault(); moveSelected(...nudges[event.code]); return;
  }
  if (event.code === 'Delete' || event.code === 'Backspace') { if (mode === 'edit' && selection.size) { event.preventDefault(); deleteSelection(); } }
  if (toolShortcuts[event.code]) { event.preventDefault(); setTool(toolShortcuts[event.code]); }
  if (mode === 'edit' && event.code === 'KeyG' && !event.repeat) { event.preventDefault(); groupSelection(); }
  if (mode === 'edit' && event.code === 'KeyR' && !event.repeat) { event.preventDefault(); rotateTiles(); }
  const brushButton = paletteKeys.get(event.key.toLowerCase());
  if (mode === 'edit' && brushButton) {
    event.preventDefault();
    brushButton.click();
  }
});
window.addEventListener('keyup', event => keys.delete(event.code)); window.addEventListener('blur', () => keys.clear());
// The touch buttons follow the input in use: a touch shows them, and a game key or controller hides them.
const touchInput = on => document.body.classList.toggle('touch-input', on);
touchInput(matchMedia('(pointer:coarse)').matches);
window.addEventListener('pointerdown', event => { if (event.pointerType === 'touch') touchInput(true); }, true);
window.addEventListener('keydown', event => { if (bindings[event.code] && !typing(event.target)) touchInput(false); });
for (const button of document.querySelectorAll('[data-input]')) {
  const input = button.dataset.input;
  button.addEventListener('pointerdown', event => { event.preventDefault(); button.setPointerCapture(event.pointerId); keys.add(input); });
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(name, () => keys.delete(input));
}
function input() {
  let pad; try { pad = navigator.getGamepads?.()[0]; } catch { /* Some WebViews deny gamepad access. */ }
  const axis = pad?.axes[0] || 0, result = { left: axis < -.3 || !!pad?.buttons[14]?.pressed, right: axis > .3 || !!pad?.buttons[15]?.pressed, jump: !!pad?.buttons[0]?.pressed };
  if (result.left || result.right || result.jump) touchInput(false);
  for (const key of keys) result[bindings[key] || key] = true;
  return result;
}
let last = performance.now(), accumulator = 0;
function discardPage() {
  discarded.width = canvas.width; discarded.height = canvas.height;
  discarded.getContext('2d').drawImage(canvas, 0, 0); discarded.hidden = false;
  tear = { phase: 'paper', time: 0 };
}
function animateTear(elapsed) {
  tear.time += elapsed;
  if (tear.phase === 'splash') {
    drawPage(ctx, level, { mode, game, deathStain: tear.stain });
    if (tear.time < SPLASH_TIME) return;
    if (reducedMotion.matches) { tear = null; freshPage(); setMessage('Fresh page. Try again.'); }
    else { discardPage(); freshPage(); }
  } else if (tear.time >= TEAR_TIME) { discarded.hidden = true; tear = null; setMessage('Fresh page. Try again.'); }
  drawPage(ctx, level, { mode, game });
}
function frame(now) {
  const elapsed = Math.min(.08, Math.max(0, (now - last) / 1000)); last = now;
  if (mode === 'play') {
    if (recap) {
      const circling = recap.focused && recap.circle < 1;
      if (recap.time < recap.total || circling || dirty) {
        const previous = recap.time;
        const next = recap.holdStartFrame ? previous : Math.min(recap.total, previous + elapsed);
        recap.holdStartFrame = false;
        recap.time = previous < recap.intro && next >= recap.intro ? recap.intro : next;
        if (recap.beats.some(boundary => previous < boundary && recap.time >= boundary)) refreshRecap();
        if (circling) recap.circle = Math.min(1, recap.circle + elapsed / CIRCLE_TIME);
        drawRecap();
        dirty = false;
      }
    } else if (tear && !replayDialog.open) animateTear(elapsed);
    else if (!tear && game?.status === 'playing' && !replayDialog.open) {
      accumulator += elapsed; const current = input();
      const remainingBefore = game.coinsRemaining.size;
      const events = [];
      while (accumulator >= STEP && game.status === 'playing') {
        stepGame(game, current);
        recordAttempt(attempt, game);
        if (motionDebug) events.push(...game.events);
        accumulator -= STEP;
      }
      if (events.length) logMotionEvents(events);
      if (game.coinsRemaining.size !== remainingBefore) {
        refreshCoinProgress();
        if (!game.coinsRemaining.size && game.status === 'playing') setMessage('Door unlocked.');
      }
      if (game.status === 'dead') {
        deaths++; tear = { phase: 'splash', time: 0, stain: endAttempt('dead').stain };
        $('deaths').textContent = deaths; setMessage(game.reason);
      } else if (game.status === 'won') startRecap();
      if (recap) drawRecap();
      else drawPage(ctx, level, { mode, game, deathStain: tear?.stain, animationTime: reducedMotion.matches ? 0 : now / 1000 });
    }
  } else {
    accumulator = 0;
    if (dirty) {
      const trigger = currentTrigger(), movement = activeMovement(trigger), baseline = movementBaseline(trigger, movement);
      const triggerTool = tool === 'trigger';
      const draggingTargets = !!(drag && gesture?.connect);
      const preview = !movement ? [] : studio && clipId === null && !draggingTargets ? movements(trigger) : [movement];
      const drawingLayer = layerById(level, activeLayer);
      const brushPreview = mode === 'edit' && tool === 'paint' && hover &&
        validPlacement(level, hover.x, hover.y, brush) && !matchesBrush(occupied(drawingLayer, hover.x, hover.y), brush)
        ? { ...hover, type: brush } : null;
      const hoveredTile = triggerTool && movement && hover && !gesture ? pick(hover.x, hover.y)?.tile : null;
      let connectionOutline;
      if (hoveredTile && isMovable(hoveredTile.type)) {
        const connected = new Set(movement.targets.map(target => target.id));
        const key = objectKey(hoveredTile.group);
        const moving = selection.has(key) ? selection : new Set([key]);
        const groups = new Set(selectedObjects(level, moving)
          .filter(tile => isMovable(tile.type) && !connected.has(tile.id)).map(tile => tile.group));
        if (groups.size) {
          const atPointer = tile => tile.x === hover.x && tile.y === hover.y;
          const end = destination(movement, hoveredTile, baseline);
          const position = atPointer(hoveredTile) ? tile => tile : atPointer(end)
            ? tile => destination(movement, tile, baseline) : tile => baseline?.get(tile.id) ?? tile;
          connectionOutline = { groups, position };
        }
      }
      drawPage(ctx, level, {
        mode, hidden: hiddenInView(), activeLayer, layerView, selected: selection, view: canvasView,
        trigger, triggerTool, movement, baseline, drag, draggingTargets, hover, connectionOutline, marquee,
        brushPreview, inTheWay,
        paths: drag && !draggingTargets ? [] : preview.map(path => ({
          movement: path, baseline: path === movement ? baseline : movementBaseline(trigger, path),
        })),
      });
      dirty = false;
    }
  }
  requestAnimationFrame(frame);
}
if (studio) {
  document.body.classList.add('studio'); $('edition').textContent = 'THE NOTEBOOK / MOTION STUDIO';
  $('game-link').href = '?studio=1&play=1'; $('editor-link').href = '?studio=1';
  $('studio-switch').href = '?'; $('studio-switch').textContent = '← Classic editor'; $('selection-number').textContent = '04';
  const first = triggers(level)[0]; if (first && !standalone) selectSequence(first);
}
if (standalone) {
  document.body.classList.add('standalone');
  $('edition').hidden = true;
  $('editor-link').hidden = false;
  enterPlay();
} else { updateCodeSize(); refresh(); }
document.fonts?.ready.then(invalidate); requestAnimationFrame(frame);
