// One list at `/lists/<key>-<name>`. Its maker can also change it here, with `list-editor.js`.
import '@fontsource/caveat/latin-700.css';
import './home.css';
import { keyIn } from './addresses.js';
import { failed } from './analytics.js';
import { mapCard, showListing } from './cards.js';
import { cloudReady, listLink, mapLink, playerLink } from './cloud.js';
import { loadList, openMyLists } from './list-data.js';
import { openListEditor } from './list-editor.js';
import { readProgress, saveProgress } from './progress.js';
import { listAt } from './routes.js';
import { followUser, openSession } from './session.js';
import { showSite } from './site.js';

const $ = id => document.getElementById(id);
const here = listAt(location), key = keyIn(here), cards = $('maps'), params = new URLSearchParams(location.search);
const progress = readProgress(key);
let list, editor;

if (key && params.has('missing')) {
  failed('missing map');
  $('missing-map').hidden = false;
  progress.at = undefined;
  saveProgress(progress, key);
}

function showAbout() {
  $('name').textContent = list.name;
  $('note').textContent = list.note; $('note').hidden = !list.note;
  $('credit').hidden = !list.maker;
  if (list.maker) { $('maker').textContent = list.maker; $('maker').href = playerLink(list.makerAddress); }
  document.title = `${list.name} — Margin of Error`;
  history.replaceState(null, '', listLink(list.address));
}
function showPlay() {
  const first = cards.firstElementChild?.dataset.address, start = progress.at ?? first;
  $('play').hidden = !first;
  $('play').textContent = progress.at ? 'Carry on' : 'Play';
  if (first) $('play').href = mapLink(start, list.address);
}

async function load(cursor) {
  const found = await loadList(here, cursor);
  if (found && !list) { list = found; showAbout(); }
  if (!list) { failed('missing list'); $('name').textContent = 'Which list?'; $('missing').hidden = false; $('missing-map').hidden = true; }
  return found;
}
function card(map) {
  const item = mapCard(map, list.address);
  Object.assign(item.dataset, { page: map.page, address: map.address, title: map.title });
  if (progress.done.has(map.page)) {
    const tick = Object.assign(document.createElement('span'), { className: 'tick', textContent: '✓', role: 'img', ariaLabel: 'Finished' });
    item.querySelector('strong').prepend(tick, ' ');
  }
  return item;
}

showSite();
if (cloudReady) open(); else $('status').textContent = 'Lists aren’t open yet.';

async function open() {
  await showListing({
    load, card, place: cards, more: $('more'), status: $('status'), empty: 'There’s nothing to play in this list right now.',
    shown: () => { showPlay(); editor?.refresh(); },
  });
  $('about').hidden = !list;
  let player;
  followUser(await openSession(), async user => {
    // Signing in or out changes what a private list shows.
    if (player !== undefined) {
      if (editor || !list) { location.reload(); return; }
    }
    player = user;
    const mine = list && user && await openMyLists(), own = await mine?.ask('own', { address: here });
    if (own) editor = openListEditor({ list, own, mine, cards, card, showAbout, showPlay, editing: params.has('edit') });
  });
}
