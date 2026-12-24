// Where a level leads. `button` is the way on from its ending and `onward` is where that goes, `out` is where leaving it early goes,
// and `finish` remembers the win.
import { keyIn } from './addresses.js';
import { listLink, mapLink } from './cloud.js';
import { finishLevel, finishListMap } from './progress.js';

export const starterJourney = id => ({ button: 'open-map', onward: '/play', out: '/play', finish: () => finishLevel(id) });

// `next` is the address of the map that comes after `page` in the list, if there is one.
export const listJourney = (page, { address, next }) => ({
  button: next ? 'next-map' : 'open-list', onward: next ? mapLink(next, address) : listLink(address), out: listLink(address),
  finish: () => finishListMap(keyIn(address), page, next),
});
