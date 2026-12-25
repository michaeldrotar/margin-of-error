import { ConvexError, v } from 'convex/values';
import { paginationOptsValidator } from 'convex/server';
import { internalMutation, mutation, query } from './_generated/server.js';
import { addressFor } from '../src/addresses.js';
import { unpackLevel } from '../src/format.js';
import { findByAddress, newKey } from './addresses.js';
import { LIMITS, admit, recount, track } from './usage.js';

const MAX_DATA = 512 * 1024;
const MAX_MAPS = LIMITS.maps;
const MAX_NAME = 24;

export const fail = message => { throw new ConvexError(message); };

function readLevel(data) {
  if (data.byteLength > MAX_DATA) fail('This page is too large to save online.');
  try { return unpackLevel(new Uint8Array(data)); }
  catch (error) { fail(error.message); }
}

export async function fingerprint(data) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function currentPlayer(ctx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  const player = await ctx.db.query('players').withIndex('by_token', q => q.eq('token', identity.tokenIdentifier)).unique();
  return player ?? { token: identity.tokenIdentifier };
}

export async function requirePlayer(ctx) {
  const player = await currentPlayer(ctx) ?? fail('Sign in first.');
  if (player._id) return player;
  const id = await ctx.db.insert('players', { ...player, addressKey: await newKey(ctx, 'players') });
  await recount(ctx, id);
  return ctx.db.get('players', id);
}
// The player, if they may change something now. `bytes` is how much they send.
export async function requireWriter(ctx, bytes) {
  const player = await requirePlayer(ctx);
  await admit(ctx, player, 'changes', bytes);
  return player;
}

const tidyName = name => name.trim().replace(/\s+/g, ' ');
// Whoever goes by a name, or was linked to by it before players had keys. Nobody else can take either one.
async function findPlayer(ctx, name) {
  const key = tidyName(name).toLowerCase(), players = () => ctx.db.query('players');
  return await players().withIndex('by_key', q => q.eq('key', key)).first() ?? players().withIndex('by_linkedName', q => q.eq('linkedName', key)).first();
}
// Finds a player by the last part of their address, which is only their name in older links.
export const findLinkedPlayer = async (ctx, address) => await findByAddress(ctx, 'players', address) ?? findPlayer(ctx, address);
export const playerAddress = ({ addressKey, name }) => addressFor(addressKey, name);

export const findMap = (ctx, page) => ctx.db.query('maps').withIndex('by_page', q => q.eq('page', page)).unique();

async function ownMap(ctx, page) {
  const player = await currentPlayer(ctx), map = player?._id && await findMap(ctx, page);
  return map && map.owner === player._id ? map : null;
}
const requireOwnMap = async (ctx, page) => await ownMap(ctx, page) ?? fail('That page isn’t in your account.');

// Finds a map by the last part of its address. Older links hold the page's own ID.
export const findLinkedMap = async (ctx, address) => await findByAddress(ctx, 'maps', address) ?? findMap(ctx, address);
export const mapAddress = ({ addressKey, live }) => addressFor(addressKey, live.title);

export const bodyOf = async (ctx, id) => (await ctx.db.get('bodies', id)).data;

// Everything the editor needs to know about the player's pages, without the levels themselves.
export const mine = query({
  args: {},
  handler: async ctx => {
    const player = await currentPlayer(ctx);
    if (!player) return null;
    const maps = player._id ? await ctx.db.query('maps').withIndex('by_owner', q => q.eq('owner', player._id)).take(MAX_MAPS) : [];
    return {
      name: player.name ?? '',
      maps: maps.map(map => {
        const { page, revision, beaten, print, live } = map;
        return { page, revision, beaten, live: !!live, changed: !!live && live.print !== print, ...(live && { address: mapAddress(map) }) };
      }),
    };
  },
});

export const draft = query({
  args: { page: v.string() },
  handler: async (ctx, { page }) => {
    const map = await ownMap(ctx, page);
    return map && { revision: map.revision, beaten: map.beaten, data: await bodyOf(ctx, map.draft) };
  },
});

