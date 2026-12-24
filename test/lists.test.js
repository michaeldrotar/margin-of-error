import test from 'node:test';
import assert from 'node:assert/strict';
import { convexTest } from 'convex-test';
import { api, internal } from '../convex/_generated/api.js';
import schema from '../convex/schema.js';
import { packLevel } from '../src/format.js';
import { sampleLevel } from '../src/starters.js';

const modules = {
  '../convex/_generated/api.js': () => import('../convex/_generated/api.js'),
  '../convex/maps.js': () => import('../convex/maps.js'),
  '../convex/lists.js': () => import('../convex/lists.js'),
};
const { lists, maps } = api;
const paginationOpts = { numItems: 24, cursor: null };
const refuses = (promise, message) => assert.rejects(promise, error => message.test(String(error.data ?? error.message)));

// Ada has published `ada1` to `ada3`, and Ben has published `ben1`. The database pads those out to the ten characters of an ID.
const id = name => name.padEnd(10, '0');
async function setUp() {
  const guest = convexTest(schema, modules), ada = guest.withIdentity({ subject: 'ada' }), ben = guest.withIdentity({ subject: 'ben' });
  const publish = async (as, name, maker) => {
    await as.mutation(maps.save, { page: id(name), data: packLevel({ ...sampleLevel(), name }).buffer, base: 0, beaten: true });
    await as.mutation(maps.publish, { page: id(name), revision: 1, maker });
  };
  for (const name of ['ada1', 'ada2', 'ada3']) await publish(ada, name, 'Ada');
  await publish(ben, 'ben1', 'Ben');
  const titles = async address => (await guest.query(lists.shared, { address, paginationOpts }))?.page.map(({ title }) => title);
  const fill = async (as, address, names) => { for (const name of names) await as.mutation(lists.add, { address, page: id(name) }); };
  // Starts a published list with the first map, and adds the others.
  const share = async (as, name, [first, ...others]) => {
    const address = await as.mutation(lists.create, { name, page: id(first) });
    await fill(as, address, others);
    await as.mutation(lists.publish, { address });
    return address;
  };
  return { guest, ada, ben, titles, fill, share };
}

test('a list mixes its maker’s maps with other people’s, who keep the credit', async () => {
  const { guest, ada, titles, share } = await setUp();
  const address = await share(ada, '  Spooky   maps ', ['ben1', 'ada1', 'ada1']);
  assert.match(address, /^[A-Z0-9]{7}-spooky-maps$/);
  const list = await guest.query(lists.shared, { address, paginationOpts });
  assert.deepEqual([list.name, list.note, list.maker], ['Spooky maps', '', 'Ada']);
  assert.deepEqual(list.page.map(({ title, maker }) => [title, maker]), [['ben1', 'Ben'], ['ada1', 'Ada']], 'adding a map twice keeps one');
  const known = ['address', 'maker', 'makerAddress', 'name', 'note'];
  assert.deepEqual(Object.keys(list).sort(), [...known, 'continueCursor', 'isDone', 'page'].sort(), 'nothing private comes along');

  const { page: [listed] } = await guest.query(lists.gallery, { paginationOpts });
  assert.deepEqual(Object.keys(listed).sort(), [...known, 'count', 'cover'].sort());
  assert.equal(listed.count, 2);
  assert.deepEqual((await guest.query(lists.player, { address: list.makerAddress, paginationOpts })).page, [listed]);
  assert.deepEqual((await guest.query(lists.player, { address: 'Ben', paginationOpts })).page, []);
  assert.equal(await guest.query(lists.player, { address: 'Nobody', paginationOpts }), null);

  await ada.mutation(lists.edit, { address, name: 'Haunted', note: 'Lights off.' });
  const renamed = await guest.query(lists.shared, { address, paginationOpts });
  assert.deepEqual([renamed.address, renamed.name, renamed.note], [address.replace('spooky-maps', 'haunted'), 'Haunted', 'Lights off.'], 'the old address still works');
  assert.deepEqual(await titles(address), ['ben1', 'ada1']);
});

