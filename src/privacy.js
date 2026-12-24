// The privacy page, with a switch for counting.
import '@fontsource/caveat/latin-700.css';
import './home.css';
import { asksForPrivacy, isOptedOut, setOptedOut } from './analytics.js';
import { showAccount } from './session.js';

const button = document.getElementById('counting'), status = document.getElementById('counting-status');
function show() {
  const out = isOptedOut();
  button.hidden = asksForPrivacy();
  button.textContent = out ? 'Count my visits' : 'Don’t count my visits';
  status.textContent = asksForPrivacy() ? 'Your browser asks sites not to track you, so nothing you do here is counted.'
    : out ? 'Counting is off in this browser.' : '';
}
button.addEventListener('click', () => {
  try { setOptedOut(!isOptedOut()); show(); }
  catch { status.textContent = 'This browser blocks saving, so nothing you do here is counted.'; }
});
show();
showAccount(document.getElementById('account'));
