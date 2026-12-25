import { v } from 'convex/values';
import { paginationOptsValidator } from 'convex/server';
import { internalMutation, mutation, query } from './_generated/server.js';
import { findByAddress, newKey } from './addresses.js';
import { bodyOf, currentPlayer, fail, findLinkedMap, findLinkedPlayer, findMap, nameMaker, playerAddress, publicMap, requireWriter } from './maps.js';
import { LIMITS, track } from './usage.js';
import { addressFor } from '../src/addresses.js';

const MAX_LISTS = LIMITS.lists;
const MAX_MAPS = 100;
const MAX_NAME = 60;
const MAX_NOTE = 200;

const ownLists = (ctx, player) => ctx.db.query('lists').withIndex('by_owner', q => q.eq('owner', player._id));
export const findList = (ctx, address) => findByAddress(ctx, 'lists', address);

async function findOwnList(ctx, address) {
  const player = await currentPlayer(ctx), list = player?._id && await findList(ctx, address);
  return list && list.owner === player._id ? list : null;
}
const requireOwnList = async (ctx, address) => await findOwnList(ctx, address) ?? fail('That list isn’t yours.');
// The player's own list, if they may change it now.
async function requireEditableList(ctx, address) {
  const list = await requireOwnList(ctx, address);
  await requireWriter(ctx);
  return list;
}
// A list that isn't published is there for its maker alone.
async function findVisibleList(ctx, address) {
  const list = await findList(ctx, address);
  return list?.publishedAt ? list : findOwnList(ctx, address);
}

function readDetails(name, note) {
  const details = { name: name.trim().replace(/\s+/g, ' '), note: note.trim() };
  if (!details.name || details.name.length > MAX_NAME) fail(`Give the list a name of 1–${MAX_NAME} characters.`);
  if (details.note.length > MAX_NOTE) fail(`Keep the note to ${MAX_NOTE} characters.`);
  return details;
}

// A list only ever shows or takes in maps that are published now.
const requireLiveMap = async (ctx, page) => {
  const map = await findMap(ctx, page);
  return map?.live ? map : fail('That map isn’t published.');
};

// Up to `count` published maps from place `start` on, and the place of the next one. A list keeps the places of maps that are unpublished.
async function liveMaps(ctx, { maps }, start, count) {
  const found = [];
  let place = start;
  for (; place < maps.length; place++) {
    const map = await ctx.db.get('maps', maps[place]);
    if (!map?.live) continue;
    if (found.length === count) break;
    found.push(map);
  }
  return { found, place };
}

async function publicList(ctx, { owner, addressKey, name, note }) {
  const player = await ctx.db.get('players', owner), named = player.name && { maker: player.name, makerAddress: playerAddress(player) };
  return { address: addressFor(addressKey, name), name, note, ...named };
}

// The maps of a list that can be played, and how many are unpublished. Maps that were deleted don't count.
async function sortMaps(ctx, { maps }) {
  const kept = (await Promise.all(maps.map(id => ctx.db.get('maps', id)))).filter(Boolean), live = kept.filter(map => map.live);
  return { live, unpublished: kept.length - live.length };
}

// Each list comes with how many maps it has, and the level of the first one for its picture. `extra` adds what only its maker sees.
async function listLists(ctx, lists, paginationOpts, extra) {
  const numItems = Math.min(paginationOpts.numItems, 24);
  const result = await lists.order('desc').paginate({ ...paginationOpts, numItems });
  return { ...result, page: await Promise.all(result.page.map(async list => {
    const { live, unpublished } = await sortMaps(ctx, list);
    return { ...await publicList(ctx, list), count: live.length, cover: live.length ? await bodyOf(ctx, live[0].live.body) : null, ...extra?.(list, unpublished) };
  })) };
}

// Everyone's published lists, newest first. A list with nothing to play is left out.
export const gallery = query({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, { paginationOpts }) => {
    const result = await listLists(ctx, ctx.db.query('lists').withIndex('by_publishedAt', q => q.gt('publishedAt', 0)), paginationOpts);
    return { ...result, page: result.page.filter(({ cover }) => cover) };
  },
});

