// What the site's owner sees and does at `/admin`. The Convex setting OWNER_ID holds the ID that Clerk gave their account, and nobody else gets an answer.
import { paginationOptsValidator } from 'convex/server';
import { v } from 'convex/values';
import { internal } from './_generated/api.js';
import { internalMutation, mutation, query } from './_generated/server.js';
import { findList, takeOffline as takeListOffline } from './lists.js';
import { clearLive, fail, findLinkedMap, findLinkedPlayer, mapAddress, takeOffline as takeMapOffline } from './maps.js';
import { findReplay, removeReplay } from './replays.js';
import { LIMITS, findUsage, isPaused, recount, track } from './usage.js';
import { addressFor } from '../src/addresses.js';

const NEAR = .8;
// How many published maps one step of hiding takes down, so that the largest ones stay within what a mutation may touch.
const STEP = 10;

const isOwner = identity => !!process.env.OWNER_ID && identity?.subject === process.env.OWNER_ID;
async function requireOwner(ctx) {
  if (!isOwner(await ctx.auth.getUserIdentity())) fail('This page is only for the site’s owner.');
}
const forOwner = handler => async (ctx, args) => { await requireOwner(ctx); return handler(ctx, args); };

const NO_USAGE = { maps: 0, published: 0, lists: 0, publishedLists: 0, replays: 0, bytes: 0, fullness: 0 };
const describe = (player, { maps, published, lists, publishedLists, replays, bytes } = NO_USAGE) => {
  const counts = { maps, published, lists, publishedLists, replays, bytes };
  return {
    id: player._id, address: addressFor(player.addressKey, player.name ?? ''), name: player.name ?? null, joinedAt: player._creationTime, blockedAt: player.blockedAt ?? null,
    ...counts, near: Object.keys(LIMITS).filter(name => counts[name] >= LIMITS[name] * NEAR),
  };
};

export const overview = query({
  args: {},
  handler: forOwner(async ctx => {
    const totals = { players: 0, blocked: (await ctx.db.query('players').withIndex('by_blockedAt', q => q.gt('blockedAt', 0)).collect()).length, near: 0, maps: 0, published: 0, lists: 0, publishedLists: 0, replays: 0, bytes: 0 };
    for (const usage of await ctx.db.query('usage').collect()) {
      totals.players++;
      if (usage.fullness >= NEAR) totals.near++;
      for (const name of ['maps', 'published', 'lists', 'publishedLists', 'replays', 'bytes']) totals[name] += usage[name];
    }
    return { totals, limits: LIMITS, paused: await isPaused(ctx) };
  }),
});

// Everyone who has ever saved something, with or without a name. `fullest` starts with whoever is nearest a limit.
export const players = query({
  args: { sort: v.union(v.literal('fullest'), v.literal('newest'), v.literal('blocked')), paginationOpts: paginationOptsValidator },
  handler: forOwner(async (ctx, { sort, paginationOpts }) => {
    if (sort === 'fullest') {
      const result = await ctx.db.query('usage').withIndex('by_fullness').order('desc').paginate(paginationOpts);
      return { ...result, page: await Promise.all(result.page.map(async usage => describe(await ctx.db.get('players', usage.owner), usage))) };
    }
    const all = ctx.db.query('players');
    const result = await (sort === 'blocked' ? all.withIndex('by_blockedAt', q => q.gt('blockedAt', 0)) : all).order('desc').paginate(paginationOpts);
    return { ...result, page: await Promise.all(result.page.map(async player => describe(player, await findUsage(ctx, player._id) ?? undefined))) };
  }),
});

