import {
  TYPE_NAMES, MAX_LAYERS, objects, cloneLevel, nextId, layerById, cellKey, objectKey,
  triggerKey, triggerItemKey, isMovable, isUnique, targetSpeed, inside, validDestination, validPlacement, removeSelection, splitTrigger,
} from './level.js';

export function itemsOnLayers(layers) {
  const groups = new Map();
  function itemFor(key, layer) {
    if (!groups.has(key)) groups.set(key, { key, tiles: [], triggers: [], cells: [], layers: new Set() });
    const item = groups.get(key);
    item.owner = layer.id;
    item.layers.add(layer.id);
    return item;
  }
  for (const layer of layers) {
    for (const tile of layer.objects) {
      const item = itemFor(objectKey(tile.group), layer);
      item.tiles.push(tile);
      item.cells.push(tile);
    }
    for (const trigger of layer.triggers) {
      const item = itemFor(triggerItemKey(trigger), layer);
      item.triggers.push(trigger);
      for (const cell of trigger.cells) item.cells.push(cell);
    }
  }
  return Array.from(groups.values(), item => {
    const labels = new Set(item.tiles.map(tile => TYPE_NAMES[tile.type]));
    if (item.triggers.length) labels.add('Trigger');
    if (labels.size > 1) item.label = 'Group';
    else {
      const label = labels.values().next().value;
      item.label = item.cells.length > 1 ? `${label} Group` : label;
    }
    return item;
  });
}

export const layerItems = layer => itemsOnLayers([layer]);
// An item key ends with its group or trigger ID, and newer items get higher IDs.
const itemId = item => Number(item.key.slice(2));
export const newestFirst = items => [...items].sort((a, b) => itemId(b) - itemId(a));

export function namedItems(level) {
  const items = itemsOnLayers(level.layers), byLabel = new Map();
  for (const item of newestFirst(items).reverse()) {
    const [tile] = item.tiles;
    if (item.cells.length === 1 && isUnique(tile?.type)) {
      item.name = level.names?.[item.key] || item.label;
      continue;
    }
    const number = (byLabel.get(item.label) ?? 0) + 1;
    byLabel.set(item.label, number);
    item.name = level.names?.[item.key] || `${item.label} ${number}`;
  }
  return items;
}

export function connectionIndex(items) {
  const byId = new Map();
  for (const item of items) for (const tile of item.tiles) byId.set(tile.id, { item, tile });
  return byId;
}

export function triggerConnections(trigger, byId) {
  const connections = new Map();
  for (const target of trigger.targets) {
    const entry = byId.get(target.id);
    if (!entry) continue;
    const { item, tile: origin } = entry;
    if (!connections.has(item.key)) connections.set(item.key, { item, tiles: [] });
    connections.get(item.key).tiles.push({ target, origin });
  }
  const common = values => values.every(value => value === values[0]) ? values[0] : null;
  // New connections join the end of the targets, so reversing lists the newest first.
  return [...connections.values()].reverse().map(({ item, tiles }) => ({
    item, tiles,
    dx: common(tiles.map(({ target, origin }) => target.x - origin.x)),
    dy: common(tiles.map(({ target, origin }) => target.y - origin.y)),
    speed: common(tiles.map(({ target }) => targetSpeed(trigger, target))),
  }));
}

export function box(from, to) {
  return {
    left: Math.min(from.x, to.x), right: Math.max(from.x, to.x),
    top: Math.min(from.y, to.y), bottom: Math.max(from.y, to.y),
  };
}

const inBox = ({ x, y }, { left, right, top, bottom }) => x >= left && x <= right && y >= top && y <= bottom;

export function itemsInBox(level, bounds, hidden, position = cell => cell, onlyMovable) {
  const selected = new Set();
  for (const layer of level.layers) {
    if (hidden.has(layer.id)) continue;
    for (const item of layerItems(layer)) {
      const cells = onlyMovable ? item.tiles.filter(tile => isMovable(tile.type)) : item.cells;
      if (cells.some(tile => inBox(position(tile), bounds))) selected.add(item.key);
    }
  }
  return selected;
}

export function groupingAction(items) {
  if (items.length > 1) return 'Group';
  if (items[0]?.cells.length > 1) return 'Ungroup';
  return null;
}

// Tiles that no trigger moves yet follow the nearest tile in their group that does move, for each trigger that moves it.
function followGroup(level, tiles) {
  const all = level.layers.flatMap(layer => layer.triggers), moving = new Set(all.flatMap(trigger => trigger.targets.map(target => target.id)));
  const leaders = tiles.filter(tile => moving.has(tile.id));
  if (!leaders.length) return;
  for (const tile of tiles) {
    if (moving.has(tile.id) || !isMovable(tile.type)) continue;
    const distance = leader => Math.abs(leader.x - tile.x) + Math.abs(leader.y - tile.y);
    const leader = leaders.reduce((nearest, next) => distance(next) < distance(nearest) ? next : nearest);
    for (const trigger of all) {
      const target = trigger.targets.find(target => target.id === leader.id);
      if (!target) continue;
      const x = tile.x + target.x - leader.x, y = tile.y + target.y - leader.y;
      if (validDestination(level, x, y)) trigger.targets.push({ ...target, id: tile.id, x, y });
    }
  }
}

