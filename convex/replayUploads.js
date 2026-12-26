'use node';
// Replays are checked in Node.js. A long one takes more than the second that Convex gives a mutation, and Convex's own runtime can't unzip.
import { v } from 'convex/values';
import { internal } from './_generated/api.js';
import { action } from './_generated/server.js';
import { fail, fingerprint } from './maps.js';
import { gameplayPrint } from './replays.js';
import { confirmReplay } from '../src/replay-format.js';
import { newPageId as newId } from '../src/sync.js';

const MAX_DATA = 128 * 1024;
// About half a minute at most. The biggest levels reach it with a few minutes of play, and ordinary ones never do.
const MAX_WORK = 1e8;

async function confirm(data) {
  if (data.byteLength > MAX_DATA) fail('This replay is too large to keep online.');
  try { return await confirmReplay(data, MAX_WORK); }
  catch (error) { fail(error.message); }
}

// Reruns a replay's key presses and keeps it online if they really win. `page` is the map that the player says it was played on.
export const upload = action({
  args: { data: v.bytes(), page: v.optional(v.string()), forSharing: v.optional(v.boolean()) },
  handler: async (ctx, { data, page, forSharing }) => {
    const print = await fingerprint(data), known = await ctx.runMutation(internal.replays.begin, { print, size: data.byteLength, forSharing });
    if (known) return known;
    const { level, runs } = await confirm(data);
    const summary = forSharing ? { title: level.name, tries: runs.length } : undefined;
    return ctx.runMutation(internal.replays.store, { replay: newId(), print, data, gameplay: await gameplayPrint(level), page, summary });
  },
});
