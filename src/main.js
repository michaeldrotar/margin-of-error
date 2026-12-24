import '@fontsource/caveat/latin-700.css';
import './style.css';
import './tear.css';
import {
  TYPES, TYPE_NAMES, MAX_DIMENSION, MAX_ITEM_NAME, MAX_LAYERS, MAX_PAGE_NOTE, emptyLevel, cloneLevel, nextId, addLayer,
  layerById, triggers, occupied, objectKey, triggerKey, triggerItemKey, cellKey, findObject,
  isMovable, brushType, canRotateTile, rotation, turnTile, paintObject, paintTrigger, extendTrigger, eraseCell, removeSelection, moveSelection, selectedObjects, layerShift, moveSelectionLayers,
  findTrigger, destination, moveDestinations, connectSelection, validDestination, validPlacement, MIN_SPEED, MAX_SPEED, playabilityIssues, triggerConflicts,
  targetSpeed, layerSummary,
} from './level.js';
import { validateLevel, stringifyLevel, gameplayText, parseLevel, toWire, fromWire, encodeLevel, decodeLevel, encodeLevelCode, decodeLevelCode, MAX_COMPRESSED, MAX_CODE_LENGTH } from './format.js';
import { layerItems, namedItems, newestFirst, box, itemsInBox, groupingAction, regroup, mergePaintedGroups, copyItems, pasteItems } from './selection.js';
import { copyLevel } from './copy.js';
import { startGame, stepGame, STEP } from './engine.js';
import { createCueSheet } from './cues.js';
import { beforeStep, openStage, waking, watchStep } from './stage.js';
import { CELL, drawPage, drawBrushIcon, drawLayerThumbnail, endingLayout, sheetTint } from './draw.js';
import { drawEnding, planEnding, progress } from './ending.js';
import { MAX_SPLAT, beginAttempt, recordAttempt, finishAttempt } from './replay.js';
import { decodeReplay, encodeReplay, isReplayText, MAX_REPLAY_FILE, REPLAY_EXTENSION, replayLink } from './replay-format.js';
import { inEditor, mapAt, pageAt, starterAt } from './routes.js';
import { cloudReady, loadMap, mapLink, playerLink } from './cloud.js';
import { openReplayText, uploadReplay } from './online-replays.js';
import { lastPlayer, linkOwnPage, showAccount, signIn } from './session.js';
import { createSync, placeholder, unsaved } from './sync.js';
import { openPad } from './pad.js';
import { sampleLevel, starterLevel } from './starters.js';
import { finishLevel } from './progress.js';
import { gamepad, watchPad } from './gamepad.js';
import { drew, endTry, failed, playTested, startLevel, startLevelAgain, step, track, used, usedController, whenLeaving } from './analytics.js';

const $ = id => document.getElementById(id);
const canvas = $('page'), ctx = canvas.getContext('2d');
const pageNote = $('page-note');
pageNote.maxLength = MAX_PAGE_NOTE;
const discarded = $('discarded-page'), reducedMotion = matchMedia('(prefers-reduced-motion: reduce)'), canHover = matchMedia('(hover: hover)');
const SPLASH_TIME = .17, TEAR_TIME = .28;
const SKIP_WRITE_TIME = .09, CIRCLE_TIME = .21;
const skipEnding = $('skip-replay'), watchEnding = $('watch-replay'), retryLevel = $('retry-level'), openMap = $('open-map');
const endingButtons = [skipEnding, watchEnding, retryLevel, openMap];
const params = new URLSearchParams(location.search);
const standalone = !inEditor(location), replayPage = pageAt(location) === 'replay';
if (standalone) document.body.classList.add('playing', 'standalone');
// The starter level that this address plays.
let starter = starterAt(location);
const DRAFT = 'margin-of-error:page:v1';
const NOTEBOOK = 'margin-of-error:notebook:v1';
// The last player to sign in on this device. Their pages show right away, while sign-in is still loading.
let account = standalone ? null : lastPlayer();
let sync = null, cloud = null, player = null;
const removed = new Set();
const notebook = standalone ? null : openNotebook();
// A player's own map opens as their page, ready to edit.
if (notebook && findOwnPage(notebook.pages) >= 0) {
  notebook.active = findOwnPage(notebook.pages);
  history.replaceState(null, '', '/editor');
}
const sharedMap = mapAt(location) ? await openSharedMap() : null;
// Someone else's map in the editor can be looked at and played, but not changed or saved.
const viewing = !!sharedMap && !standalone;
const keys = new Set(), brushDirections = new Map();
const { pages, active } = standalone || viewing ? { pages: [pageDraft(sharedMap?.level ?? (starter ? starterLevel(starter) : sampleLevel()), sharedMap && { id: sharedMap.page })], active: 0 } : notebook;
let pageIndex = active;
let { level, activeLayer, undo, redo } = pages[pageIndex];
let tool = viewing ? 'select' : 'paint', brush = TYPES.BLOCK, mode = 'edit', selection = new Set(), layerView = 'stack';
let triggerId = null, gesture = null, drag = null, hover = null, game = null, stage, deaths = 0, dirty = true;
let marquee = null, layerDrag = null, itemDrag = null, layerRangeAnchor = null, treeRevision = 0, renderedTree = -1;
let clickedTrigger = null;
let canvasView = { x: 0, y: 0, width: level.width, height: level.height };
let attempt = null, attempts = [], tear = null, recap = null, replayReturn = null;
let preview = null;
let sidePanel = 'layers';
let message = viewing ? 'Select anything to see how it works, or play-test the page.' : 'Draw a group, select it, or play-test the page.', fileBusy = false;
let inTheWay = [];

function loadDraft() {
  try { const saved = localStorage.getItem(DRAFT); if (saved) return parseLevel(saved); }
  catch { /* An unsupported or damaged local draft leaves the example available. */ }
  return sampleLevel();
}

async function openSharedMap() {
  try {
    const map = await loadMap(mapAt(location));
    if (map) return map;
  } catch { /* The gallery says that the map didn't open. */ }
  location.replace('/maps?missing=1');
  return new Promise(() => {});
}

function findOwnPage(pages) { return pages.findIndex(({ cloud }) => cloud && cloud.id === mapAt(location)); }

// `beaten` holds the gameplay of each version that the player has beaten, so that undoing back to one counts.
function pageDraft(level, cloud, beaten) {
  const activeLayer = level.layers.find(layer => layer.name === 'Graphite')?.id ?? level.layers[0].id;
  return { level, activeLayer, undo: [], redo: [], beaten: new Set(beaten ? [gameplayText(level)] : []), ...(cloud && { cloud }) };
}

// Guests have one notebook on the device, and so does each account that has signed in here.
function notebookKey() { return account ? `${NOTEBOOK}:${account}` : NOTEBOOK; }

function readNotebook(key) {
  const pages = [];
  let active = 0, removed = [];
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    removed = saved?.removed ?? [];
    for (const [index, wire] of saved?.pages?.entries() ?? []) {
      try {
        const level = fromWire(wire), known = saved.cloud?.[index];
        const page = pageDraft(level, known && { ...known, text: known.text === undefined ? stringifyLevel(level) : null, known: known.revision > 0 }, saved.beaten?.[index]);
        if (index === saved.active) active = pages.length;
        pages.push(page);
      } catch { /* Keep the other valid pages available. */ }
    }
  } catch { /* A notebook that cannot be read counts as empty. */ }
  return { pages, active, removed };
}

