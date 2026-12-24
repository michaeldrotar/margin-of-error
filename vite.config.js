import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { PAGES, pageAddress } from './src/routes.js';

// Search engines and link previews need absolute URLs. Vercel supplies the production domain at build time.
const siteUrl = `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL || 'playmarginoferror.com'}`;

const siteUrlPlugin = {
  name: 'site-url',
  transformIndexHtml: { order: 'pre', handler: (html) => html.replaceAll('%SITE_URL%', siteUrl) },
};

const crawlerFilesPlugin = {
  name: 'crawler-files',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'robots.txt', source: `User-agent: *\nAllow: /\nSitemap: ${siteUrl}/sitemap.xml\n` });
    this.emitFile({
      type: 'asset',
      fileName: 'sitemap.xml',
      source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${Object.keys(PAGES).map(path => `<url><loc>${siteUrl}${path}</loc></url>`).join('')}</urlset>\n`,
    });
  },
};

// Gives each address its own HTML file, so search engines and link previews see that address.
// `home.html` is the homepage, and `index.html` is the game and the editor.
const pageFilesPlugin = {
  name: 'page-files',
  enforce: 'post',
  configureServer({ middlewares }) {
    middlewares.use((request, _, next) => { request.url = request.url.replace(/^\/(?=\?|$)/, '/home.html'); next(); });
  },
  generateBundle(_, bundle) {
    const app = bundle['index.html'].source, home = bundle['home.html'].source;
    delete bundle['index.html']; delete bundle['home.html'];
    for (const [path, page] of Object.entries(PAGES)) {
      this.emitFile({ type: 'asset', fileName: `${path.slice(1) || 'index'}.html`, source: page === 'home' ? home : app.replaceAll(`"${siteUrl}/"`, `"${siteUrl}${path}"`) });
    }
  },
};

// Sends links that name another page in the query on their way before the homepage shows.
const oldLinksPlugin = {
  name: 'old-links',
  transformIndexHtml: (html, { path }) => path === '/home.html' ? [{
    tag: 'script', injectTo: 'head-prepend',
    children: `{ const address = (${pageAddress})(location.href); if (address.pathname !== location.pathname) location.replace(address); }`,
  }] : html,
};

export default defineConfig(({ mode }) => ({
  // Root URLs let nested addresses load the same files. The offline file has nothing else to load.
  base: mode === 'offline' ? './' : '/',
  plugins: [siteUrlPlugin, crawlerFilesPlugin, pageFilesPlugin, oldLinksPlugin],
  build: { rollupOptions: { input: ['index.html', 'home.html'] } },
  ...(mode === 'offline' && {
    build: { outDir: 'dist-offline', copyPublicDir: false, modulePreload: false },
    plugins: [
      siteUrlPlugin,
      viteSingleFile({ outputFileName: 'margin-of-error.html' }),
      {
        // Vite never inlines icon links, so embed the icon to keep the offline game in one file.
        name: 'offline-icon',
        transformIndexHtml: {
          order: 'pre',
          handler(html) {
            const icon = readFileSync(new URL('./assets/icon.svg', import.meta.url), 'utf8');
            return html.replace('href="/assets/icon.svg"', () => `href="data:image/svg+xml,${encodeURIComponent(icon)}"`);
          },
        },
      },
      {
        name: 'offline-links',
        transformIndexHtml: (html) => html.replace('href="/play"', 'href="?play=1"').replace('href="/editor"', 'href="?"'),
      },
      {
        name: 'offline-font-license',
        transformIndexHtml(html) {
          const license = readFileSync(new URL('./public/licenses/caveat.txt', import.meta.url), 'utf8');
          return html.replace('</head>', () => `<!--\n${license}\n-->\n</head>`);
        },
      },
    ],
  }),
}));
