import '@fontsource/caveat/latin-700.css';
import './style.css';
import {
  TYPES, VERSION, STUDIO_VERSION, SOURCES, START, MAX_PAGE_NOTE, emptyLevel, sampleLevel, sampleStudioLevel, cloneLevel, nextId, addLayer,
  layerById, triggers, objectAt, triggerAt, objectKey, triggerKey, inside,
  isMovable, paintObject, paintTrigger, removeSelection, moveSelection, selectedObjects,
  findTrigger, destination, moveDestinations, playabilityIssues, triggerConflicts,
  movements, addClip, moveClip, removeClip, motionBaseline, upgradeToStudio, layerSummary,
} from './level.js';
import { validateLevel, stringifyLevel, parseLevel, encodeLevel, decodeLevel } from './format.js';
import { startGame, stepGame, STEP } from './engine.js';
import { CELL, drawPage, drawLayerThumbnail, endingLayout, sheetTint } from './draw.js';
import { beginAttempt, recordAttempt, finishAttempt, planReplay, replayFrame } from './replay.js';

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
const exampleLevel = studio ? sampleStudioLevel : sampleLevel;
const sourceLabels = ['Player enters', 'Moving object enters', 'Either enters'];
const keys = new Set(), undo = [], redo = [];
let level = standalone ? exampleLevel() : loadDraft();
let activeLayer = level.layers.find(l => l.name === 'Graphite')?.id ?? level.layers[0].id;
let tool = 'paint', brush = TYPES.BLOCK, mode = 'edit', selection = new Set(), hidden = new Set(), layerView = 'stack';
let configId = null, clipId = null, gesture = null, drag = null, hover = null, game = null, deaths = 0, dirty = true;
let attempt = null, attempts = [], tear = null, recap = null;
let motionLog = [];
let sidePanel = 'animations';
let message = 'Draw a group, select it, or play-test the example.', fileBusy = false;

function loadDraft() {
  try { const saved = localStorage.getItem(DRAFT); if (saved) { const level = parseLevel(saved); if (level.version === edition) return level; } }
  catch { /* An unsupported or damaged local draft leaves the example available. */ }
  return exampleLevel();
}
function storeDraft() {
  try { localStorage.setItem(DRAFT, stringifyLevel(level)); }
  catch { message = 'Could not save this draft on the device. Export a file to keep it.'; }
}
function setMessage(text) { message = text; $('message').textContent = text; }
function invalidate() { dirty = true; }
function currentTrigger() { return configId === null ? null : findTrigger(level, configId); }
function activeMovement(trigger) { return trigger && (studio ? trigger.clips.find(c => c.id === clipId) || trigger.clips[0] : trigger); }
function currentBaseline() { return studio && currentTrigger() ? motionBaseline(currentTrigger(), activeMovement(currentTrigger()).id) : undefined; }
function triggerNumber(id) { return triggers(level).findIndex(t => t.id === id) + 1; }
function selectedTrigger() {
  if (selection.size !== 1) return null;
  const key = [...selection][0]; return key.startsWith('t:') ? findTrigger(level, Number(key.slice(2))) : null;
}
function resetSelection() { selection.clear(); configId = null; clipId = null; mode = 'edit'; drag = null; gesture = null; hover = null; }
function validLayer() {
  if (!layerById(level, activeLayer)) activeLayer = level.layers[0].id;
  hidden = new Set([...hidden].filter(id => layerById(level, id)));
}
function hiddenInView() {
  return layerView === 'solo' ? new Set([...hidden, ...level.layers.filter(l => l.id !== activeLayer).map(l => l.id)]) : hidden;
}
function resizeCanvas() {
  const dpr = Math.min(2, window.devicePixelRatio || 1), w = level.width * CELL * dpr, h = level.height * CELL * dpr;
  if (canvas.width !== Math.round(w) || canvas.height !== Math.round(h)) { canvas.width = Math.round(w); canvas.height = Math.round(h); }
  canvas.style.aspectRatio = `${level.width} / ${level.height}`;
  invalidate();
}
function recordChange(before, text) {
  if (JSON.stringify(before) === JSON.stringify(level)) return false;
  undo.push(before); if (undo.length > 80) undo.shift(); redo.length = 0;
  if (text) message = text;
  storeDraft(); refresh(); return true;
}
function change(action, resultMessage) {
  const before = cloneLevel(level); action(); return recordChange(before, resultMessage);
}
function replaceLevel(next, text) {
  const before = cloneLevel(level); level = next; resetSelection(); hidden.clear(); validLayer();
  if (!recordChange(before, text)) { message = text; refresh(); }
}
function restoreHistory(source, target) {
  if (!source.length || mode === 'play') return;
  target.push(cloneLevel(level)); level = source.pop(); resetSelection(); validLayer();
  message = source === undo ? 'Undone.' : 'Redone.'; storeDraft(); refresh();
}

