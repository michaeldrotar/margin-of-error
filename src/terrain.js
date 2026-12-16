import { TYPES, SPRING_SURFACE } from './level.js';

const triangles = new Map(), directionalFaces = new Map(), solids = new Map();

function rotate([x, y], turns) {
  if (turns === 1) return [1 - y, x];
  if (turns === 2) return [1 - x, 1 - y];
  if (turns === 3) return [y, 1 - x];
  return [x, y];
}

function horizontalFace(y, left, right, turns, fromTop) {
  const a = rotate([left, y], turns), b = rotate([right, y], turns);
  const index = turns % 2 === 0 ? 1 : 0, other = 1 - index;
  const fromAbove = [1, -1, -1, 1][turns];
  return {
    axis: index === 0 ? 'x' : 'y',
    direction: fromTop ? fromAbove : -fromAbove,
    edge: a[index],
    low: Math.min(a[other], b[other]),
    high: Math.max(a[other], b[other]),
  };
}

function addSolid(type, x, y, right, bottom) {
  solids.set(type, {
    bounds: { x, y, w: right - x, h: bottom - y },
    faces: {
      x: [{ edge: right, low: y, high: bottom }, { edge: x, low: y, high: bottom }],
      y: [{ edge: bottom, low: x, high: right }, { edge: y, low: x, high: right }],
    },
  });
}

addSolid(TYPES.BLOCK, 0, 0, 1, 1);
const spikeShapes = [
  [TYPES.SPIKE_UP, [[[.05, 1], [.5, .06], [.95, 1]]]],
  [TYPES.SMALL_SPIKE_UP, [[[.275, 1], [.5, .53], [.725, 1]]]],
  [TYPES.SPIKE_LINE_UP, Array.from({ length: 3 }, (_, i) => [[i / 3, 1], [(i + .5) / 3, .53], [(i + 1) / 3, 1]])],
];
for (let turns = 0; turns < 4; turns++) {
  for (const [type, teeth] of spikeShapes) {
    triangles.set(type + turns, teeth.map(vertices => vertices.map(vertex => rotate(vertex, turns))));
    directionalFaces.set(type + turns, horizontalFace(1, teeth[0][0][0], teeth.at(-1)[2][0], turns, false));
  }
  const spring = TYPES.SPRING + turns;
  directionalFaces.set(spring, horizontalFace(SPRING_SURFACE, 0, 1, turns, true));
  const [x1, y1] = rotate([0, SPRING_SURFACE], turns), [x2, y2] = rotate([1, 1], turns);
  addSolid(spring, Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2));
}
directionalFaces.set(TYPES.ONE_WAY, horizontalFace(0, 0, 1, 0, true));

export const directionalFace = type => directionalFaces.get(type);
export const hasSurface = type => solids.has(type) || directionalFaces.has(type);
export const spikeTriangles = type => triangles.get(type);

export function solidRect(object) {
  const bounds = solids.get(object.type)?.bounds;
  return bounds && { x: object.x + bounds.x, y: object.y + bounds.y, w: bounds.w, h: bounds.h };
}

export function solidFace(type, axis, direction) {
  const solid = solids.get(type);
  if (solid) return solid.faces[axis][Number(direction > 0)];
  const face = directionalFace(type);
  if (face?.axis === axis && face.direction === direction) return face;
}
