import { defineConfig } from 'vite';
import { PAGES, SITE_LINKS, pageAddress, pageAt } from './src/routes.js';

// Search engines and link previews need absolute URLs. Vercel supplies the production domain at build time.
const siteUrl = `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL || 'playmarginoferror.com'}`;

const siteUrlPlugin = {
  name: 'site-url',
  transformIndexHtml: { order: 'pre', handler: (html) => html.replaceAll('%SITE_URL%', siteUrl) },
};

const siteLinksPlugin = {
  name: 'site-links',
  transformIndexHtml: { order: 'pre', handler: html => html.replace('%SITE_LINKS%', SITE_LINKS.map(([path, name]) => `<a href="${path}">${name}</a>`).join('')) },
};

const crawlerFilesPlugin = {
  name: 'crawler-files',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'robots.txt', source: `User-agent: *\nAllow: /\nSitemap: ${siteUrl}/sitemap.xml\n` });
    this.emitFile({
      type: 'asset',
      fileName: 'sitemap.xml',
      source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${Object.keys(PAGES).filter(path => path !== '/admin').map(path => `<url><loc>${siteUrl}${path}</loc></url>`).join('')}</urlset>\n`,
    });
  },
};

// Gives each address its own HTML file, so search engines and link previews see that address.
// `home.html` is the homepage, `play.html` is the starter map, `maps.html` is the gallery, `player.html` is a player's page, `lists.html` and `list.html` are everyone's lists and one of them, `privacy.html` says what is counted, `admin.html` is for the site's owner, and `index.html` is the game and the editor.
const pageFilesPlugin = {
  name: 'page-files',
  enforce: 'post',
  configureServer({ middlewares }) {
    middlewares.use((request, _, next) => {
      const url = new URL(request.url, siteUrl), page = pageAt(url);
      if (url.pathname === '/' || ['maps', 'player', 'lists', 'list', 'privacy', 'admin'].includes(page)) request.url = `/${page}.html${url.search}`;
      next();
    });
  },
  // Every published map opens the same file, and so do every player, list and replay. vercel.json does this on the site.
  configurePreviewServer({ middlewares }) {
    const files = { map: '/map.html', player: '/player.html', list: '/list.html', replay: '/replays.html' };
    middlewares.use((request, _, next) => { request.url = files[pageAt(new URL(request.url, siteUrl))] ?? request.url; next(); });
  },
  generateBundle(_, bundle) {
    const files = {};
    for (const name of ['index', 'home']) { files[name] = bundle[`${name}.html`].source; delete bundle[`${name}.html`]; }
    const emit = (name, source) => this.emitFile({ type: 'asset', fileName: `${name}.html`, source });
    for (const [path, page] of Object.entries(PAGES)) {
      // The files for the starter map, the gallery, the lists, the privacy page and the admin page already have the right names.
      if (!['play', 'maps', 'lists', 'privacy', 'admin'].includes(page)) emit(path.slice(1) || 'index', files[page] ?? files.index.replaceAll(`"${siteUrl}/"`, `"${siteUrl}${path}"`));
    }
    // A map or replay that was shared as a link is only for the people who have it.
    for (const name of ['map', 'replays']) emit(name, files.index.replace(/<link rel="canonical"[^>]*>/, '<meta name="robots" content="noindex">'));
  },
};

// Sends links that open at another address on their way before the page shows.
const oldLinksPlugin = {
  name: 'old-links',
  transformIndexHtml: () => [{
    tag: 'script', injectTo: 'head-prepend',
    children: `{
      const forward = () => { const address = (${pageAddress})(location.href); if (address.pathname !== location.pathname) location.replace(address); };
      forward(); addEventListener('hashchange', forward);
    }`,
  }],
};

export default defineConfig({
  plugins: [siteUrlPlugin, siteLinksPlugin, crawlerFilesPlugin, pageFilesPlugin, oldLinksPlugin],
  build: { rollupOptions: { input: ['index.html', 'home.html', 'play.html', 'maps.html', 'player.html', 'lists.html', 'list.html', 'privacy.html', 'admin.html'] } },
});
