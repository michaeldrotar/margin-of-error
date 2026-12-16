import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Relative production URLs support static subpaths and packaged web runtimes.
export default defineConfig(({ mode }) => ({
  base: './',
  ...(mode === 'offline' && {
    build: { outDir: 'dist-offline', copyPublicDir: false, modulePreload: false },
    plugins: [
      viteSingleFile({ outputFileName: 'margin-of-error.html' }),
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
