// What each address opens. The build writes a file and a sitemap entry for every one.
export const PAGES = {
  '/': 'home',
  '/play': 'play',
  '/editor': 'editor',
  '/maps': 'maps',
};
// The ID in a published map's address, such as `/maps/abcdefgh12`.
export const mapAt = ({ pathname }) => pathname.match(/^\/maps\/([^/]+)$/)?.[1];

// Links such as `/?play=1#replay=…` and `/?example=1` name their page in the query. This gives the page's own address.
export function pageAddress(href) {
  const url = new URL(href), { searchParams } = url;
  if (url.pathname !== '/') return url;
  if (searchParams.get('play') === '1') {
    searchParams.delete('play');
    url.pathname = '/play';
  } else if (searchParams.get('example') === '1') url.pathname = '/editor';
  return url;
}

export const pageAt = url => PAGES[url.pathname] ?? (mapAt(url) ? 'map' : PAGES['/']);
