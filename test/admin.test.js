import test from 'node:test';
import assert from 'node:assert/strict';
import { convexTest } from 'convex-test';
import { api, internal } from '../convex/_generated/api.js';
import schema from '../convex/schema.js';
import { recordStroll, strollLevel } from '../e2e/stroll.js';
import { packLevel } from '../src/format.js';

const modules = Object.fromEntries(['_generated/api', 'admin', 'lists', 'maps', 'replays', 'replayUploads'].map(name => [`../convex/${name}.js`, () => import(`../convex/${name}.js`)]));
const { admin, lists, maps, replays, replayUploads } = api;
const id = name => name.padEnd(10, '0'), paginationOpts = { numItems: 24, cursor: null };
const refuses = (promise, message) => assert.rejects(promise, error => message.test(String(error.data?.later ?? error.data ?? error.message)));

function setUp() {
  process.env.OWNER_ID = 'user_owner';
  const guest = convexTest(schema, modules), as = subject => guest.withIdentity({ subject, tokenIdentifier: `https://clerk.test|${subject}` });
  const revisions = {};
  const save = async (player, name, title = name) => { ({ revision: revisions[name] } = await player.mutation(maps.save, { page: id(name), data: packLevel(strollLevel(title)).buffer, base: revisions[name] ?? 0, beaten: true })); };
  const publish = async (player, name, maker) => { await save(player, name); await player.mutation(maps.publish, { page: id(name), revision: revisions[name], maker }); };
  const find = async address => owner.query(admin.player, { address });
  const owner = as('user_owner');
  return { guest, owner, ada: as('ada'), ben: as('ben'), save, publish, find };
}

test('only the owner gets an answer', async () => {
  const { guest, owner, ada, save, find } = setUp();
  await save(ada, 'ada1');
  const [{ id: player, address }] = (await owner.query(admin.players, { sort: 'newest', paginationOpts })).page;
  const asks = as => [
    as.query(admin.overview), as.query(admin.players, { sort: 'newest', paginationOpts }), as.query(admin.player, { address }), as.mutation(admin.pause, { paused: true }),
    as.mutation(admin.block, { player, hide: true }), as.mutation(admin.unblock, { player }), as.mutation(admin.takeDown, { kind: 'map', address: id('ada1') }),
  ];
  for (const as of [guest, ada]) for (const ask of asks(as)) await refuses(ask, /only for the site’s owner/);
  assert.equal((await find(address)).blockedAt, null);
  // Without the setting there is no owner, rather than everyone being one.
  delete process.env.OWNER_ID;
  for (const as of [guest, owner, ada]) await refuses(as.query(admin.overview), /only for the site’s owner/);
});

test('the owner sees every player, but nothing that is private to them', async () => {
  const { guest, owner, ada, ben, save, publish, find } = setUp();
  await publish(ada, 'ada1', 'Ada');
  await save(ada, 'ada1', 'Secret changes'); await save(ada, 'ada2', 'Secret page');
  await ada.mutation(lists.create, { name: 'Secret list' });
  await save(ben, 'ben1', 'Secret plan');
  const { totals, paused } = await owner.query(admin.overview);
  const { bytes, ...counts } = totals;
  assert.deepEqual([counts, paused], [{ players: 2, blocked: 0, near: 0, maps: 3, published: 1, lists: 1, publishedLists: 0, replays: 0 }, false]);
  assert.equal(bytes, await guest.run(async ctx => (await ctx.db.query('bodies').collect()).reduce((sum, { data }) => sum + data.byteLength, 0)));
  const { page } = await owner.query(admin.players, { sort: 'newest', paginationOpts });
  assert.deepEqual(page.map(({ name, maps }) => [name, maps]), [[null, 1], ['Ada', 2]], 'someone without a name is there too');

  const player = await find('Ada');
  assert.deepEqual(player.publicMaps.map(({ title }) => title), ['ada1']);
  assert.deepEqual([player.privateMaps.count, player.privateLists], [1, 1]);
  assert.doesNotMatch(JSON.stringify([player, page, await find(page[0].address)]), /Secret/);
  assert.equal(await find('Nobody'), null);
});

