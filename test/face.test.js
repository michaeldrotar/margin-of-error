import test from 'node:test';
import assert from 'node:assert/strict';
import { facesOf } from '../src/face.js';

const cells = rows => rows.flatMap((row, y) => [...row].flatMap((mark, x) => mark === '#' ? [{ x, y }] : []));

test('each moving shape wears one face near its middle, always on a block', () => {
  const cases = {
    bar: [['####'], [{ x: 1.5, y: 0 }]],
    bump: [['..#', '###', '###'], [{ x: 1, y: 1 }]],
    'shallow U': [['#.#', '###'], [{ x: 1, y: 1 }]],
    'deep U': [['#...#', '#...#', '#...#', '#####'], [{ x: 4, y: 1 }]],
    'thick U': [['##..##', '##..##', '##..##', '######'], [{ x: 4.5, y: 1 }]],
    L: [['#..', '#..', '#..', '###'], [{ x: 1, y: 3 }]],
    'separate shapes': [['##.....#', '.......#', '.......#'], [{ x: .5, y: 0 }, { x: 7, y: 0 }]],
  };
  for (const [name, [rows, faces]] of Object.entries(cases)) assert.deepEqual(facesOf(cells(rows)), faces, name);
});
