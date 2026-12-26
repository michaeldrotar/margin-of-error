import { v } from 'convex/values';
import { internalMutation, query } from './_generated/server.js';
import { bodyOf, currentPlayer, fail, findMap, fingerprint, requirePlayer } from './maps.js';
import { LIMITS, admit, requireRoom, track } from './usage.js';
import { gameplayText, unpackLevel } from '../src/format.js';

// Checking a replay takes the server's time, so an account may only have this many checked.
const MAX_REPLAYS = LIMITS.replays;

export const gameplayPrint = level => fingerprint(new TextEncoder().encode(gameplayText(level)));

export const findReplay = (ctx, replay) => ctx.db.query('replays').withIndex('by_replay', q => q.eq('replay', replay)).unique();

// Links can be reused by anyone with the same recording. In-game shares belong to the sender.
const matching = (ctx, print, owner) => ctx.db.query('replays').withIndex('by_print', q => q.eq('print', print))
  .filter(q => owner ? q.and(q.eq(q.field('owner'), owner), q.neq(q.field('summary'), undefined)) : q.eq(q.field('summary'), undefined)).first();

// Runs before a replay is checked. A replay that is already online gives its ID, and anything else counts towards the player's limit.
export const begin = internalMutation({
  args: { print: v.string(), size: v.number(), forSharing: v.optional(v.boolean()) },
  handler: async (ctx, { print, size, forSharing }) => {
    const player = await requirePlayer(ctx), { _id, replays = 0 } = player;
    const known = await matching(ctx, print, forSharing && _id);
    if (known) return known.replay;
    requireRoom(await admit(ctx, player, 'replays', size), size);
    if (replays >= MAX_REPLAYS) fail(`An account can keep up to ${MAX_REPLAYS} replays online.`);
    await ctx.db.patch('players', _id, { replays: replays + 1 });
    return null;
  },
});

// Stores a replay that `replayUploads.js` has confirmed. It only counts for a map if it was played on the version that is published now.
export const store = internalMutation({
  args: { replay: v.string(), print: v.string(), data: v.bytes(), gameplay: v.string(), page: v.optional(v.string()),
    summary: v.optional(v.object({ title: v.string(), tries: v.number() })) },
  handler: async (ctx, { replay, print, data, gameplay, page, summary }) => {
    const owner = (await requirePlayer(ctx))._id, live = page && (await findMap(ctx, page))?.live;
    const known = await matching(ctx, print, summary && owner);
    if (known) return known.replay;
    const current = live && await gameplayPrint(unpackLevel(new Uint8Array(await bodyOf(ctx, live.body)))) === gameplay;
    const body = await ctx.db.insert('bodies', { data }), size = data.byteLength;
    await ctx.db.insert('replays', { owner, replay, print, body, size, summary, ...(current && { map: { page, gameplay } }) });
    await track(ctx, owner, { replays: 1, bytes: size });
    return replay;
  },
});

export const sharesOf = (ctx, replay) => ctx.db.query('replayShares').withIndex('by_replay_recipient', q => q.eq('replay', replay));
export const shareFor = (ctx, replay, recipient) => ctx.db.query('replayShares').withIndex('by_replay_recipient', q => q.eq('replay', replay).eq('recipient', recipient)).unique();

export const shared = query({
  args: { replay: v.string() },
  handler: async (ctx, { replay }) => {
    const found = await findReplay(ctx, replay);
    if (found?.summary && !await shareFor(ctx, replay, undefined)) {
      const player = await currentPlayer(ctx);
      if (!player?._id || player._id !== found.owner && !await shareFor(ctx, replay, player._id)) return null;
    }
    return found && { data: await bodyOf(ctx, found.body), page: found.map?.page ?? null };
  },
});

export async function removeReplay(ctx, { _id, owner, body, size, replay }) {
  for (const share of await sharesOf(ctx, replay).collect()) await ctx.db.delete('replayShares', share._id);
  await ctx.db.delete('bodies', body);
  await ctx.db.delete('replays', _id);
  await track(ctx, owner, { replays: -1, bytes: -size });
}

// For the site's owner: npx convex run --deployment grateful-bandicoot-559 replays:takeDown '{"replay":"…"}'
export const takeDown = internalMutation({
  args: { replay: v.string() },
  handler: async (ctx, { replay }) => removeReplay(ctx, await findReplay(ctx, replay) ?? fail('No such replay.')),
});
