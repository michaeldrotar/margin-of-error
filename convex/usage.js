// What each account holds and how fast it changes things, so that no one player can use up what everyone shares.
// A row in `usage` keeps the counts. Whatever adds, replaces or removes something calls `track` with the difference, after everything else.
import { ConvexError } from 'convex/values';

const MB = 1024 * 1024;
// `bytes` is the size of an account's pages, published versions and replays together.
export const LIMITS = { maps: 200, lists: 50, replays: 200, bytes: 20 * MB };
// How much an account may do in one minute and in one day, which starts at midnight UTC. `bytes` is how much it sends.
const RATES = {
  minute: { length: 60_000, changes: 120, replays: 10, bytes: Infinity, refusal: 'That’s a lot at once. Wait a minute and try again.' },
  day: { length: 86_400_000, changes: 2000, replays: 100, bytes: 20 * MB, refusal: 'That’s as much as an account can save in one day. Try again tomorrow.' },
};
const COUNTS = ['maps', 'published', 'lists', 'publishedLists', 'replays', 'bytes'];

// A refusal that goes away by itself, so the editor keeps trying.
const later = message => { throw new ConvexError({ later: message }); };

export const findUsage = (ctx, owner) => ctx.db.query('usage').withIndex('by_owner', q => q.eq('owner', owner)).unique();
export const isPaused = async ctx => !!(await ctx.db.query('settings').first())?.paused;
// How close the account is to its nearest limit, where 1 is full.
const fullnessOf = counts => Math.max(...Object.entries(LIMITS).map(([name, limit]) => counts[name] / limit));

const sum = (rows, count) => rows.reduce((total, row) => total + count(row), 0);
// Counts everything an account holds from scratch, and notes any size that is missing.
export async function recount(ctx, owner) {
  const owned = table => ctx.db.query(table).withIndex('by_owner', q => q.eq('owner', owner)).collect();
  const sizeOf = async body => (await ctx.db.get('bodies', body)).data.byteLength;
  const [maps, lists, replays] = [await owned('maps'), await owned('lists'), await owned('replays')];
  for (const map of maps) if (map.size === undefined || map.live && map.live.size === undefined) {
    map.size = await sizeOf(map.draft);
    if (map.live) map.live.size = await sizeOf(map.live.body);
    await ctx.db.patch('maps', map._id, { size: map.size, ...(map.live && { live: map.live }) });
  }
  for (const replay of replays) if (replay.size === undefined) {
    replay.size = await sizeOf(replay.body);
    await ctx.db.patch('replays', replay._id, { size: replay.size });
  }
  const counts = {
    maps: maps.length, published: maps.filter(({ live }) => live).length,
    lists: lists.length, publishedLists: lists.filter(({ publishedAt }) => publishedAt).length,
    replays: replays.length, bytes: sum(maps, ({ size, live }) => size + (live?.size ?? 0)) + sum(replays, ({ size }) => size),
  };
  const usage = await findUsage(ctx, owner), row = { owner, ...counts, fullness: fullnessOf(counts) };
  if (usage) await ctx.db.patch('usage', usage._id, row); else await ctx.db.insert('usage', row);
}

export async function usageOf(ctx, owner) {
  const usage = await findUsage(ctx, owner);
  if (usage) return usage;
  await recount(ctx, owner);
  return findUsage(ctx, owner);
}

export function requireRoom(usage, bytes) {
  if (bytes > 0 && usage.bytes + bytes > LIMITS.bytes) throw new ConvexError(`Your account is full. It holds up to ${LIMITS.bytes / MB} MB. Delete a page to make room.`);
}

// Notes what an account gained or lost.
export async function track(ctx, owner, changes) {
  const usage = await findUsage(ctx, owner);
  if (!usage) { await recount(ctx, owner); return; }
  requireRoom(usage, changes.bytes ?? 0);
  const counts = Object.fromEntries(COUNTS.map(name => [name, usage[name] + (changes[name] ?? 0)]));
  await ctx.db.patch('usage', usage._id, { ...counts, fullness: fullnessOf(counts) });
}

// Lets a player change something, unless they are blocked, saving is paused or they are going too fast. `kind` is `changes` or `replays`.
export async function admit(ctx, player, kind, bytes = 0) {
  if (player.blockedAt) throw new ConvexError('This account is blocked, so it can’t save or publish.');
  if (await isPaused(ctx)) later('Saving to accounts is paused for now.');
  const usage = await usageOf(ctx, player._id), recent = {};
  for (const [period, { length, refusal, ...most }] of Object.entries(RATES)) {
    const at = Math.floor(Date.now() / length), before = usage.recent?.[period];
    const used = before?.at === at ? before : { at, changes: 0, replays: 0, bytes: 0 };
    recent[period] = { ...used, [kind]: used[kind] + 1, bytes: used.bytes + bytes };
    if (recent[period][kind] > most[kind] || recent[period].bytes > most.bytes) later(refusal);
  }
  await ctx.db.patch('usage', usage._id, { recent });
  return usage;
}
