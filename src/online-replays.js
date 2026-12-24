// Replays that are kept online, at `/replays/<id>`.
import { ConvexHttpClient } from 'convex/browser';
import { api } from '../convex/_generated/api.js';
import { cloudReady, databaseUrl } from './cloud.js';
import { decodeReplay, decodeReplayCode } from './replay-format.js';
import { openSession } from './session.js';

// Opens a link or code. `page` is the published map it was played on, and `link` is a short link to it.
export async function openReplayText(text) {
  const id = text.match(/\/replays\/(\w+)/)?.[1];
  if (!id) return decodeReplayCode(text);
  const found = cloudReady && await new ConvexHttpClient(databaseUrl).query(api.replays.shared, { replay: id }).catch(() => {
    throw new Error('The replay didn’t load. Check your connection and try again.');
  });
  if (!found) throw new Error('That replay isn’t here.');
  return { ...await decodeReplay(found.data), page: found.page, link: replayAddress(id) };
}

const replayAddress = id => new URL(`/replays/${id}`, location.href).href;

// Gives a short link to the signed-in player's own run, or null when nobody is signed in. `page` is the map it was played on.
export async function uploadReplay(bytes, page) {
  const token = await (await openSession()).session?.getToken();
  if (!token) return null;
  const client = new ConvexHttpClient(databaseUrl);
  client.setAuth(token);
  return replayAddress(await client.action(api.replayUploads.upload, { data: bytes.buffer, page }));
}