test('counts keep up with every change', async () => {
  const { guest, owner, ada, save, publish, find } = setUp();
  await publish(ada, 'ada1', 'Ada'); await publish(ada, 'ada2', 'Ada'); await publish(ada, 'ada3', 'Ada');
  await save(ada, 'ada1', 'A longer title than it had'); await save(ada, 'ada4');
  await ada.mutation(maps.unpublish, { page: id('ada2') }); await ada.mutation(maps.unpublish, { page: id('ada2') });
  await ada.mutation(maps.remove, { page: id('ada3') });
  const [kept, gone] = [await ada.mutation(lists.create, { name: 'Kept', page: id('ada1') }), await ada.mutation(lists.create, { name: 'Gone', page: id('ada1') })];
  for (const address of [kept, gone]) await ada.mutation(lists.publish, { address });
  await ada.mutation(lists.remove, { address: gone });
  const upload = async title => ada.action(replayUploads.upload, { data: (await recordStroll(strollLevel(title))).buffer });
  await upload('One');
  await owner.mutation(admin.takeDown, { kind: 'replay', address: await upload('Two') });

  const rows = () => guest.run(async ctx => (await ctx.db.query('usage').collect()).map(({ _id, _creationTime, recent, ...counts }) => counts));
  const [counted] = await rows();
  assert.deepEqual([counted.maps, counted.published, counted.lists, counted.publishedLists, counted.replays], [3, 1, 1, 1, 1]);
  // Counting from scratch agrees, also for accounts from before there were counts.
  await guest.run(async ctx => {
    for (const { _id } of await ctx.db.query('usage').collect()) await ctx.db.delete('usage', _id);
    for (const { _id, live } of await ctx.db.query('maps').collect()) await ctx.db.patch('maps', _id, { size: undefined, ...(live && { live: { ...live, size: undefined } }) });
    for (const { _id } of await ctx.db.query('replays').collect()) await ctx.db.patch('replays', _id, { size: undefined });
  });
  await ada.mutation(maps.remove, { page: id('ada4') });
  const [recounted] = await rows();
  assert.equal(recounted.maps, 2);
  assert.ok(recounted.bytes > 0 && recounted.bytes < counted.bytes);
  await save(ada, 'ada4');
  assert.deepEqual(await rows(), [counted]);
  assert.equal((await find('Ada')).bytes, counted.bytes);
});

test('a blocked player keeps their pages but can’t add to the site', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { guest, owner, ada, ben, save, publish, find } = setUp();
  for (let count = 0; count < 12; count++) await publish(ada, `ada${'abcdefghijkl'[count]}`, 'Ada');
  const address = await ada.mutation(lists.create, { name: 'Walks', page: id('adaa') });
  await ada.mutation(lists.publish, { address });
  await publish(ben, 'ben1', 'Ben');
  const { id: player } = await find('Ada');

  await owner.mutation(admin.block, { player, hide: false });
  assert.equal((await guest.query(maps.gallery, { paginationOpts })).page.length, 13, 'blocking alone hides nothing');
  const upload = async () => ada.action(replayUploads.upload, { data: (await recordStroll(strollLevel('One'))).buffer });
  for (const attempt of [save(ada, 'adaa', 'More'), ada.mutation(maps.publish, { page: id('adaa'), revision: 1, maker: 'Ada' }), ada.mutation(lists.create, { name: 'More' }), ada.mutation(lists.edit, { address, name: 'More', note: '' }), upload()]) await refuses(attempt, /blocked/);

  await owner.mutation(admin.block, { player, hide: true });
  await guest.finishAllScheduledFunctions(() => t.mock.timers.runAll());
  assert.deepEqual((await guest.query(maps.gallery, { paginationOpts })).page.map(({ maker }) => maker), ['Ben']);
  assert.equal(await guest.query(lists.shared, { address, paginationOpts }), null);
  const { published, publishedLists } = await find('Ada');
  assert.deepEqual([published, publishedLists], [0, 0]);
  assert.equal((await ada.query(maps.mine)).maps.length, 12);
  await ada.mutation(maps.remove, { page: id('adab') });
  assert.deepEqual((await owner.query(admin.players, { sort: 'blocked', paginationOpts })).page.map(({ name }) => name), ['Ada']);

  await owner.mutation(admin.unblock, { player });
  await publish(ada, 'adaa', 'Ada');
  assert.equal((await guest.query(maps.gallery, { paginationOpts })).page.length, 2);
  await publish(owner, 'mine', 'Owner');
  await refuses(owner.mutation(admin.block, { player: (await find('Owner')).id, hide: false }), /can’t block yourself/);
});

