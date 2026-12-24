import test from 'node:test';
import assert from 'node:assert/strict';
import { pageAddress, pageAt, playerAt } from '../src/routes.js';

const site = 'https://example.com';

test('every link opens its page at that page\'s address', () => {
  const links = [
    ['/', '/', 'home'],
    ['/play', '/play', 'play'],
    ['/play/baby-steps', '/play/baby-steps', 'level'],
    ['/editor', '/editor', 'editor'],
    ['/maps', '/maps', 'maps'],
    ['/maps/abcdefgh12', '/maps/abcdefgh12', 'map'],
    ['/players/Ada%20L', '/players/Ada%20L', 'player'],
    ['/editor/abcdefgh12', '/editor/abcdefgh12', 'map'],
    ['/?play=1', '/play', 'play'],
    ['/replays#H4sI-_', '/replays#H4sI-_', 'replay'],
    ['/replays/abcdefgh12', '/replays/abcdefgh12', 'replay'],
    ['/?play=1#replay=H4sI-_', '/replays#H4sI-_', 'replay'],
    ['/?example=1', '/editor?example=1', 'editor'],
    ['/play#replay=H4sI-_', '/replays#H4sI-_', 'replay'],
  ];
  for (const [link, address, page] of links) {
    const url = pageAddress(site + link);
    assert.equal(url.href, site + address);
    assert.equal(pageAt(url), page, link);
  }
});

test('a player\'s address gives back their name', () => {
  for (const name of ['Ada L', 'a/b?c#d', '100%', 'Zoë 🐙']) assert.equal(playerAt(new URL(`${site}/players/${encodeURIComponent(name)}`)), name);
  assert.equal(playerAt(new URL(`${site}/players/100%`)), '100%', 'a broken link does not stop the page');
});
