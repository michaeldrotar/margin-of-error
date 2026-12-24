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

// `published` and `unpublished` come only with the player's own lists: whether the list is published, and how many of its maps aren't.
export function listCard({ address, name, note, count, published, unpublished, ...list }) {
  const item = card(listLink(address), { ...list, title: name });
  const facts = [count === 1 ? '1 map' : `${count} maps`, unpublished && `${unpublished} unpublished`, published === false && 'Private'];
  const line = text => Object.assign(document.createElement('span'), { className: 'note', textContent: text });
  item.querySelector('strong').after(...note ? [line(note)] : [], line(facts.filter(Boolean).join(' · ')));
  return item;
}

// Adds a button below a card. `label` says what it does for people who can't see the card around it.
export function addTool(item, text, label, act) {
  const tools = item.querySelector('.tools') ?? item.appendChild(Object.assign(document.createElement('div'), { className: 'tools' }));
  const button = Object.assign(document.createElement('button'), { type: 'button', textContent: text, ariaLabel: label });
  button.addEventListener('click', act);
  tools.append(button);
  return button;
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
