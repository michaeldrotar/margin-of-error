import test from 'node:test';
import assert from 'node:assert/strict';
import { convexTest } from 'convex-test';
import { api, internal } from '../convex/_generated/api.js';
import schema from '../convex/schema.js';
import { keyIn } from '../src/addresses.js';
import { packLevel, unpackLevel } from '../src/format.js';
import { sampleLevel } from '../src/starters.js';

const modules = {
  '../convex/_generated/api.js': () => import('../convex/_generated/api.js'),
  '../convex/maps.js': () => import('../convex/maps.js'),
};
const PAGE = 'abcdefgh12', OTHER = 'zyxwvuts98';

const pageData = name => packLevel({ ...sampleLevel(), name }).buffer;
const nameOf = data => unpackLevel(new Uint8Array(data)).name;
const firstPage = { paginationOpts: { numItems: 24, cursor: null } };

function setUp() {
  const guest = convexTest(schema, modules);
  return { guest, ada: guest.withIdentity({ subject: 'ada' }), ben: guest.withIdentity({ subject: 'ben' }) };
}
const refuses = (promise, message) => assert.rejects(promise, error => message.test(String(error.data ?? error.message)));

const loadPage = async (as, page = PAGE) => { const { revision, beaten, data } = await as.query(api.maps.draft, { page }); return [nameOf(data), revision, beaten]; };

test('a page stays private to its owner until it is published', async () => {
  const { guest, ada, ben } = setUp();
  await refuses(guest.mutation(api.maps.save, { page: PAGE, data: pageData('Secret'), base: 0, beaten: false }), /Sign in/);
  assert.deepEqual(await ada.mutation(api.maps.save, { page: PAGE, data: pageData('Secret'), base: 0, beaten: false }), { revision: 1 });
  assert.deepEqual((await ada.query(api.maps.mine)).maps, [{ page: PAGE, revision: 1, beaten: false, live: false, changed: false }]);
  assert.deepEqual(await loadPage(ada), ['Secret', 1, false]);

  assert.deepEqual((await ben.query(api.maps.mine)).maps, []);
  assert.equal(await ben.query(api.maps.draft, { page: PAGE }), null);
  assert.equal(await guest.query(api.maps.shared, { page: PAGE }), null);
  await refuses(ben.mutation(api.maps.save, { page: PAGE, data: pageData('Mine now'), base: 1, beaten: false }), /isn’t in your account/);
  await refuses(ben.mutation(api.maps.publish, { page: PAGE, revision: 1, maker: 'Ben' }), /isn’t in your account/);
  await ben.mutation(api.maps.remove, { page: PAGE });
  assert.equal((await ada.query(api.maps.mine)).maps.length, 1);
});

test('saving an outdated copy reports a conflict and keeps the newer page', async () => {
  const { ada } = setUp();
  const save = (name, base) => ada.mutation(api.maps.save, { page: PAGE, data: pageData(name), base, beaten: false });
  await save('One', 0);
  assert.equal((await save('Two', 1)).revision, 2);
  assert.deepEqual(await save('Late', 1), { revision: 2, conflict: true });
  assert.deepEqual(await save('Two', 1), { revision: 2 }, 'a repeated save changes nothing');
  assert.deepEqual(await loadPage(ada), ['Two', 2, false]);
});

test('only a beaten page can be published', async () => {
  const { ada } = setUp();
  const save = (name, base, beaten) => ada.mutation(api.maps.save, { page: PAGE, data: pageData(name), base, beaten });
  await save('Beatable', 0, false);
  await refuses(ada.mutation(api.maps.publish, { page: PAGE, revision: 1, maker: 'Ada' }), /Beat this page/);
  await save('Beatable', 1, true);
  assert.deepEqual(await loadPage(ada), ['Beatable', 1, true], 'beating a page does not edit it');
  await save('Beatable', 1, false);
  assert.deepEqual(await loadPage(ada), ['Beatable', 1, true], 'a device that has not heard of the win does not undo it');
});

