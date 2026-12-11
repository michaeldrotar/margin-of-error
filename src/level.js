export const VERSION = 1;
export const RULES = 1;
export const STUDIO_VERSION = 2;
export const STUDIO_RULES = 2;
export const MAX_DIMENSION = 64;
export const MAX_LAYERS = 32;
export const MAX_PAGE_NOTE = 120;
export const TYPES = Object.freeze({ BLOCK: 0, SPIKE_UP: 1, SPIKE_RIGHT: 2, SPIKE_DOWN: 3, SPIKE_LEFT: 4, EXIT: 5, SPAWN: 6 });
export const TYPE_NAMES = ['Block', 'Up spike', 'Right spike', 'Down spike', 'Left spike', 'Door', 'Ink blob'];
export const DEFAULT_SPEED = 12;
export const SOURCES = Object.freeze({ PLAYER: 0, OBJECT: 1, EITHER: 2 });
export const START = Object.freeze({ AFTER: 0, WITH: 1 });
export const isSpike = type => type >= TYPES.SPIKE_UP && type <= TYPES.SPIKE_LEFT;
export const isMovable = type => type !== TYPES.SPAWN;
export const cellKey = (x, y) => `${x},${y}`;
export const objectKey = group => `o:${group}`;
export const triggerKey = id => `t:${id}`;
export const cloneLevel = level => structuredClone(level);
export const objects = level => level.layers.flatMap(layer => layer.objects);
export const triggers = level => level.layers.flatMap(layer => layer.triggers);
export const inside = (level, x, y) => Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < level.width && y < level.height;
export const validDestination = (level, x, y) => Number.isInteger(x) && Number.isInteger(y) && x >= -level.width && y >= -level.height && x < 2 * level.width && y < 2 * level.height;
export function nextId(level) {
  let max = 0;
  for (const layer of level.layers) {
    max = Math.max(max, layer.id);
    for (const object of layer.objects) max = Math.max(max, object.id, object.group);
    for (const trigger of layer.triggers) {
      max = Math.max(max, trigger.id);
      for (const clip of trigger.clips || []) max = Math.max(max, clip.id);
    }
  }
  return max + 1;
}
export const layerById = (level, id) => level.layers.find(l => l.id === id);
export const findObject = (level, id) => objects(level).find(o => o.id === id);
export const findTrigger = (level, id) => triggers(level).find(t => t.id === id);
export const objectAt = (layer, x, y) => layer.objects.find(o => o.x === x && o.y === y);
export const triggerAt = (layer, x, y) => layer.triggers.find(t => t.cells.some(c => c.x === x && c.y === y));
export const occupied = (layer, x, y) => objectAt(layer, x, y) || triggerAt(layer, x, y);

export function layerSummary(layer) {
  const counts = new Map();
  const count = name => counts.set(name, (counts.get(name) || 0) + 1);
  for (const object of layer.objects) count(isSpike(object.type) ? 'spike' : TYPE_NAMES[object.type].toLowerCase());
  for (const trigger of layer.triggers) for (const cell of trigger.cells) count('trigger cell');
  return [...counts].map(([name, total]) => `${total} ${name}${total === 1 ? '' : 's'}`).join(' · ') || 'Empty sheet';
}

export function emptyLevel(width = 32, height = 18, name = 'Untitled page', version = VERSION) {
  return { version, rules: version === STUDIO_VERSION ? STUDIO_RULES : RULES, name, width, height, layers: [
    { id: 1, name: 'Graphite', objects: [], triggers: [] },
    { id: 2, name: 'Triggers', objects: [], triggers: [] },
  ] };
}

export function addLayer(level, name = 'New layer') {
  if (level.layers.length >= MAX_LAYERS) return null;
  const layer = { id: nextId(level), name, objects: [], triggers: [] };
  level.layers.push(layer);
  return layer;
}

// Each brush stroke shares a stable group ID; individual tile IDs remain targetable.
export function paintObject(level, layerId, type, x, y, group = nextId(level)) {
  const layer = layerById(level, layerId);
  if (!layer || !inside(level, x, y) || occupied(layer, x, y)) return null;
  if (type === TYPES.EXIT || type === TYPES.SPAWN) {
    for (const source of level.layers) {
      const existing = source.objects.find(o => o.type === type);
      if (existing) {
        source.objects = source.objects.filter(o => o !== existing);
        Object.assign(existing, { x, y });
        layer.objects.push(existing);
        return existing;
      }
    }
  }
  const object = { id: Math.max(nextId(level), group), type, x, y, group };
  layer.objects.push(object);
  return object;
}

export function paintTrigger(level, layerId, x, y, id = nextId(level)) {
  const layer = layerById(level, layerId);
  if (!layer || !inside(level, x, y) || occupied(layer, x, y)) return null;
  let trigger = layer.triggers.find(t => t.id === id);
  if (!trigger) {
    trigger = level.version === STUDIO_VERSION
      ? { id, cells: [], repeat: false, source: SOURCES.PLAYER, clips: [] }
      : { id, cells: [], repeat: false, speed: DEFAULT_SPEED, targets: [] };
    layer.triggers.push(trigger);
    if (trigger.clips) addClip(level, trigger);
  }
  trigger.cells.push({ x, y });
  return trigger;
}

