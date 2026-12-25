import test from 'node:test';
import assert from 'node:assert/strict';
import { linkedMap, pageAddress, pageAt, playerAt } from '../src/routes.js';

const site = 'https://example.com';

test('every link opens its page at that page\'s address', () => {
  const links = [
    ['/', '/', 'home'],
    ['/play', '/play', 'play'],
    ['/play/baby-steps', '/play/baby-steps', 'level'],
    ['/editor', '/editor', 'editor'],
    ['/maps', '/maps', 'maps'],
    ['/maps/abcdefgh12', '/maps/abcdefgh12', 'map'],
    ['/maps/7WHD2XQ-stairs', '/maps/7WHD2XQ-stairs', 'map'],
    ['/players/7WHD2XQ-ada', '/players/7WHD2XQ-ada', 'player'],
    ['/players/Ada%20L', '/players/Ada%20L', 'player'],
    ['/lists', '/lists', 'lists'],
    ['/lists/7WHD2XQ-spooky-maps', '/lists/7WHD2XQ-spooky-maps', 'list'],
    ['/editor/abcdefgh12', '/editor/abcdefgh12', 'map'],
    ['/admin?player=7WHD2XQ', '/admin?player=7WHD2XQ', 'admin'],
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

test('pasted text gives the map it links to', () => {
  for (const text of [`${site}/maps/abcdefgh12`, ' example.com/maps/abcdefgh12\n', `Try this!\n${site}/editor/abcdefgh12 It’s hard.`]) assert.equal(linkedMap(text), 'abcdefgh12', text);
  for (const text of ['', 'maps', `${site}/maps`, `${site}/players/Ada`]) assert.equal(linkedMap(text), undefined, text);
});
