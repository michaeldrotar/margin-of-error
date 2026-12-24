import { MAX_PAGE_NAME, cloneLevel } from './level.js';

// A copy of a level to keep beside other pages, whose names are `taken`. “Maze” becomes “Maze copy”, then “Maze copy 2”.
export function copyLevel(level, taken) {
  const copy = cloneLevel(level), original = level.name.replace(/ copy( \d+)?$/, '');
  for (let count = 1; taken.includes(copy.name); count++) {
    const ending = count === 1 ? ' copy' : ` copy ${count}`;
    copy.name = original.slice(0, MAX_PAGE_NAME - ending.length).trimEnd() + ending;
  }
  return copy;
}
