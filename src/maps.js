// The gallery at `/maps`, and one player's maps at `/players/<key>-<name>`.
import '@fontsource/caveat/latin-700.css';
import './home.css';
import { failed } from './analytics.js';
import { cloudReady, loadGallery, mapLink, playerLink, showLink } from './cloud.js';
import { drawPage } from './draw.js';
import { startGame } from './engine.js';
import { playerAt } from './routes.js';
import { showAccount } from './session.js';

const $ = id => document.getElementById(id);
const more = $('more'), status = $('status'), player = playerAt(location);
const font = document.fonts.load('700 40px Caveat').catch(() => {});
let next = null;

function mapCard({ address, title, maker, makerAddress, level }) {
  const item = document.createElement('li'), link = document.createElement('a'), sheet = document.createElement('div');
  const picture = document.createElement('canvas'), name = document.createElement('strong'), credit = document.createElement('span');
  link.href = mapLink(address);
  sheet.className = 'sheet';
  picture.width = 720; picture.height = Math.round(720 * level.height / level.width);
  picture.setAttribute('aria-hidden', 'true');
  drawPage(picture.getContext('2d'), level, { mode: 'play', game: startGame(level) });
  name.textContent = title;
  sheet.append(picture); link.append(sheet, name); item.append(link);
  if (player) return item;
  const profile = document.createElement('a');
  profile.href = playerLink(makerAddress); profile.textContent = maker;
  credit.append('by ', profile); item.append(credit);
  return item;
}

async function showMaps() {
  more.disabled = true;
  try {
    const [gallery] = await Promise.all([loadGallery(next, player), font]);
    if (!gallery) { failed('missing player'); $('missing').hidden = false; showName('Who’s that?'); status.textContent = ''; return; }
    if (player) { showName(gallery.name); showLink(playerLink(gallery.address)); }
    next = gallery.next;
    $('maps').append(...gallery.maps.map(mapCard));
    status.textContent = $('maps').childElementCount ? '' : player ? 'No published maps right now.' : 'Nobody has published a map yet. Yours could be the first.';
  } catch { failed('load gallery'); status.textContent = 'The maps didn’t load. Check your connection and reload the page.'; }
  more.disabled = false;
  more.hidden = next === null;
}

function showName(name) {
  $('player').textContent = name;
  document.title = `${name} — Margin of Error`;
}

showAccount($('account'));
if (!player) $('missing').hidden = !new URLSearchParams(location.search).has('missing');
if (!$('missing').hidden) failed('missing map');
more.addEventListener('click', showMaps);
if (cloudReady) showMaps();
else status.textContent = 'The gallery isn’t open yet.';
