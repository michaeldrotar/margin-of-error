import test from 'node:test';
import assert from 'node:assert/strict';
import { pageAddress, pageAt } from '../src/routes.js';

const site = 'https://example.com';

test('every link opens its page at that page\'s address', () => {
  const links = [
    ['/', '/', 'home'],
    ['/play', '/play', 'play'],
    ['/editor', '/editor', 'editor'],
    ['/maps', '/maps', 'maps'],
    ['/maps/abcdefgh12', '/maps/abcdefgh12', 'map'],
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