test('the owner takes down one thing at a time', async () => {
  const { guest, owner, ada, publish } = setUp();
  await publish(ada, 'ada1', 'Ada'); await publish(ada, 'ada2', 'Ada');
  const list = await ada.mutation(lists.create, { name: 'Walks', page: id('ada2') });
  await ada.mutation(lists.publish, { address: list });
  const replay = await ada.action(replayUploads.upload, { data: (await recordStroll(strollLevel('One'))).buffer });
  const takeDown = (kind, address) => owner.mutation(admin.takeDown, { kind, address });
  await takeDown('map', id('ada1')); await takeDown('list', list); await takeDown('replay', replay);
  assert.deepEqual((await guest.query(maps.gallery, { paginationOpts })).page.map(({ title }) => title), ['ada2']);
  assert.equal(await guest.query(lists.shared, { address: list, paginationOpts }), null);
  assert.equal(await guest.query(replays.shared, { replay }), null);
  await refuses(takeDown('replay', replay), /already gone/);
});

test('pausing holds back every save until it ends', async () => {
  const { owner, ada, save } = setUp();
  await owner.mutation(admin.pause, { paused: true });
  // The editor keeps trying after a refusal like this one.
  await assert.rejects(save(ada, 'ada1'), ({ data }) => /paused/.test(data.later));
  await owner.mutation(admin.pause, { paused: false });
  await save(ada, 'ada1');
});

test('an account can only save so much, and so fast', async t => {
  let now = Date.UTC(2027, 0, 1);
  t.mock.method(Date, 'now', () => now);
  const { guest, owner, ada, ben, save, find } = setUp();
  for (let count = 0; count < 120; count++) await save(ada, 'ada1', `Try ${count}`);
  await refuses(save(ada, 'ada1', 'Too fast'), /Wait a minute/);
  await save(ben, 'ben1');
  now += 60_000;
  await save(ada, 'ada1', 'Later');

  const patch = change => guest.run(async ctx => { const usage = await ctx.db.query('usage').first(); await ctx.db.patch('usage', usage._id, change(usage)); });
  await patch(({ recent }) => ({ recent: { ...recent, day: { ...recent.day, bytes: 20 * 1024 * 1024 } } }));
  await refuses(save(ada, 'ada1', 'Too much'), /Try again tomorrow/);
  now += 86_400_000;
  await save(ada, 'ada1', 'Tomorrow');

  await patch(() => ({ bytes: 20 * 1024 * 1024 }));
  await refuses(save(ada, 'ada2'), /up to 20 MB/);
  await save(ada, 'ada1', 'Less');
  assert.equal((await owner.query(admin.overview)).totals.near, 1);
  const [fullest] = (await owner.query(admin.players, { sort: 'fullest', paginationOpts })).page;
  assert.deepEqual([fullest.address, fullest.near], [(await find(fullest.address)).address, ['bytes']]);
});

test('counting everyone fills in accounts from before there were counts', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { guest, owner, ada, ben, save } = setUp();
  await save(ada, 'ada1'); await save(ben, 'ben1');
  const before = await owner.query(admin.overview);
  await guest.run(async ctx => { for (const { _id } of await ctx.db.query('usage').collect()) await ctx.db.delete('usage', _id); });
  await guest.mutation(internal.admin.countEveryone);
  await guest.finishAllScheduledFunctions(() => t.mock.timers.runAll());
  assert.deepEqual(await owner.query(admin.overview), before);
});
