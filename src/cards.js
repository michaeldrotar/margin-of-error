// Cards for maps and lists, and the listings that show them a screenful at a time.
import { failed } from './analytics.js';
import { listLink, mapLink, playerLink } from './cloud.js';
import { drawPage } from './draw.js';
import { startGame } from './engine.js';

const font = document.fonts.load('700 40px Caveat').catch(() => {});

function card(href, { title, level, maker, makerAddress }) {
  const item = document.createElement('li'), link = document.createElement('a'), sheet = document.createElement('div');
  const picture = document.createElement('canvas'), name = document.createElement('strong');
  link.href = href;
  sheet.className = 'sheet';
  picture.width = 720; picture.height = level ? Math.round(720 * level.height / level.width) : 405;
  picture.setAttribute('aria-hidden', 'true');
  if (level) drawPage(picture.getContext('2d'), level, { mode: 'play', game: startGame(level) });
  name.textContent = title;
  sheet.append(picture); link.append(sheet, name); item.append(link);
  if (maker) {
    const credit = document.createElement('span'), profile = document.createElement('a');
    profile.href = playerLink(makerAddress); profile.textContent = maker;
    credit.append('by ', profile); item.append(credit);
  }
  return item;
}

// `maker` is left out on a player's own page. `list` is the address of the list that the map is played in.
export const mapCard = (map, list) => card(mapLink(map.address, list), map);

export function listCard({ address, name, note, count, ...list }) {
  const item = card(listLink(address), { ...list, title: name });
  const line = text => Object.assign(document.createElement('span'), { className: 'note', textContent: text });
  item.querySelector('strong').after(...note ? [line(note)] : [], line(count === 1 ? '1 map' : `${count} maps`));
  return item;
}

// Shows what `load` gives for each cursor, and more of it at the press of a button. `load` gives null when there is nothing to list, and `shown` runs after each screenful. `what` names a failure when counting.
export async function showListing({ load, card, place, more, status, empty, shown, what = `load ${place.id}` }) {
  let next = null;
  async function show() {
    more.disabled = true;
    try {
      const [found] = await Promise.all([load(next), font]);
      if (!found) { status.textContent = ''; return; }
      next = found.next;
      place.append(...found.items.map(item => card(item)));
      status.textContent = place.childElementCount ? '' : empty;
      shown?.();
    } catch { failed(what); status.textContent = `The ${place.id} didn’t load. Check your connection and reload the page.`; }
    more.disabled = false;
    more.hidden = next === null;
  }
  more.addEventListener('click', show);
  await show();
}
