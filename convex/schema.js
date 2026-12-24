import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';

export default defineSchema({
  // `key` is the name in lower case, so two players can't share one. `replays` counts the ones the player has sent to be checked.
  // `addressKey` is the permanent key in the player's address, and `linkedName` is the `key` that links to them held before they had one.
  players: defineTable({
    token: v.string(), name: v.optional(v.string()), key: v.optional(v.string()), replays: v.optional(v.number()),
    addressKey: v.optional(v.string()), linkedName: v.optional(v.string()),
  }).index('by_token', ['token']).index('by_key', ['key']).index('by_addressKey', ['addressKey']).index('by_linkedName', ['linkedName']),
  // `page` is the ID that the editor gave the page, and `addressKey` is the permanent key in its address, from when it is first published. The draft is what its owner edits, and `live` is what other people play.
  // Each `print` is the fingerprint of a level. `beaten` says whether its owner has beaten the draft.
  maps: defineTable({
    owner: v.id('players'), page: v.string(), draft: v.id('bodies'), print: v.string(), revision: v.number(), beaten: v.boolean(),
    live: v.optional(v.object({ title: v.string(), body: v.id('bodies'), print: v.string() })), publishedAt: v.optional(v.number()),
    addressKey: v.optional(v.string()),
  }).index('by_page', ['page']).index('by_addressKey', ['addressKey']).index('by_owner', ['owner']).index('by_publishedAt', ['publishedAt'])
    .index('by_owner_and_publishedAt', ['owner', 'publishedAt']).searchIndex('search_title', { searchField: 'live.title' }),
  // Runs that the server has confirmed by replaying them. `replay` is the ID in the replay's address, and `print` is the fingerprint of its data.
  // `map` is the published map it was played on, with the fingerprint of what affects play in that version. Renaming a map doesn't change it.
  replays: defineTable({
    owner: v.id('players'), replay: v.string(), print: v.string(), body: v.id('bodies'),
    map: v.optional(v.object({ page: v.string(), gameplay: v.string() })),
  }).index('by_replay', ['replay']).index('by_print', ['print']),
  // Maps that a player has put in order, their own and other people's. `addressKey` is the key in the list's address.
  // `maps` keeps the places of maps that are unpublished, so that they come back to them. Only its maker sees a list without `publishedAt`.
  lists: defineTable({
    owner: v.id('players'), addressKey: v.string(), name: v.string(), note: v.string(), maps: v.array(v.id('maps')), publishedAt: v.optional(v.number()),
  }).index('by_addressKey', ['addressKey']).index('by_owner', ['owner']).index('by_publishedAt', ['publishedAt'])
    .index('by_owner_and_publishedAt', ['owner', 'publishedAt']),
  // Levels and replays are kept apart from their details, so that listing pages doesn't read every level.
  bodies: defineTable({ data: v.bytes() }),
});
