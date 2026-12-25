// Lists of maps, as the database keeps them. Anyone can read a published one, and the rest takes the signed-in player's pass.
import { api } from '../convex/_generated/api.js';
import { openMap, openPage, read } from './cloud.js';
import { lastPlayer, openAs } from './session.js';

const { lists } = api;
const options = cursor => ({ numItems: 12, cursor });
const openCover = ({ cover, ...list }) => cover ? openMap({ ...list, data: cover }) : list;

export const openMyLists = () => openAs(lists);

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
