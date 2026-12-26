import { cloudReady, errorText, playerLink } from './cloud.js';
import { browseReplays, openReplayText, openShares, replayAddress } from './online-replays.js';
import { lastPlayer } from './session.js';
import { listReplays, readReplay, saveReplay, starReplay } from './replay-history.js';
import { playerSharing, resumeReplays } from './share-with-players.js';

const $ = id => document.getElementById(id);
const dialog = $('history-dialog'), rows = $('history-rows'), status = $('history-status'), star = $('star-replay');
const search = $('history-search'), player = $('history-player'), tries = $('history-tries'), more = $('history-more'), account = $('history-account');
const tabs = [...dialog.querySelectorAll('[data-scope]')];
const when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const hints = {
  recent: 'Your last 50 finishes in this browser. Star a replay to keep it longer.',
  starred: 'Kept in this browser until you unstar them or clear site data. Sharing is optional.',
  public: 'Replays published by players. Enter an exact player name to see their runs.',
  received: 'Replays other players sent to you by name.',
  sent: 'Replays you published or sent to a player. Stop sharing here without losing your star.',
};

function showStar(button, starred) {
  button.setAttribute('aria-pressed', starred);
  button.textContent = starred ? '★' : '☆';
  button.title = starred ? 'Unstar replay' : 'Star replay';
}