export const player = query({
  args: { address: v.string(), paginationOpts: paginationOptsValidator },
  handler: async (ctx, { address, paginationOpts }) => {
    const found = await findLinkedPlayer(ctx, address);
    if (!found?.name) return null;
    return listLists(ctx, ctx.db.query('lists').withIndex('by_owner_and_publishedAt', q => q.eq('owner', found._id).gt('publishedAt', 0)), paginationOpts);
  },
});

// All of the signed-in player's lists, newest first.
export const yours = query({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, { paginationOpts }) => {
    const player = await currentPlayer(ctx);
    if (!player?._id) return { page: [], isDone: true, continueCursor: '' };
    return listLists(ctx, ownLists(ctx, player), paginationOpts, ({ publishedAt }, unpublished) => ({ published: !!publishedAt, unpublished }));
  },
});

// One list, with its maps in order. The cursor is the next map, which stays right while maps are moved or removed.
export const shared = query({
  args: { address: v.string(), paginationOpts: paginationOptsValidator },
  handler: async (ctx, { address, paginationOpts: { numItems, cursor } }) => {
    const list = await findVisibleList(ctx, address);
    if (!list) return null;
    const start = cursor ? list.maps.indexOf(cursor) : 0;
    const { found, place } = await liveMaps(ctx, list, start < 0 ? list.maps.length : start, Math.min(numItems, 24));
    return {
      ...await publicList(ctx, list), page: await Promise.all(found.map(map => publicMap(ctx, map))),
      isDone: place >= list.maps.length, continueCursor: list.maps[place] ?? '',
    };
  },
});

// What someone who plays a map as part of a list needs: the list, and the address of the map that comes next, if there is one.
export const step = query({
  args: { address: v.string(), map: v.string() },
  handler: async (ctx, { address, map: mapAddress }) => {
    const list = await findVisibleList(ctx, address), map = list && await findLinkedMap(ctx, mapAddress);
    const place = map?.live ? list.maps.indexOf(map._id) : -1;
    if (place < 0) return null;
    const { found: [next] } = await liveMaps(ctx, list, place + 1, 1);
    return { ...await publicList(ctx, list), next: next ? addressFor(next.addressKey, next.live.title) : null };
  },
});

// What only its maker knows about a list, or null for anyone else. `named` says whether they have a player name to publish it under.
export const own = query({
  args: { address: v.string() },
  handler: async (ctx, { address }) => {
    const list = await findOwnList(ctx, address);
    if (!list) return null;
    return { published: !!list.publishedAt, unpublished: (await sortMaps(ctx, list)).unpublished, named: !!(await ctx.db.get('players', list.owner)).name };
  },
});

// The signed-in player's lists, newest first, and whether each one has the map in it.
export const around = query({
  args: { page: v.string() },
  handler: async (ctx, { page }) => {
    const player = await currentPlayer(ctx);
    if (!player?._id) return [];
    const map = await findMap(ctx, page), lists = await ownLists(ctx, player).order('desc').take(MAX_LISTS);
    return lists.map(({ addressKey, name, maps, publishedAt }) => ({ address: addressFor(addressKey, name), name, published: !!publishedAt, has: !!map && maps.includes(map._id) }));
  },
});

// Starts a list, blank or with one map in it. Only its maker sees it until they publish it.
export const create = mutation({
  args: { name: v.string(), page: v.optional(v.string()) },
  handler: async (ctx, { name, page }) => {
    const player = await requireWriter(ctx), details = readDetails(name, ''), maps = page ? [(await requireLiveMap(ctx, page))._id] : [];
    if ((await ownLists(ctx, player).take(MAX_LISTS)).length >= MAX_LISTS) fail(`An account holds up to ${MAX_LISTS} lists. Delete one to make another.`);
    const addressKey = await newKey(ctx, 'lists');
    await ctx.db.insert('lists', { owner: player._id, addressKey, ...details, maps });
    await track(ctx, player._id, { lists: 1 });
    return addressFor(addressKey, details.name);
  },
});