// One player, by their name or the last part of their address. Private pages and lists come only as a number and a size, never by title or content.
export const player = query({
  args: { address: v.string() },
  handler: forOwner(async (ctx, { address }) => {
    const found = await findLinkedPlayer(ctx, address);
    if (!found) return null;
    const owned = table => ctx.db.query(table).withIndex('by_owner', q => q.eq('owner', found._id)).order('desc').collect();
    const [maps, lists, replays] = [await owned('maps'), await owned('lists'), await owned('replays')];
    const hidden = maps.filter(({ live }) => !live);
    return {
      ...describe(found, await findUsage(ctx, found._id) ?? undefined), limits: LIMITS, account: found.token.split('|').at(-1),
      publicMaps: maps.filter(({ live }) => live).map(map => ({ address: mapAddress(map), title: map.live.title, publishedAt: map.publishedAt, bytes: map.live.size ?? 0 })),
      privateMaps: { count: hidden.length, bytes: hidden.reduce((total, { size = 0 }) => total + size, 0) },
      publicLists: lists.filter(({ publishedAt }) => publishedAt).map(({ addressKey, name, maps, publishedAt }) => ({ address: addressFor(addressKey, name), title: name, count: maps.length, publishedAt })),
      privateLists: lists.filter(({ publishedAt }) => !publishedAt).length,
      onlineReplays: replays.map(({ replay, size = 0, _creationTime }) => ({ address: replay, bytes: size, publishedAt: _creationTime })),
    };
  }),
});

export const pause = mutation({
  args: { paused: v.boolean() },
  handler: forOwner(async (ctx, { paused }) => {
    const settings = await ctx.db.query('settings').first();
    if (settings) await ctx.db.patch('settings', settings._id, { paused }); else await ctx.db.insert('settings', { paused });
  }),
});

// Unpublishes a blocked player's maps and lists a few at a time. The drafts stay in their account.
async function hideSome(ctx, owner) {
  const published = table => ctx.db.query(table).withIndex('by_owner_and_publishedAt', q => q.eq('owner', owner).gt('publishedAt', 0));
  const shares = await ctx.db.query('replayShares').withIndex('by_owner', q => q.eq('owner', owner)).take(STEP);
  for (const share of shares) await ctx.db.delete('replayShares', share._id);
  for (const list of await published('lists').collect()) await takeListOffline(ctx, list);
  const maps = await published('maps').take(STEP), freed = { published: 0, bytes: 0 };
  for (const map of maps) {
    const { published, bytes } = await clearLive(ctx, map);
    freed.published += published; freed.bytes += bytes;
  }
  if (maps.length) await track(ctx, owner, freed);
  if (maps.length === STEP || shares.length === STEP) await ctx.scheduler.runAfter(0, internal.admin.hideMore, { owner });
}
export const hideMore = internalMutation({
  args: { owner: v.id('players') },
  handler: async (ctx, { owner }) => { if ((await ctx.db.get('players', owner))?.blockedAt) await hideSome(ctx, owner); },
});

// Stops a player from saving, publishing and uploading. They can still play, open their pages and delete them. `hide` also unpublishes everything of theirs.
export const block = mutation({
  args: { player: v.id('players'), hide: v.boolean() },
  handler: forOwner(async (ctx, { player: id, hide }) => {
    const found = await ctx.db.get('players', id) ?? fail('No such player.');
    if (isOwner({ subject: found.token.split('|').at(-1) })) fail('You can’t block yourself.');
    await ctx.db.patch('players', id, { blockedAt: found.blockedAt ?? Date.now() });
    if (hide) await hideSome(ctx, id);
  }),
});
export const unblock = mutation({
  args: { player: v.id('players') },
  handler: forOwner((ctx, { player: id }) => ctx.db.patch('players', id, { blockedAt: undefined })),
});

// `address` is the last part of the address. A map or list goes back to being private, and a replay is deleted.
export const takeDown = mutation({
  args: { kind: v.union(v.literal('map'), v.literal('list'), v.literal('replay')), address: v.string() },
  handler: forOwner(async (ctx, { kind, address }) => {
    const [find, remove] = { map: [findLinkedMap, takeMapOffline], list: [findList, takeListOffline], replay: [findReplay, removeReplay] }[kind];
    await remove(ctx, await find(ctx, address) ?? fail(`That ${kind} is already gone.`));
  }),
});

// For the site's owner: npx convex run --deployment grateful-bandicoot-559 admin:countEveryone
// Counts what every account holds from scratch. Running it again is harmless.
export const countEveryone = internalMutation({
  args: {},
  handler: async ctx => {
    const all = await ctx.db.query('players').collect();
    for (const { _id } of all) await ctx.scheduler.runAfter(0, internal.admin.countOne, { owner: _id });
    return all.length;
  },
});
export const countOne = internalMutation({ args: { owner: v.id('players') }, handler: (ctx, { owner }) => recount(ctx, owner) });