export function myReplays({ watch, shareLink, pause, leave }) {
  let current, scope = 'recent', revision = 0, timer;
  const local = () => ['recent', 'starred'].includes(scope);
  const sharing = playerSharing({ shareLink, closeHistory: () => dialog.close('login'), refresh: () => load() });
  function share(source) {
    pause();
    if (cloudReady && source.entry?.starred) sharing.open(source);
    else shareLink(source);
  }

  function showCurrent(source) {
    current = source;
    star.hidden = !source?.entry && !source?.saveFailed;
    star.disabled = !!source?.saveFailed;
    if (source?.entry) showStar(star, source.entry.starred);
    if (source?.saveFailed) {
      star.textContent = 'Replay not saved';
      star.title = 'This browser couldn’t save the replay. You can still share it.';
    }
  }

  async function remember(source) {
    try { source.entry = await saveReplay(source.level, source.runs, source.page, lastPlayer()); }
    catch { source.saveFailed = true; }
    if (current === source) showCurrent(source);
  }

  async function toggle(button, entry) {
    button.disabled = true;
    try {
      let updated = await starReplay(entry.id, !entry.starred);
      if (updated === false) {
        if (!confirm('This replay is older than your last 50 finishes. Unstar it and delete the local copy?')) return;
        updated = await starReplay(entry.id, false, true);
      }
      if (current?.entry?.id === entry.id) {
        current.entry = updated;
        showCurrent(current);
      }
      if (dialog.open) {
        const index = [...rows.children].indexOf(button.closest('li'));
        await load();
        (rows.children[Math.min(index, rows.childElementCount - 1)]?.querySelector('button') ?? tabs.find(tab => tab.dataset.scope === scope)).focus();
      }
    } catch {
      if (dialog.open) status.textContent = 'Couldn’t change the star. Try reopening your replays.';
      else window.alert('Couldn’t change the star. Try reopening your replays.');
    } finally { button.disabled = false; }
  }

  async function use(entry, action) {
    const request = ++revision;
    status.textContent = 'Opening…';
    try {
      const source = entry.replay ? await openReplayText(replayAddress(entry.replay))
        : { ...await readReplay(entry.id), page: entry.page, entry, own: true };
      if (!dialog.open || request !== revision) return;
      status.textContent = '';
      if (action === watch) dialog.close('watch');
      action(source);
    } catch (error) { if (request === revision) status.textContent = error.message; }
  }

  async function remove(entry) {
    if (!confirm(scope === 'sent' ? 'Stop sharing this replay here?' : 'Remove this replay from Shared with me?')) return;
    try {
      await (await openShares()).change('remove', { share: entry.share });
      load();
    } catch (error) { status.textContent = errorText(error); }
  }

  function row(entry) {
    const item = $('history-row').content.firstElementChild.cloneNode(true);
    const button = item.querySelector('.replay-star'), send = item.querySelector('.send'), facts = item.querySelector('small');
    item.querySelector('strong').textContent = entry.title ?? entry.name;
    facts.textContent = (entry.tries === 1 ? 'First try' : `${entry.tries} tries`) + ' · ' + when.format(entry.date);
    item.querySelector('.watch').onclick = () => use(entry, watch);
    if (entry.replay) {
      button.hidden = true;
      send.hidden = !entry.share;
      send.textContent = scope === 'sent' ? 'Stop sharing' : 'Remove';
      send.removeAttribute('aria-haspopup');
      send.onclick = () => remove(entry);
      if (entry.name) {
        const profile = Object.assign(document.createElement('a'), { textContent: entry.name, href: playerLink(entry.address) });
        facts.prepend(scope === 'sent' ? 'To ' : 'By ', profile, ' · ');
      } else facts.prepend('Public · ');
    } else {
      showStar(button, entry.starred);
      button.onclick = () => toggle(button, entry);
      send.hidden = !entry.starred;
      send.onclick = () => use(entry, share);
    }
    return item;
  }

  async function load(cursor = null) {
    clearTimeout(timer);
    const request = ++revision, text = search.value.trim();
    more.hidden = account.hidden = true;
    if (!cursor) rows.replaceChildren();
    status.textContent = 'Loading…';
    try {
      let items;
      if (local()) {
        const saved = await listReplays(lastPlayer());
        if (request !== revision) return;
        items = saved.filter(entry => entry[scope] && entry.name.toLowerCase().includes(text.toLowerCase())
          && (!tries.value || (entry.tries === 1) === (tries.value === 'one')));
      } else {
        const result = await browseReplays({ scope, text, player: player.value.trim(), tries: tries.value, cursor });
        if (request !== revision) return;
        if (!result || result.needsName) {
          account.hidden = false;
          account.textContent = result ? 'Choose a player name' : 'Sign in';
          account.onclick = result ? () => sharing.open() : () => sharing.login(scope);
          status.textContent = '';
          return;
        }
        items = result.page;
        more.hidden = result.isDone;
        more.onclick = () => load(result.continueCursor);
      }
      rows.append(...items.map(row));
      status.textContent = rows.childElementCount ? '' : text || tries.value || player.value ? 'No matching replays.'
        : scope === 'recent' ? 'Finish a level to see your first replay here.'
        : scope === 'starred' ? 'Star a replay in Recent to keep it here.' : 'No replays here yet.';
    } catch (error) {
      if (request === revision) status.textContent = local() ? 'Couldn’t open replays in this browser.' : errorText(error);
    }
  }

  function select(view, name = '') {
    scope = view;
    for (const tab of tabs) tab.setAttribute('aria-pressed', tab.dataset.scope === scope);
    $('history-help').textContent = hints[scope];
    player.hidden = local();
    player.value = name;
    load();
  }

  function open(view = scope, name = player.value) {
    if (dialog.open) return;
    pause();
    dialog.returnValue = '';
    // On its own page the library sits under the header, so the rest of the site stays in reach.
    if (document.body.classList.contains('library')) dialog.show(); else dialog.showModal();
    select(view, name);
  }

  for (const tab of tabs) {
    tab.hidden = !cloudReady && !['recent', 'starred'].includes(tab.dataset.scope);
    tab.onclick = () => select(tab.dataset.scope);
  }
  for (const field of [player, search]) field.oninput = () => {
    clearTimeout(timer);
    revision++;
    timer = setTimeout(() => load(), local() ? 0 : 250);
  };
  tries.onchange = () => load();
  $('replays').onclick = () => open();
  star.onclick = () => toggle(star, current.entry);
  dialog.onclose = () => {
    clearTimeout(timer);
    revision++;
    if (!dialog.returnValue) leave();
  };
  const resume = cloudReady && resumeReplays();
  if (resume && Object.hasOwn(hints, resume)) scope = resume;
  return { open, remember, showCurrent, share, resume, isOpen: () => dialog.open || sharing.isOpen() };
}