const palette = [
  [TYPES.BLOCK, 'Block', '', 'block'], [TYPES.SPIKE_UP, 'Up spike', '▲', ''],
  [TYPES.SPIKE_LEFT, 'Left spike', '◀', ''], [TYPES.SPIKE_RIGHT, 'Right spike', '▶', ''],
  [TYPES.SPIKE_DOWN, 'Down spike', '▼', ''], [TYPES.EXIT, 'Door', '▯', 'door'],
  [TYPES.SPAWN, 'Ink blob', '●', 'ink'], ['trigger', 'Trigger', 'ϟ', 'trigger'],
];
const paletteButtons = new Map();
for (const [value, label, glyph, name] of palette) {
  const button = document.createElement('button'); button.type = 'button';
  const icon = document.createElement('span'); icon.className = `glyph ${name}`; icon.textContent = glyph; icon.setAttribute('aria-hidden', 'true');
  const text = document.createElement('span'); text.textContent = label; button.append(icon, text);
  button.addEventListener('click', () => { brush = value; tool = 'paint'; selection.clear(); message = value === 'trigger' ? 'Draw trigger cells on the active layer. Select the group to set destinations.' : `Draw ${label.toLowerCase()} on the active layer.`; refresh(); });
  $('palette').append(button); paletteButtons.set(value, button);
}

function refreshLayers() {
  const list = $('layer-list'), scroll = list.scrollTop; list.replaceChildren();
  for (const [index, layer] of [...level.layers.entries()].reverse()) {
    const row = document.createElement('div'); row.className = `layer-row${layer.id === activeLayer ? ' active' : ''}${hidden.has(layer.id) ? ' dim' : ''}`;
    const eye = document.createElement('button'); eye.type = 'button'; eye.className = 'visible'; eye.textContent = hidden.has(layer.id) ? '◌' : '◉';
    eye.title = hidden.has(layer.id) ? `Show ${layer.name}` : `Hide ${layer.name}`; eye.setAttribute('aria-label', eye.title);
    eye.addEventListener('click', () => {
      if (hidden.has(layer.id)) hidden.delete(layer.id); else {
        hidden.add(layer.id); for (const o of layer.objects) selection.delete(objectKey(o.group)); for (const t of layer.triggers) selection.delete(triggerKey(t.id));
      }
      message = hidden.has(layer.id) ? 'Layer hidden in the editor only.' : 'Layer shown.'; refresh();
    });
    const select = document.createElement('button'); select.type = 'button'; select.className = 'layer-select'; select.setAttribute('aria-pressed', String(layer.id === activeLayer));
    const preview = document.createElement('canvas'); preview.width = 120; preview.height = 68; preview.className = 'layer-thumbnail'; preview.setAttribute('aria-hidden', 'true'); preview.style.borderColor = sheetTint(index);
    drawLayerThumbnail(preview, level, layer, index);
    const copy = document.createElement('span'); copy.className = 'layer-copy';
    const name = document.createElement('span'); name.className = 'name'; name.textContent = layer.name;
    const contents = document.createElement('span'); contents.className = 'layer-contents'; contents.textContent = layerSummary(layer); select.title = `${layer.name}: ${contents.textContent}`;
    copy.append(name, contents); select.append(preview, copy); select.addEventListener('click', () => { activeLayer = layer.id; message = `Active layer: ${layer.name}.`; refresh(); });
    row.append(eye, select); list.append(row);
  }
  list.scrollTop = scroll;
  const index = level.layers.findIndex(l => l.id === activeLayer);
  $('layer-name').value = level.layers[index].name;
  $('layer-up').disabled = index === level.layers.length - 1;
  $('layer-down').disabled = index === 0;
  $('remove-layer').disabled = level.layers.length <= 1 || mode === 'configure';
  $('add-layer').disabled = level.layers.length >= 32;
}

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
function triggerSettings(parent, trigger, movement = trigger) {
  const label = document.createElement('label'); label.className = 'check';
  const repeat = document.createElement('input'); repeat.type = 'checkbox'; repeat.checked = trigger.repeat; repeat.addEventListener('change', () => change(() => { trigger.repeat = repeat.checked; }, repeat.checked ? (studio ? 'Sequence can run again after it completes.' : 'Trigger repeats each time a cell is entered.') : 'Trigger fires once per attempt.'));
  label.append(repeat, ' Repeatable'); parent.append(label);
  if (studio) {
    selectSetting(parent, 'Activated by', sourceLabels.map((text, id) => [id, text]), trigger.source, value => change(() => { trigger.source = value; }, 'Trigger source updated.'));
    const index = trigger.clips.indexOf(movement);
    selectSetting(parent, 'Start movement', index === 0 ? [[START.AFTER, 'On trigger']] : [[START.AFTER, 'After previous'], [START.WITH, 'With previous']], movement.start, value => change(() => { movement.start = value; }, 'Animation timing updated.'), index === 0);
  }
  const speedLabel = document.createElement('label'), speed = document.createElement('input'); speed.type = 'range'; speed.min = 1; speed.max = 40; speed.value = movement.speed;
  const value = document.createElement('b'); value.textContent = `${movement.speed} cells/s`; speed.setAttribute('aria-label', 'Trigger movement speed');
  speedLabel.append('Movement speed', value); parent.append(speedLabel, speed);
  speed.addEventListener('input', () => { value.textContent = `${speed.value} cells/s`; });
  speed.addEventListener('change', () => change(() => { movement.speed = Number(speed.value); }, 'Movement speed updated.'));
  const stat = document.createElement('div'); stat.className = 'stat'; stat.textContent = `${trigger.cells.length} trigger cell${trigger.cells.length === 1 ? '' : 's'} · ${movement.targets.length} target${movement.targets.length === 1 ? '' : 's'}`; parent.append(stat);
}