// Saves a page. `base` is the revision that the change was made to, and 0 stands for a new page.
// `beaten` is the editor's word that the player has beaten it.
export const save = mutation({
  args: { page: v.string(), data: v.bytes(), base: v.number(), beaten: v.boolean() },
  handler: async (ctx, { page, data, base, beaten }) => {
    readLevel(data);
    const size = data.byteLength, player = await requireWriter(ctx, size), print = await fingerprint(data);
    const map = await findMap(ctx, page);
    if (!map) {
      if (!/^[A-Za-z0-9]{10}$/.test(page)) fail('That page has an invalid ID.');
      const maps = await ctx.db.query('maps').withIndex('by_owner', q => q.eq('owner', player._id)).take(MAX_MAPS);
      if (maps.length >= MAX_MAPS) fail(`An account holds up to ${MAX_MAPS} pages. Delete one to save another.`);
      const draft = await ctx.db.insert('bodies', { data });
      await ctx.db.insert('maps', { owner: player._id, page, draft, print, revision: 1, beaten, size });
      await track(ctx, player._id, { maps: 1, bytes: size });
      return { revision: 1 };
    }
    if (map.owner !== player._id) fail('That page isn’t in your account.');
    const same = map.print === print;
    if (!same && base !== map.revision) return { revision: map.revision, conflict: true };
    if (same) {
      if (beaten && !map.beaten) await ctx.db.patch('maps', map._id, { beaten });
      return { revision: map.revision };
    }
    const revision = map.revision + 1;
    await ctx.db.patch('bodies', map.draft, { data });
    await ctx.db.patch('maps', map._id, { print, revision, beaten, size });
    await track(ctx, player._id, { bytes: size - map.size });
    return { revision };
  },
});

export const remove = mutation({
  args: { page: v.string() },
  handler: async (ctx, { page }) => {
    const map = await ownMap(ctx, page);
    if (!map) return;
    const freed = await clearLive(ctx, map);
    await ctx.db.delete('bodies', map.draft);
    await ctx.db.delete('maps', map._id);
    await track(ctx, map.owner, { ...freed, maps: -1, bytes: freed.bytes - map.size });
  },
});

export async function nameMaker(ctx, player, value) {
  const name = tidyName(value);
  if (!name || name.length > MAX_NAME) fail(`Choose a player name of 1–${MAX_NAME} characters.`);
  if (name === player.name) return;
  const holder = await findPlayer(ctx, name);
  if (holder && holder._id !== player._id) fail('Someone already uses that player name.');
  await ctx.db.patch('players', player._id, { name, key: name.toLowerCase() });
}

// Puts the saved draft in the gallery, in place of any earlier version.
export const publish = mutation({
  args: { page: v.string(), revision: v.number(), maker: v.string() },
  handler: async (ctx, { page, revision, maker }) => {
    const { size } = await requireOwnMap(ctx, page);
    await requireWriter(ctx, size);
    const map = await findMap(ctx, page);
    if (map.revision !== revision) fail('This page changed on another device. Check it and publish again.');
    if (!map.beaten) fail('Beat this page in Play test first.');
    await nameMaker(ctx, await ctx.db.get('players', map.owner), maker);
    if (map.live?.print === map.print) return;
    const data = await bodyOf(ctx, map.draft), body = await ctx.db.insert('bodies', { data });
    if (map.live) await ctx.db.delete('bodies', map.live.body);
    await ctx.db.patch('maps', map._id, {
      live: { title: readLevel(data).name, body, print: map.print, size: map.size }, publishedAt: map.publishedAt ?? Date.now(),
      addressKey: map.addressKey ?? await newKey(ctx, 'maps'),
    });
    await track(ctx, map.owner, { published: map.live ? 0 : 1, bytes: map.size - (map.live?.size ?? 0) });
  },
});

