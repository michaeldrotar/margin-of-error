export const VERSION = 1;
export const RULES = 1;
export const MAX_DIMENSION = 64;
export const MAX_LAYERS = 32;
export const TYPES = Object.freeze({ BLOCK: 0, SPIKE_UP: 1, SPIKE_RIGHT: 2, SPIKE_DOWN: 3, SPIKE_LEFT: 4, EXIT: 5, SPAWN: 6 });
export const TYPE_NAMES = ['Block', 'Up spike', 'Right spike', 'Down spike', 'Left spike', 'Door', 'Ink blob'];
export const DEFAULT_SPEED = 12;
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
    for (const trigger of layer.triggers) max = Math.max(max, trigger.id);
  }
  return max + 1;
}
export const layerById = (level, id) => level.layers.find(l => l.id === id);
export const findObject = (level, id) => objects(level).find(o => o.id === id);
export const findTrigger = (level, id) => triggers(level).find(t => t.id === id);
export const objectAt = (layer, x, y) => layer.objects.find(o => o.x === x && o.y === y);
export const triggerAt = (layer, x, y) => layer.triggers.find(t => t.cells.some(c => c.x === x && c.y === y));
export const occupied = (layer, x, y) => objectAt(layer, x, y) || triggerAt(layer, x, y);

export function emptyLevel(width = 32, height = 18, name = 'Untitled page') {
  return { version: VERSION, rules: RULES, name, width, height, layers: [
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
    trigger = { id, cells: [], repeat: false, speed: DEFAULT_SPEED, targets: [] };
    layer.triggers.push(trigger);
  }
  trigger.cells.push({ x, y });
  return trigger;
}

export function selectedObjects(level, selection) {
  return objects(level).filter(o => selection.has(objectKey(o.group)));
}

export function removeSelection(level, selection) {
  const removedIds = new Set(selectedObjects(level, selection).map(o => o.id));
  for (const layer of level.layers) {
    layer.objects = layer.objects.filter(o => !selection.has(objectKey(o.group)));
    layer.triggers = layer.triggers.filter(t => !selection.has(triggerKey(t.id)));
    for (const trigger of layer.triggers) trigger.targets = trigger.targets.filter(t => !removedIds.has(t.id));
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
export function destination(trigger, object) {
  return trigger.targets.find(t => t.id === object.id) || object;
}

export function moveDestinations(level, trigger, selection, dx, dy) {
  const selected = selectedObjects(level, selection).filter(o => isMovable(o.type));
  const moved = selected.map(o => ({ id: o.id, x: destination(trigger, o).x + dx, y: destination(trigger, o).y + dy }));
  if (!moved.length || (!dx && !dy) || moved.some(t => !validDestination(level, t.x, t.y))) return false;
  const ids = new Set(moved.map(t => t.id));
  trigger.targets = trigger.targets.filter(t => !ids.has(t.id)).concat(moved);
  return true;
}

export function triggerConflicts(level) {
  const assigned = new Map(), conflicts = [];
  for (const trigger of triggers(level)) for (const cell of trigger.cells) for (const target of trigger.targets) {
    const key = `${cellKey(cell.x, cell.y)}:${target.id}`;
    const earlier = assigned.get(key);
    if (earlier && (earlier.x !== target.x || earlier.y !== target.y)) conflicts.push({ ...cell, id: target.id });
    assigned.set(key, target);
  }
  return conflicts;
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
  const terrain = level.layers[0], events = level.layers[1];
  const hazards = { id: nextId(level), name: 'Hidden spikes', objects: [], triggers: [] };
  level.layers.unshift(hazards);
  const marks = addLayer(level, 'Ink & exit');
  const fill = (layer, type, x1, x2, y1, y2) => {
    const group = nextId(level), result = [];
    for (let y = y1; y <= y2; y++) for (let x = x1; x <= x2; x++) result.push(paintObject(level, layer.id, type, x, y, group));
    return result;
  };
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
