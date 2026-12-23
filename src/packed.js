import { STUDIO_VERSION, inside } from './level.js';

// The first width × height indices address the page. The extension addresses the surrounding grid.
export function tileIndex(level, { x, y }) {
  const { width, height } = level;
  return inside(level, x, y) ? y * width + x : width * height + (y + height) * width * 3 + x + width;
}

export function tilePosition(width, height, index) {
  const area = width * height;
  if (index < area) return { x: index % width, y: Math.floor(index / width) };
  const offset = index - area, stride = width * 3;
  return { x: offset % stride - width, y: Math.floor(offset / stride) - height };
}

export const tileIndexLimit = ({ s: [width, height], m }) => (m === 1 ? 10 : 1) * width * height;

function check(condition) {
  if (!condition) throw new Error('Invalid compact map data.');
}

function packTiles(tiles) {
  const packed = [];
  for (let i = 0; i < tiles.length;) {
    const [id, type, cell, group] = tiles[i];
    const next = tiles[i + 1];
    const stride = next ? next[2] - cell : 1;
    const separate = group === id && next?.[0] === next?.[3];
    let count = 1;
    while (i + count < tiles.length) {
      const [otherId, otherType, otherCell, otherGroup] = tiles[i + count];
      if (otherId !== id + count || otherType !== type || otherCell !== cell + stride * count ||
          otherGroup !== (separate ? otherId : group)) break;
      count++;
    }
    if (count < 3) {
      packed.push(group === id ? [id, type, cell] : tiles[i]);
      i++;
    } else {
      const run = [id, type, cell, separate ? 0 : group, count];
      if (stride !== 1) run.push(stride);
      packed.push(run);
      i += count;
    }
  }
  return packed;
}

function unpackTiles(tiles, limit, maxTiles) {
  const unpacked = [];
  check(Array.isArray(tiles));
  for (const row of tiles) {
    check(Array.isArray(row) && row.length >= 3 && row.length <= 6 && row.every(Number.isSafeInteger));
    const [id, type, cell, group = id, count = 1, stride = 1] = row;
    const end = cell + stride * (count - 1);
    check(count >= 1 && unpacked.length + count <= maxTiles && cell >= 0 && cell < limit && end >= 0 && end < limit);
    for (let i = 0; i < count; i++) unpacked.push([id + i, type, cell + stride * i, group || id + i]);
  }
  return unpacked;
}

function packTargets(targets, cells) {
  const packed = [];
  for (let i = 0; i < targets.length;) {
    const [id, x, y, speed] = targets[i];
    const start = cells.get(id);
    const dx = x - start.x, dy = y - start.y;
    let count = 1;
    while (i + count < targets.length) {
      const [otherId, otherX, otherY, otherSpeed] = targets[i + count];
      const cell = cells.get(otherId);
      if (otherId !== id + count || otherX !== cell.x + dx || otherY !== cell.y + dy || otherSpeed !== speed) break;
      count++;
    }
    if (count < 3 && speed === undefined) {
      packed.push(targets[i]);
      i++;
    } else {
      packed.push(speed === undefined ? [id, dx, dy, count] : [id, dx, dy, count, speed]);
      i += count;
    }
  }
  return packed;
}

function mapTiles(wire, convert) {
  return { ...wire, l: wire.l.map(([id, name, tiles, triggers]) => [id, name, convert(tiles), triggers]) };
}

function mapTargets(wire, convert) {
  const cells = new Map();
  for (const [, , tiles] of wire.l) for (const [id, , cell] of tiles) cells.set(id, tilePosition(...wire.s, cell));
  return { ...wire, l: wire.l.map(([id, name, tiles, triggers]) => [id, name, tiles, triggers.map(row => {
    check(Array.isArray(row) && (row.length === 5 || row.length === 6) && Array.isArray(row[4]));
    const [triggerId, repeat, sourceOrSpeed, slots, moves, ...group] = row;
    const converted = wire.v === STUDIO_VERSION ? moves.map(clip => {
      check(Array.isArray(clip) && clip.length === 4);
      const [clipId, timing, speed, targets] = clip;
      return [clipId, timing, speed, convert(targets, cells)];
    }) : convert(moves, cells);
    return [triggerId, repeat, sourceOrSpeed, slots, converted, ...group];
  })]) };
}

export function packWire(wire) {
  let packing = 1;
  const targeted = mapTargets(wire, (targets, cells) => {
    if (targets.some(target => target.length === 4)) packing = 2;
    return packTargets(targets, cells);
  });
  return { ...mapTiles(targeted, packTiles), p: packing };
}

export function unpackWire(wire, maxEntries) {
  const [width, height] = wire.s;
  for (const layer of wire.l) check(Array.isArray(layer) && layer.length === 4 && Array.isArray(layer[3]));
  const limit = tileIndexLimit(wire), layerCapacity = (wire.m === 1 ? 9 : 1) * width * height;
  let remaining = maxEntries;
  const expanded = mapTiles(wire, tiles => {
    const unpacked = unpackTiles(tiles, limit, Math.min(remaining, layerCapacity));
    remaining -= unpacked.length;
    return unpacked;
  });
  let expandedTargets = 0;
  return mapTargets(expanded, (targets, cells) => {
    check(Array.isArray(targets));
    const unpacked = [];
    for (const row of targets) {
      check(Array.isArray(row) && row.length >= 3 && row.length <= (wire.p === 2 ? 5 : 4) && row.every(Number.isSafeInteger));
      const [id, x, y, count = 1, speed] = row;
      expandedTargets += count;
      check(count >= 1 && expandedTargets <= maxEntries && unpacked.length + count <= cells.size);
      if (row.length === 3) unpacked.push(row);
      else for (let i = 0; i < count; i++) {
        const cell = cells.get(id + i);
        check(cell !== undefined);
        const target = [id + i, cell.x + x, cell.y + y];
        if (speed !== undefined) target.push(speed);
        unpacked.push(target);
      }
    }
    return unpacked;
  });
}
