import { ConvexError, v } from 'convex/values';
import { paginationOptsValidator } from 'convex/server';
import { internalMutation, mutation, query } from './_generated/server.js';
import { unpackLevel } from '../src/format.js';

const MAX_DATA = 512 * 1024;
const MAX_MAPS = 200;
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

async function currentPlayer(ctx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  const player = await ctx.db.query('players').withIndex('by_token', q => q.eq('token', identity.tokenIdentifier)).unique();
  return player ?? { token: identity.tokenIdentifier };
}

export async function requirePlayer(ctx) {
  const player = await currentPlayer(ctx) ?? fail('Sign in first.');
  return player._id ? player : ctx.db.get('players', await ctx.db.insert('players', player));
}

const tidyName = name => name.trim().replace(/\s+/g, ' ');
const findPlayer = (ctx, name) => ctx.db.query('players').withIndex('by_key', q => q.eq('key', tidyName(name).toLowerCase())).first();

export const findMap = (ctx, page) => ctx.db.query('maps').withIndex('by_page', q => q.eq('page', page)).unique();

async function ownMap(ctx, page) {
  const player = await currentPlayer(ctx), map = player?._id && await findMap(ctx, page);
  return map && map.owner === player._id ? map : null;
}
const requireOwnMap = async (ctx, page) => await ownMap(ctx, page) ?? fail('That page isn’t in your account.');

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
      maps: maps.map(({ page, revision, beaten, print, live }) => ({ page, revision, beaten, live: !!live, changed: !!live && live.print !== print })),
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
    const player = await requirePlayer(ctx), print = await fingerprint(data);
    const map = await findMap(ctx, page);
    if (!map) {
      if (!/^[A-Za-z0-9]{10}$/.test(page)) fail('That page has an invalid ID.');
      const maps = await ctx.db.query('maps').withIndex('by_owner', q => q.eq('owner', player._id)).take(MAX_MAPS);
      if (maps.length >= MAX_MAPS) fail(`An account holds up to ${MAX_MAPS} pages. Delete one to save another.`);
      const draft = await ctx.db.insert('bodies', { data });
      await ctx.db.insert('maps', { owner: player._id, page, draft, print, revision: 1, beaten });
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
    await ctx.db.patch('maps', map._id, { print, revision, beaten });
    return { revision };
  },
});

export const remove = mutation({
  args: { page: v.string() },
  handler: async (ctx, { page }) => {
    const map = await ownMap(ctx, page);
    if (!map) return;
    await takeOffline(ctx, map);
    await ctx.db.delete('bodies', map.draft);
    await ctx.db.delete('maps', map._id);
  },
});

// Web servers and browsers read these as something other than a name in `/players/<name>`.
const NOT_AN_ADDRESS = /^(\.|\.\.|index|.*\.html)$/i;

async function nameMaker(ctx, player, value) {
  const name = tidyName(value);
  if (!name || name.length > MAX_NAME) fail(`Choose a player name of 1–${MAX_NAME} characters.`);
  if (name === player.name) return;
  if (NOT_AN_ADDRESS.test(name)) fail('That name can’t have its own page. Choose another player name.');
  const holder = await findPlayer(ctx, name);
  if (holder && holder._id !== player._id) fail('Someone already uses that player name.');
  await ctx.db.patch('players', player._id, { name, key: name.toLowerCase() });
}

// Puts the saved draft in the gallery, in place of any earlier version.
export const publish = mutation({
  args: { page: v.string(), revision: v.number(), maker: v.string() },
  handler: async (ctx, { page, revision, maker }) => {
    const map = await requireOwnMap(ctx, page);
    if (map.revision !== revision) fail('This page changed on another device. Check it and publish again.');
    if (!map.beaten) fail('Beat this page in Play test first.');
    await nameMaker(ctx, await ctx.db.get('players', map.owner), maker);
    if (map.live?.print === map.print) return;
    const data = await bodyOf(ctx, map.draft), body = await ctx.db.insert('bodies', { data });
    if (map.live) await ctx.db.delete('bodies', map.live.body);
    await ctx.db.patch('maps', map._id, { live: { title: readLevel(data).name, body, print: map.print }, publishedAt: map.publishedAt ?? Date.now() });
  },
});

async function takeOffline(ctx, map) {
  if (!map.live) return;
  await ctx.db.delete('bodies', map.live.body);
  await ctx.db.patch('maps', map._id, { live: undefined, publishedAt: undefined });
}

export const unpublish = mutation({
  args: { page: v.string() },
  handler: async (ctx, { page }) => takeOffline(ctx, await requireOwnMap(ctx, page)),
});

// For the site's owner: npx convex run --deployment grateful-bandicoot-559 maps:takeDown '{"page":"…"}'
export const takeDown = internalMutation({
  args: { page: v.string() },
  handler: async (ctx, { page }) => takeOffline(ctx, await findMap(ctx, page) ?? fail('No such map.')),
});

async function publicMap(ctx, { page, owner, live }) {
  const { name } = await ctx.db.get('players', owner);
  return { page, title: live.title, maker: name, data: await bodyOf(ctx, live.body) };
}

export const shared = query({
  args: { page: v.string() },
  handler: async (ctx, { page }) => {
    const map = await findMap(ctx, page);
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

// What anyone can see of a player: their name and published maps.
export const player = query({
  args: { name: v.string(), paginationOpts: paginationOptsValidator },
  handler: async (ctx, { name, paginationOpts }) => {
    const found = await findPlayer(ctx, name);
    if (!found) return null;
    const maps = ctx.db.query('maps').withIndex('by_owner_and_publishedAt', q => q.eq('owner', found._id).gt('publishedAt', 0));
    return { name: found.name, ...await listMaps(ctx, maps, paginationOpts) };
  },
});

// The signed-in player's own name, or null until they choose one.
export const myName = query({
  args: {},
  handler: async ctx => (await currentPlayer(ctx))?.name ?? null,
});
