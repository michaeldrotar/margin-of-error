// What Open takes: a link or a file, for a map or a replay.
import { decodeLevel, MAX_COMPRESSED } from './format.js';
import { isOldCode, openOldCode } from './old-codes.js';
import { openReplayText } from './online-replays.js';
import { decodeReplay, isReplayFile, isReplayLink, MAX_REPLAY_FILE } from './replay-format.js';
import { linkedMap } from './routes.js';

export const canOpen = text => isReplayLink(text) || isOldCode(text) || !!linkedMap(text);

// Gives the `address` of a published map, a map's `level`, or a replay's `level` and `runs`.
export async function openText(text) {
  if (isReplayLink(text)) return openReplayText(text);
  if (isOldCode(text)) return openOldCode(text);
  const address = linkedMap(text);
  if (!address) throw new Error('Paste a link to a map or a replay.');
  return { address };
}

export async function openFile(file) {
  if (file.size > Math.max(MAX_COMPRESSED, MAX_REPLAY_FILE)) throw new Error('That file is too large.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  return isReplayFile(bytes) ? decodeReplay(bytes) : { level: await decodeLevel(bytes) };
}