// Drops the published version, if there is one. Gives what that takes off the player's counts.
export async function clearLive(ctx, { _id, live }) {
  if (!live) return { published: 0, bytes: 0 };
  await ctx.db.delete('bodies', live.body);
  await ctx.db.patch('maps', _id, { live: undefined, publishedAt: undefined });
  return { published: -1, bytes: -live.size };
}
export const takeOffline = async (ctx, map) => track(ctx, map.owner, await clearLive(ctx, map));

export const unpublish = mutation({
  args: { page: v.string() },
  handler: async (ctx, { page }) => takeOffline(ctx, await requireOwnMap(ctx, page)),
});

// For the site's owner: npx convex run --deployment grateful-bandicoot-559 maps:takeDown '{"page":"…"}'
// `page` is the last part of the map's address.
export const takeDown = internalMutation({
  args: { page: v.string() },
  handler: async (ctx, { page }) => takeOffline(ctx, await findLinkedMap(ctx, page) ?? fail('No such map.')),
});

// For the site's owner: npx convex run --deployment grateful-bandicoot-559 maps:addKeys
// Gives a key to every player and published map that has none, and changes nothing else. Running it again is harmless.
export const addKeys = internalMutation({
  args: {},
  handler: async ctx => {
    const added = { players: 0, maps: 0 };
    for (const { _id, key, addressKey } of await ctx.db.query('players').collect()) if (!addressKey) {
      await ctx.db.patch('players', _id, { addressKey: await newKey(ctx, 'players'), linkedName: key });
      added.players++;
    }
    for (const { _id, addressKey } of await ctx.db.query('maps').withIndex('by_publishedAt', q => q.gt('publishedAt', 0)).collect()) if (!addressKey) {
      await ctx.db.patch('maps', _id, { addressKey: await newKey(ctx, 'maps') });
      added.maps++;
    }
    return added;
  },
});

export async function publicMap(ctx, map) {
  const { page, owner, live } = map, player = await ctx.db.get('players', owner);
  return { page, address: mapAddress(map), title: live.title, maker: player.name, makerAddress: playerAddress(player), data: await bodyOf(ctx, live.body) };
}

// `page` is the last part of the map's address.
export const shared = query({
  args: { page: v.string() },
  handler: async (ctx, { page }) => {
    const map = await findLinkedMap(ctx, page);
    return map?.live ? publicMap(ctx, map) : null;
  },
});

// Lists published maps, newest first.
async function listMaps(ctx, maps, paginationOpts) {
  const numItems = Math.min(paginationOpts.numItems, 24);
  const result = await maps.order('desc').paginate({ ...paginationOpts, numItems });
  return { ...result, page: await Promise.all(result.page.map(map => publicMap(ctx, map))) };
}

export const gallery = query({
  args: { paginationOpts: paginationOptsValidator },
  handler: (ctx, { paginationOpts }) => listMaps(ctx, ctx.db.query('maps').withIndex('by_publishedAt', q => q.gt('publishedAt', 0)), paginationOpts),
});

// Published maps with a title like `text`, best matches first.
export const search = query({
  args: { text: v.string() },
  handler: async (ctx, { text }) => {
    if (!text.trim()) return [];
    const maps = await ctx.db.query('maps').withSearchIndex('search_title', q => q.search('live.title', text)).take(12);
    return Promise.all(maps.filter(({ live }) => live).map(map => publicMap(ctx, map)));
  },
});

// What anyone can see of a player: their name and published maps. `name` is the last part of their address.
export const player = query({
  args: { name: v.string(), paginationOpts: paginationOptsValidator },
  handler: async (ctx, { name, paginationOpts }) => {
    const found = await findLinkedPlayer(ctx, name);
    if (!found?.name) return null;
    const maps = ctx.db.query('maps').withIndex('by_owner_and_publishedAt', q => q.eq('owner', found._id).gt('publishedAt', 0));
    return { name: found.name, address: playerAddress(found), ...await listMaps(ctx, maps, paginationOpts) };
  },
});

// The address of the signed-in player's own page, or null until they choose a name.
export const myAddress = query({
  args: {},
  handler: async ctx => {
    const player = await currentPlayer(ctx);
    return player?.name ? playerAddress(player) : null;
  },
});