export const movements = trigger => trigger.clips || [trigger];

export function addClip(level, trigger) {
  if (!trigger.clips || trigger.clips.length >= 64) return null;
  const clip = { id: nextId(level), start: START.AFTER, speed: DEFAULT_SPEED, targets: [] };
  trigger.clips.push(clip);
  return clip;
}

export function moveClip(trigger, id, delta) {
  const i = trigger.clips.findIndex(c => c.id === id), j = i + delta;
  if (i < 0 || j < 0 || j >= trigger.clips.length) return false;
  [trigger.clips[i], trigger.clips[j]] = [trigger.clips[j], trigger.clips[i]];
  trigger.clips[0].start = START.AFTER;
  return true;
}

export function removeClip(trigger, id) {
  if (trigger.clips.length <= 1) return false;
  trigger.clips = trigger.clips.filter(c => c.id !== id);
  trigger.clips[0].start = START.AFTER;
  return true;
}

export function motionBatches(trigger) {
  const batches = [];
  for (const clip of movements(trigger)) {
    if (!batches.length || clip.start !== START.WITH) batches.push([]);
    batches.at(-1).push(clip);
  }
  return batches;
}

// A clip is authored in the position left by the preceding completed batches.
export function motionBaseline(trigger, clipId) {
  const positions = new Map();
  for (const batch of motionBatches(trigger)) {
    if (batch.some(c => c.id === clipId)) break;
    for (const clip of batch) for (const target of clip.targets) positions.set(target.id, target);
  }
  return positions;
}

export function upgradeToStudio(level) {
  const upgraded = cloneLevel(level);
  if (upgraded.version === STUDIO_VERSION) return upgraded;
  let id = nextId(upgraded);
  upgraded.version = STUDIO_VERSION; upgraded.rules = STUDIO_RULES;
  for (const layer of upgraded.layers) layer.triggers = layer.triggers.map(t => ({
    id: t.id, cells: t.cells, repeat: t.repeat, source: SOURCES.PLAYER,
    clips: [{ id: id++, start: START.AFTER, speed: t.speed, targets: t.targets }],
  }));
  return upgraded;
}

export function selectedObjects(level, selection) {
  return objects(level).filter(o => selection.has(objectKey(o.group)));
}

export function removeSelection(level, selection) {
  const removedIds = new Set(selectedObjects(level, selection).map(o => o.id));
  for (const layer of level.layers) {
    layer.objects = layer.objects.filter(o => !selection.has(objectKey(o.group)));
    layer.triggers = layer.triggers.filter(t => !selection.has(triggerKey(t.id)));
    for (const trigger of layer.triggers) for (const movement of movements(trigger)) movement.targets = movement.targets.filter(t => !removedIds.has(t.id));
  }
}

export function moveSelection(level, selection, dx, dy) {
  const moved = [];
  if (!dx && !dy) return false;
  for (const layer of level.layers) {
    const movingObjects = layer.objects.filter(o => selection.has(objectKey(o.group)));
    const movingTriggers = layer.triggers.filter(t => selection.has(triggerKey(t.id)));
    const fixed = new Set([
      ...layer.objects.filter(o => !movingObjects.includes(o)).map(o => cellKey(o.x, o.y)),
      ...layer.triggers.filter(t => !movingTriggers.includes(t)).flatMap(t => t.cells.map(c => cellKey(c.x, c.y))),
    ]);
    for (const c of [...movingObjects, ...movingTriggers.flatMap(t => t.cells)]) {
      if (!inside(level, c.x + dx, c.y + dy) || fixed.has(cellKey(c.x + dx, c.y + dy))) return false;
      moved.push(c);
    }
  }
  for (const c of moved) { c.x += dx; c.y += dy; }
  return moved.length > 0;
}

// Target staging is relative to previously authored destinations, not initial positions.
export function destination(movement, object, baseline) {
  return movement.targets.find(t => t.id === object.id) || baseline?.get(object.id) || object;
}

export function moveDestinations(level, movement, selection, dx, dy, baseline) {
  const selected = selectedObjects(level, selection).filter(o => isMovable(o.type));
  const moved = selected.map(o => ({ id: o.id, x: destination(movement, o, baseline).x + dx, y: destination(movement, o, baseline).y + dy }));
  if (!moved.length || (!dx && !dy) || moved.some(t => !validDestination(level, t.x, t.y))) return false;
  const ids = new Set(moved.map(t => t.id));
  movement.targets = movement.targets.filter(t => !ids.has(t.id)).concat(moved);
  return true;
}

