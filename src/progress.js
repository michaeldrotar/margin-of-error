// Which levels the player has finished, kept in the browser. The starter levels have one record, and each list of maps has its own under its key.
const PROGRESS = 'margin-of-error:progress:v1';
const recordOf = list => list ? `${PROGRESS}:${list}` : PROGRESS;

// `at` is the level the blob stands by, or the map to carry on with in a list. `fresh` was just finished for the first time, and the map has yet to show it.
export function readProgress(list) {
  try {
    const { done, at, fresh } = JSON.parse(localStorage.getItem(recordOf(list)));
    return { done: new Set(done), at, fresh };
  } catch { return { done: new Set() }; }
}

export function saveProgress({ done, at, fresh }, list) {
  try { localStorage.setItem(recordOf(list), JSON.stringify({ done: [...done], at, fresh })); }
  catch { /* Without storage, progress lasts until the page closes. */ }
}

export function finishLevel(id) {
  const progress = readProgress();
  saveProgress({ done: new Set([...progress.done, id]), at: id, fresh: progress.done.has(id) ? progress.fresh : id });
}

export function finishListMap(list, page, next) {
  saveProgress({ done: new Set([...readProgress(list).done, page]), at: next }, list);
}
