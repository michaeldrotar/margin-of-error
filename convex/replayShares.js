import { paginationOptsValidator } from 'convex/server';
import { v } from 'convex/values';
import { mutation, query } from './_generated/server.js';
import { currentPlayer, fail, nameMaker, playerAddress, requireWriter } from './maps.js';
import { findReplay, shareFor, sharesOf } from './replays.js';

const byName = (ctx, name) => ctx.db.query('players').withIndex('by_key', q => q.eq('key', name.trim().replace(/\s+/g, ' ').toLowerCase())).unique();

export const myName = query({
  args: {},
  handler: async ctx => (await currentPlayer(ctx))?.name ?? '',
});

export const chooseName = mutation({
  args: { name: v.string() },
  handler: async (ctx, { name }) => {
    const player = await requireWriter(ctx);
    if (player.name) fail('You already have a player name.');
    await nameMaker(ctx, player, name);
  },
});

// Only the owner may list a verified replay. A short link never grants that right.
export const share = mutation({
  args: { replay: v.string(), to: v.optional(v.string()) },
  handler: async (ctx, { replay, to }) => {
    const player = await requireWriter(ctx), found = await findReplay(ctx, replay);
    if (!player.name) fail('Choose a player name first.');
    if (!found?.summary || found.owner !== player._id) fail('This isn’t your replay.');
    let recipient;
    if (to !== undefined) {
      const target = await byName(ctx, to);
      if (!target) fail('No player has that name.');
      if (target._id === player._id) fail('Choose another player.');
      recipient = target._id;
    }
    if (await shareFor(ctx, replay, recipient)) return;
    if ((await sharesOf(ctx, replay).take(100)).length >= 100) fail('This replay already has 100 shares.');
    await ctx.db.insert('replayShares', { replay, owner: player._id, recipient, ...found.summary });
  },
});

export const remove = mutation({
  args: { share: v.id('replayShares') },
  handler: async (ctx, { share }) => {
    const player = await currentPlayer(ctx), found = await ctx.db.get('replayShares', share);
    if (!player?._id || !found || ![found.owner, found.recipient].includes(player._id)) fail('This share isn’t yours.');
    await ctx.db.delete('replayShares', share);
  },
});

export const browse = query({
  args: {
    scope: v.union(v.literal('public'), v.literal('received'), v.literal('sent')),
    text: v.string(), player: v.string(), first: v.optional(v.boolean()), paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, { scope, text, player, first, paginationOpts }) => {
    const me = scope === 'public' ? null : await currentPlayer(ctx);
    if (scope !== 'public' && !me) fail('Sign in first.');
    const empty = { page: [], isDone: true, continueCursor: '' };
    if (scope === 'received' && !me.name) return { ...empty, needsName: true };
    if (me && !me._id) return empty;
    const other = player.trim() && await byName(ctx, player);
    if (player.trim() && !other) return empty;
    const sent = scope === 'sent', field = sent ? 'owner' : 'recipient', opposite = sent ? 'recipient' : 'owner';
    const table = ctx.db.query('replayShares');
    let rows = text.trim()
      ? table.withSearchIndex('search_title', q => q.search('title', text.trim()).eq(field, me?._id))
      : table.withIndex(sent ? 'by_owner' : 'by_recipient', q => q.eq(field, me?._id)).order('desc');
    if (other) rows = rows.filter(q => q.eq(q.field(opposite), other._id));
    if (first !== undefined) rows = rows.filter(q => first ? q.eq(q.field('tries'), 1) : q.gt(q.field('tries'), 1));
    const result = await rows.paginate({ ...paginationOpts, numItems: Math.min(paginationOpts.numItems, 24) });
    const page = await Promise.all(result.page.map(async row => {
      const person = row[opposite] && await ctx.db.get('players', row[opposite]);
      const { replay, title, tries, _id, _creationTime } = row;
      return { replay, title, tries, date: _creationTime, ...(me && { share: _id }),
        ...(person && { name: person.name, address: playerAddress(person) }) };
    }));
    return { ...result, page };
  },
});