test('players see the published version until its maker beats and publishes the new one', async () => {
  const { guest, ada } = setUp();
  const save = (name, base, beaten = false) => ada.mutation(api.maps.save, { page: PAGE, data: pageData(name), base, beaten });
  const publish = revision => ada.mutation(api.maps.publish, { page: PAGE, revision, maker: ' Ada ' });
  const status = async () => { const { maps: [{ beaten, live, changed }] } = await ada.query(api.maps.mine); return { beaten, live, changed }; };
  const listed = async () => {
    const { page: maps } = await guest.query(api.maps.gallery, firstPage), map = await guest.query(api.maps.shared, { page: PAGE });
    assert.deepEqual(maps, map ? [map] : []);
    return map && [nameOf(map.data), map.title, map.maker];
  };
  await save('First', 0, true);
  assert.equal(await listed(), null);
  await publish(1);
  assert.deepEqual(await listed(), ['First', 'First', 'Ada']);
  await save('Second', 1);
  assert.deepEqual(await status(), { beaten: false, live: true, changed: true });
  await refuses(publish(2), /Beat this page/);
  assert.deepEqual(await listed(), ['First', 'First', 'Ada']);

  await save('Second', 2, true);
  await save('First', 2, true);
  assert.deepEqual(await status(), { beaten: true, live: true, changed: false }, 'going back to the published version leaves nothing to publish');
  await save('Second', 3, true);
  await refuses(publish(3), /changed on another device/);
  await publish(4);
  assert.deepEqual(await listed(), ['Second', 'Second', 'Ada']);

  await ada.mutation(api.maps.unpublish, { page: PAGE });
  assert.equal(await listed(), null);
  assert.deepEqual(await status(), { beaten: true, live: false, changed: false });
  await publish(4);
  await guest.mutation(internal.maps.takeDown, { page: PAGE });
  assert.equal(await listed(), null);
});

test('two players cannot share a name', async () => {
  const { ada, ben } = setUp();
  await ada.mutation(api.maps.save, { page: PAGE, data: pageData('A'), base: 0, beaten: true });
  await ben.mutation(api.maps.save, { page: OTHER, data: pageData('B'), base: 0, beaten: true });
  await ada.mutation(api.maps.publish, { page: PAGE, revision: 1, maker: 'Inky' });
  await refuses(ben.mutation(api.maps.publish, { page: OTHER, revision: 1, maker: 'INKY' }), /already uses/);
  await refuses(ben.mutation(api.maps.publish, { page: OTHER, revision: 1, maker: '  ' }), /Choose a player name/);
});

test('a player’s page lists only what they have published, newest first', async context => {
  const { guest, ada, ben } = setUp();
  let clock = 1_000_000;
  context.mock.method(Date, 'now', () => clock);
  const add = async (as, page, name, maker) => {
    clock += 1000;
    await as.mutation(api.maps.save, { page, data: pageData(name), base: 0, beaten: true });
    if (maker) await as.mutation(api.maps.publish, { page, revision: 1, maker });
  };
  const visit = (name, options = firstPage) => guest.query(api.maps.player, { name, ...options });
  await add(ada, 'adaadaada1', 'Draft');
  assert.equal(await ada.query(api.maps.myAddress), null);
  await add(ada, 'adaadaada2', 'Older', 'Ada / Löve');
  await add(ben, 'benbenben1', 'By Ben', 'Ben');
  await add(ada, 'adaadaada3', 'Newer', 'Ada / Löve');

  const { name, address, page: maps } = await visit(await ada.query(api.maps.myAddress));
  assert.equal(name, 'Ada / Löve');
  assert.match(address, /^\w{7}-ada-love$/);
  assert.deepEqual(maps.map(({ title }) => title), ['Newer', 'Older']);
  assert.deepEqual(Object.keys(maps[0]).sort(), ['address', 'data', 'maker', 'makerAddress', 'page', 'title'], 'nothing private comes along');
  const first = await visit(name, { paginationOpts: { numItems: 1, cursor: null } });
  const second = await visit(name, { paginationOpts: { numItems: 1, cursor: first.continueCursor } });
  assert.deepEqual([...first.page, ...second.page].map(({ title }) => title), ['Newer', 'Older']);

  await ben.mutation(api.maps.unpublish, { page: 'benbenben1' });
  assert.deepEqual((await visit('Ben')).page, []);
  assert.equal(await visit('Nobody'), null);
  assert.equal(await guest.query(api.maps.myAddress), null);
});