export const add = mutation({
  args: { address: v.string(), page: v.string() },
  handler: async (ctx, { address, page }) => {
    const list = await requireEditableList(ctx, address), map = await requireLiveMap(ctx, page);
    let { maps } = list;
    if (maps.includes(map._id)) return;
    if (maps.length >= MAX_MAPS) {
      // Maps that were deleted can't come back, so they make room.
      const kept = await Promise.all(maps.map(id => ctx.db.get('maps', id)));
      maps = maps.filter((_, place) => kept[place]);
      if (maps.length >= MAX_MAPS) fail(`A list holds up to ${MAX_MAPS} maps.`);
    }
    await ctx.db.patch('lists', list._id, { maps: [...maps, map._id] });
  },
});

export const removeMap = mutation({
  args: { address: v.string(), page: v.string() },
  handler: async (ctx, { address, page }) => {
    const list = await requireEditableList(ctx, address), map = await findMap(ctx, page);
    if (map) await ctx.db.patch('lists', list._id, { maps: list.maps.filter(id => id !== map._id) });
  },
});

// Moves a map to the place that another one has, which shifts the maps between them along.
export const move = mutation({
  args: { address: v.string(), page: v.string(), to: v.string() },
  handler: async (ctx, { address, page, to }) => {
    const list = await requireEditableList(ctx, address), maps = [...list.maps];
    const [from, place] = (await Promise.all([page, to].map(id => findMap(ctx, id)))).map(map => map ? maps.indexOf(map._id) : -1);
    if (from < 0 || place < 0) fail('The list has changed. Reload the page and try again.');
    maps.splice(place, 0, ...maps.splice(from, 1));
    await ctx.db.patch('lists', list._id, { maps });
  },
});

export const edit = mutation({
  args: { address: v.string(), name: v.string(), note: v.string() },
  handler: async (ctx, { address, name, note }) => {
    const list = await requireEditableList(ctx, address), details = readDetails(name, note);
    await ctx.db.patch('lists', list._id, details);
    return addressFor(list.addressKey, details.name);
  },
});

// Shows the list to everyone, and later changes to it right away. A player who has no name yet chooses it here, because every published list shows its maker.
export const publish = mutation({
  args: { address: v.string(), maker: v.optional(v.string()) },
  handler: async (ctx, { address, maker = '' }) => {
    const list = await requireEditableList(ctx, address), player = await ctx.db.get('players', list.owner);
    if (list.publishedAt) return;
    if (!(await liveMaps(ctx, list, 0, 1)).found.length) fail('Add a map to the list first.');
    if (!player.name) await nameMaker(ctx, player, maker);
    await ctx.db.patch('lists', list._id, { publishedAt: Date.now() });
    await track(ctx, player._id, { publishedLists: 1 });
  },
});

export const takeOffline = async (ctx, { _id, owner, publishedAt }) => {
  if (!publishedAt) return;
  await ctx.db.patch('lists', _id, { publishedAt: undefined });
  await track(ctx, owner, { publishedLists: -1 });
};

export const unpublish = mutation({
  args: { address: v.string() },
  handler: async (ctx, { address }) => takeOffline(ctx, await requireOwnList(ctx, address)),
});

export const remove = mutation({
  args: { address: v.string() },
  handler: async (ctx, { address }) => {
    const { _id, owner, publishedAt } = await requireOwnList(ctx, address);
    await ctx.db.delete('lists', _id);
    await track(ctx, owner, { lists: -1, publishedLists: publishedAt ? -1 : 0 });
  },
});

// For the site's owner: npx convex run --deployment grateful-bandicoot-559 lists:takeDown '{"address":"…"}'
export const takeDown = internalMutation({
  args: { address: v.string() },
  handler: async (ctx, { address }) => takeOffline(ctx, await findList(ctx, address) ?? fail('No such list.')),
});