function selectSequence(trigger, clip) {
  mode = 'edit'; configId = null; selection = new Set([triggerKey(trigger.id)]);
  sidePanel = 'animations';
  clipId = (clip || trigger.clips[0]).id; tool = 'select'; drag = null; gesture = null;
  const layer = level.layers.find(l => l.triggers.includes(trigger));
  if (layer) { activeLayer = layer.id; hidden.delete(layer.id); }
  message = `Selected T${triggerNumber(trigger.id)}. Choose a movement to edit its path.`; refresh();
}

function appendMovement(trigger) {
  change(() => {
    const clip = addClip(level, trigger);
    if (clip) { mode = 'edit'; configId = null; clipId = clip.id; selection = new Set([triggerKey(trigger.id)]); }
  }, 'Movement added after the previous animation.');
}

function refreshAnimationPane() {
  if (!studio) return;
  const pane = $('sequence-list'), chosen = currentTrigger() || selectedTrigger(), scroll = pane.scrollTop; pane.replaceChildren();
  const all = triggers(level);
  if (!all.length) { inspectorText(pane, 'Draw a Trigger on the page to start an animation sequence.'); return; }
  for (const [number, trigger] of all.entries()) {
    const active = chosen?.id === trigger.id, selected = activeMovement(trigger);
    const card = document.createElement('div'); card.className = `sequence-card${active ? ' active' : ''}`;
    const head = document.createElement('button'); head.type = 'button'; head.className = 'sequence-head'; head.setAttribute('aria-label', `Select trigger T${number + 1}`);
    const id = document.createElement('span'); id.className = 'identifier'; id.textContent = `ϟ T${number + 1}`;
    const source = document.createElement('span'); source.className = 'source'; source.textContent = sourceLabels[trigger.source];
    head.append(id, source); head.addEventListener('click', () => selectSequence(trigger)); card.append(head);
    const list = document.createElement('div'); list.className = 'clip-list';
    for (const [index, clip] of trigger.clips.entries()) {
      const row = document.createElement('button'); row.type = 'button'; row.className = `clip-row${active && selected.id === clip.id ? ' active' : ''}${index && clip.start === START.WITH ? ' parallel' : ''}`;
      const number = document.createElement('span'); number.className = 'clip-index'; number.textContent = String(index + 1).padStart(2, '0');
      const label = document.createElement('span'); label.className = 'clip-label'; label.textContent = clip.targets.length ? `Move ${clip.targets.length} ${clip.targets.length === 1 ? 'tile' : 'tiles'}` : 'Choose targets';
      const detail = document.createElement('small'); detail.textContent = `${clip.speed} cells/s`; label.append(detail);
      const timing = document.createElement('span'); timing.className = 'clip-timing'; timing.textContent = index === 0 ? 'On trigger' : clip.start === START.WITH ? 'With previous' : 'After previous';
      row.setAttribute('aria-label', `Edit T${all.indexOf(trigger) + 1} movement ${index + 1}, ${timing.textContent}`);
      row.append(number, label, timing); row.addEventListener('click', () => { selectSequence(trigger, clip); beginConfigure(trigger.id, clip.id); }); list.append(row);
    }
    card.append(list);
    if (active) { const add = inspectorButton('＋ Add movement', () => appendMovement(trigger), 'add-step'); add.disabled = trigger.clips.length >= 64; card.append(add); }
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
  if (mode === 'configure') {
    const trigger = currentTrigger();
    if (!trigger) return;
    const movement = activeMovement(trigger);
    if (studio) inspectorText(parent, `T${triggerNumber(trigger.id)} · Movement ${trigger.clips.indexOf(movement) + 1}. Preview includes earlier completed movements.`);
    triggerSettings(parent, trigger, movement);
    const selected = selectedObjects(level, selection).filter(o => isMovable(o.type));
    inspectorText(parent, selected.length ? `${selected.length} selected. Drag to reposition destinations. Hold Shift to select another group.` : 'Select a block, spike, or door. Drag it from its current position to its destination.');
    if (selected.some(o => movement.targets.some(t => t.id === o.id))) parent.append(inspectorButton('Clear selected destinations', () => change(() => {
      const ids = new Set(selected.map(o => o.id)); movement.targets = movement.targets.filter(t => !ids.has(t.id));
    }, 'Selected destinations cleared.')));
    if (movement.targets.length) parent.append(inspectorButton('Clear all destinations', () => change(() => { movement.targets = []; }, 'All destinations cleared.'), 'danger'));
    parent.append(inspectorButton(studio ? '✓ Finish movement' : '✓ Finish trigger', finishConfigure, 'primary')); return;
  }
  const trigger = selectedTrigger();
  if (trigger) {
    const movement = activeMovement(trigger);
    inspectorText(parent, studio ? `T${triggerNumber(trigger.id)} · Movement ${trigger.clips.indexOf(movement) + 1} of ${trigger.clips.length}.` : 'Movement trigger. The player activates it when entering a marked cell.');
    triggerSettings(parent, trigger, movement);
    if (studio) clipControls(parent, trigger, movement);
    parent.append(inspectorButton(studio ? 'Edit motion path →' : 'Set destinations →', () => beginConfigure(trigger.id, movement.id), 'primary'));
  } else if (selection.size) {
    const tiles = selectedObjects(level, selection), selectedTriggers = [...selection].filter(key => key.startsWith('t:')).length;
    inspectorText(parent, `${selection.size} group${selection.size === 1 ? '' : 's'} selected · ${tiles.length} object${tiles.length === 1 ? '' : 's'}${selectedTriggers ? ` · ${selectedTriggers} trigger group${selectedTriggers === 1 ? '' : 's'}` : ''}. Drag to move the selection.`);
  } else inspectorText(parent, 'Select a drawn group to move it. Select a trigger to configure where its targets go.');
  if (selection.size) parent.append(inspectorButton('Delete selection', deleteSelection, 'danger'));
}
function refresh() {
  validLayer(); resizeCanvas();
  const layer = layerById(level, activeLayer);
  if (layerView === 'solo') {
    const onSheet = new Set([...layer.objects.map(o => objectKey(o.group)), ...layer.triggers.map(t => triggerKey(t.id))]);
    selection = new Set([...selection].filter(key => onSheet.has(key)));
  }
  document.body.classList.toggle('playing', mode === 'play');
  canvas.setAttribute('aria-label', mode === 'play' ? 'Level playfield' : 'Level canvas. Draw or select grid cells.');
  $('title').value = level.name;
  pageNote.value = level.note ?? '';
  const heading = $('page-heading');
  heading.hidden = mode !== 'play';
  if (heading.hidden) canvas.removeAttribute('aria-describedby');
  else {
    heading.textContent = level.note ? `${level.name}\n${level.note}` : level.name;
    canvas.setAttribute('aria-describedby', heading.id);
  }
  $('edit-mode').classList.toggle('active', mode !== 'play'); $('edit-mode').setAttribute('aria-pressed', String(mode !== 'play'));
  $('play-mode').classList.toggle('active', mode === 'play'); $('play-mode').setAttribute('aria-pressed', String(mode === 'play'));
  $('play-mode').textContent = mode === 'play' ? '▶ Playing' : '▶ Play test';
  const issues = playabilityIssues(level), conflicts = triggerConflicts(level);
  $('play-mode').disabled = issues.length > 0;
  $('warnings').textContent = mode === 'play' ? '' : [...issues, ...(conflicts.length ? [`${conflicts.length} conflicting target assignment${conflicts.length === 1 ? '' : 's'}. ${studio ? 'Last concurrent assignment wins.' : 'Top layer wins.'}`] : []), ...(triggers(level).some(t => movements(t).some(c => !c.targets.length)) ? [studio ? 'Some movements have no targets.' : 'Some triggers have no targets.'] : [])].join(' ');
  $('config-banner').hidden = mode !== 'configure'; $('play-stats').hidden = mode !== 'play'; $('touch').hidden = mode !== 'play' || !!recap; $('deaths').textContent = deaths;
  $('motion-log').hidden = !motionDebug || mode !== 'play' || !!recap; $('animation-pane').hidden = !studio || sidePanel !== 'animations';
  $('layer-view').hidden = mode === 'play'; $('paper-wrap').dataset.view = mode === 'play' ? (recap ? 'light' : 'stack') : layerView;
  for (const button of document.querySelectorAll('[data-layer-view]')) button.setAttribute('aria-pressed', String(button.dataset.layerView === layerView));
  $('layer-view-note').textContent = layerView === 'light' ? 'See through overlapping sheets.' : layerView === 'solo' ? (hidden.has(layer.id) ? `${layer.name} is hidden.` : `Only ${layer.name}.`) : 'Normal layer order.';
  $('layer-section').hidden = studio && sidePanel !== 'layers'; $('studio-tabs').hidden = !studio;
  $('active-layer-label').hidden = !studio || mode === 'play'; $('active-layer-label').textContent = `Layer: ${layer.name}`;
  for (const button of document.querySelectorAll('[data-side-panel]')) button.setAttribute('aria-pressed', String(button.dataset.sidePanel === sidePanel));
  $('coords').textContent = `${level.width} × ${level.height}`;
  $('message').textContent = message; $('format-badge').textContent = `MOE / v${level.version} · rules ${level.rules}`;
  $('undo').disabled = !undo.length || mode === 'play'; $('redo').disabled = !redo.length || mode === 'play';
  $('tool-hint').textContent = mode === 'configure' ? 'Select objects, then drag to set their final positions. Blue arrows show their movement.' : tool === 'paint' ? 'Hold and drag across the paper to draw a single group.' : tool === 'select' ? 'Click any member of a group to select it; drag to move it.' : 'Erase a whole painted group with a click or drag.';
  for (const button of document.querySelectorAll('[data-tool]')) { button.disabled = mode === 'configure'; button.classList.toggle('active', mode === 'configure' ? button.dataset.tool === 'select' : button.dataset.tool === tool); }
  for (const [type, button] of paletteButtons) { button.disabled = mode === 'configure'; button.classList.toggle('active', mode === 'edit' && tool === 'paint' && brush === type); }
  for (const id of ['new', 'example', 'import', 'export']) $(id).disabled = fileBusy || mode === 'configure';
  if (mode !== 'play') { refreshLayers(); refreshAnimationPane(); refreshInspector(); }
  refreshRecap();
  invalidate();
}

function beginConfigure(id, movementId) {
  const t = findTrigger(level, id); if (!t) return;
  if (studio) clipId = movementId ?? t.clips[0].id;
  mode = 'configure'; configId = id; selection.clear(); gesture = null; drag = null; message = 'Select a target and drag it to its destination. Other triggers are hidden.'; refresh();
}
function finishConfigure() {
  const id = configId; mode = 'edit'; configId = null; selection = new Set(id === null ? [] : [triggerKey(id)]);
  tool = 'select'; gesture = null; drag = null; message = studio ? 'Movement path saved.' : 'Trigger destinations saved.'; refresh();
}
function deleteSelection() {
  if (!selection.size || mode !== 'edit') return;
  change(() => { removeSelection(level, selection); selection.clear(); }, 'Selection removed.');
}
function setTool(next) { if (mode !== 'edit') return; tool = next; if (next !== 'select') selection.clear(); refresh(); }
for (const b of document.querySelectorAll('[data-tool]')) b.addEventListener('click', () => setTool(b.dataset.tool));
for (const b of document.querySelectorAll('[data-side-panel]')) b.addEventListener('click', () => { sidePanel = b.dataset.sidePanel; refresh(); });
for (const b of document.querySelectorAll('[data-layer-view]')) b.addEventListener('click', () => { layerView = b.dataset.layerView; refresh(); });

function cellFromPointer(event) {
  const r = canvas.getBoundingClientRect(); return { x: Math.floor((event.clientX - r.left) / r.width * level.width), y: Math.floor((event.clientY - r.top) / r.height * level.height) };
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
function paintCell(x, y) {
  if (!inside(level, x, y)) return;
  const layer = layerById(level, activeLayer); if (!layer || hidden.has(layer.id)) return;
  if (gesture.kind === 'erase') {
    const object = objectAt(layer, x, y), trigger = triggerAt(layer, x, y);
    if (object || trigger) removeSelection(level, new Set([object ? objectKey(object.group) : triggerKey(trigger.id)]));
  } else if (brush === 'trigger') {
    const painted = paintTrigger(level, activeLayer, x, y, gesture.group);
    if (painted) { selection = new Set([triggerKey(painted.id)]); if (studio) { clipId = painted.clips[0].id; sidePanel = 'animations'; } }
  } else paintObject(level, activeLayer, brush, x, y, gesture.group);
  invalidate();
}
function pick(x, y) {
  const excluded = hiddenInView();
  const layers = [...level.layers].reverse().filter(l => !excluded.has(l.id));
  const active = layers.find(l => l.id === activeLayer);
  const order = active ? [active, ...layers.filter(l => l !== active)] : layers;
  for (const layer of order) {
    if (mode === 'configure') {
      const movement = activeMovement(currentTrigger()), baseline = currentBaseline();
      const object = [...layer.objects].reverse().find(o => { const p = destination(movement, o, baseline); return isMovable(o.type) && p.x === x && p.y === y; });
      if (object) return { key: objectKey(object.group), layer: layer.id };
    } else {
      const object = objectAt(layer, x, y), trigger = triggerAt(layer, x, y);
      if (object || trigger) return { key: object ? objectKey(object.group) : triggerKey(trigger.id), layer: layer.id };
    }
  }
  return null;
}
canvas.addEventListener('pointerdown', event => {
  if (mode === 'play' || event.button !== 0 || gesture) return;
  event.preventDefault(); const c = cellFromPointer(event); if (!inside(level, c.x, c.y)) return;
  canvas.setPointerCapture(event.pointerId);
  if (mode === 'edit' && tool !== 'select') {
    if (hidden.has(activeLayer)) { setMessage('Show the active layer before drawing on it.'); return; }
    selection.clear(); gesture = { kind: tool, pointer: event.pointerId, before: cloneLevel(level), group: nextId(level), last: c };
    paintCell(c.x, c.y); return;
  }
  const hit = pick(c.x, c.y), multi = event.shiftKey || $('multi').checked;
  if (!hit) { if (!multi) selection.clear(); refresh(); return; }
  activeLayer = hit.layer;
  const toggleOnClick = multi && selection.has(hit.key) ? hit.key : null;
  if (!multi && !selection.has(hit.key)) selection.clear();
  if (studio && mode === 'edit' && hit.key.startsWith('t:')) sidePanel = 'animations';
  selection.add(hit.key); gesture = { kind: 'move', pointer: event.pointerId, before: cloneLevel(level), start: c, toggleOnClick }; drag = { x: 0, y: 0 }; refresh();
});
canvas.addEventListener('pointermove', event => {
  if (mode === 'play') return;
  const c = cellFromPointer(event); hover = inside(level, c.x, c.y) ? c : null;
  if (gesture?.pointer === event.pointerId) {
    if (gesture.kind === 'move') drag = { x: c.x - gesture.start.x, y: c.y - gesture.start.y };
    else { cellsAlong(gesture.last, c, paintCell); gesture.last = c; }
  }
  $('coords').textContent = hover ? `${hover.x + 1}, ${hover.y + 1} · ${level.width} × ${level.height}` : `${level.width} × ${level.height}`;
  invalidate();
});
function endGesture(event, cancelled = false) {
  if (!gesture || gesture.pointer !== event.pointerId) return;
  const current = gesture; gesture = null;
  if (cancelled) { level = current.before; drag = null; selection.clear(); refresh(); return; }
  if (current.kind === 'move' && drag) {
    const { x, y } = drag; drag = null;
    if (x || y) {
      const changed = mode === 'configure' ? moveDestinations(level, activeMovement(currentTrigger()), selection, x, y, currentBaseline()) : moveSelection(level, selection, x, y);
      if (!changed) { message = mode === 'configure' ? 'That destination is too far outside the page.' : 'Cannot move there: the cell is occupied or outside the page.'; refresh(); return; }
    } else if (current.toggleOnClick) selection.delete(current.toggleOnClick);
  }
  if (!recordChange(current.before, mode === 'configure' ? 'Destinations updated.' : current.kind === 'erase' ? 'Group erased.' : current.kind === 'paint' ? 'Group drawn.' : 'Selection moved.')) refresh();
}
canvas.addEventListener('pointerup', event => endGesture(event)); canvas.addEventListener('pointercancel', event => endGesture(event, true));
canvas.addEventListener('lostpointercapture', event => { if (gesture) endGesture(event, true); });
canvas.addEventListener('pointerleave', () => { if (!gesture) { hover = null; invalidate(); } });

$('new').addEventListener('click', () => replaceLevel(emptyLevel(32, 18, 'Untitled page', edition), 'Blank page. Draw a floor, place the ink blob and a door.'));
$('example').addEventListener('click', () => {
  replaceLevel(exampleLevel(), 'Example page loaded. Select a trigger to inspect it, or play-test.');
  if (studio) selectSequence(triggers(level)[0]);
});
$('title').addEventListener('change', () => { const name = $('title').value.trim(); if (name) change(() => { level.name = name; }, 'Page renamed.'); else refresh(); });
pageNote.addEventListener('change', () => {
  const note = pageNote.value.trim();
  pageNote.value = note;
  change(() => {
    if (note) level.note = note;
    else delete level.note;
  }, 'Page note updated.');
});
$('add-layer').addEventListener('click', () => change(() => { const layer = addLayer(level, `Layer ${level.layers.length + 1}`); if (layer) activeLayer = layer.id; }, 'Layer added.'));
function reorderLayer(delta) {
  change(() => { const i = level.layers.findIndex(l => l.id === activeLayer), j = i + delta; if (j < 0 || j >= level.layers.length) return; const layers = level.layers; [layers[i], layers[j]] = [layers[j], layers[i]]; }, 'Layer order updated.');
}
$('layer-up').addEventListener('click', () => reorderLayer(1)); $('layer-down').addEventListener('click', () => reorderLayer(-1));
$('layer-name').addEventListener('change', () => { const name = $('layer-name').value.trim(); if (name) change(() => { layerById(level, activeLayer).name = name; }, 'Layer renamed.'); else refresh(); });
$('remove-layer').addEventListener('click', () => {
  const layer = layerById(level, activeLayer); if (!layer || level.layers.length <= 1 || mode !== 'edit') return;
  if ((layer.objects.length || layer.triggers.length) && !confirm(`Remove “${layer.name}” and its contents? You can undo this.`)) return;
  change(() => { const keys = new Set([...layer.objects.map(o => objectKey(o.group)), ...layer.triggers.map(t => triggerKey(t.id))]); removeSelection(level, keys); level.layers = level.layers.filter(l => l !== layer); activeLayer = level.layers[0].id; selection.clear(); }, 'Layer removed.');
});
$('undo').addEventListener('click', () => restoreHistory(undo, redo)); $('redo').addEventListener('click', () => restoreHistory(redo, undo));
$('finish-config').addEventListener('click', finishConfigure);
$('import').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', async () => {
  const file = $('file').files[0]; $('file').value = ''; if (!file) return;
  fileBusy = true; refresh();
  try {
    if (file.size > 2 * 1024 * 1024) throw new Error('Level file exceeds the size limit.');
    let loaded = await decodeLevel(await file.arrayBuffer());
    if (!studio && loaded.version === STUDIO_VERSION) throw new Error('Open this v2 level in Motion Studio.');
    const upgraded = studio && loaded.version === VERSION;
    if (upgraded) loaded = upgradeToStudio(loaded);
    replaceLevel(loaded, upgraded ? `Opened ${loaded.name} as a Studio copy.` : `Opened ${loaded.name}.`);
  }
  catch (error) { setMessage(`Could not open level: ${error.message}`); }
  finally { fileBusy = false; refresh(); }
});
$('export').addEventListener('click', async () => {
  fileBusy = true; refresh();
  try {
    const bytes = await encodeLevel(level), url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
    const link = document.createElement('a'); link.href = url; link.download = `${level.name.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'page'}.moe`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 3000);
    setMessage(`Exported compressed level · ${bytes.length.toLocaleString()} bytes.`);
  } catch (error) { setMessage(`Could not export level: ${error.message}`); }
  finally { fileBusy = false; refresh(); }
});

