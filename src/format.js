import { VERSION, RULES, STUDIO_VERSION, STUDIO_RULES, SOURCES, START, MAX_DIMENSION, MAX_LAYERS, MAX_PAGE_NOTE, TYPES, movements, triggers, inside, validDestination, cellKey, isMovable } from './level.js';

const MAGIC = new TextEncoder().encode('MOE1');
const MAX_COMPRESSED = 2 * 1024 * 1024;
const MAX_JSON = 4 * 1024 * 1024;
const validId = id => Number.isSafeInteger(id) && id > 0 && id <= 2 ** 31 - 1;
const fail = message => { throw new Error(message); };
const require = (condition, message) => { if (!condition) fail(message); };
const string = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const tuple = (value, length) => Array.isArray(value) && value.length === length;

function requireVersions(version, rules) {
  require(version === VERSION || version === STUDIO_VERSION, `Unsupported level format version: ${version}.`);
  require(rules === (version === STUDIO_VERSION ? STUDIO_RULES : RULES), `Unsupported simulation rules version: ${rules} for level format ${version}.`);
}

// Structural validation also accepts drafts without a spawn or exit.
export function validateLevel(level) {
  require(record(level), 'The level is not a record.');
  requireVersions(level.version, level.rules);
  require(string(level.name, 100), 'Give the page a name (1–100 characters).');
  if (Object.hasOwn(level, 'note')) require(string(level.note, MAX_PAGE_NOTE), `Use up to ${MAX_PAGE_NOTE} characters for the page note.`);
  require(Number.isInteger(level.width) && Number.isInteger(level.height) && level.width >= 8 && level.height >= 6 && level.width <= MAX_DIMENSION && level.height <= MAX_DIMENSION, 'Invalid page dimensions.');
  require(Array.isArray(level.layers) && level.layers.length > 0 && level.layers.length <= MAX_LAYERS, 'Invalid number of layers.');
  const ids = new Set(), groups = new Map(), byId = new Map(), uniqueTypes = new Set();
  const claim = id => { require(validId(id) && !ids.has(id), 'Duplicate or invalid entity ID.'); ids.add(id); };
  for (const layer of level.layers) {
    require(record(layer) && string(layer.name, 60) && Array.isArray(layer.objects) && Array.isArray(layer.triggers), 'Invalid layer.');
    claim(layer.id);
    const cells = new Set();
    const claimCell = cell => {
      require(record(cell) && inside(level, cell.x, cell.y), 'A cell is outside the page.');
      const key = cellKey(cell.x, cell.y);
      require(!cells.has(key), 'Two things occupy the same cell on a layer.');
      cells.add(key);
    };
    for (const object of layer.objects) {
      require(record(object) && Number.isInteger(object.type) && object.type >= TYPES.BLOCK && object.type <= TYPES.SPAWN && validId(object.group), 'Invalid object.');
      claim(object.id); claimCell(object); byId.set(object.id, object);
      const group = groups.get(object.group);
      require(!group || (group.layerId === layer.id && group.type === object.type), 'A group must contain one type on one layer.');
      groups.set(object.group, { layerId: layer.id, type: object.type });
      if ([TYPES.SPAWN, TYPES.EXIT].includes(object.type)) {
        require(!uniqueTypes.has(object.type), 'Only one spawn and one exit are allowed.'); uniqueTypes.add(object.type);
      }
    }
    for (const trigger of layer.triggers) {
      require(record(trigger) && typeof trigger.repeat === 'boolean' && Array.isArray(trigger.cells) && trigger.cells.length, 'Invalid trigger.');
      claim(trigger.id);
      for (const cell of trigger.cells) claimCell(cell);
      if (level.version === STUDIO_VERSION) {
        require(Object.values(SOURCES).includes(trigger.source) && Array.isArray(trigger.clips) && trigger.clips.length >= 1 && trigger.clips.length <= 64, 'Invalid animation sequence.');
        for (const [index, clip] of trigger.clips.entries()) {
          require(record(clip) && (clip.start === START.AFTER || index > 0 && clip.start === START.WITH), 'Invalid animation start.');
          claim(clip.id);
        }
      } else require(!Object.hasOwn(trigger, 'clips'), 'Classic triggers cannot contain animation sequences.');
      for (const movement of movements(trigger)) require(Number.isInteger(movement.speed) && movement.speed >= 1 && movement.speed <= 40 && Array.isArray(movement.targets), 'Invalid movement.');
    }
  }
  for (const trigger of triggers(level)) for (const movement of movements(trigger)) {
    const targeted = new Set();
    for (const target of movement.targets) {
      require(record(target) && byId.has(target.id) && isMovable(byId.get(target.id).type) && !targeted.has(target.id), 'A trigger has an invalid or duplicate target.');
      require(validDestination(level, target.x, target.y), 'A trigger destination is too far outside the page.');
      targeted.add(target.id);
    }
  }
  return level;
}

