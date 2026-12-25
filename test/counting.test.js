import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanEvent, mayCount } from '../src/counting-rules.js';

const SITE = 'https://www.playmarginoferror.com';
const clean = (address, extra = {}) => cleanEvent({ event: '$pageview', properties: { $current_url: SITE + address, $referrer: '$direct', ...extra } }).properties;

test('only the live site counts, unless the browser asks for privacy', () => {
  assert.equal(mayCount(new URL(SITE), {}), true);
  for (const site of ['http://localhost:5173', 'http://127.0.0.1:4173', 'https://play-margin-of-error-git-x.vercel.app', 'https://notplaymarginoferror.com']) assert.equal(mayCount(new URL(site), {}), false, site);
  assert.equal(mayCount(new URL('/admin', SITE), {}), false);
  assert.equal(mayCount(new URL(SITE), { doNotTrack: '1' }), false);
  assert.equal(mayCount(new URL(SITE), { globalPrivacyControl: true }), false);
});

test('an address keeps its kind of page and loses the rest', () => {
  const pages = [
    ['/play/baby-steps', '/play/baby-steps', 'level'],
    ['/players/Ada%20L?x=1', '/players/:id', 'player'],
    ['/maps/abcdefgh12', '/maps/:id', 'map'],
    ['/lists/7WHD2XQ-ada', '/lists/:id', 'list'],
    ['/editor/abcdefgh12', '/editor/:id', 'view'],
    ['/replays/abcdefgh12', '/replays/:id', 'replay'],
    ['/replays#H4sI-secret', '/replays', 'replay'],
    ['/ada@example.com', '/other', 'home'],
  ];
  for (const [address, path, page] of pages) {
    const { $current_url, $pathname, page: kind } = clean(address);
    assert.deepEqual([$current_url, $pathname, kind], [SITE + path, path, page], address);
  }
});

test('a referrer tells where someone came from and nothing more', () => {
  const from = $referrer => { const { came_from, $referrer: sent } = clean('/', { $referrer }); return [came_from, sent]; };
  assert.deepEqual(from(`${SITE}/players/Ada`), ['player', `${SITE}/players/:id`]);
  assert.deepEqual(from('https://www.example.com/search?q=ada'), ['outside', 'https://www.example.com/']);
  assert.deepEqual(from('https://accounts.google.com/o/oauth2?login_hint=ada'), ['sign in', 'https://accounts.google.com/']);
  assert.deepEqual(from('$direct'), ['direct', '$direct']);
});

test('anything that is not on the list is dropped', () => {
  const event = cleanEvent({ event: 'shared', $set_once: { $initial_current_url: `${SITE}/#secret` },
    properties: { $current_url: SITE, $referrer: '$direct', title: 'Ada’s maze', email: 'ada@example.com', $initial_referrer: 'x', utm_source: 'newsletter', utm_campaign: 'ada@example.com', what: 'map link' } });
  assert.equal(event.$set_once, undefined);
  assert.deepEqual(Object.keys(event.properties).sort(), ['$current_url', '$pathname', '$referrer', '$referring_domain', 'came_from', 'page', 'utm_source', 'what']);
});