function openNotebook() {
  const notebook = readNotebook(notebookKey());
  removed.clear();
  for (const id of notebook.removed) removed.add(id);
  if (account) for (const page of notebook.pages) page.cloud ??= unsaved();
  if (!notebook.pages.length) notebook.pages.push(account ? emptyAccountPage() : pageDraft(loadDraft()));
  return notebook;
}

function emptyAccountPage() {
  const level = blankPage();
  return pageDraft(level, placeholder(stringifyLevel(level)));
}

function syncPage() {
  Object.assign(pages[pageIndex], { level, activeLayer });
}

function storeDraft() {
  storeNotebook();
  sync?.edited();
}
// `text: null` marks a page with changes that the account doesn't have yet.
function storeNotebook() {
  if (viewing) return false;
  syncPage();
  return storePages(pages, pageIndex);
}
function storePages(pages, active) {
  const cloud = account && {
    cloud: pages.map(({ level, cloud: { id, revision, beaten, text, placeholder } }) => ({ id, revision, beaten, placeholder, ...(text !== stringifyLevel(level) && { text: null }) })),
    removed: [...removed],
  };
  return writeNotebook(notebookKey(), pages, { active, ...cloud });
}
function writeNotebook(key, pages, details) {
  try { localStorage.setItem(key, JSON.stringify({ pages: pages.map(page => toWire(page.level)), beaten: pages.map(isBeaten), ...details })); return true; }
  catch { message = 'Could not save the notebook on this device. Export your page to keep it.'; return false; }
}
function levelOf(page) { return page === activePage() ? level : page.level; }
function textOf(page) { return stringifyLevel(levelOf(page)); }
function isBeaten(page) {
  const gameplay = gameplayText(levelOf(page));
  if (page.cloud?.beaten && page.cloud.text === textOf(page)) page.beaten.add(gameplay);
  return page.beaten.has(gameplay);
}
function canEdit() { return mode === 'edit' && !viewing; }
function setMessage(text) { message = text; $('message').textContent = text; }
function invalidate() { dirty = true; }
function currentTrigger() { return triggerId === null ? null : findTrigger(level, triggerId); }
function selectedTrigger() {
  if (selection.size !== 1) return null;
  const chosen = triggers(level).filter(trigger => selection.has(triggerItemKey(trigger)));
  return chosen.length === 1 ? chosen[0] : null;
}
function setActiveTrigger(trigger) { triggerId = trigger?.id ?? null; }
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
      for (const trigger of layer.triggers) for (const target of trigger.targets) include(target);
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
function recordChange(before, text) {
  if (JSON.stringify(before) === JSON.stringify(level)) return false;
  undo.push(before); if (undo.length > 80) undo.shift(); redo.length = 0;
  if (text) message = text;
  treeRevision++;
  storeDraft(); updateCodeSize(); refresh(); return true;
}
function change(action, resultMessage) {
  if (viewing) return false;
  const before = cloneLevel(level); action(); return recordChange(before, resultMessage);
}
function restoreHistory(source, target) {
  if (!source.length || mode === 'play') return;
  const previousTriggerId = triggerId, selected = [...selection], previousTool = tool;
  used('undo');
  target.push(cloneLevel(level)); level = source.pop(); resetSelection(); validLayer();
  const trigger = findTrigger(level, previousTriggerId);
  if (trigger) {
    tool = previousTool;
    setActiveTrigger(trigger);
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

function appendPage(next, text, beaten) {
  pages.push(pageDraft(next, account && unsaved(), beaten));
  showPage(pages.length - 1, text);
}

function blankPage() { return emptyLevel(32, 18, 'Untitled page', ['Layer 1']); }

function addPage() {
  if (mode !== 'edit' || fileBusy || gesture) return;
  used('add page');
  appendPage(blankPage(), 'Blank page. Draw a floor, place the ink blob and a door.');
}

// A new page of the player's own, made from a level that is theirs or someone else's. `pages` is where it goes.
function copyPage(source, pages, beaten) {
  return pageDraft(copyLevel(source, pages.map(page => levelOf(page).name)), account && unsaved(), beaten);
}

function duplicatePage() {
  if (mode !== 'edit' || fileBusy || gesture) return;
  const { name } = level, index = pageIndex + 1;
  used('duplicate page');
  pages.splice(index, 0, copyPage(level, pages, isBeaten(activePage())));
  showPage(index, `Duplicated ${name}.`);
}

// Opens the built-in page next to the others, or the untouched copy that is already there.
function openExample() {
  const example = sampleLevel(), text = stringifyLevel(example), index = pages.findIndex(page => stringifyLevel(page.level) === text);
  if (index < 0) appendPage(example); else showPage(index);
}

function deletePage() {
  if (mode !== 'edit' || fileBusy || gesture) return;
  const { name } = level, [{ cloud }] = pages.splice(pageIndex, 1);
  if (cloud) removed.add(cloud.id);
  if (!pages.length) pages.push(account ? emptyAccountPage() : pageDraft(blankPage()));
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
          { label: 'Duplicate page', action: duplicatePage },
          { label: 'Delete page…', action: confirmDeletePage, danger: true },
        ]);
      });
      list.append(button);
    }
    button.title = index === pageIndex ? level.name : page.level.name;
    if (button.textContent !== button.title) button.textContent = button.title;
    button.classList.toggle('published', !!published(page));
    button.setAttribute('aria-pressed', String(index === pageIndex));
    button.disabled = mode !== 'edit' || fileBusy;
  }
  while (list.children.length > pages.length) list.lastElementChild.remove();
  $('add-page').disabled = mode !== 'edit' || fileBusy;
  refreshDevicePages();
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
  button.addEventListener('pointerenter', () => {
    const start = performance.now(), type = () => brushDirections.get(value) ?? value;
    const animate = now => {
      const over = button.matches(':hover');
      drawBrushIcon(icon, type(), over ? Math.max(0, now - start) / 1000 : undefined);
      if (over) requestAnimationFrame(animate);
    };
    if (canHover.matches && !reducedMotion.matches) requestAnimationFrame(animate);
  });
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
  if (viewing) return;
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
  used('reorder layers');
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
    select.title = viewing ? '' : 'Double-click to rename. Drag to reorder. Right-click for more.';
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
      if (!canEdit()) return;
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
      button.title = viewing ? `${itemName} · ${suffix}` : `${itemName} · ${suffix}. ${singleTrigger ? 'Double-click for the Trigger tool. F2 to rename.' : 'Double-click to rename.'} Right-click for more.`;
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
        if (!canEdit()) return;
        activeLayer = layer.id;
        showSelectionMenu(event, item.key);
      });
      attachItemDrag(child, item, layer.id);
      button.append(title, count);
      child.append(button);
      children.append(child);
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
    row.draggable = canEdit() && !row.querySelector('input');
    select.setAttribute('aria-pressed', String(localItems.length > 0 && localItems.every(item => selection.has(item.key))));
    for (const { item, button, child } of childRows) {
      child.draggable = canEdit() && !child.querySelector('input');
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
  used('group');
  change(() => { selection = regroup(level, chosen); updateActiveTrigger(); }, action === 'Group' ? 'Selection grouped.' : 'Selection ungrouped.');
}

function rotateTiles() {
  if (mode !== 'edit') return;
  used('rotate');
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

function inspectorText(parent, text) { const p = document.createElement('p'); p.textContent = text; parent.append(p); }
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
  used(field === 'speed' ? 'speed' : 'offset');
  return change(() => {
    for (const { target } of connection.tiles) Object.assign(target, edited.get(target.id));
  }, 'Connection updated.');
}

function selectConnectionItem(item) {
  selection = new Set([item.key]);
  layerRangeAnchor = null; tool = 'trigger';
  if (layerView === 'solo' && !item.layers.has(activeLayer)) activeLayer = item.owner;
}

