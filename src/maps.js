import '@fontsource/caveat/latin-700.css';
import './home.css';
import { cloudReady, loadGallery, mapLink } from './cloud.js';
import { drawPage } from './draw.js';
import { startGame } from './engine.js';
import { showAccount } from './session.js';

const $ = id => document.getElementById(id);
const more = $('more'), status = $('status');
const font = document.fonts.load('700 40px Caveat').catch(() => {});
let next = null;

function mapCard({ page, title, maker, level }) {
  const item = document.createElement('li'), link = document.createElement('a'), sheet = document.createElement('div');
  const picture = document.createElement('canvas'), name = document.createElement('strong'), credit = document.createElement('span');
  link.href = mapLink(page);
  sheet.className = 'sheet';
  picture.width = 720; picture.height = Math.round(720 * level.height / level.width);
  picture.setAttribute('aria-hidden', 'true');
  drawPage(picture.getContext('2d'), level, { mode: 'play', game: startGame(level) });
  name.textContent = title;
  credit.textContent = `by ${maker}`;
  sheet.append(picture); link.append(sheet, name, credit); item.append(link);
  return item;
}

async function showMaps() {
  more.disabled = true;
  try {
    const [gallery] = await Promise.all([loadGallery(next), font]);
    next = gallery.next;
    $('maps').append(...gallery.maps.map(mapCard));
    status.textContent = $('maps').childElementCount ? '' : 'Nobody has published a map yet. Yours could be the first.';
  } catch { status.textContent = 'The maps didn’t load. Check your connection and reload the page.'; }
  more.disabled = false;
  more.hidden = next === null;
}

showAccount($('account'));
$('missing').hidden = !new URLSearchParams(location.search).has('missing');
more.addEventListener('click', showMaps);
if (cloudReady) showMaps();
else status.textContent = 'The gallery isn’t open yet.';