test('a list is private to its maker until they publish it', async () => {
  const { guest, ada, ben, titles, fill } = await setUp();
  const address = await ada.mutation(lists.create, { name: 'Secret' });
  const visits = async as => [
    (await as.query(lists.shared, { address, paginationOpts }))?.name, (await as.query(lists.step, { address, map: id('ada1') }))?.name,
    (await as.query(lists.gallery, { paginationOpts })).page.length, (await as.query(lists.player, { address: 'Ada', paginationOpts })).page.length,
  ];
  const yours = async as => (await as.query(lists.yours, { paginationOpts })).page.map(({ name, count, published }) => [name, count, published]);
  await refuses(ada.mutation(lists.publish, { address }), /Add a map/);
  await fill(ada, address, ['ada1']);
  assert.deepEqual(await visits(ada), ['Secret', 'Secret', 0, 0]);
  for (const as of [ben, guest]) assert.deepEqual([await visits(as), await yours(as)], [[undefined, undefined, 0, 0], []]);
  assert.deepEqual(await yours(ada), [['Secret', 1, false]]);

  await ada.mutation(lists.publish, { address });
  assert.deepEqual(await visits(guest), ['Secret', 'Secret', 1, 1]);
  assert.deepEqual(await yours(ada), [['Secret', 1, true]]);
  await fill(ada, address, ['ada2']);
  assert.deepEqual(await titles(address), ['ada1', 'ada2'], 'changes to a published list show right away');

  await ada.mutation(lists.unpublish, { address });
  assert.deepEqual(await visits(guest), [undefined, undefined, 0, 0]);
  await ada.mutation(lists.publish, { address });
  await guest.mutation(internal.lists.takeDown, { address });
  assert.deepEqual(await visits(guest), [undefined, undefined, 0, 0]);
});

test('only its maker can change a list', async () => {
  const { guest, ada, ben, titles, share } = await setUp();
  const address = await share(ada, 'Mine', ['ada1', 'ada2']);
  const changes = {
    add: { page: id('ben1') }, removeMap: { page: id('ada1') }, move: { page: id('ada1'), to: id('ada2') }, edit: { name: 'Stolen', note: '' }, publish: {}, unpublish: {}, remove: {},
  };
  for (const [change, details] of Object.entries(changes)) for (const as of [ben, guest]) await refuses(as.mutation(lists[change], { address, ...details }), /isn’t yours/);
  assert.deepEqual(await titles(address), ['ada1', 'ada2']);
  assert.equal((await guest.query(lists.shared, { address, paginationOpts })).name, 'Mine');
  assert.deepEqual(await Promise.all([ada, ben, guest].map(as => as.query(lists.own, { address }))), [{ published: true, unpublished: 0, named: true }, null, null]);
  assert.deepEqual(await ada.query(lists.around, { page: id('ada1') }), [{ address, name: 'Mine', published: true, has: true }]);
  assert.deepEqual(await ben.query(lists.around, { page: id('ada1') }), []);

  await ada.mutation(lists.remove, { address });
  assert.equal(await titles(address), undefined);
});

test('an unpublished map stays out of sight, and comes back to its place', async () => {
  const { guest, ada, ben, titles, share } = await setUp();
  const address = await share(ada, 'Mixed', ['ada1', 'ben1', 'ada2']);
  const next = async name => (await guest.query(lists.step, { address, map: id(name) }))?.next?.replace(/^\w{7}-/, '');
  assert.deepEqual([await next('ada1'), await next('ben1'), await next('ada2'), await next('ada3')], ['ben1', 'ada2', undefined, undefined]);

  await ben.mutation(maps.unpublish, { page: id('ben1') });
  assert.deepEqual(await titles(address), ['ada1', 'ada2']);
  assert.deepEqual([await next('ada1'), await next('ben1')], ['ada2', undefined]);
  const counts = async () => [(await guest.query(lists.gallery, { paginationOpts })).page[0].count, (await ada.query(lists.own, { address })).unpublished];
  assert.deepEqual(await counts(), [2, 1], 'its maker can tell that a map is missing');
  await refuses(ada.mutation(lists.create, { name: 'Peek', page: id('ben1') }), /isn’t published/);
  await refuses(ada.mutation(lists.add, { address, page: 'nosuchmap0' }), /isn’t published/);
  await ben.mutation(maps.publish, { page: id('ben1'), revision: 1, maker: 'Ben' });
  assert.deepEqual(await titles(address), ['ada1', 'ben1', 'ada2']);

  await ben.mutation(maps.remove, { page: id('ben1') });
  assert.deepEqual(await titles(address), ['ada1', 'ada2']);
  assert.deepEqual(await counts(), [2, 0], 'a deleted map is not coming back');
  for (const name of ['ada1', 'ada2']) await ada.mutation(maps.unpublish, { page: id(name) });
  assert.deepEqual(await titles(address), []);
  assert.deepEqual((await guest.query(lists.gallery, { paginationOpts })).page, [], 'a list with nothing to play is not in the gallery');
  assert.equal((await guest.query(lists.player, { address: 'Ada', paginationOpts })).page[0].cover, null);
});