// Compact schema; layer order and entity IDs are preserved exactly.
export function toWire(level) {
  validateLevel(level);
  const index = c => c.y * level.width + c.x;
  const targets = movement => movement.targets.map(o => [o.id, o.x, o.y]);
  return { v: level.version, r: level.rules, n: level.name, ...(level.note ? { t: level.note } : {}), s: [level.width, level.height], l: level.layers.map(layer => [
    layer.id, layer.name,
    layer.objects.map(o => [o.id, o.type, index(o), o.group]),
    layer.triggers.map(t => level.version === STUDIO_VERSION
      ? [t.id, Number(t.repeat), t.source, t.cells.map(index), t.clips.map(c => [c.id, c.start, c.speed, targets(c)])]
      : [t.id, Number(t.repeat), t.speed, t.cells.map(index), targets(t)]),
  ]) };
}

export function fromWire(wire) {
  require(record(wire), 'Invalid level data.');
  requireVersions(wire.v, wire.r);
  require(tuple(wire.s, 2) && Number.isInteger(wire.s[0]) && Number.isInteger(wire.s[1]) && wire.s[0] >= 8 && wire.s[0] <= MAX_DIMENSION && wire.s[1] >= 6 && wire.s[1] <= MAX_DIMENSION && Array.isArray(wire.l) && wire.l.length <= MAX_LAYERS, 'Invalid page data.');
  const [width, height] = wire.s;
  const cell = index => {
    require(Number.isInteger(index) && index >= 0 && index < width * height, 'Invalid grid position.');
    return { x: index % width, y: Math.floor(index / width) };
  };
  const targets = data => {
    require(Array.isArray(data), 'Invalid target list.');
    return data.map(o => { require(tuple(o, 3), 'Invalid target tuple.'); return { id: o[0], x: o[1], y: o[2] }; });
  };
  const layers = wire.l.map(row => {
    require(tuple(row, 4) && Array.isArray(row[2]) && Array.isArray(row[3]), 'Invalid layer tuple.');
    return { id: row[0], name: row[1], objects: row[2].map(o => {
      require(tuple(o, 4), 'Invalid object tuple.'); return { id: o[0], type: o[1], ...cell(o[2]), group: o[3] };
    }), triggers: row[3].map(t => {
      require(tuple(t, 5) && (t[1] === 0 || t[1] === 1) && Array.isArray(t[3]) && Array.isArray(t[4]), 'Invalid trigger tuple.');
      const base = { id: t[0], repeat: !!t[1], cells: t[3].map(cell) };
      if (wire.v === STUDIO_VERSION) return { ...base, source: t[2], clips: t[4].map(c => {
        require(tuple(c, 4), 'Invalid animation tuple.'); return { id: c[0], start: c[1], speed: c[2], targets: targets(c[3]) };
      }) };
      return { ...base, speed: t[2], targets: targets(t[4]) };
    }) };
  });
  const level = { version: wire.v, rules: wire.r, name: wire.n, width, height, layers };
  if (Object.hasOwn(wire, 't')) level.note = wire.t;
  return validateLevel(level);
}

export const stringifyLevel = level => JSON.stringify(toWire(level));
export function parseLevel(text) {
  require(typeof text === 'string' && text.length <= MAX_JSON, 'Level data is too large.');
  try { return fromWire(JSON.parse(text)); }
  catch (error) { if (error instanceof SyntaxError) fail('The level JSON is invalid.'); throw error; }
}

async function collect(stream, limit) {
  const reader = stream.getReader(), chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      require(size <= limit, 'Level data exceeds the size limit.'); chunks.push(value);
    }
  } catch (error) { await reader.cancel().catch(() => {}); throw error; }
  finally { reader.releaseLock(); }
  const result = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.byteLength; }
  return result;
}

export async function encodeLevel(level) {
  const bytes = new TextEncoder().encode(stringifyLevel(level));
  require(bytes.length <= MAX_JSON, 'Level data is too large.');
  const zipped = await collect(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip')), MAX_COMPRESSED - MAGIC.length);
  const result = new Uint8Array(MAGIC.length + zipped.length);
  result.set(MAGIC); result.set(zipped, MAGIC.length);
  return result;
}

export async function decodeLevel(input) {
  const bytes = new Uint8Array(input);
  require(bytes.length <= MAX_COMPRESSED, 'Level file is too large.');
  if (MAGIC.every((b, i) => bytes[i] === b)) {
    const data = await collect(new Blob([bytes.slice(MAGIC.length)]).stream().pipeThrough(new DecompressionStream('gzip')), MAX_JSON);
    return parseLevel(new TextDecoder('utf-8', { fatal: true }).decode(data));
  }
  if (bytes[0] === 77 && bytes[1] === 79 && bytes[2] === 69) fail('Unsupported level file envelope.');
  return parseLevel(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
}
