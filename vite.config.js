import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Search engines and link previews need absolute URLs. Vercel supplies the production domain at build time.
const siteUrl = `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL || 'margin-of-error-three.vercel.app'}`;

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
      source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${siteUrl}/</loc></url></urlset>\n`,
    });
  },
};

// Relative production URLs support static subpaths and packaged web runtimes.
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [siteUrlPlugin, crawlerFilesPlugin],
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
            return html.replace('href="assets/icon.svg"', () => `href="data:image/svg+xml,${encodeURIComponent(icon)}"`);
          },
        },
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