test('maps can be put in any order, a screenful at a time', async () => {
  const { guest, ada, ben, titles, share } = await setUp();
  const address = await share(ada, 'Ordered', ['ada1', 'ben1', 'ada2', 'ada3']);
  const move = (page, to) => ada.mutation(lists.move, { address, page: id(page), to: id(to) });
  await move('ada1', 'ada3');
  assert.deepEqual(await titles(address), ['ben1', 'ada2', 'ada3', 'ada1']);
  await move('ada3', 'ben1');
  assert.deepEqual(await titles(address), ['ada3', 'ben1', 'ada2', 'ada1']);
  await ada.mutation(lists.removeMap, { address, page: id('ada1') });
  await refuses(move('ada1', 'ada3'), /list has changed/);

  // The first screenful skips the unpublished map, and says there is more only when there is.
  await ben.mutation(maps.unpublish, { page: id('ben1') });
  const visit = (numItems, cursor) => guest.query(lists.shared, { address, paginationOpts: { numItems, cursor } });
  const first = await visit(1, null), second = await visit(1, first.continueCursor);
  assert.deepEqual([first, second].map(({ page: [{ title }], isDone }) => [title, isDone]), [['ada3', false], ['ada2', true]]);
});

test('making a list takes an account, and publishing it takes a player name', async () => {
  const { guest, ada } = await setUp(), cat = guest.withIdentity({ subject: 'cat' });
  await refuses(guest.mutation(lists.create, { name: 'Guests' }), /Sign in/);
  await refuses(ada.mutation(lists.create, { name: '  ' }), /name of 1–60/);
  const address = await cat.mutation(lists.create, { name: 'Favourites', page: id('ada1') });
  assert.equal((await cat.query(lists.shared, { address, paginationOpts })).maker, undefined);
  assert.equal((await cat.query(lists.own, { address })).named, false);
  await refuses(cat.mutation(lists.publish, { address }), /Choose a player name/);
  await refuses(cat.mutation(lists.publish, { address, maker: 'ADA' }), /already uses/);
  await cat.mutation(lists.publish, { address, maker: 'Cat' });
  assert.equal((await guest.query(lists.shared, { address, paginationOpts })).maker, 'Cat');

  await ada.mutation(lists.publish, { address: await ada.mutation(lists.create, { name: 'Still Ada', page: id('ada1') }), maker: 'Someone else' });
  assert.match(await ada.query(maps.myAddress), /-ada$/, 'publishing a list never renames a player');
});

test('a search finds published maps by title', async () => {
  const { guest, ben } = await setUp();
  const search = async text => (await guest.query(maps.search, { text })).map(({ title, maker }) => [title, maker]);
  assert.deepEqual(await search('BEN'), [['ben1', 'Ben']]);
  assert.deepEqual([await search('zebra'), await search(' ')], [[], []]);
  await ben.mutation(maps.save, { page: id('ben1'), data: packLevel({ ...sampleLevel(), name: 'Secret plans' }).buffer, base: 1, beaten: true });
  assert.deepEqual(await search('secret'), [], 'a draft stays private');
  await ben.mutation(maps.unpublish, { page: id('ben1') });
  assert.deepEqual(await search('ben'), []);
});

test('lists and their maps are limited, and deleted maps make room', async () => {
  const { guest, ada, fill, titles, share } = await setUp();
  const address = await share(ada, 'Full', ['ada1']);
  await guest.run(async ctx => {
    const list = await ctx.db.query('lists').first(), map = await ctx.db.query('maps').first();
    const { _id, _creationTime, ...details } = map, { _id: _, _creationTime: __, ...copy } = list;
    const filler = await Promise.all(Array.from({ length: 99 }, (_, index) => ctx.db.insert('maps', { ...details, page: `filler${index}`, live: undefined, publishedAt: undefined })));
    await ctx.db.patch('lists', list._id, { maps: [map._id, ...filler] });
    for (let count = 1; count < 50; count++) await ctx.db.insert('lists', { ...copy, addressKey: `FILL${count}` });
  });
  await refuses(ada.mutation(lists.create, { name: 'One more', page: id('ada1') }), /up to 50 lists/);
  await refuses(fill(ada, address, ['ada2']), /up to 100 maps/);
  await guest.run(async ctx => ctx.db.delete('maps', (await ctx.db.query('maps').filter(q => q.eq(q.field('page'), 'filler5')).first())._id));
  await fill(ada, address, ['ada2']);
  assert.deepEqual(await titles(address), ['ada1', 'ada2']);
});