export function regroup(level, items, existingGroup) {
  const action = groupingAction(items);
  if (!action) return null;
  const group = existingGroup ?? nextId(level), key = objectKey(group), selection = new Set();
  const name = level.names?.[key] ?? items.map(item => level.names?.[item.key]).find(Boolean);
  for (const item of items) {
    if (level.names) delete level.names[item.key];
    for (const tile of item.tiles) {
      tile.group = action === 'Group' ? group : tile.id;
      selection.add(objectKey(tile.group));
    }
    for (const trigger of item.triggers) {
      if (action === 'Group') trigger.group = group;
      else delete trigger.group;
      for (const part of action === 'Group' ? [trigger] : splitTrigger(level, trigger)) selection.add(triggerItemKey(part));
    }
  }
  if (action === 'Group') followGroup(level, items.flatMap(item => item.tiles));
  if (name && action === 'Group') level.names[key] = name;
  if (level.names && !Object.keys(level.names).length) delete level.names;
  return selection;
}

// Items a stroke touched join one group, keeping the first touched item's group.
export function mergePaintedGroups(level, keys) {
  const [first] = keys;
  const items = itemsOnLayers(level.layers).filter(item => keys.has(item.key));
  const kept = items.find(item => item.key === first);
  if (items.length > 1) regroup(level, items, kept?.tiles[0]?.group ?? kept?.triggers[0]?.group);
}

export function copyItems(level, selection) {
  const copy = cloneLevel(level);
  const unselected = new Set(copy.layers.flatMap(layer => layerItems(layer).map(item => item.key)).filter(key => !selection.has(key)));
  removeSelection(copy, unselected);
  copy.layers = copy.layers.filter(layer => layer.objects.length || layer.triggers.length);
  return copy;
}

function pasteOffset(level, plans) {
  const allCells = plans.flatMap(plan => plan.cells);
  const bounds = allCells.reduce((b, c) => {
    const margin = !inside(level, c.x, c.y);
    const width = margin ? level.width : 0, height = margin ? level.height : 0;
    return {
      left: Math.max(b.left, -width - c.x), right: Math.min(b.right, level.width + width - c.x),
      top: Math.max(b.top, -height - c.y), bottom: Math.min(b.bottom, level.height + height - c.y),
    };
  }, { left: -Infinity, right: Infinity, top: -Infinity, bottom: Infinity });
  const offsets = [];
  for (let y = bounds.top; y < bounds.bottom; y++) {
    for (let x = bounds.left; x < bounds.right; x++) offsets.push({ x, y });
  }
  offsets.sort((a, b) => (Math.abs(a.x) + Math.abs(a.y)) - (Math.abs(b.x) + Math.abs(b.y)) || b.y - a.y || b.x - a.x);
  return offsets.find(({ x, y }) => plans.every(plan =>
    plan.cells.every(c => validPlacement(level, c.x + x, c.y + y, c.type) && !plan.occupied.has(cellKey(c.x + x, c.y + y))) &&
    plan.targets.every(t => validDestination(level, t.x + x, t.y + y))));
}

export function pasteItems(level, copy, activeLayer) {
  if (!copy.layers.some(layer => layer.objects.length || layer.triggers.length)) throw new Error('There is nothing to paste.');
  const unique = new Set(objects(level).filter(o => isUnique(o.type)).map(o => o.type));
  for (const o of objects(copy)) if (unique.has(o.type)) throw new Error(`This page already has a ${TYPE_NAMES[o.type].toLowerCase()}.`);
  const next = cloneLevel(level);
  let id = nextId(next);
  const occupiedCells = layer => new Set(layerItems(layer).flatMap(item => item.cells.map(c => cellKey(c.x, c.y))));
  const plans = copy.layers.map(source => {
    let target = copy.layers.length === 1 ? layerById(next, activeLayer) : layerById(next, source.id);
    if (copy.layers.length > 1 && target?.name !== source.name) target = undefined;
    if (!target) {
      if (next.layers.length >= MAX_LAYERS) throw new Error('There are no free layers for this selection.');
      target = { id: id++, name: source.name, objects: [], triggers: [] };
      next.layers.push(target);
    }
    return {
      source, target, occupied: occupiedCells(target),
      cells: layerItems(source).flatMap(item => item.cells),
      targets: source.triggers.flatMap(t => t.targets),
    };
  });
  const offset = pasteOffset(next, plans);
  if (!offset) throw new Error('There is no room for this selection on those layers.');
  const shifted = item => ({ ...item, x: item.x + offset.x, y: item.y + offset.y });
  const ids = new Map(), groups = new Map(), selection = new Set();
  function nameCopy(oldKey, key) {
    selection.add(key);
    if (copy.names?.[oldKey]) {
      next.names ??= {};
      next.names[key] = copy.names[oldKey];
    }
  }
  function copyGroup(group) {
    if (!groups.has(group)) {
      groups.set(group, id);
      nameCopy(objectKey(group), objectKey(id));
      id++;
    }
    return groups.get(group);
  }
  for (const { source, target } of plans) {
    for (const tile of source.objects) {
      const group = copyGroup(tile.group);
      ids.set(tile.id, id);
      target.objects.push({ ...shifted(tile), id: id++, group });
    }
  }
  for (const { source, target } of plans) {
    for (const trigger of source.triggers) {
      const pasted = { ...cloneLevel(trigger), id: id++, cells: trigger.cells.map(shifted) };
      if (trigger.group !== undefined) pasted.group = copyGroup(trigger.group);
      pasted.targets = pasted.targets.map(t => ({ ...shifted(t), id: ids.get(t.id) }));
      target.triggers.push(pasted);
      if (trigger.group === undefined) nameCopy(triggerKey(trigger.id), triggerKey(pasted.id));
    }
  }
  return { level: next, selection, layers: plans.map(plan => plan.target.id) };
}
