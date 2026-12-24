import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'vite';
import { PAGES } from '../src/routes.js';

test('the site has a file for every address', async () => {
  const { output } = await build({ logLevel: 'silent', build: { write: false } });
  const files = output.map(({ fileName }) => fileName).filter(name => name.endsWith('.html'));
  assert.deepEqual(files.sort(), [...Object.keys(PAGES).map(path => `${path.slice(1) || 'index'}.html`), 'list.html', 'map.html', 'player.html', 'replays.html'].sort());
});
