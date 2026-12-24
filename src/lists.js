// Everyone's lists at `/lists`.
import '@fontsource/caveat/latin-700.css';
import './home.css';
import { listCard, showListing } from './cards.js';
import { cloudReady } from './cloud.js';
import { loadLists } from './list-data.js';
import { showAccount } from './session.js';

const $ = id => document.getElementById(id);
const status = $('status');

showAccount($('account'));
if (!cloudReady) status.textContent = 'Lists aren’t open yet.';
else showListing({ card: listCard, place: $('lists'), more: $('more'), status, load: loadLists, empty: 'Nobody has published a list yet. Yours could be the first.' });
