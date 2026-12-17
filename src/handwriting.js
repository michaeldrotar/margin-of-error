// Pen paths for the replay notes. Each row starts with the letter's advance,
// followed by separate strokes in the order the pen draws them.
const LETTERS = {
  ' ': [5],
  '!': [6, [5,-18, 4,-13, 3,-8, 3,-5], [2.5,-.6, 3.3,-.4]],
  B: [14, [5,-17, 4,-12, 3,-5, 2,0], [3,-16, 7,-18, 11,-17, 13,-15, 12,-12, 9,-10, 4,-9, 9,-10, 12,-8, 13,-5, 12,-3, 9,-1, 5,0, 2,-.5]],
  F: [13, [5,-17, 4,-12, 3,-5, 2,0], [3,-17, 7,-18, 13,-18], [4,-10, 9,-11, 11,-10.8]],
  M: [18, [1,0, 3,-10, 6,-18, 9,-6, 11,-10, 17,-17, 16,-7, 16,-1, 17,0]],
  O: [16, [11,-18, 8,-18, 4,-16, 2,-12, 1,-7, 2,-3, 4,-.5, 8,0, 12,-3, 14,-7, 15,-12, 14,-16, 11,-18]],
  P: [14, [5,-17, 4,-12, 2,-3, 2,0], [4,-16, 8,-18, 12,-17, 14,-14, 13,-11, 10,-9, 6,-8, 4,-9]],
  R: [15, [5,-17, 4,-12, 2,-4, 2,0], [4,-16, 8,-18, 12,-17, 14,-14, 13,-11, 10,-9, 5,-8, 8,-6, 11,-2, 14,0]],
  S: [14, [13,-16, 11,-18, 7,-18, 4,-17, 2.5,-14, 3,-11, 6,-9, 10,-7, 11.5,-4, 10,-1, 7,0, 3,.2, 1,-1.5]],
  T: [14, [1,-17, 6,-18, 11,-18.5, 15,-18], [8,-17, 7,-12, 5,-5, 4.5,0]],
  W: [21, [2,-17, 3,-8, 5,0, 8,-6, 12,-16, 12.5,-7, 14,0, 17,-6, 21,-18]],
  Y: [16, [2,-17, 3,-12, 6,-9, 9,-8], [15,-18, 12,-13, 9,-8, 7,-3, 6,1]],
  a: [11, [8,-9, 6,-10, 3.5,-9, 1.5,-6, 1,-2, 2,0, 4,.3, 6,-1, 8,-4], [9,-10, 8,-5, 8,-1, 9,0, 10,-1]],
  c: [10, [9,-8.3, 7.5,-10, 5,-10, 2.5,-8, 1,-5, 1.4,-2, 3,0, 6,0, 8.5,-1.5]],
  d: [11, [8,-9, 5,-10, 2,-8, 1,-5, 1,-2, 2.5,0, 5,0, 7,-2, 8,-5, 11,-18, 9,-10, 8,-3, 8,0, 10,-.7]],
  e: [10, [1.5,-5, 5,-5.5, 7.5,-7, 7.5,-9, 6,-10, 3.5,-9.5, 2,-7.5, 1,-4, 2,-1, 5,0, 7.5,-.5, 9,-2]],
  f: [8, [2,4, 2,-1, 4,-10, 6,-16, 8,-18, 10,-17], [1,-9, 4,-9.7, 8,-9.6]],
  g: [11, [8,-9, 5.5,-10, 3,-9, 1.3,-6, 1,-3, 2.5,-1, 4.5,-1, 7,-3, 8.5,-7], [9,-10, 8,-4, 7,1, 5.5,4.5, 3,6, 1,5.7, 0,4.2]],
  h: [11, [5,-18, 4,-13, 2.5,-6, 1.5,0, 3,-5, 6,-9, 8,-9.5, 9,-8, 8,-4, 8,-1, 9,0, 10,-.6]],
  i: [5, [3,-10, 2,-6, 1.5,-2, 2,0, 4,-1], [4,-15, 4.7,-15.4]],
  k: [11, [5,-18, 4,-12, 2.5,-5, 2,0], [10,-10, 8,-7, 3,-4, 6,-5, 8,-2, 9,0, 11,-.5]],
  l: [5, [5,-18, 4,-14, 2,-7, 1.5,-3, 2,0, 4,-1]],
  n: [11, [3,-10, 2,-5, 1.5,0, 3,-6, 6,-9, 8,-9.5, 9,-8, 8,-4, 8,-1, 9,0, 10,-.7]],
  o: [11, [7,-10, 4,-10, 2,-8, 1,-5, 1,-2, 3,0, 5,0, 8,-2, 9,-5, 9,-8, 7,-10]],
  p: [11, [3,-9, 2,-4, 1,2, .5,6], [2,-5, 5,-9, 8,-10, 10,-8, 9.5,-5, 8,-2, 5,0, 2,-.5]],
  q: [11, [8,-9, 5,-10, 2.5,-8.5, 1,-5.5, 1,-2.2, 2.5,0, 5,-.2, 7,-2.8], [9,-10, 8,-5, 7.5,0, 7,6]],
  r: [9, [3,-10, 2,-5, 1.5,0, 2.5,-5, 4.5,-8, 7,-9.5, 8.5,-8.5]],
  s: [9, [8,-8.5, 6,-10, 3.5,-9.5, 2.5,-7.5, 4,-6, 6.5,-4.5, 7,-2, 5,0, 2,0, .5,-1]],
  t: [8, [6,-15, 4.5,-10, 3,-5, 3,-1, 4.5,0, 6.5,-1], [1,-9, 4,-10, 8,-10]],
  u: [11, [3,-10, 2,-6, 1.5,-3, 2,-1, 4,0, 6,-1.4, 8,-5], [9,-10, 8,-5, 8,-1, 9,0, 10,-1]],
  y: [10, [3,-10, 1.5,-5, 2,-2, 4,-1.5, 6,-3, 9,-10, 7,-3, 5,2, 3,5, 1,6, -1,5]],
  z: [10, [2,-9.3, 5,-10, 9,-10, 6,-6.5, 3,-3, 1,-.2, 4,-.6, 7,-.4, 9,-1]],
};

