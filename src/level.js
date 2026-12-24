export const VERSION = 1;
export const RULES = 1;
export const MAX_DIMENSION = 64;
export const MAX_LAYERS = 32;
export const MAX_PAGE_NAME = 100;
export const MAX_PAGE_NOTE = 120;
export const MAX_ITEM_NAME = 60;
export const TYPES = Object.freeze({
  BLOCK: 0, SPIKE_UP: 1, SPIKE_RIGHT: 2, SPIKE_DOWN: 3, SPIKE_LEFT: 4, EXIT: 5, SPAWN: 6, ONE_WAY: 7,
  SPRING: 8, SPRING_RIGHT: 9, SPRING_DOWN: 10, SPRING_LEFT: 11,
  SMALL_SPIKE_UP: 12, SMALL_SPIKE_RIGHT: 13, SMALL_SPIKE_DOWN: 14, SMALL_SPIKE_LEFT: 15,
  SPIKE_LINE_UP: 16, SPIKE_LINE_RIGHT: 17, SPIKE_LINE_DOWN: 18, SPIKE_LINE_LEFT: 19,
  BUZZSAW: 20, COIN: 21,
});
export const TYPE_NAMES = [
  'Block', ...Array(4).fill('Spike'), 'Door', 'Ink blob', 'One-way platform', ...Array(4).fill('Spring'),
  ...Array(4).fill('Small Spike'), ...Array(4).fill('Spike Line'), 'Buzzsaw', 'Coin',
];
export const SPRING_SURFACE = .65;
export const BUZZSAW_RADIUS = .49;
export const COIN_RADIUS = .3;
export const DEFAULT_SPEED = 12;
export const MIN_SPEED = 1;
export const MAX_SPEED = 100;
// Each preset is about double the one before it, so the steps feel even.
export const SPEED_PRESETS = Object.freeze([[3, 'Creep'], [6, 'Walk'], [DEFAULT_SPEED, 'Normal'], [25, 'Fast'], [50, 'Snap'], [MAX_SPEED, 'Blink']]);
const ROTATABLE = [TYPES.SPIKE_UP, TYPES.SPRING, TYPES.SMALL_SPIKE_UP, TYPES.SPIKE_LINE_UP];
export const brushType = type => ROTATABLE.find(base => type >= base && type < base + 4) ?? type;
export const canRotateTile = type => ROTATABLE.includes(brushType(type));
export const rotation = type => type - brushType(type);
export const turnTile = type => brushType(type) + (rotation(type) + 1) % 4;
export const isSpring = type => type >= TYPES.SPRING && type <= TYPES.SPRING_LEFT;
export const isSpike = type => (type >= TYPES.SPIKE_UP && type <= TYPES.SPIKE_LEFT) || (type >= TYPES.SMALL_SPIKE_UP && type <= TYPES.SPIKE_LINE_LEFT);
export const isMovable = type => type !== TYPES.SPAWN;
export const isUnique = type => type === TYPES.SPAWN || type === TYPES.EXIT;
export const cellKey = (x, y) => `${x},${y}`;
export const objectKey = group => `o:${group}`;
export const triggerKey = id => `t:${id}`;
export const triggerItemKey = trigger => trigger.group === undefined ? triggerKey(trigger.id) : objectKey(trigger.group);
export const cloneLevel = level => structuredClone(level);
export const objects = level => level.layers.flatMap(layer => layer.objects);
export const triggers = level => level.layers.flatMap(layer => layer.triggers);
export const inside = (level, x, y) => Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < level.width && y < level.height;
export const validDestination = (level, x, y) => Number.isInteger(x) && Number.isInteger(y) && x >= -level.width && y >= -level.height && x < 2 * level.width && y < 2 * level.height;
export const validPlacement = (level, x, y, type) => (Number.isInteger(type) && isMovable(type) ? validDestination : inside)(level, x, y);
export function nextId(level) {
  let max = 0;
  for (const layer of level.layers) {
    max = Math.max(max, layer.id);
    for (const object of layer.objects) max = Math.max(max, object.id, object.group);
    for (const trigger of layer.triggers) max = Math.max(max, trigger.id, trigger.group ?? 0);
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
  for (const object of layer.objects) count(TYPE_NAMES[object.type].toLowerCase());
  for (const trigger of layer.triggers) for (const cell of trigger.cells) count('trigger cell');
  return [...counts].map(([name, total]) => `${total} ${name}${total === 1 ? '' : 's'}`).join(' · ') || 'Empty sheet';
}

export function emptyLevel(width = 32, height = 18, name = 'Untitled page', layerNames = ['Graphite', 'Triggers']) {
  const layers = layerNames.map((name, index) => ({ id: index + 1, name, objects: [], triggers: [] }));
  return { version: VERSION, rules: RULES, name, width, height, layers };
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
  if (!layer || !validPlacement(level, x, y, type) || occupied(layer, x, y)) return null;
  if (isUnique(type)) {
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
  if (!layer || !validPlacement(level, x, y) || occupied(layer, x, y)) return null;
  let trigger = layer.triggers.find(t => t.id === id);
  if (!trigger) {
    trigger = { id, cells: [], repeat: false, speed: DEFAULT_SPEED, targets: [] };
    layer.triggers.push(trigger);
  }
  trigger.cells.push({ x, y });
  return trigger;
}

export function extendTrigger(level, layerId, strokeId, targetId) {
  const layer = layerById(level, layerId);
  const target = layer?.triggers.find(trigger => trigger.id === targetId);
  if (!target) return null;
  const index = layer.triggers.findIndex(trigger => trigger.id === strokeId);
  if (index >= 0 && strokeId !== targetId) {
    const [stroke] = layer.triggers.splice(index, 1);
    target.cells.push(...stroke.cells);
  }
  return target;
}

// Gives every cell after the first its own trigger with the same settings and motion.
export function splitTrigger(level, trigger) {
  const layer = level.layers.find(l => l.triggers.includes(trigger));
  let id = nextId(level);
  const parts = trigger.cells.slice(1).map(cell => ({ ...cloneLevel(trigger), id: id++, cells: [cell] }));
  trigger.cells = trigger.cells.slice(0, 1);
  layer.triggers.splice(layer.triggers.indexOf(trigger) + 1, 0, ...parts);
  return [trigger, ...parts];
}

export function selectedObjects(level, selection) {
  return objects(level).filter(o => selection.has(objectKey(o.group)));
}

export function eraseCell(level, layerId, x, y) {
  const layer = layerById(level, layerId);
  if (!layer) return;
  const object = objectAt(layer, x, y);
  if (object) {
    layer.objects.splice(layer.objects.indexOf(object), 1);
    pruneReferences(level, new Set([object.id]));
    return;
  }
  const trigger = triggerAt(layer, x, y);
  if (!trigger) return;
  trigger.cells = trigger.cells.filter(cell => cell.x !== x || cell.y !== y);
  if (!trigger.cells.length) {
    layer.triggers.splice(layer.triggers.indexOf(trigger), 1);
    pruneReferences(level);
  }
}

export function removeSelection(level, selection, onlyLayer) {
  const removedIds = new Set();
  for (const layer of level.layers) {
    if (onlyLayer !== undefined && layer.id !== onlyLayer) continue;
    layer.objects = layer.objects.filter(o => {
      if (!selection.has(objectKey(o.group))) return true;
      removedIds.add(o.id);
      return false;
    });
    layer.triggers = layer.triggers.filter(t => !selection.has(triggerItemKey(t)));
  }
  pruneReferences(level, removedIds);
}

function pruneReferences(level, removedIds) {
  if (removedIds?.size) {
    for (const trigger of triggers(level)) trigger.targets = trigger.targets.filter(target => !removedIds.has(target.id));
  }
  if (level.names) {
    const remaining = new Set([...objects(level).map(o => objectKey(o.group)), ...triggers(level).map(triggerItemKey)]);
    for (const key of Object.keys(level.names)) if (!remaining.has(key)) delete level.names[key];
    if (!Object.keys(level.names).length) delete level.names;
  }
}

// Splits a layer into the selected objects and triggers and what everything else keeps in each occupied cell.
function selectedOnLayer(layer, selection) {
  const chosenObject = o => selection.has(objectKey(o.group)), chosenTrigger = t => selection.has(triggerItemKey(t));
  const objects = layer.objects.filter(chosenObject), triggers = layer.triggers.filter(chosenTrigger);
  const fixed = new Map([
    ...layer.objects.filter(o => !chosenObject(o)).map(o => [cellKey(o.x, o.y), o]),
    ...layer.triggers.filter(t => !chosenTrigger(t)).flatMap(t => t.cells.map(c => [cellKey(c.x, c.y), { x: c.x, y: c.y, trigger: t }])),
  ]);
  return { objects, triggers, cells: [...objects, ...triggers.flatMap(t => t.cells)], fixed };
}

export function moveSelection(level, selection, dx, dy) {
  const moved = [];
  if (!dx && !dy) return false;
  for (const layer of level.layers) {
    const { cells, fixed } = selectedOnLayer(layer, selection);
    for (const c of cells) {
      if (!validPlacement(level, c.x + dx, c.y + dy, c.type) || fixed.has(cellKey(c.x + dx, c.y + dy))) return false;
      moved.push(c);
    }
  }
  for (const c of moved) { c.x += dx; c.y += dy; }
  return moved.length > 0;
}

// A selection moves between layers as a unit and keeps its spacing, so a move stops once any part reaches the edge.
export function layerShift(level, selection, direction) {
  const held = level.layers.flatMap((layer, index) => selectedOnLayer(layer, selection).cells.length ? [index] : []);
  if (!held.length) return 0;
  const bottom = held[0], top = held.at(-1), last = level.layers.length - 1;
  return { front: last - top, forward: Math.min(1, last - top), backward: -Math.min(1, bottom), back: -bottom }[direction];
}

// Objects and triggers keep their IDs, so trigger links and names follow them to the new layer.
// Nothing moves if other items fill any destination cell. Each blocked layer lists the objects and trigger cells in the way.
export function moveSelectionLayers(level, selection, shift) {
  const moves = level.layers
    .map((layer, index) => ({ from: layer, to: level.layers[index + shift], ...selectedOnLayer(layer, selection) }))
    .filter(move => move.cells.length);
  if (!shift || !moves.length || moves.some(move => !move.to)) return null;
  const blocked = moves.flatMap(({ to, cells }) => {
    const { fixed } = selectedOnLayer(to, selection);
    const inTheWay = cells.map(c => fixed.get(cellKey(c.x, c.y))).filter(Boolean);
    return inTheWay.length ? [{ layer: to, inTheWay }] : [];
  });
  if (blocked.length) return { blocked };
  for (const { from, objects, triggers } of moves) {
    from.objects = from.objects.filter(o => !objects.includes(o));
    from.triggers = from.triggers.filter(t => !triggers.includes(t));
  }
  for (const { to, objects, triggers } of moves) {
    to.objects.push(...objects);
    to.triggers.push(...triggers);
  }
  return { moved: new Map(moves.map(({ from, to }) => [from.id, to.id])) };
}

export function destination(trigger, object) {
  return trigger.targets.find(t => t.id === object.id) || object;
}

export const targetSpeed = (trigger, target) => target.speed ?? trigger.speed;

function selectedDestinations(level, trigger, selection) {
  const targets = new Map(trigger.targets.map(target => [target.id, target]));
  return selectedObjects(level, selection).filter(o => isMovable(o.type)).map(object => {
    if (targets.has(object.id)) return targets.get(object.id);
    const { id, x, y } = object;
    return { id, x, y, ...(trigger.speed === DEFAULT_SPEED ? {} : { speed: DEFAULT_SPEED }) };
  });
}

export function connectSelection(level, trigger, selection) {
  const existing = new Set(trigger.targets.map(target => target.id));
  const added = selectedDestinations(level, trigger, selection).filter(target => !existing.has(target.id));
  trigger.targets = trigger.targets.concat(added);
  return added.length > 0;
}

export function moveDestinations(level, trigger, selection, dx, dy) {
  if (!dx && !dy) return false;
  const moved = selectedDestinations(level, trigger, selection).map(t => ({ ...t, x: t.x + dx, y: t.y + dy }));
  if (!moved.length || moved.some(t => !validDestination(level, t.x, t.y))) return false;
  // Connections keep their order, and newly connected items join the end.
  const connected = new Set(trigger.targets.map(t => t.id)), updates = new Map(moved.map(t => [t.id, t]));
  trigger.targets = trigger.targets.map(t => updates.get(t.id) ?? t).concat(moved.filter(t => !connected.has(t.id)));
  return true;
}

export function triggerConflicts(level) {
  const assigned = new Map(), conflicts = [];
  const signature = (trigger, target) => `${target.x},${target.y},${targetSpeed(trigger, target)}`;
  for (const trigger of triggers(level)) for (const cell of trigger.cells) for (const target of trigger.targets) {
    const key = `${cellKey(cell.x, cell.y)}:${target.id}`;
    const earlier = assigned.get(key), next = signature(trigger, target);
    if (earlier && earlier !== next) conflicts.push({ ...cell, id: target.id });
    assigned.set(key, next);
  }
  return conflicts;
}

function paintRectangle(level, layer, type, x1, x2, y1, y2) {
  const group = nextId(level), result = [];
  for (let y = y1; y <= y2; y++) for (let x = x1; x <= x2; x++) result.push(paintObject(level, layer.id, type, x, y, group));
  return result;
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
  const falling = fill(terrain, TYPES.BLOCK, 10, 11, 14, 17);
  fill(terrain, TYPES.BLOCK, 12, 24, 14, 17);
  fill(terrain, TYPES.BLOCK, 25, 26, 15, 17);
  fill(terrain, TYPES.BLOCK, 27, 31, 14, 17);
  fill(terrain, TYPES.SPIKE_LINE_UP, 25, 26, 14, 14);
  fill(terrain, TYPES.SPRING, 12, 12, 13, 13);
  fill(terrain, TYPES.SMALL_SPIKE_UP, 14, 14, 13, 13);
  const ledge = fill(terrain, TYPES.ONE_WAY, 15, 17, 11, 11);
  const saw = fill(terrain, TYPES.BUZZSAW, 18, 18, 13, 13);
  const ceiling = [...fill(terrain, TYPES.BLOCK, 24, 27, 5, 6), ...fill(terrain, TYPES.SPIKE_DOWN, 25, 26, 7, 7)];
  const spikes = fill(hazards, TYPES.SPIKE_UP, 21, 21, 14, 14);
  paintObject(level, marks.id, TYPES.SPAWN, 2, 13);
  paintObject(level, marks.id, TYPES.EXIT, 29, 13);
  paintObject(level, marks.id, TYPES.COIN, 17, 10);
  paintObject(level, marks.id, TYPES.COIN, 26, 12);
  const set = (x, y1, y2, speed, targets) => {
    const trigger = paintTrigger(level, events.id, x, y1);
    for (let y = y1 + 1; y <= y2; y++) paintTrigger(level, events.id, x, y, trigger.id);
    Object.assign(trigger, { speed, targets });
  };
  const shift = (tiles, dx, dy) => tiles.map(o => ({ id: o.id, x: o.x + dx, y: o.y + dy }));
  set(10, 13, 13, 25, shift(falling, 0, 5));
  set(19, 9, 13, 18, shift(spikes, 0, -1));
  set(16, 10, 10, 3, [...shift(ledge, 1, 0), ...shift(saw, -3, 0)]);
  set(23, 11, 13, 6, shift(ceiling, 0, 3));
  return level;
}
