import firstPages from './zones/first-pages.json' with { type: 'json' };

// The starter levels' map, one zone after another. Each zone places its levels and paths on a page of scenery.
export const ZONES = [firstPages];

// What each address opens. The build writes a file and a sitemap entry for every one.
export const PAGES = {
  '/': 'home',
  '/play': 'play',
  ...Object.fromEntries(ZONES.flatMap(({ levels }) => levels.map(({ id }) => [`/play/${id}`, 'level']))),
  '/editor': 'editor',
  '/maps': 'maps',
  '/lists': 'lists',
  '/privacy': 'privacy',
  '/admin': 'admin',
};
// The links to every part of the site. The build puts them in each page.
export const SITE_LINKS = [['/play', 'Level map'], ['/maps', 'Maps'], ['/lists', 'Lists'], ['/replays', 'Replays'], ['/editor', 'Level editor'], ['/privacy', 'Privacy']];
// The level that an address such as `/play/baby-steps` opens.
export const starterAt = ({ pathname }) => PAGES[pathname] === 'level' ? pathname.slice('/play/'.length) : undefined;
// The last part of a published map's address. `/maps/7WHD2XQ-stairs` plays the map, and `/editor/7WHD2XQ-stairs` shows it in the editor.
// `addresses.js` reads the key in it. Older links hold the page's own ID instead, such as `/maps/abcdefgh12`.
export const mapAt = ({ pathname }) => pathname.match(/^\/(?:maps|editor)\/([^/]+)$/)?.[1];
// The same part of the first link in some pasted text, or undefined when it isn't to a map. The link may lack its `https://`.
export function linkedMap(text) {
  const [link] = text.match(/https?:\/\/\S+/) ?? [`https://${text.trim()}`];
  try { return mapAt(new URL(link)); }
  catch { /* It isn't a link. */ }
}
export const inEditor = ({ pathname }) => /^\/editor(\/|$)/.test(pathname);
// The last part of a player's address, such as `/players/7WHD2XQ-ada`. Older links hold only the name, such as `/players/Ada%20L`.
export function playerAt({ pathname }) {
  const name = pathname.match(/^\/players\/([^/]+)$/)?.[1];
  try { return name && decodeURIComponent(name); }
  catch { return name; /* A broken link still opens the page, which says that nobody has that name. */ }
}

// What names a list in its address, such as `/lists/7WHD2XQ-spooky-maps`. A map that is played as part of one has it in the query.
export const listAt = ({ pathname }) => pathname.match(/^\/lists\/([^/]+)$/)?.[1];
export const listAround = ({ search }) => new URLSearchParams(search).get('list');

// Links such as `/?play=1` and `/?example=1` name their page in the query, and `#replay=…` holds a replay. This gives the page's own address.
export function pageAddress(href) {
  const url = new URL(href), { searchParams, hash } = url;
  if (hash.startsWith('#replay=')) return new URL(`/replays#${hash.slice('#replay='.length)}`, url);
  if (url.pathname !== '/') return url;
  if (searchParams.get('play') === '1') {
    searchParams.delete('play');
    url.pathname = '/play';
  } else if (searchParams.get('example') === '1') url.pathname = '/editor';
  return url;
}

// `/replays#<data>` carries a whole replay, and `/replays/<id>` names one that is kept online.
const isReplay = ({ pathname }) => /^\/replays(\/[^/]+)?$/.test(pathname);
export const pageAt = url => PAGES[url.pathname] ?? (mapAt(url) ? 'map' : playerAt(url) ? 'player' : listAt(url) ? 'list' : isReplay(url) ? 'replay' : PAGES['/']);
