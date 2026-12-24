import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';

export default defineSchema({
  // `key` is the name in lower case, so two players can't share one.
  players: defineTable({ token: v.string(), name: v.optional(v.string()), key: v.optional(v.string()) })
    .index('by_token', ['token']).index('by_key', ['key']),
  // `page` is the ID in the map's address. The draft is what its owner edits, and `live` is what other people play.
  // Each `print` is the fingerprint of a level. `beaten` says whether its owner has beaten the draft.
  maps: defineTable({
    owner: v.id('players'), page: v.string(), draft: v.id('bodies'), print: v.string(), revision: v.number(), beaten: v.boolean(),
    live: v.optional(v.object({ title: v.string(), body: v.id('bodies'), print: v.string() })), publishedAt: v.optional(v.number()),
  }).index('by_page', ['page']).index('by_owner', ['owner']).index('by_publishedAt', ['publishedAt']),
  // Levels are kept apart from their details, so that listing pages doesn't read every level.
  bodies: defineTable({ data: v.bytes() }),
});
