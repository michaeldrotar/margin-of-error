import { errorText } from './cloud.js';
import { openShares, uploadReplay } from './online-replays.js';
import { encodeReplay } from './replay-format.js';
import { linkOwnPage, signIn } from './session.js';

const $ = id => document.getElementById(id);
const dialog = $('send-dialog'), status = $('send-status'), name = $('replay-name'), audience = $('replay-audience');
const recipient = $('recipient'), login = $('send-sign-in'), link = $('share-by-link');
const resume = 'margin-of-error:share-replay';

export function resumeReplays() {
  try {
    const scope = sessionStorage.getItem(resume);
    sessionStorage.removeItem(resume);
    return scope;
  } catch { return null; }
}

// Without a replay this just lets a player choose a name for receiving shares.
export function playerSharing({ shareLink, closeHistory, refresh }) {
  let source, mine, revision = 0;

  function ready(player) {
    login.hidden = true;
    name.hidden = !!player;
    audience.hidden = !player || !source;
    status.textContent = player ? `Your player name is ${player}.` : 'Choose a name so other players can find you.';
    if (!player) $('replay-maker').focus();
  }

  async function open(recording) {
    const request = ++revision;
    source = recording;
    $('send-title').textContent = source ? 'Share replay' : 'Receive replays';
    $('send-help').textContent = source ? `“${source.level.name}” includes the whole level and every attempt. You can stop sharing it in Sent.` : 'Other players can send replays to your public name.';
    link.hidden = !source;
    audience.hidden = login.hidden = name.hidden = true;
    recipient.value = '';
    status.textContent = 'Checking your account…';
    dialog.showModal();
    try {
      const account = await openShares();
      const player = await account?.ask('myName');
      if (request !== revision) return;
      mine = account;
      if (mine) ready(player);
      else {
        login.hidden = false;
        status.textContent = 'Sign in to share replays with other players.';
      }
    } catch (error) { if (request === revision) status.textContent = errorText(error); }
  }

  function startLogin(view) {
    try { sessionStorage.setItem(resume, view); } catch { /* The player can reopen Replays. */ }
    dialog.close();
    closeHistory();
    signIn('share replay');
  }
  login.onclick = () => startLogin(source ? 'starred' : 'received');
  link.onclick = () => { dialog.close(); shareLink(source); };
  name.onsubmit = async event => {
    event.preventDefault();
    const request = revision, player = $('replay-maker').value.trim();
    try {
      await mine.change('chooseName', { name: player });
      linkOwnPage().catch(() => {});
      if (request === revision) { ready(player); if (!source) refresh(); }
    } catch (error) { if (request === revision) status.textContent = errorText(error); }
  };

  async function send(to) {
    const request = revision, account = mine, recording = source;
    const buttons = audience.querySelectorAll('button');
    for (const button of buttons) button.disabled = true;
    status.textContent = 'Checking the replay…';
    try {
      const bytes = await encodeReplay(recording.level, recording.runs);
      const replay = await uploadReplay(bytes, recording.page, true);
      if (!replay) throw new Error('Sign in to share your replay.');
      await account.change('share', { replay, to });
      if (request === revision) status.textContent = to ? `Sent to ${to}.` : 'Published. Everyone can find this replay in Public.';
    } catch (error) { if (request === revision) status.textContent = error.data ? errorText(error) : error.message; }
    finally { for (const button of buttons) button.disabled = false; }
  }
  $('send-player').onsubmit = event => { event.preventDefault(); send(recipient.value.trim()); };
  $('publish-replay').onclick = () => send();
  dialog.onclose = () => { source = null; revision++; };
  return { open, login: startLogin, isOpen: () => dialog.open };
}
