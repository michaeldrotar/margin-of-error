import test from 'node:test';
import assert from 'node:assert/strict';
import { copyLevel } from '../src/copy.js';
import { stringifyLevel } from '../src/format.js';
import { sampleLevel } from '../src/starters.js';

const nameOfCopy = (name, others = []) => copyLevel({ ...sampleLevel(), name }, others).name;

test('a copy gets a name that no other page has', () => {
  assert.equal(nameOfCopy('Maze', ['Maze']), 'Maze copy');
  assert.equal(nameOfCopy('Maze', ['Maze', 'Maze copy']), 'Maze copy 2');
  assert.equal(nameOfCopy('Maze copy', ['Maze', 'Maze copy']), 'Maze copy 2');
  assert.equal(nameOfCopy('Maze', ['Another page']), 'Maze', 'a name that nobody uses stays');
});

test('a copy of a page with the longest name can still be saved', () => {
  const name = 'x'.repeat(100), copy = copyLevel({ ...sampleLevel(), name }, [name]);
  assert.match(copy.name, /x copy$/);
  assert.doesNotThrow(() => stringifyLevel(copy));
});

test('changing a copy leaves the original alone', () => {
  const original = sampleLevel(), before = stringifyLevel(original), copy = copyLevel(original, []);
  copy.layers[0].objects.length = 0;
  assert.equal(stringifyLevel(original), before);
});
