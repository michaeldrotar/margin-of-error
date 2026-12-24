// Splits cells into shapes whose blocks touch edge to edge.
function shapesOf(cells) {
  const left = new Map(cells.map(cell => [`${cell.x},${cell.y}`, cell])), shapes = [];
  for (const [key, first] of left) {
    left.delete(key);
    const shape = [first];
    for (const { x, y } of shape) for (const next of [`${x + 1},${y}`, `${x - 1},${y}`, `${x},${y + 1}`, `${x},${y - 1}`]) {
      if (left.has(next)) { shape.push(left.get(next)); left.delete(next); }
    }
    shapes.push(shape);
  }
  return shapes;
}

// A shape wears its face on the first block down its middle, as far as its centre. If those are all empty, it goes
// clockwise: to the middle of the right side, then to the bottom.
function faceOf(cells) {
  const has = new Set(cells.map(({ x, y }) => `${x},${y}`)), filled = (x, y) => has.has(`${x},${y}`);
  const xs = cells.map(c => c.x), ys = cells.map(c => c.y), right = Math.max(...xs), top = Math.min(...ys);
  const middle = { x: (Math.min(...xs) + right) / 2, y: (top + Math.max(...ys)) / 2 };
  const either = value => [...new Set([Math.floor(value), Math.ceil(value)])];
  // A connected shape always crosses its own middle somewhere.
  let y = top, near;
  while (!(near = either(middle.x).filter(x => filled(x, y))).length) y++;
  if (y > Math.ceil(middle.y)) for (const row of either(middle.y)) for (let end = right; end > middle.x; end--) if (filled(end, row)) {
    let start = end; while (filled(start - 1, row)) start--;
    return { x: (start + end) / 2, y: row };
  }
  return { x: near.reduce((a, b) => a + b) / near.length, y };
}

export const facesOf = cells => shapesOf(cells).map(faceOf);
