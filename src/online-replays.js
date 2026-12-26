// Replays that are kept online, at `/replays/<id>`.
import { ConvexHttpClient } from 'convex/browser';
import { api } from '../convex/_generated/api.js';
import { cloudReady, databaseUrl, read } from './cloud.js';
import { decodeReplay, decodeReplayLink } from './replay-format.js';
import { lastPlayer, openAs, openSession } from './session.js';

// Opens a link. `page` is the published map it was played on, and `link` is a short link to it.
export async function openReplayText(text) {
  const id = text.match(/\/replays\/(\w+)/)?.[1];
  if (!id) return decodeReplayLink(text);
  const found = cloudReady && await loadReplay(id).catch(() => {
    throw new Error('The replay didn’t load. Check your connection and try again.');
  });
  if (!found) throw new Error('That replay isn’t here.');
  return { ...await decodeReplay(found.data), page: found.page, link: replayAddress(id) };
}

async function loadReplay(replay) {
  const found = await read.query(api.replays.shared, { replay });
  return found ?? (lastPlayer() && await (await openAs(api.replays))?.ask('shared', { replay }));
}

export const replayAddress = id => new URL(`/replays/${id}`, location.href).href;

// Gives a short link to the signed-in player's own run, or null when nobody is signed in. `page` is the map it was played on.
export async function uploadReplay(bytes, page, forSharing = false) {
  const token = await (await openSession()).session?.getToken();
  if (!token) return null;
  const client = new ConvexHttpClient(databaseUrl);
  client.setAuth(token);
  const id = await client.action(api.replayUploads.upload, { data: bytes.buffer, page, forSharing });
  return forSharing ? id : replayAddress(id);
}

export const openShares = () => openAs(api.replayShares);

export async function browseReplays({ scope, text, player, tries, cursor }) {
  const options = { scope, text, player, first: tries ? tries === 'one' : undefined, paginationOpts: { cursor, numItems: 15 } };
  if (scope === 'public') return read.query(api.replayShares.browse, options);
  return (await openShares())?.ask('browse', options);
}
