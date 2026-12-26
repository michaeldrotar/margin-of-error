// Keep the recorded poses as well as the inputs. Watching a local replay doesn't
// need to rerun the physics, and a long game needn't fit in a share link.
import { openDB } from 'idb';
import { PHYSICS } from './engine.js';

const RECENT = 50;

let database;
function openHistory() {
  return database ??= openDB('margin-of-error:replays', 1, {
    upgrade(db) {
      db.createObjectStore('entries', { keyPath: 'id', autoIncrement: true });
      db.createObjectStore('recordings');
    },
    terminated() { database = null; },
  }).catch(error => { database = null; throw error; });
}

export async function listReplays(owner) {
  const db = await openHistory();
  return (await db.getAll('entries')).reverse().filter(entry => !entry.owner || entry.owner === owner);
}

export async function readReplay(id) {
  const recording = await (await openHistory()).get('recordings', id);
  if (!recording) throw new Error('This replay is no longer on this device.');
  // Only send inputs to the server when they still mean the same thing.
  if (recording.physics !== PHYSICS) for (const run of recording.runs) delete run.inputs;
  return recording;
}

async function write(change) {
  const db = await openHistory();
  const tx = db.transaction(['entries', 'recordings'], 'readwrite');
  const [result] = await Promise.all([change(tx.objectStore('entries'), tx.objectStore('recordings')), tx.done]);
  return result;
}

export function saveReplay(level, runs, page, owner) {
  const entry = { name: level.name, tries: runs.length, date: Date.now(), page, owner, starred: false, recent: true };
  return write(async (entries, recordings) => {
    const id = await entries.add(entry);
    await recordings.add({ level, runs, physics: PHYSICS }, id);
    // IDs count completions, including stars. Only one replay ages out per win.
    if (id > RECENT) {
      const old = await entries.get(id - RECENT);
      if (old?.starred) await entries.put({ ...old, recent: false });
      else {
        await entries.delete(id - RECENT);
        await recordings.delete(id - RECENT);
      }
    }
    return { ...entry, id };
  });
}

export function starReplay(id, starred, allowRemoval = false) {
  return write(async (entries, recordings) => {
    const entry = await entries.get(id);
    if (!entry) throw new Error('This replay is no longer on this device.');
    if (!starred && !entry.recent) {
      // Another tab can finish a level while the library is open.
      if (!allowRemoval) return false;
      await entries.delete(id);
      await recordings.delete(id);
      return null;
    }
    await entries.put({ ...entry, starred });
    return { ...entry, starred };
  });
}
