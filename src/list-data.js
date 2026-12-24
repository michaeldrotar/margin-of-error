// Lists of maps, as the database keeps them. Anyone can read a published one, and the rest takes the signed-in player's pass.
import { ConvexHttpClient } from 'convex/browser';
import { api } from '../convex/_generated/api.js';
import { databaseUrl, openMap, openPage, read } from './cloud.js';
import { lastPlayer, openSession } from './session.js';

const { lists } = api;
const options = cursor => ({ numItems: 12, cursor });
const openCover = ({ cover, ...list }) => cover ? openMap({ ...list, data: cover }) : list;

// Asks and changes things as the signed-in player. Gives null when nobody is signed in.
export async function openMyLists() {
  const { session } = await openSession();
  if (!session) return null;
  // A pass lasts a minute, so each request gets a fresh one.
  const send = async (kind, name, details) => {
    const client = new ConvexHttpClient(databaseUrl);
    client.setAuth(await session.getToken());
    return client[kind](lists[name], details);
  };
  return { ask: (name, details) => send('query', name, details), change: (name, details) => send('mutation', name, details) };
}

// A list that isn't there for everyone may be a private one of whoever is signed in. Only then does this wait for sign-in.
async function askAnyway(name, details) {
  return await read.query(lists[name], details) ?? (lastPlayer() ? await (await openMyLists())?.ask(name, details) : null);
}

// Everyone's lists, or only those of one player, whose address is `player`. Gives null when there is no such player.
export async function loadLists(cursor, player) {
  const paginationOpts = options(cursor);
  const result = await (player ? read.query(lists.player, { address: player, paginationOpts }) : read.query(lists.gallery, { paginationOpts }));
  return result && openPage(result, openCover);
}

export const loadYourLists = async (mine, cursor) => openPage(await mine.ask('yours', { paginationOpts: options(cursor) }), openCover);

export async function loadList(address, cursor) {
  const result = await askAnyway('shared', { address, paginationOpts: options(cursor) });
  return result && { ...result, ...openPage(result) };
}

export const loadStep = (address, map) => askAnyway('step', { address, map });
