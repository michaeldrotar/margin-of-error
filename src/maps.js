// The gallery at `/maps`, and one player's maps and lists at `/players/<key>-<name>`.
import '@fontsource/caveat/latin-700.css';
import './home.css';
import { showAddToList } from './add-to-list.js';
import { failed } from './analytics.js';
import { addTool, listCard, mapCard, showListing } from './cards.js';
import { cloudReady, loadGallery, playerLink, showLink } from './cloud.js';
import { loadLists } from './list-data.js';
import { playerAt } from './routes.js';
import { showAccount } from './session.js';

const $ = id => document.getElementById(id);
const status = $('status'), player = playerAt(location);

function publishedMap(map) {
  const item = mapCard(map);
  addTool(item, '+ Add to list', `Add ${map.title} to a list`, () => showAddToList(map));
  return item;
}

function showName(name) {
  $('player').textContent = name;
  $('player-replays').hidden = !$('missing').hidden;
  $('player-replays').href = '/replays?' + new URLSearchParams({ view: 'public', player: name });
  document.title = `${name} — Margin of Error`;
}

async function loadMaps(cursor) {
  const gallery = await loadGallery(cursor, player);
  if (!gallery) { failed('missing player'); $('missing').hidden = false; showName('Who’s that?'); }
  else if (player) { showName(gallery.name); showLink(playerLink(gallery.address)); }
  return gallery;
}

async function loadTheirLists(cursor) {
  const lists = await loadLists(cursor, player);
  if (lists?.items.length) $('their-lists').hidden = false;
  return lists;
}

showAccount($('account'));
if (!player) $('missing').hidden = !new URLSearchParams(location.search).has('missing');
if (!$('missing').hidden) failed('missing map');
if (cloudReady) {
  const uncredited = card => item => card({ ...item, maker: null });
  showListing({
    load: loadMaps, what: 'load gallery', card: player ? uncredited(publishedMap) : publishedMap, place: $('maps'), more: $('more'), status,
    empty: player ? 'No published maps right now.' : 'Nobody has published a map yet. Yours could be the first.',
  });
  if (player) showListing({ load: loadTheirLists, card: uncredited(listCard), place: $('lists'), more: $('more-lists'), status: $('lists-status'), empty: '' });
} else status.textContent = 'The gallery isn’t open yet.';