export function triggerConflicts(level) {
  const assigned = new Map(), conflicts = [];
  for (const trigger of triggers(level)) for (const cell of trigger.cells) for (const target of motionBatches(trigger)[0].flatMap(c => c.targets)) {
    const key = `${cellKey(cell.x, cell.y)}:${target.id}`;
    const earlier = assigned.get(key);
    if (earlier && (earlier.x !== target.x || earlier.y !== target.y)) conflicts.push({ ...cell, id: target.id });
    assigned.set(key, target);
  }
  for (const trigger of triggers(level)) for (const batch of motionBatches(trigger).slice(1)) {
    const within = new Map();
    for (const target of batch.flatMap(c => c.targets)) {
      const earlier = within.get(target.id);
      if (earlier && (earlier.x !== target.x || earlier.y !== target.y)) conflicts.push({ ...trigger.cells[0], id: target.id });
      within.set(target.id, target);
    }
  }
  return conflicts;
}

function paintRectangle(level, layer, type, x1, x2, y1, y2) {
  const group = nextId(level), result = [];
  for (let y = y1; y <= y2; y++) for (let x = x1; x <= x2; x++) result.push(paintObject(level, layer.id, type, x, y, group));
  return result;
}

export function sampleStudioLevel() {
  const level = emptyLevel(32, 18, 'Chain reaction', STUDIO_VERSION);
  level.note = 'Just walk under it. What could go wrong?';
  const [terrain, events] = level.layers;
  const hazards = { id: nextId(level), name: 'Hidden ink teeth', objects: [], triggers: [] };
  level.layers.unshift(hazards);
  const scenery = addLayer(level, 'Moving graphite'), marks = addLayer(level, 'Ink & exit');
  const fill = (layer, type, x1, x2, y1, y2) => paintRectangle(level, layer, type, x1, x2, y1, y2);
  fill(terrain, TYPES.BLOCK, 0, 31, 14, 17);
  const mover = fill(scenery, TYPES.BLOCK, 10, 11, 6, 6);
  const spikes = fill(hazards, TYPES.SPIKE_UP, 19, 21, 14, 14);
  const ledge = fill(terrain, TYPES.BLOCK, 26, 30, 12, 12);
  paintObject(level, marks.id, TYPES.SPAWN, 2, 13);
  const door = paintObject(level, marks.id, TYPES.EXIT, 29, 13);
  const first = paintTrigger(level, events.id, 7, 13);
  first.clips[0].speed = 8;
  first.clips[0].targets = mover.map(o => ({ id: o.id, x: o.x + 7, y: o.y }));
  const lower = addClip(level, first);
  lower.speed = 8;
  lower.targets = mover.map(o => ({ id: o.id, x: o.x + 7, y: o.y + 2 }));
  const second = paintTrigger(level, events.id, 14, 6);
  second.source = SOURCES.OBJECT;
  second.clips[0].speed = 12;
  second.clips[0].targets = spikes.map(o => ({ id: o.id, x: o.x, y: o.y - 1 }));
  const shiftDoor = addClip(level, second);
  shiftDoor.start = START.WITH;
  shiftDoor.speed = 6;
  shiftDoor.targets = [{ id: door.id, x: door.x, y: 11 }];
  const slideLedge = addClip(level, second);
  slideLedge.speed = 8;
  slideLedge.targets = ledge.map(o => ({ id: o.id, x: o.x - 1, y: o.y }));
  return level;
}

export function playabilityIssues(level) {
  const all = objects(level);
  return [
    ...(!all.some(o => o.type === TYPES.SPAWN) ? ['Place the ink blob (spawn).'] : []),
    ...(!all.some(o => o.type === TYPES.EXIT) ? ['Place a door (exit).'] : []),
  ];
}

export function sampleLevel() {
  const level = emptyLevel(32, 18, 'Mind the margin');
  level.note = "Walk to the door. That's it. Promise.";
  const terrain = level.layers[0], events = level.layers[1];
  const hazards = { id: nextId(level), name: 'Hidden spikes', objects: [], triggers: [] };
  level.layers.unshift(hazards);
  const marks = addLayer(level, 'Ink & exit');
  const fill = (layer, type, x1, x2, y1, y2) => paintRectangle(level, layer, type, x1, x2, y1, y2);
  fill(terrain, TYPES.BLOCK, 0, 9, 14, 17);
  const falling = fill(terrain, TYPES.BLOCK, 10, 14, 14, 17);
  fill(terrain, TYPES.BLOCK, 15, 31, 14, 17);
  const spikes = fill(hazards, TYPES.SPIKE_UP, 21, 23, 14, 14);
  paintObject(level, marks.id, TYPES.SPAWN, 2, 13);
  paintObject(level, marks.id, TYPES.EXIT, 29, 13);
  const drop = paintTrigger(level, events.id, 10, 13);
  drop.speed = 25;
  drop.targets = falling.map(o => ({ id: o.id, x: o.x, y: o.y + 5 }));
  const pop = paintTrigger(level, events.id, 19, 13);
  pop.speed = 18;
  pop.targets = spikes.map(o => ({ id: o.id, x: o.x, y: o.y - 1 }));
  return level;
}