// A letter without a pen path is drawn as an empty box so it is easy to spot and add.
const MISSING_LETTER = [11, [2,-16, 9,-16, 9,0, 2,0, 2,-16]];
const PACE = 7.5;

export function layoutHandwriting(text) {
  const strokes = [];
  let width = 0, time = 0;
  for (const letter of text) {
    if (!LETTERS[letter]) console.error(`Handwriting has no pen path for "${letter}" in "${text}".`);
    const [advance, ...paths] = LETTERS[letter] ?? MISSING_LETTER;
    for (const path of paths) {
      const points = [];
      for (let i = 0; i < path.length; i += 2) {
        const x = path[i], y = path[i + 1];
        if (i) time += Math.hypot(x - path[i - 2], y - path[i - 1]) / 92;
        points.push({ x: width + x, y, time: time / PACE });
      }
      strokes.push(points);
      time += .05;
    }
    width += advance;
    time += .035;
  }
  return { width, strokes, duration: strokes.at(-1).at(-1).time };
}

export function drawHandwriting(ctx, writing, time, ink, paper) {
  ctx.beginPath();
  let tip;
  for (const stroke of writing.strokes) {
    const first = stroke[0];
    if (time <= first.time) break;
    ctx.moveTo(first.x, first.y);
    for (let i = 1; i < stroke.length; i++) {
      const previous = stroke[i - 1], point = stroke[i];
      const progress = Math.min(1, (time - previous.time) / (point.time - previous.time));
      const x = previous.x + (point.x - previous.x) * progress;
      const y = previous.y + (point.y - previous.y) * progress;
      ctx.lineTo(x, y);
      if (progress < 1) {
        tip = { x, y };
        break;
      }
    }
  }
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.strokeStyle = paper; ctx.lineWidth = 3.6; ctx.stroke();
  ctx.strokeStyle = ink; ctx.lineWidth = 1.65; ctx.stroke();
  if (tip) {
    ctx.beginPath(); ctx.moveTo(tip.x, tip.y); ctx.lineTo(tip.x + 2.2, tip.y - 3.7);
    ctx.strokeStyle = '#51404a'; ctx.lineWidth = 1.3; ctx.stroke();
  }
}