function enterPlay() {
  if (mode === 'play') return;
  try { validateLevel(level); game = startGame(level); }
  catch (error) { setMessage(error.message); return; }
  mode = 'play'; configId = null; gesture = null; drag = null; hover = null; deaths = 0; keys.clear();
  attempts = []; attempt = beginAttempt(game); recap = null; tear = null; discarded.hidden = true;
  resetMotionLog();
  message = 'Reach the door. ← → / A D · Space / ↑ / W jump · R retry.'; refresh(); $('play-mode').blur();
}
function exitPlay() {
  if (standalone) return;
  if (mode === 'configure') { finishConfigure(); return; }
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
function freshPage() {
  game = startGame(level); attempt = beginAttempt(game); accumulator = 0;
  resetMotionLog();
}
function retry() {
  if (mode !== 'play') return;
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
  paper.dataset.ending = attempts.length > 1 && time >= contact ? 'bound' : 'loose';
  const runs = attempts.length;
  const splats = `${deaths} ink splat${deaths === 1 ? '' : 's'}`;
  const result = runs === 1 ? 'First try! 1 run replayed' : `${runs} runs layered together`;
  const playing = runs === 1 ? 'Replaying your run.' : `Playing ${runs} runs together on transparent sheets.`;
  const ending = time < replayEnd ? ' Finishing the handwriting…' : finished ? '' : ' Finishing the page…';
  $('replay-status').textContent = playbackTime < 0 ? `Page complete in ${runs === 1 ? 'one try' : `${runs} tries`}.`
    : playbackTime < recap.playDuration ? playing : `${result} · ${splats} revealed.${ending}`;
  if (time >= replayEnd && skipEnding.matches(':focus-visible')) recap.focusReplay = true;
  watchEnding.hidden = retryLevel.hidden = !finished;
  skipEnding.hidden = playbackTime < 0 || time >= replayEnd;
  if (finished && recap.focusReplay) {
    recap.focusReplay = false;
    watchEnding.focus({ preventScroll: true });
  }
  updateEndingFocus();
}
function placeEndingButtons() {
  if (!recap) return;
  recap.layout = endingLayout(level, canvas.clientWidth);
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
  const plan = planReplay(attempts);
  const quiet = reducedMotion.matches;
  const intro = quiet ? 0 : STAMP_TIME;
  const bind = attempts.length > 1 && !quiet ? STAPLE_TIME : 0;
  const replayEnd = intro + plan.duration, contact = replayEnd + bind * .51;
  const bound = replayEnd + bind, total = bound + (quiet ? 0 : WRITE_TIME);
  const beats = [intro, intro + plan.playDuration, replayEnd, contact, total];
  recap = { ...plan, time: quiet ? total : 0, intro, replayEnd, contact, bound, total, beats, circle: 0 };
  placeEndingButtons();
  message = 'Page complete! All runs are on the light table.'; refresh();
}
function drawRecap() {
  const { time, intro, replayEnd, bound, total, layout, focused, circle } = recap;
  const progress = (start, end) => time >= end ? 1 : time <= start ? 0 : (time - start) / (end - start);
  const stamp = progress(0, intro);
  const staple = attempts.length > 1 ? progress(replayEnd, bound) : 0;
  const actions = [];
  if (time >= bound) {
    const writing = total - bound;
    actions.push([watchEnding.id, progress(bound, bound + .68 * writing)], [retryLevel.id, progress(bound + .32 * writing, total)]);
  } else if (time >= intro && time < replayEnd) {
    actions.push([skipEnding.id, progress(intro, Math.min(replayEnd, intro + SKIP_WRITE_TIME))]);
  }
  drawPage(ctx, level, {
    mode, game, recap: time >= intro ? replayFrame(attempts, time - intro, recap) : null,
    ending: { layout, stamp, staple, actions, focused, circle, tries: attempts.length },
  });
}
watchEnding.addEventListener('click', () => {
  if (!recap) return;
  const transferFocus = watchEnding.matches(':focus-visible');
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
window.addEventListener('keydown', event => {
  if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement) return;
  if (mode === 'play') {
    if (!recap && bindings[event.code]) { event.preventDefault(); keys.add(event.code); }
    if (recap && event.target === document.body && (event.code === 'Space' || event.code === 'Enter')) {
      event.preventDefault();
      if (!event.repeat) showFinalSheet();
    }
    if (event.code === 'KeyR' && !event.repeat) { event.preventDefault(); retry(); }
    if (event.code === 'Escape') exitPlay(); return;
  }
  if ((event.metaKey || event.ctrlKey) && event.code === 'KeyZ') { event.preventDefault(); event.shiftKey ? restoreHistory(redo, undo) : restoreHistory(undo, redo); return; }
  if ((event.metaKey || event.ctrlKey) && event.code === 'KeyY') { event.preventDefault(); restoreHistory(redo, undo); return; }
  if (event.code === 'Escape') { if (mode === 'configure') finishConfigure(); else { selection.clear(); refresh(); } }
  if (event.code === 'Delete' || event.code === 'Backspace') { if (mode === 'edit' && selection.size) { event.preventDefault(); deleteSelection(); } }
  if (event.code === 'KeyG') setTool('paint'); if (event.code === 'KeyV') setTool('select'); if (event.code === 'KeyE') setTool('erase');
});
window.addEventListener('keyup', event => keys.delete(event.code)); window.addEventListener('blur', () => keys.clear());
for (const button of document.querySelectorAll('[data-input]')) {
  const input = button.dataset.input;
  button.addEventListener('pointerdown', event => { event.preventDefault(); button.setPointerCapture(event.pointerId); keys.add(input); });
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(name, () => keys.delete(input));
}
function input() {
  let pad; try { pad = navigator.getGamepads?.()[0]; } catch { /* Some WebViews deny gamepad access. */ }
  const axis = pad?.axes[0] || 0, result = { left: axis < -.3 || !!pad?.buttons[14]?.pressed, right: axis > .3 || !!pad?.buttons[15]?.pressed, jump: !!pad?.buttons[0]?.pressed };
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
  if (mode === 'play' && game) {
    if (recap) {
      const circling = recap.focused && recap.circle < 1;
      if (recap.time < recap.total || circling || dirty) {
        const previous = recap.time;
        recap.time = Math.min(recap.total, previous + elapsed);
        if (recap.beats.some(boundary => previous < boundary && recap.time >= boundary)) refreshRecap();
        if (circling) recap.circle = Math.min(1, recap.circle + elapsed / CIRCLE_TIME);
        drawRecap();
        dirty = false;
      }
    } else if (tear) animateTear(elapsed);
    else if (game.status === 'playing') {
      accumulator += elapsed; const current = input();
      const events = [];
      while (accumulator >= STEP && game.status === 'playing') {
        stepGame(game, current);
        recordAttempt(attempt, game);
        if (motionDebug) events.push(...game.events);
        accumulator -= STEP;
      }
      if (events.length) logMotionEvents(events);
      if (game.status === 'dead') {
        deaths++; tear = { phase: 'splash', time: 0, stain: endAttempt('dead').stain };
        $('deaths').textContent = deaths; setMessage(game.reason);
      } else if (game.status === 'won') startRecap();
      if (recap) drawRecap();
      else drawPage(ctx, level, { mode, game, deathStain: tear?.stain });
    }
  } else {
    accumulator = 0;
    if (dirty) { drawPage(ctx, level, { mode, hidden: hiddenInView(), activeLayer, layerView, selected: selection, trigger: currentTrigger(), movement: activeMovement(currentTrigger()), baseline: currentBaseline(), drag, hover }); dirty = false; }
  }
  requestAnimationFrame(frame);
}
if (studio) {
  document.body.classList.add('studio'); $('edition').textContent = 'THE NOTEBOOK / MOTION STUDIO';
  $('game-link').href = '?studio=1&play=1'; $('editor-link').href = '?studio=1';
  $('studio-switch').href = '?'; $('studio-switch').textContent = '← Classic editor'; $('selection-number').textContent = '04';
  $('config-banner').querySelector('strong').textContent = 'Edit the movement path.';
  const first = triggers(level)[0]; if (first && !standalone) selectSequence(first);
}
if (standalone) {
  document.body.classList.add('standalone');
  $('edition').hidden = true;
  $('editor-link').hidden = false;
  enterPlay();
} else refresh();
document.fonts?.ready.then(invalidate); requestAnimationFrame(frame);