// The item highlighted in an open Add connection list.
let suggestedKey = null;
const cueSheet = createCueSheet({
  locked: viewing,
  focusTrigger, editConnection, preview: startPreview,
  highlightItem(key) { suggestedKey = key; invalidate(); },
  setRepeat(trigger, repeat) {
    used('repeatable');
    change(() => { trigger.repeat = repeat; }, repeat ? 'Trigger repeats each time a cell is entered.' : 'Trigger fires once per attempt.');
  },
  connect(trigger, key) {
    used('connect');
    setActiveTrigger(trigger);
    selectConnectionItem(editorItems().find(item => item.key === key));
    change(() => connectSelection(level, trigger, selection), 'Connection added. Drag it on the page to set where it goes.');
  },
  disconnect(id, { tiles }) {
    const trigger = findTrigger(level, id), ids = new Set(tiles.map(({ target }) => target.id));
    change(() => { trigger.targets = trigger.targets.filter(target => !ids.has(target.id)); }, 'Connection removed.');
  },
});

const PREVIEW_LEAD = .3, PREVIEW_HOLD = .5;
// Plays everything a trigger moves on the authored page. Any click, key press or edit returns to editing.
function startPreview(trigger) {
  used('preview');
  const moves = new Map(trigger.targets.map(target => {
    const { x, y } = findObject(level, target.id);
    return [target.id, { x, y, target, duration: Math.hypot(target.x - x, target.y - y) / targetSpeed(trigger, target) }];
  }));
  preview = { trigger, moves, start: null, duration: Math.max(...Array.from(moves.values(), move => move.duration)) };
}
function stopPreview() {
  if (!preview) return;
  cueSheet.playhead(preview.trigger.id, null);
  preview = null;
  invalidate();
}
function previewLevel(now) {
  preview.start ??= now;
  const elapsed = (now - preview.start) / 1000 - PREVIEW_LEAD;
  if (elapsed > preview.duration + PREVIEW_HOLD) { stopPreview(); return level; }
  cueSheet.playhead(preview.trigger.id, Math.max(0, elapsed));
  const place = object => {
    const move = preview.moves.get(object.id);
    if (!move?.duration) return object;
    const progress = Math.min(1, Math.max(0, elapsed) / move.duration), wake = reducedMotion.matches ? 0 : waking(Math.max(0, elapsed));
    return { ...object, home: object, wake, x: move.x + (move.target.x - move.x) * progress, y: move.y + (move.target.y - move.y) * progress };
  };
  return { ...level, layers: level.layers.map(layer => ({ ...layer, objects: layer.objects.map(place) })) };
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
function refresh() {
  stopPreview();
  const playing = mode === 'play', page = recap?.level ?? level;
  validLayer(); resizeCanvas(page);
  const layer = layerById(level, activeLayer);
  if (layerView === 'solo') {
    const onSheet = new Set(layerItems(layer).map(item => item.key));
    selection = new Set([...selection].filter(key => onSheet.has(key)));
  }
  const trigger = currentTrigger();
  document.body.classList.toggle('playing', playing);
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
  $('share-replay').hidden = !recap; $('close-replay').hidden = !replayReturn || replayPage; $('play-replay-map').hidden = !replayReturn || !standalone;
  $('play-mode').textContent = mode === 'play' ? '▶ Playing' : '▶ Play test';
  const issues = playabilityIssues(level), conflicts = triggerConflicts(level);
  $('play-mode').disabled = issues.length > 0;
  $('warnings').textContent = mode === 'play' ? '' : [...issues, ...(conflicts.length ? [`${conflicts.length} conflicting target assignment${conflicts.length === 1 ? '' : 's'}. Top layer wins.`] : []), ...(triggers(level).some(t => !t.targets.length) ? ['Some triggers have no targets.'] : [])].join(' ');
  $('play-stats').hidden = !playing; $('touch').hidden = !playing || !!recap; $('deaths').textContent = deaths;
  refreshCoinProgress();
  $('action-bar').hidden = playing;
  $('paper-wrap').dataset.view = playing ? (recap ? 'light' : 'stack') : layerView;
  for (const button of document.querySelectorAll('[data-layer-view]')) button.setAttribute('aria-pressed', String(button.dataset.layerView === layerView));
  $('layer-section').hidden = sidePanel !== 'layers';
  $('page-section').hidden = sidePanel !== 'pages';
  $('active-layer-label').hidden = playing; $('active-layer-label').textContent = `Draw on ${layer.name}`;
  for (const button of document.querySelectorAll('[data-side-panel]')) {
    const active = button.dataset.sidePanel === sidePanel;
    button.setAttribute('aria-selected', String(active));
    button.tabIndex = active ? 0 : -1;
  }
  $('coords').textContent = `${level.width} × ${level.height}`;
  $('message').textContent = message;
  $('undo').disabled = !undo.length || mode === 'play'; $('redo').disabled = !redo.length || mode === 'play';
  $('copy-items').disabled = !selection.size || mode !== 'edit';
  $('paste-items').disabled = mode !== 'edit';
  const hints = viewing ? {
    select: 'Click an item or drag a box to select. Alt/Option-click to cycle through overlaps.',
    trigger: trigger ? 'Arrows show where this trigger moves things. Click another trigger to switch, or click empty space to return to Select.' : 'Click a trigger to see what it moves.',
  } : {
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
  for (const id of ['import', 'export', 'map-codes']) $(id).disabled = fileBusy;
  if (!playing) {
    refreshLayers(trigger);
    cueSheet.render(level, editorItems(), triggerId, selection);
    refreshInspector();
    if (sidePanel === 'pages') refreshPages();
    const action = groupingAction(selectedItems());
    $('group-action').textContent = action || 'Group';
    $('group-items').disabled = mode !== 'edit' || !action;
    $('rotate-tiles').disabled = mode !== 'edit' || !(tool === 'paint' && canRotateTile(brush)) && !selectedObjects(level, selection).some(tile => canRotateTile(tile.type));
  }
  refreshRecap();
  invalidate();
  refreshSharing();
}

function focusTrigger(id, itemKey) {
  if (mode !== 'edit' || fileBusy || gesture) return;
  const trigger = findTrigger(level, id); if (!trigger) return;
  const item = itemKey && editorItems().find(candidate => candidate.key === itemKey);
  setActiveTrigger(trigger);
  if (item) selectConnectionItem(item);
  else {
    activeLayer = level.layers.find(layer => layer.triggers.includes(trigger)).id;
    selection = new Set([triggerItemKey(trigger)]);
    tool = 'trigger'; layerRangeAnchor = null;
  }
  refresh();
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
  if (!selection.size || !canEdit() || gesture) return;
  const before = cloneLevel(level), result = moveSelectionLayers(level, selection, shift);
  if (result?.moved) {
    used('move between layers');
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
for (const type of ['pointerdown', 'keydown']) window.addEventListener(type, () => { clearMoveError(); stopPreview(); }, true);
function setTool(next) {
  if (mode !== 'edit' || gesture || viewing && next === 'erase') return;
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
for (const b of document.querySelectorAll('[data-layer-view]')) b.addEventListener('click', () => { layerView = b.dataset.layerView; used(`${layerView} view`); refresh(); });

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
  const trigger = tool === 'trigger' ? currentTrigger() : null;
  if (trigger) {
    if (layerView === 'solo' && trigger.cells.some(cell => cell.x === x && cell.y === y)) {
      const layer = level.layers.find(layer => layer.triggers.includes(trigger));
      if (layer.id !== activeLayer) authored.unshift({ key: triggerItemKey(trigger), layer: layer.id, trigger });
    }
    const targets = new Map(trigger.targets.map(target => [target.id, target]));
    if (authored[0]?.trigger) add(authored[0]);
    for (const layer of layers) for (const object of [...layer.objects].reverse()) {
      const end = targets.get(object.id);
      if (end?.x === x && end.y === y) add({ key: objectKey(object.group), layer: layer.id, tile: object, offset: { x: 0, y: 0 } });
    }
    for (const hit of authored) {
      const end = targets.get(hit.tile?.id);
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
  if (!canEdit() || gesture) return;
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
      drag = !viewing && (dx || dy) ? { x: dx + (offset?.x ?? 0), y: dy + (offset?.y ?? 0) } : null;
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
    const trigger = tool === 'trigger' ? currentTrigger() : null;
    const hidden = hiddenInView();
    const chosen = itemsInBox(level, area, hidden, undefined, tool === 'trigger');
    if (trigger) for (const key of itemsInBox(level, area, hidden, tile => destination(trigger, tile), true)) chosen.add(key);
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
  else if (current.kind === 'paint') drew((TYPE_NAMES[current.brush] ?? 'Trigger').toLowerCase());
  else used(current.kind);
}
function moveSelected(x, y, before = cloneLevel(level), connect = tool === 'trigger') {
  if (viewing) return;
  const trigger = connect && currentTrigger();
  if (connect && (!trigger || !selectedObjects(level, selection).some(tile => isMovable(tile.type)))) return;
  const changed = trigger ? moveDestinations(level, trigger, selection, x, y) : moveSelection(level, selection, x, y);
  if (changed) { used(trigger ? 'connect' : 'move'); recordChange(before, trigger ? 'Connection destinations updated.' : 'Selection moved.'); }
  else { message = trigger ? 'That destination is too far outside the page.' : 'That space is occupied or outside the allowed area.'; refresh(); }
}
canvas.addEventListener('pointerup', event => endGesture(event)); canvas.addEventListener('pointercancel', event => endGesture(event, true));
canvas.addEventListener('lostpointercapture', event => { if (gesture) endGesture(event, true); });
canvas.addEventListener('pointerleave', () => { if (!gesture) { hover = null; invalidate(); } });

$('add-page').addEventListener('click', addPage);
const deleteDialog = $('delete-page-dialog');
function confirmDeletePage() {
  if (mode !== 'edit' || fileBusy || gesture) return;
  $('delete-page-heading').textContent = `Delete “${level.name}”?`;
  $('delete-page-help').textContent = `This page and everything on it will be erased from ${account ? 'your account' : 'this device'}.${published(pages[pageIndex]) ? ' It will leave the gallery.' : ''} You can’t undo this.${pages.length === 1 ? ' A blank page will take its place.' : ''}`;
  deleteDialog.returnValue = '';
  deleteDialog.showModal();
}
deleteDialog.addEventListener('close', () => { if (deleteDialog.returnValue === 'delete') deletePage(); });
const renamePage = name => change(() => { level.name = name; }, 'Page renamed.');
$('title').addEventListener('change', () => { const name = $('title').value.trim(); if (name) renamePage(name); else refresh(); });
pageNote.addEventListener('change', () => {
  const note = pageNote.value.trim();
  used('note');
  pageNote.value = note;
  change(() => {
    if (note) level.note = note;
    else delete level.note;
  }, 'Page note updated.');
});
$('add-layer').addEventListener('click', () => {
  used('add layer');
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

const openLevel = loaded => appendPage(loaded, `Opened ${loaded.name}.`);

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
  catch (error) { failed('open map file'); setMessage(`Could not open level: ${error.message}`); }
  finally { fileBusy = false; refresh(); }
});
$('export').addEventListener('click', async () => {
  fileBusy = true; refresh();
  try {
    const bytes = await encodeLevel(level);
    downloadFile(bytes, level.name, '.moe');
    track('shared', { what: 'map file' });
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
  catch (error) { failed('map code'); codeStatus.textContent = error.message; }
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
  track('shared', { what: 'map code' });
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
const replayExport = $('export-replay'), replayCopyLink = $('copy-replay-link');
const replayShareButtons = [replayExport, replayCopyLink];
const LONG_LINK = 2000;
const replayOpenFile = $('open-replay-file'), replayWatch = $('watch-replay-code'), replayFile = $('replay-file');
let replayDialogRevision = 0, replayBytes = null;

const currentReplayDialog = revision => replayDialog.open && revision === replayDialogRevision;

async function showReplayDialog({ share = false, text = '' } = {}) {
  if (replayDialog.open || codeDialog.open || fileBusy || gesture) return;
  const source = recap, revision = ++replayDialogRevision;
  if (share && !source) return;
  replayBytes = null;
  $('replay-dialog-title').textContent = share ? 'Share replay' : 'Open replay';
  $('replay-dialog-help').textContent = !share ? 'Paste a replay link or code, or open a .moe-replay file.'
    : canKeepOnline() ? '“Copy link” keeps this replay online and gives it a short link.' : `Send a link or the replay file.${cloudReady && !source.link && !replayReturn ? ' Sign in for a shorter link.' : ''}`;
  replayInput.value = text;
  replayInput.readOnly = share;
  replayInput.placeholder = share ? '' : 'https://… or MOE-REPLAY:…';
  for (const button of replayShareButtons) { button.hidden = !share; button.disabled = true; }
  replayOpenFile.hidden = replayWatch.hidden = share;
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
    replayInput.value = source.link ?? replayLink(bytes, location.href);
    if (!canKeepOnline()) showReplaySize();
    for (const button of replayShareButtons) button.disabled = false;
    replayShareStatus.textContent = '';
  } catch (error) { if (currentReplayDialog(revision)) replayShareStatus.textContent = error.message; }
}

function showReplaySize() {
  const size = $('replay-code-size'), { length } = replayInput.value;
  size.textContent = `${length.toLocaleString()} character link · ${replayBytes.length.toLocaleString()} bytes as a file` +
    (length > LONG_LINK ? '. Some chat apps cut off links this long, so the file is safer to send.' : '');
  size.hidden = false;
}
// Only the player's own runs are uploaded. Anyone else's keeps the link it came with.
function canKeepOnline() { return !recap.link && !replayReturn && !!lastPlayer(); }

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
  } catch (error) { failed('open replay'); if (currentReplayDialog(revision)) replayShareStatus.textContent = error.message; }
  finally {
    if (currentReplayDialog(revision)) replayOpenFile.disabled = replayWatch.disabled = replayInput.readOnly = false;
  }
}

$('open-replay').addEventListener('click', () => showReplayDialog());
$('share-replay').addEventListener('click', () => showReplayDialog({ share: true }));
$('close-replay').addEventListener('click', closeSharedReplay);
$('play-replay-map').addEventListener('click', playReplayMap);
replayOpenFile.addEventListener('click', () => replayFile.click());
replayFile.addEventListener('change', () => {
  const file = replayFile.files[0]; replayFile.value = '';
  if (file) receiveReplay(async () => {
    if (file.size > MAX_REPLAY_FILE) throw new Error('Replay exceeds the size limit.');
    return decodeReplay(await file.arrayBuffer());
  });
});
replayWatch.addEventListener('click', () => receiveReplay(() => openReplayText(replayInput.value)));
replayCopyLink.addEventListener('click', async () => {
  const revision = replayDialogRevision, source = recap;
  let problem = '';
  if (canKeepOnline()) {
    replayCopyLink.disabled = true; replayShareStatus.textContent = 'Checking and saving the replay…';
    try { source.link = await uploadReplay(replayBytes, activePage().cloud?.id); }
    catch (error) { failed('save replay'); problem = `${errorText(error)} This longer link holds the whole replay. `; }
    if (!currentReplayDialog(revision)) return;
    replayCopyLink.disabled = false;
    if (source.link) replayInput.value = source.link; else showReplaySize();
  }
  track('shared', { what: source.link ? 'replay link' : 'long replay link' });
  const copied = await copyField(replayInput);
  if (currentReplayDialog(revision)) replayShareStatus.textContent = problem + (copied ? 'Link copied.' : 'Link selected. Copy it to share.');
});
replayExport.addEventListener('click', () => {
  if (!replayBytes || !recap) return;
  track('shared', { what: 'replay file' });
  downloadFile(replayBytes, recap.level.name, REPLAY_EXTENSION);
});

function openLinkedReplay() {
  if (!replayPage) return;
  const text = location.hash || location.pathname !== '/replays' ? location.href : '';
  showReplayDialog({ text });
  if (text) receiveReplay(() => openReplayText(text));
}
window.addEventListener('hashchange', openLinkedReplay);

// Accounts. A signed-in player's pages live in their own notebook, which stays the same as their account.
const published = page => player?.maps.find(({ page: id, live }) => live && id === page.cloud?.id);
function activePage() { return pages[pageIndex]; }
const errorText = error => typeof error.data === 'string' ? error.data : 'That didn’t work. Check your connection and try again.';

const accountNotebook = {
  pages, removed,
  text: textOf, beaten: isBeaten,
  busy: () => mode === 'play' || !!gesture || fileBusy || !!document.querySelector('.inline-name'),
  add(text, cloud) { pages.push(pageDraft(parseLevel(text), cloud)); refresh(); },
  replace(page, text) {
    const next = parseLevel(text);
    if (page !== activePage()) { page.undo.push(page.level); page.level = next; page.redo.length = 0; return; }
    publishDialog.close();
    undo.push(level); redo.length = 0; level = next;
    resetSelection(); validLayer(); treeRevision++;
    message = 'Updated from another device.'; updateCodeSize(); refresh();
  },
  drop(page) {
    const index = pages.indexOf(page), shown = page === activePage();
    syncPage();
    pages.splice(index, 1);
    if (!pages.length) pages.push(emptyAccountPage());
    if (shown) publishDialog.close();
    if (shown) openPage(Math.min(index, pages.length - 1), `${page.level.name} was deleted on another device.`);
    else { if (index < pageIndex) pageIndex--; refresh(); }
  },
  store: storeNotebook,
};

const SAVE_LABELS = { unsaved: 'Save', saving: 'Saving…', saved: 'Saved', failed: 'Not saved', refused: 'Not saved' }, SAVING_TIME = 700;
let savingUntil = 0, saveTimer;
function showSaving(status, problem) {
  clearTimeout(saveTimer);
  if (status === 'saving') savingUntil = performance.now() + SAVING_TIME;
  // A save is often too quick to see, so the label stays for a moment.
  const left = savingUntil - performance.now();
  if (status !== 'saving' && left > 0) { saveTimer = setTimeout(showSaving, left, status, problem); return; }
  const button = $('save'), text = status === 'failed' ? 'Saved on this device. Trying your account again…' : status === 'refused' ? problem : null;
  if (text && button.dataset.status !== status) { failed('save'); setMessage(text); }
  button.dataset.status = status;
  button.textContent = SAVE_LABELS[status];
  button.title = text ?? 'Saves every minute, and when you leave this window.';
  button.disabled = status === 'saving' || status === 'saved';
  refreshSharing();
}

function openAccountNotebook(user) {
  sync?.stop(); sync = null; player = null;
  if (user !== account) {
    if (mode === 'play') exitPlay();
    storeNotebook();
    account = user;
    const notebook = openNotebook();
    pages.splice(0, pages.length, ...notebook.pages);
    openPage(notebook.active, user ? 'Signed in.' : 'Signed out. Your account’s pages come back when you sign in.');
  }
  devicePages = user ? readDevicePages() : [];
  $('save').hidden = !user;
  refreshDevicePages(); refreshSharing();
  if (!user) return;
  sync = createSync({ api: cloud, notebook: accountNotebook, onStatus: showSaving });
}

// Leaves someone else's map for the player's own pages. `choose` gets those pages, and returns the place of the one to open.
function openMyPages(choose) {
  account = lastPlayer();
  const { pages } = openNotebook();
  if (!storePages(pages, choose(pages))) { setMessage(message); return; }
  $('add-to-pages').disabled = true;
  location.replace('/editor');
}
$('add-to-pages').addEventListener('click', () => { track('map_copied'); openMyPages(pages => pages.push(copyPage(sharedMap.level, pages)) - 1); });
// The account knows which maps are the player's own, even if this device doesn't have the page yet.
async function openIfOwn() {
  const { openAccount } = await import('./account.js');
  const own = await openAccount(), id = sharedMap.page;
  own.follow({
    onUser() {},
    async onPages({ maps }) {
      const draft = maps.some(({ page }) => page === id) && await own.load(id);
      if (draft) openMyPages(pages => {
        const index = findOwnPage(pages);
        return index >= 0 ? index : pages.push(pageDraft(parseLevel(draft.text), { id, ...draft, known: true })) - 1;
      });
    },
  });
}

let signInProblem;
async function startAccount() {
  $('account-actions').hidden = false;
  try {
    const { openAccount } = await import('./account.js');
    cloud = await openAccount();
    cloud.follow({
      onUser: openAccountNotebook,
      onPages: async details => {
        const first = !player, syncing = sync;
        player = details; refresh();
        await syncing?.receive(details.maps);
        if (first && syncing === sync) welcome();
      },
    });
  } catch { signInProblem = 'Sign-in could not load. Reload the page to try again.'; refreshSharing(); }
}
$('save').addEventListener('click', () => sync?.flush());
// Leaving saves right away. The account button is where a player signs out.
document.addEventListener('visibilitychange', () => { if (document.hidden) sync?.flush(); });
window.addEventListener('blur', () => sync?.flush());
$('account').addEventListener('click', () => { sync?.flush(); sessionStorage.removeItem(PUBLISHING); }, true);

// Pages that were made before signing in stay on this device until the player adds them to the account.
const guestDialog = $('guest-pages-dialog'), OFFERED = 'margin-of-error:offered', PUBLISHING = 'margin-of-error:publishing';
let devicePages = [];
function readDevicePages() {
  const untouched = [sampleLevel(), blankPage()].map(stringifyLevel);
  return readNotebook(NOTEBOOK).pages.filter(page => isBeaten(page) || !untouched.includes(textOf(page)));
}
const markOffered = () => localStorage.setItem(`${OFFERED}:${account}`, localStorage.getItem(NOTEBOOK));

function moveToAccount(moving) {
  const [first] = pages, replaced = pages.length === 1 && first.cloud.placeholder && textOf(first) === first.cloud.text;
  for (const page of moving) appendPage(page.level, 'Added to your account.', isBeaten(page));
  if (replaced) accountNotebook.drop(first);
  // The device keeps its copy unless the account's notebook has it.
  if (!storeNotebook()) return;
  const texts = new Set(moving.map(textOf)), kept = readNotebook(NOTEBOOK).pages.filter(page => !texts.has(textOf(page)));
  writeNotebook(NOTEBOOK, kept.length ? kept : [pageDraft(sampleLevel())], { active: 0 });
  markOffered();
  devicePages = readDevicePages();
  refresh();
  sync?.flush();
}

function refreshDevicePages() {
  $('device-pages').hidden = !devicePages.length;
  $('device-page-list').replaceChildren(...devicePages.map(page => {
    const row = document.createElement('li'), name = document.createElement('span'), add = document.createElement('button');
    name.textContent = name.title = page.level.name;
    add.type = 'button'; add.textContent = 'Add to account'; add.disabled = mode !== 'edit' || fileBusy;
    add.setAttribute('aria-label', `Add ${page.level.name} to account`);
    add.addEventListener('click', () => moveToAccount([page]));
    row.append(name, add);
    return row;
  }));
}

// A player who signed in to publish a page goes on with that page. Anyone else can bring all of theirs.
function welcome() {
  const text = sessionStorage.getItem(PUBLISHING), publishing = text && readNotebook(NOTEBOOK).pages.find(page => textOf(page) === text);
  sessionStorage.removeItem(PUBLISHING);
  if (publishing) { moveToAccount([publishing]); showPublish(); return; }
  if (!devicePages.length || localStorage.getItem(`${OFFERED}:${account}`) === localStorage.getItem(NOTEBOOK) || document.querySelector('dialog[open]')) return;
  const many = devicePages.length > 1, names = new Intl.ListFormat('en').format(devicePages.map(({ level }) => `“${level.name}”`));
  $('guest-pages-help').textContent = `You made ${names} on this device before signing in. Add ${many ? 'them' : 'it'} to your account to open ${many ? 'them' : 'it'} anywhere. Otherwise ${many ? 'they stay' : 'it stays'} on this device, and you can still add ${many ? 'each one' : 'it'} later from Pages.`;
  $('add-guest-pages').textContent = many ? `Add ${devicePages.length} pages` : 'Add page';
  guestDialog.returnValue = '';
  guestDialog.showModal();
}
guestDialog.addEventListener('close', () => {
  if (guestDialog.returnValue === 'add') moveToAccount(devicePages);
  else markOffered();
});

const publishDialog = $('publish-dialog'), publishStatus = $('publish-status'), makerInput = $('maker-name');
// What a page needs before it can be published, in order. Only the next step has a button.
function publishSteps() {
  const page = activePage(), saving = $('save').dataset.status, missing = playabilityIssues(level);
  const saved = !!account && page.cloud.revision > 0 && page.cloud.text === textOf(page);
  return [
    { done: !!account, name: account ? 'Signed in' : 'Sign in', button: 'Sign in', ready: !!cloud, help: signInProblem, action: signInToPublish },
    { done: saved, name: saved ? 'Saved to your account' : 'Save it to your account',
      button: saving === 'saving' ? 'Saving…' : 'Save', ready: saving !== 'saving' && !!sync,
      help: page.cloud?.refused === textOf(page) ? page.cloud.refusal : saving === 'failed' && 'Your account can’t be reached. Trying again…', action: () => sync.flush() },
    { done: isBeaten(page), name: isBeaten(page) ? 'Beaten' : 'Beat it, to prove it can be done', button: 'Play test', ready: !missing.length, help: missing.join(' '), action: playToPublish },
  ];
}
function refreshSteps(steps) {
  const next = steps.find(({ done }) => !done), list = $('publish-steps'), focused = list.contains(document.activeElement);
  list.replaceChildren(...steps.map(step => {
    const row = document.createElement('li');
    row.className = step.done ? 'done' : '';
    const name = document.createElement('span');
    name.textContent = step.name;
    row.append(name);
    if (step === next) {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'mode play-cta'; button.textContent = step.button; button.disabled = !step.ready;
      button.addEventListener('click', step.action);
      row.append(button);
      if (step.help) { const help = document.createElement('small'); help.textContent = step.help; row.append(help); }
    }
    return row;
  }));
  if (focused) list.querySelector('button:enabled')?.focus();
}
function signInToPublish() {
  // The page is found again after signing in, which can leave this site and come back.
  sessionStorage.setItem(PUBLISHING, textOf(activePage()));
  publishDialog.close();
  signIn('publish');
}
let playingToPublish = false;
function playToPublish() {
  publishDialog.close();
  playingToPublish = true;
  enterPlay();
}

function refreshSharing() {
  if (standalone || viewing || !cloudReady) return;
  const page = activePage(), beaten = isBeaten(page), sharing = published(page), current = !!sharing && !sharing.changed && page.cloud.text === textOf(page);
  $('beaten').textContent = beaten ? 'Beaten' : 'Not beaten';
  $('beaten').title = beaten ? 'You beat this version of the page.' : 'Beat this page in Play test to publish it. Changing the title or note doesn’t undo a win.';
  $('beaten').classList.toggle('done', beaten);
  $('publish').textContent = !sharing ? 'Publish' : current ? 'Published' : 'Publish changes';

  const steps = publishSteps(), ready = steps.every(({ done }) => done);
  $('publish-heading').textContent = sharing ? `“${level.name}” is published` : `Publish “${level.name}”`;
  $('publish-help').textContent = !sharing ? 'Everyone can find it on the Maps page and play it.'
    : current ? 'Everyone can find it on the Maps page. Changes you make stay private until you publish them.'
    : 'People are playing the version you published before your changes.';
  $('published-link').hidden = $('unpublish').hidden = !sharing;
  if (sharing) $('map-link').value = mapLink(sharing.page);
  $('publish-steps').hidden = current;
  if (publishDialog.open && !current) refreshSteps(steps);
  $('publish-page').textContent = sharing ? 'Publish changes' : 'Publish';
  $('maker').hidden = current || !ready;
  $('publish-page').hidden = current;
  $('publish-page').disabled = !ready || publishing;
  $('unpublish').disabled = publishing;
}
function showPublish() {
  if (mode !== 'edit' || fileBusy || gesture) return;
  step('publish_opened');
  makerInput.value = player?.name ?? '';
  publishStatus.textContent = '';
  publishDialog.showModal();
  refreshSharing();
}
let publishing = false;
async function changeSharing(action, done) {
  publishing = true; refreshSharing();
  publishStatus.textContent = 'One moment…';
  try { await action(); publishStatus.textContent = done; }
  catch (error) { failed('publish'); publishStatus.textContent = errorText(error); }
  finally { publishing = false; refresh(); }
}
$('publish').addEventListener('click', showPublish);
$('publish-page').addEventListener('click', () => changeSharing(async () => {
  const page = activePage();
  await sync.flush();
  if (textOf(page) !== page.cloud.text) throw { data: page.cloud.refusal };
  await cloud.publish({ page: page.cloud.id, revision: page.cloud.revision, maker: makerInput.value });
  track('page_published');
  linkOwnPage().catch(() => {});
}, 'Published. It’s on the Maps page now.'));
$('unpublish').addEventListener('click', () => changeSharing(() => cloud.unpublish(activePage().cloud.id), 'Unpublished. It’s off the Maps page, and its link no longer works.'));
$('copy-map-link').addEventListener('click', async () => {
  track('shared', { what: 'map link' });
  publishStatus.textContent = await copyField($('map-link')) ? 'Link copied.' : 'Link selected. Copy it to share.';
});

const SELECTION_PREFIX = 'MOE-SELECTION:';
let copiedItems = '';
const typing = target => target instanceof Element && !!target.closest('input, textarea, select, [contenteditable]');

function selectionText() {
  return SELECTION_PREFIX + stringifyLevel(copyItems(level, selection));
}

function pasteText(text) {
  if (!canEdit() || fileBusy || codeDialog.open) return;
  if (text.trimStart().startsWith('MOE:')) {
    showMapCodes(text);
    return;
  }
  if (!text.startsWith(SELECTION_PREFIX)) return;
  try {
    const next = pasteItems(level, parseLevel(text.slice(SELECTION_PREFIX.length)), activeLayer);
    validateLevel(next.level);
    const before = level;
    level = next.level;
    selection = next.selection;
    tool = 'select'; updateActiveTrigger();
    if (next.layers.length > 1 && layerView === 'solo') layerView = 'stack';
    recordChange(before, 'Selection pasted.');
    used('paste');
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
  if (isReplayText(text) && !fileBusy && !gesture) {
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
  try { validateLevel(level); freshPage(); }
  catch (error) { setMessage(error.message); return; }
  mode = 'play'; setActiveTrigger(null); gesture = null; drag = null; hover = null; deaths = 0; keys.clear();
  if (tool === 'trigger') tool = 'select';
  attempts = []; recap = null; tear = null; discarded.hidden = true;
  if (!standalone) playTested();
  const goal = game.coinCount ? 'Collect every coin to unlock the door.' : 'Reach the door.';
  message = `${goal} ← → / A D · Space / ↑ / W jump · R retry.`; refresh(); $('play-mode').blur();
}
function leaveForMap() { location.href = '/play'; }
function exitPlay() {
  if (replayReturn) { if (!replayPage) closeSharedReplay(); return; }
  if (starter) leaveForMap();
  if (standalone) return;
  if (mode !== 'play') return;
  mode = 'edit'; game = null; attempt = null; attempts = []; recap = null; tear = null; discarded.hidden = true;
  keys.clear(); selection.clear(); message = viewing ? 'Back to the page.' : 'Back to the page. Your authored objects are unchanged.'; refresh(); $('edit-mode').blur(); sync?.edited();
  if (playingToPublish && isBeaten(activePage())) showPublish();
  playingToPublish = false;
}
function endAttempt(outcome) {
  const run = finishAttempt(attempt, game, outcome, attempts.length, Math.floor(Math.random() * (MAX_SPLAT + 1)));
  endTry(run);
  attempts.push(run); attempt = null; return run;
}
whenLeaving(() => { if (attempt?.ticks) endTry({ outcome: 'aborted', duration: attempt.ticks * STEP }); });
function refreshCoinProgress() {
  const progress = $('coin-progress');
  progress.hidden = mode !== 'play' || !!recap || !game?.coinCount;
  if (!progress.hidden) {
    const text = `Coins ${game.coinCount - game.coinsRemaining.size}/${game.coinCount}`;
    if (progress.textContent !== text) progress.textContent = text;
  }
}
function freshPage() {
  game = startGame(level); attempt = beginAttempt(game); stage = reducedMotion.matches ? undefined : openStage(game); accumulator = 0;
  refreshCoinProgress();
}
function retry() {
  if (mode !== 'play' || replayReturn) return;
  if (recap && !reducedMotion.matches) discardPage();
  else { tear = null; discarded.hidden = true; }
  if (recap) { recap = null; attempts = []; deaths = 0; startLevelAgain(); }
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
  openMap.hidden = !finished || !!replayReturn || !starter;
  skipEnding.hidden = playbackTime < 0 || time >= replayEnd;
  if (finished && recap.focusReplay) {
    recap.focusReplay = false;
    watchEnding.focus({ preventScroll: true });
  }
  updateEndingFocus();
}
function placeEndingButtons() {
  if (!recap) return;
  recap.layout = endingLayout(recap.level, canvas.clientWidth, { toMap: !!starter && !replayReturn });
  const { width, height, actions } = recap.layout;
  for (const button of endingButtons.filter(button => actions[button.id])) {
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
    ?? (canHover.matches ? visible.find(button => button.matches(':hover')) : undefined)
    ?? (openMap.hidden ? undefined : openMap);
  const focused = target?.id;
  if (focused === recap.focused) return;
  recap.focused = focused;
  recap.circle = reducedMotion.matches ? 1 : 0;
  invalidate();
}
function startRecap() {
  endAttempt('won');
  if (starter) finishLevel(starter);
  message = 'Page complete! All runs are on the light table.';
  if (!standalone) { step('page_beaten'); activePage().beaten.add(gameplayText(level)); storeNotebook(); }
  showRecap(level, attempts);
}
function showRecap(page, runs) {
  const quiet = reducedMotion.matches, plan = planEnding(runs, { quiet, stamped: !quiet && !replayReturn });
  recap = { ...plan, level: page, time: quiet && !replayReturn ? plan.total : 0, circle: 0, holdStartFrame: !!replayReturn };
  refresh(); placeEndingButtons();
}
function openSharedReplay({ level: page, runs, page: id, link }) {
  replayReturn = { mode, recap, discardedHidden: discarded.hidden, ...replayReturn, page: id };
  mode = 'play'; discarded.hidden = true; keys.clear();
  if (replayPage) document.title = `${page.name} replay — Margin of Error`;
  showRecap(page, runs);
  recap.link = link;
}
// Swaps the page's own level for the one in the replay. The editor keeps the player's pages, so it doesn't offer this.
function playReplayMap() {
  pages[0] = pageDraft(recap.level, replayReturn.page && { id: replayReturn.page });
  ({ level, activeLayer, undo, redo } = pages[0]);
  replayReturn = null; starter = undefined; mode = 'edit'; $('map-maker').hidden = true;
  enterPlay(); startLevel();
}
function closeSharedReplay() {
  if (!replayReturn) return;
  ({ mode, recap } = replayReturn);
  discarded.hidden = replayReturn.discardedHidden;
  replayReturn = null; keys.clear();
  refresh(); placeEndingButtons(); $('open-replay').focus({ preventScroll: true });
}
function drawRecap() {
  const { level: page, time, intro, replayEnd, bound, total, layout, focused, circle } = recap;
  const actions = [];
  if (time >= bound) {
    const writing = total - bound;
    actions.push([watchEnding.id, progress(time, bound, bound + .68 * writing)]);
    if (!replayReturn) actions.push([retryLevel.id, progress(time, bound + .32 * writing, total)]);
    if (layout.actions[openMap.id]) actions.push([openMap.id, progress(time, bound + .32 * writing, total)]);
  } else if (time >= intro && time < replayEnd) {
    actions.push([skipEnding.id, progress(time, intro, Math.min(replayEnd, intro + SKIP_WRITE_TIME))]);
  }
  drawEnding(ctx, page, recap, time, { layout, game, stage, still: reducedMotion.matches, actions, focused, circle });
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
// Skips to the end of the ending, then on to the map.
function goOn() {
  if (openMap.hidden) showFinalSheet(); else leaveForMap();
}
skipEnding.addEventListener('click', showFinalSheet);
retryLevel.addEventListener('click', retry);
openMap.addEventListener('click', leaveForMap);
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
  if (event.defaultPrevented || document.querySelector('dialog[open], .cl-modalBackdrop')) return;
  if (typing(event.target)) {
    if (event.code !== 'Escape' || !$('cue-sheet').contains(event.target) && tool !== 'trigger') return;
    event.target.blur();
  }
  const browserModifier = event.metaKey || event.ctrlKey || event.altKey;
  if (mode === 'play') {
    if (browserModifier) return;
    if (!recap && bindings[event.code]) { event.preventDefault(); keys.add(event.code); }
    if (recap && event.target === document.body && (event.code === 'Space' || event.code === 'Enter')) {
      event.preventDefault();
      if (!event.repeat) goOn();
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
  if (canEdit() && brushButton) {
    event.preventDefault();
    brushButton.click();
  }
});
window.addEventListener('keyup', event => keys.delete(event.code)); window.addEventListener('blur', () => keys.clear());
// The touch controls follow the input in use: a touch shows them, and a game key or controller hides them.
const touchInput = on => document.body.classList.toggle('touch-input', on);
touchInput(matchMedia('(pointer:coarse)').matches);
window.addEventListener('pointerdown', event => { if (event.pointerType === 'touch') touchInput(true); }, true);
window.addEventListener('keydown', event => { if (bindings[event.code] && !typing(event.target)) touchInput(false); });
// A thumb held on the play screen is playing, so the browser's long-press menu stays shut.
document.querySelector('.page-area').addEventListener('contextmenu', event => { if (document.body.matches('.playing.touch-input')) event.preventDefault(); });
openPad($('steer'), side => { for (const way of ['left', 'right']) keys[way === side ? 'add' : 'delete'](way); });
for (const button of document.querySelectorAll('[data-input]')) {
  const input = button.dataset.input;
  const press = down => { button.classList.toggle('pressed', down); keys[down ? 'add' : 'delete'](input); };
  button.addEventListener('pointerdown', event => { event.preventDefault(); button.setPointerCapture(event.pointerId); press(true); });
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(name, () => press(false));
}
function input() {
  const pad = gamepad(), axis = pad?.axes[0] || 0, result = { left: axis < -.3 || !!pad?.buttons[14]?.pressed, right: axis > .3 || !!pad?.buttons[15]?.pressed, jump: !!pad?.buttons[0]?.pressed };
  if (result.left || result.right || result.jump) { touchInput(false); usedController(); }
  for (const key of keys) result[bindings[key] || key] = true;
  return result;
}
const padPresses = watchPad();
function playWithPad() {
  const pressed = padPresses();
  if (mode !== 'play' || replayDialog.open) return;
  if (pressed.has('go') && recap) goOn();
  if (pressed.has('retry')) retry();
  if (pressed.has('map') && starter) leaveForMap();
}
let last = performance.now(), accumulator = 0;
function discardPage() {
  discarded.width = canvas.width; discarded.height = canvas.height;
  discarded.getContext('2d').drawImage(canvas, 0, 0); discarded.hidden = false;
  tear = { phase: 'paper', time: 0 };
}
function drawPlaytest({ deathStain } = {}) {
  const still = reducedMotion.matches;
  drawPage(ctx, level, { mode, game, stage, animationTime: still ? 0 : last / 1000,
    deathStain: deathStain && (still ? deathStain : { ...deathStain, age: tear.time }) });
}
function animateTear(elapsed) {
  tear.time += elapsed;
  if (tear.phase === 'splash') {
    drawPlaytest({ deathStain: tear.stain });
    if (tear.time < SPLASH_TIME) return;
    if (reducedMotion.matches) { tear = null; freshPage(); setMessage('Fresh page. Try again.'); }
    else { discardPage(); freshPage(); }
  } else if (tear.time >= TEAR_TIME) { discarded.hidden = true; tear = null; setMessage('Fresh page. Try again.'); }
  drawPlaytest();
}
function frame(now) {
  const elapsed = Math.min(.08, Math.max(0, (now - last) / 1000)); last = now;
  playWithPad();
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
      while (accumulator >= STEP && game.status === 'playing') {
        const before = beforeStep(game);
        stepGame(game, current);
        if (stage) watchStep(stage, game, before);
        recordAttempt(attempt, game, current);
        accumulator -= STEP;
      }
      if (game.coinsRemaining.size !== remainingBefore) {
        refreshCoinProgress();
        if (!game.coinsRemaining.size && game.status === 'playing') setMessage('Door unlocked.');
      }
      if (game.status === 'dead') {
        deaths++; tear = { phase: 'splash', time: 0, stain: endAttempt('dead').stain };
        $('deaths').textContent = deaths; setMessage(game.reason);
      } else if (game.status === 'won') startRecap();
      if (recap) drawRecap();
      else drawPlaytest({ deathStain: tear?.stain });
    }
  } else {
    accumulator = 0;
    const shown = preview ? previewLevel(now) : level;
    if (preview) {
      drawPage(ctx, shown, { mode, hidden: hiddenInView(), activeLayer, layerView, view: canvasView, trigger: preview.trigger, triggerTool: true });
    } else if (dirty) {
      const trigger = currentTrigger(), triggerTool = tool === 'trigger';
      const draggingTargets = !!(drag && gesture?.connect);
      const drawingLayer = layerById(level, activeLayer);
      const brushPreview = mode === 'edit' && tool === 'paint' && hover &&
        validPlacement(level, hover.x, hover.y, brush) && !matchesBrush(occupied(drawingLayer, hover.x, hover.y), brush)
        ? { ...hover, type: brush } : null;
      const hoveredTile = triggerTool && trigger && hover && !gesture ? pick(hover.x, hover.y)?.tile : null;
      let connectionOutline;
      if (hoveredTile && isMovable(hoveredTile.type)) {
        const connected = new Set(trigger.targets.map(target => target.id));
        const key = objectKey(hoveredTile.group);
        const moving = selection.has(key) ? selection : new Set([key]);
        const groups = new Set(selectedObjects(level, moving)
          .filter(tile => isMovable(tile.type) && !connected.has(tile.id)).map(tile => tile.group));
        if (groups.size) {
          const atStart = hoveredTile.x === hover.x && hoveredTile.y === hover.y;
          const position = tile => atStart ? tile : destination(trigger, tile);
          connectionOutline = { groups, position };
        }
      }
      drawPage(ctx, level, {
        mode, hidden: hiddenInView(), activeLayer, layerView, selected: selection, view: canvasView,
        trigger, triggerTool, drag, draggingTargets, hover, connectionOutline, marquee, brushPreview, inTheWay,
        suggested: selectedObjects(level, new Set([suggestedKey])).filter(tile => isMovable(tile.type)),
        showPath: !drag || draggingTargets,
      });
      dirty = false;
    }
  }
  requestAnimationFrame(frame);
}
if (sharedMap) {
  document.title = `${sharedMap.title} — Margin of Error`;
  $('map-maker').textContent = `By ${sharedMap.maker}`;
  $('map-maker').href = playerLink(sharedMap.maker);
  $('map-maker').hidden = false;
  $('editor-link').textContent = 'View in editor';
  $('editor-link').href = `/editor/${sharedMap.page}`;
}
if (viewing) {
  document.body.classList.add('viewing');
  $('view-credit').textContent = `“${sharedMap.title}” by ${sharedMap.maker}. Look around and play test it. To change it, add a copy to your pages.`;
  $('view-banner').hidden = false;
  $('tools').querySelector('h2').textContent = 'Look around';
  $('edit-mode').textContent = 'Look';
  $('title').readOnly = pageNote.readOnly = $('pages-tab').hidden = true;
}
if (standalone) {
  if (starter) {
    document.title = `${level.name} — Margin of Error`;
    $('levels-link').hidden = false;
  }
  $('editor-link').hidden = false;
  enterPlay();
  // A replay's page shows someone else's run until the player chooses to play its map.
  if (!replayPage) startLevel(starter);
} else if (params.get('example') === '1') {
  openExample();
  // A reload then returns to this page as it was left.
  history.replaceState(null, '', location.pathname);
} else { updateCodeSize(); refresh(); }
openLinkedReplay();
$('maps-link').hidden = !cloudReady;
showAccount($('account'));
if (viewing) openIfOwn().catch(() => { /* The map stays open to look at. */ });
else if (!standalone && cloudReady) startAccount();
document.fonts?.ready.then(invalidate); requestAnimationFrame(frame);
