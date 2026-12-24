import { convexToJson } from 'convex/values';
import { build, preview } from 'vite';

const DATABASE = 'https://database.test';

// Runs the built site with a stand-in for the database, so a test needs no accounts. `answers` has a function for each query,
// and test/maps.test.js and test/lists.test.js cover what the real database answers. Gives a way to read the site's address.
export function standIn(test, answers) {
  let server, site;
  test.beforeAll(async ({}, testInfo) => {
    const settings = { VITE_CONVEX_URL: DATABASE, VITE_CLERK_PUBLISHABLE_KEY: `pk_test_${btoa('clerk.test$')}` };
    const define = Object.fromEntries(Object.entries(settings).map(([name, value]) => [`import.meta.env.${name}`, JSON.stringify(value)]));
    const options = { logLevel: 'silent', define, build: { outDir: testInfo.outputPath('site') } };
    await build(options);
    server = await preview({ ...options, preview: { host: '127.0.0.1', port: 0 } });
    site = server.resolvedUrls.local[0].replace(/\/$/, '');
  });
  test.afterAll(() => server?.close());
  test.beforeEach(async ({ context }) => {
    await context.route('https://clerk.test/**', route => route.abort());
    await context.route(`${DATABASE}/**`, route => {
      const { path, args: [args] } = route.request().postDataJSON();
      return route.fulfill({ json: { status: 'success', value: convexToJson(answers[path](args)), logLines: [] }, headers: { 'access-control-allow-origin': '*' } });
    });
  });
  return () => site;
}
// A screenful of a listing, with `next` as the cursor of another one.
export const screenful = (items, next) => ({ page: items, isDone: !next, continueCursor: next ?? '' });