test('addresses follow a rename, and every older one keeps opening', async () => {
  const { guest, ada } = setUp();
  let revision = 0;
  const publish = async (title, maker) => {
    ({ revision } = await ada.mutation(api.maps.save, { page: PAGE, data: pageData(title), base: revision, beaten: true }));
    await ada.mutation(api.maps.publish, { page: PAGE, revision, maker });
    return guest.query(api.maps.shared, { page: PAGE });
  };
  const before = await publish('Stairs', 'Ada');
  await ada.mutation(api.maps.unpublish, { page: PAGE });
  const after = await publish('Café 🐙', 'Zoë');
  const mapKey = keyIn(before.address), playerKey = keyIn(before.makerAddress);
  assert.deepEqual([before.address, before.makerAddress], [`${mapKey}-stairs`, `${playerKey}-ada`]);
  assert.deepEqual([after.address, after.makerAddress], [`${mapKey}-cafe`, `${playerKey}-zoe`]);
  assert.equal((await ada.query(api.maps.mine)).maps[0].address, after.address);

  for (const page of [PAGE, before.address, mapKey.toLowerCase(), `${mapKey}-wrong`]) assert.equal((await guest.query(api.maps.shared, { page }))?.address, after.address, page);
  for (const name of [' ZOË ', before.makerAddress, `${playerKey}-wrong`]) assert.equal((await guest.query(api.maps.player, { name, ...firstPage }))?.address, after.makerAddress, name);
  await guest.mutation(internal.maps.takeDown, { page: before.address });
  assert.equal(await guest.query(api.maps.shared, { page: after.address }), null);
});

test('players and maps from before keys get one, and links by name stay with their player', async () => {
  const { guest, ada, ben } = setUp();
  const add = (as, page, maker, base = 0, title = maker) => as.mutation(api.maps.save, { page, data: pageData(title), base, beaten: true })
    .then(({ revision }) => as.mutation(api.maps.publish, { page, revision, maker }));
  await add(ada, PAGE, 'Ada');
  await guest.run(async ctx => {
    for (const table of ['players', 'maps']) for (const { _id } of await ctx.db.query(table).collect()) await ctx.db.patch(table, _id, { addressKey: undefined });
  });
  assert.deepEqual(await guest.mutation(internal.maps.addKeys), { players: 1, maps: 1 });
  const { address, makerAddress } = await guest.query(api.maps.shared, { page: PAGE });
  assert.ok(keyIn(address) && keyIn(makerAddress));
  assert.deepEqual(await guest.mutation(internal.maps.addKeys), { players: 0, maps: 0 }, 'keys never change');

  await add(ada, PAGE, 'Zoë', 1);
  await refuses(add(ben, OTHER, 'ada'), /already uses/);
  assert.equal((await guest.query(api.maps.player, { name: 'Ada', ...firstPage })).name, 'Zoë');
});

test('deleting a page removes its link and everything kept for it', async () => {
  const { guest, ada } = setUp();
  await ada.mutation(api.maps.save, { page: PAGE, data: pageData('Gone'), base: 0, beaten: true });
  await ada.mutation(api.maps.publish, { page: PAGE, revision: 1, maker: 'Ada' });
  await ada.mutation(api.maps.remove, { page: PAGE });
  assert.equal(await guest.query(api.maps.shared, { page: PAGE }), null);
  assert.deepEqual(await guest.run(async ctx => [...await ctx.db.query('maps').collect(), ...await ctx.db.query('bodies').collect()]), []);
});

test('unreadable or oversized pages are refused', async () => {
  const { ada } = setUp();
  const save = data => ada.mutation(api.maps.save, { page: PAGE, data, base: 0, beaten: false });
  await refuses(save(new TextEncoder().encode('{"v":1}').buffer), /version|Invalid/);
  await refuses(save(new ArrayBuffer(600 * 1024)), /too large/);
});
