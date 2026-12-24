import test from 'node:test';
import assert from 'node:assert/strict';
import { convexTest } from 'convex-test';
import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';
import { findByAddress, newKey } from '../convex/addresses.js';
import { addressFor, keyIn, randomKey } from '../src/addresses.js';

const KEY = '7WHD2XQ';

test('the readable part follows the name', () => {
  const names = {
    'Mind the margin': 'mind-the-margin',
    '  Zoë & Łukasz’s “Größe” ': 'zoe-lukaszs-grosse',
    '100% 🐙!': '100',
    '🐙': '',
    '日本語': '',
    '../?a=b#c': 'a-b-c',
    ['long '.repeat(20)]: 'long-long-long-long-long-long-long-long',
  };
  for (const [name, words] of Object.entries(names)) assert.equal(addressFor(KEY, name), words ? `${KEY}-${words}` : KEY, name);
});

test('an address is read by its key alone', () => {
  for (const address of [KEY, `${KEY}-ada`, `${KEY}-someone-else`, `${KEY}-`, `${KEY}-%F0%9F%90%99`, '7whd2xq-ada']) assert.equal(keyIn(address), KEY, address);
  for (const other of ['', 'Ada', 'abcdefgh12', `${KEY}5`, `${KEY} ada`, '7WHD2X0-ada', `ada-${KEY}`]) assert.equal(keyIn(other), undefined, other);
  assert.equal(keyIn(randomKey()).length, 7);
});

test('a key that is taken is never handed out again', async () => {
  const things = defineTable({ addressKey: v.optional(v.string()) }).index('by_addressKey', ['addressKey']);
  await convexTest(defineSchema({ things }), { '../convex/_generated/api.js': () => import('../convex/_generated/api.js') }).run(async ctx => {
    await ctx.db.insert('things', {});
    const id = await ctx.db.insert('things', { addressKey: KEY }), picks = [KEY, KEY, 'CCCCCCC'];
    assert.equal(await newKey(ctx, 'things', () => picks.shift()), 'CCCCCCC');
    assert.equal((await findByAddress(ctx, 'things', `${KEY}-old-name`))._id, id);
    for (const other of ['CCCCCCC-ada', 'Ada']) assert.equal(await findByAddress(ctx, 'things', other), null);
  });
});
