// Keeps the editor's pages and the player's account the same. Pages are saved on the device first, so nothing here can lose one.
//
// Each page has a `cloud` record: its `id`, the `revision` where it last matched the account, the `text` it had then, and whether the account
// knows that it was `beaten`. Revision 0 has never been saved. A page whose text differs from `text` has changes to send, and so does a win.

const ID = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
export function newPageId() {
  let id = '';
  while (id.length < 10) for (const byte of crypto.getRandomValues(new Uint8Array(16))) if (byte < 248 && id.length < 10) id += ID[byte % 62];
  return id;
}

export const unsaved = () => ({ id: newPageId(), revision: 0, text: null });
// Stands in while an account has no pages. It is only saved once it is edited, and gives way to a real page.
export const placeholder = text => ({ ...unsaved(), text, placeholder: true });

const wait = time => new Promise(resolve => setTimeout(resolve, time));

// `api` talks to the account and `notebook` to the editor:
//   api.load(id) → { revision, text, beaten } or null, api.save(id, text, base, beaten) → { revision, conflict }, api.remove(id).
//   An error with `data` is a refusal that would only repeat, such as a page that is too large.
//   notebook.pages, notebook.removed (IDs still to delete), notebook.text(page), notebook.beaten(page), notebook.busy(),
//   notebook.add(text, cloud), notebook.replace(page, text), notebook.drop(page), notebook.store()
// Changes wait up to `delay` before they are sent, so that a busy editor doesn't use up the account's limits.
export function createSync({ api, notebook, onStatus = () => {}, delay = 60_000, retry = 5000, pause = 250 }) {
  let remote = null, timer = null, running = null, again = false, due = true, stopped = false, failures = 0;
  const changed = page => notebook.text(page) !== page.cloud.text;
  const waiting = page => (changed(page) || !page.cloud.beaten && notebook.beaten(page)) && notebook.text(page) !== page.cloud.refused;
  const unsent = () => notebook.removed.size > 0 || notebook.pages.some(waiting);

  function report() {
    const refused = notebook.pages.find(page => notebook.text(page) === page.cloud.refused);
    if (unsent()) onStatus('unsaved');
    else if (refused) onStatus('refused', refused.cloud.refusal);
    else onStatus('saved');
  }

  // The page on screen can't change halfway through a stroke or a play test.
  async function settled() { while (!stopped && notebook.busy()) await wait(pause); }

  async function takeRemote(page) {
    const theirs = await api.load(page.cloud.id);
    await settled();
    if (stopped || !theirs || !notebook.pages.includes(page)) return;
    const ours = notebook.text(page), edited = changed(page) && ours !== theirs.text;
    page.cloud = { id: page.cloud.id, ...theirs, known: true };
    if (ours !== theirs.text) notebook.replace(page, theirs.text);
    // Both devices changed the page, so this device's version stays as a page of its own.
    if (edited) notebook.add(ours, unsaved());
  }

  async function receive() {
    const listed = remote, ids = new Set(listed.map(({ page }) => page));
    for (const { page: id, revision, beaten } of listed) {
      if (stopped) return;
      if (notebook.removed.has(id)) continue;
      const page = notebook.pages.find(({ cloud }) => cloud.id === id);
      if (!page) {
        const theirs = await api.load(id);
        if (!stopped && theirs && !notebook.removed.has(id)) notebook.add(theirs.text, { id, ...theirs, known: true });
      } else if (page.cloud.revision < revision) await takeRemote(page);
      else {
        page.cloud.known = true;
        if (page.cloud.revision === revision) page.cloud.beaten ||= beaten;
      }
    }
    await settled();
    if (stopped) return;
    for (const page of [...notebook.pages]) {
      if (page.cloud.placeholder && !changed(page) && notebook.pages.length > 1) notebook.drop(page);
      // The account no longer lists it, so another device deleted it. Unsent changes are saved again as a new page.
      else if (page.cloud.known && !ids.has(page.cloud.id)) {
        if (changed(page)) page.cloud = unsaved();
        else notebook.drop(page);
      }
    }
  }

  async function send() {
    if (unsent()) onStatus('saving');
    for (const id of [...notebook.removed]) {
      await api.remove(id);
      notebook.removed.delete(id);
      remote = remote.filter(({ page }) => page !== id);
    }
    for (const page of [...notebook.pages]) {
      if (stopped) return;
      if (!waiting(page) || !notebook.pages.includes(page)) continue;
      const text = notebook.text(page), beaten = notebook.beaten(page), { id, revision, known } = page.cloud;
      try {
        const saved = await api.save(id, text, revision, beaten);
        if (stopped) return;
        if (saved.conflict) { await takeRemote(page); due = true; }
        else page.cloud = { id, revision: saved.revision, text, beaten, known };
      } catch (error) {
        if (error.data === undefined) throw error;
        Object.assign(page.cloud, { refused: text, refusal: error.data });
      }
    }
  }

  async function run() {
    do {
      again = false;
      if (stopped || !remote) return;
      const sending = due;
      due = false;
      try {
        await receive();
        if (sending) await send();
        if (stopped) return;
        failures = 0;
        notebook.store();
        report();
        if (unsent()) schedule(delay);
      } catch (error) {
        if (stopped) return;
        onStatus('failed', error);
        schedule(Math.min(retry * 2 ** failures++, 5 * 60 * 1000));
        return;
      }
    } while (again || due);
  }

  function start() {
    if (running) again = true;
    else running = run().finally(() => { running = null; });
    return running;
  }
  function flush() {
    clearTimeout(timer); timer = null;
    due = true;
    return start();
  }
  function schedule(time) { timer ??= setTimeout(flush, time); }

  return {
    // The account's list of pages arrived or changed.
    receive(pages) { remote = pages; return start(); },
    edited() {
      if (stopped || !remote) return;
      if (!running) report();
      if (unsent()) schedule(delay);
    },
    // Sends anything unsent now.
    flush,
    stop() { stopped = true; clearTimeout(timer); },
  };
}
