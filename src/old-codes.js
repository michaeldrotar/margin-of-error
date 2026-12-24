// Codes are how maps and replays were shared before links. Nothing makes them now, but every one still opens.
// To stop opening them, remove this file, what uses it, and “Have an old code?” in index.html.
import { decodeLevelCode } from './format.js';
import { codeLimit, decodeCode } from './portable.js';
import { decodeReplay, MAX_REPLAY_FILE } from './replay-format.js';

const MAP = 'MOE:', REPLAY = 'MOE-REPLAY:';
export const isOldCode = text => [MAP, REPLAY].some(prefix => text.trimStart().startsWith(prefix));

// Gives a map's `level`, or a replay's `level` and `runs`.
export async function openOldCode(text) {
  if (text.trimStart().startsWith(MAP)) return { level: await decodeLevelCode(text) };
  return decodeReplay(decodeCode(REPLAY, text, codeLimit(REPLAY, MAX_REPLAY_FILE), 'Replay code'));
}
