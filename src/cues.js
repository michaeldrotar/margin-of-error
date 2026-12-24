import { SPEED_PRESETS, MIN_SPEED, MAX_SPEED, DEFAULT_SPEED, isMovable, targetSpeed, triggers, triggerItemKey } from './level.js';
import { connectionIndex, triggerConnections } from './selection.js';
import { drawBrushIcon } from './draw.js';

// Seconds across the whole ruler. Each splits into four round marks.
const TIME_SCALES = [.2, .4, .8, 2, 4, 8, 20, 40, 80, 200, 400];
const SNAP_PIXELS = 5;
const clampSpeed = speed => Math.min(MAX_SPEED, Math.max(MIN_SPEED, Math.round(speed)));
const tileDistance = ({ target, origin }) => Math.hypot(target.x - origin.x, target.y - origin.y);
const seconds = time => `${time < 1 ? Math.max(.01, time).toFixed(2) : time.toFixed(1)}s`;

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (name.startsWith('aria-') || name === 'role') node.setAttribute(name, value);
    else node[name] = value;
  }
  node.append(...children);
  return node;
}
const button = (className, onclick, ...children) => el('button', { type: 'button', className, onclick }, ...children);

// Elements stay in place while their order is unchanged, so an edit never replaces the control in use.
function arrange(parent, nodes) {
  if (nodes.length === parent.children.length && nodes.every((node, index) => parent.children[index] === node)) return;
  const focused = document.activeElement;
  parent.replaceChildren(...nodes);
  if (parent.contains(focused)) focused.focus({ preventScroll: true });
}

function numberField(label, commit, props) {
  const input = el('input', { type: 'number', step: 1, inputMode: 'numeric', 'aria-label': label, ...props });
  let current = null;
  const show = value => { current = value; input.value = value ?? ''; input.placeholder = value === null ? 'Mixed' : ''; };
  input.addEventListener('focus', () => input.select());
  input.addEventListener('change', () => { if (!commit(input.valueAsNumber)) show(current); });
  input.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); input.blur(); } });
  return { input, show };
}

// A button that opens a filterable list over the page. The list stays open after each pick until nothing is left to add.
// `point` gets the key of the highlighted item, or null when there is none.
function createPicker(id, label, { pick, point }) {
  let items = [], matches = [], active = 0;
  const input = el('input', { type: 'text', autofocus: true, autocomplete: 'off', spellcheck: false, placeholder: 'Type to filter…',
    role: 'combobox', 'aria-label': label, 'aria-autocomplete': 'list', 'aria-controls': id });
  const list = el('div', { id, role: 'listbox', 'aria-label': 'Items' }), status = el('p', { role: 'status' });
  const panel = el('div', { className: 'context-menu picker', popover: 'auto' }, input, status, list);
  const open = button('add', null, `＋ ${label}…`);
  open.popoverTargetElement = panel;
  open.setAttribute('aria-label', label);

  function highlight(index) {
    active = index;
    [...list.children].forEach((option, at) => option.setAttribute('aria-selected', String(at === active)));
    const option = list.children[active];
    if (option) input.setAttribute('aria-activedescendant', option.id);
    else input.removeAttribute('aria-activedescendant');
    option?.scrollIntoView({ block: 'nearest' });
    point(matches[active]?.key ?? null);
  }
  function filter(index = 0) {
    const text = input.value.trim().toLowerCase(), { scrollTop } = list;
    matches = items.filter(({ name }) => name.toLowerCase().includes(text));
    list.replaceChildren(...matches.map(({ key, name }, at) => {
      const option = button('', () => choose(key), name);
      option.id = `${id}-${at}`; option.tabIndex = -1; option.setAttribute('role', 'option');
      return option;
    }));
    list.scrollTop = scrollTop;
    status.textContent = matches.length ? `${matches.length} ${matches.length === 1 ? 'match' : 'matches'}` : 'No items match';
    status.classList.toggle('sr-only', matches.length > 0);
    input.setAttribute('aria-expanded', String(matches.length > 0));
    highlight(Math.min(index, matches.length - 1));
  }
  function choose(key) {
    // An unfiltered list keeps its place, so neighbors can be added one after another.
    active = input.value ? 0 : matches.findIndex(item => item.key === key);
    input.value = '';
    pick(key);
    if (!items.length) panel.hidePopover();
  }
  function close() { panel.hidePopover(); open.focus({ preventScroll: true }); }

  // Opens on whichever side of the button has room, within the part of the window an on-screen keyboard leaves visible.
  function place() {
    const { offsetTop: top, height, width } = visualViewport, bottom = top + height, box = open.getBoundingClientRect();
    const above = Math.min(box.top, bottom) - top - 8, below = bottom - Math.max(box.bottom, top) - 8;
    const down = below >= 300 || below >= above, panelWidth = Math.min(Math.max(box.width, 240), width - 8);
    Object.assign(panel.style, {
      width: `${panelWidth}px`, left: `${Math.max(4, box.right - panelWidth)}px`, maxHeight: `${down ? below : above}px`,
      top: `${down ? Math.max(box.bottom, top) + 4 : Math.min(box.top, bottom) - 4}px`, translate: down ? '' : '0 -100%',
    });
  }

  panel.addEventListener('beforetoggle', event => {
    if (event.newState !== 'open') { point(null); return; }
    input.value = '';
    // The panel keeps its opening height, so the text box holds still while the list narrows.
    panel.style.setProperty('--rows', items.length);
    place(); filter();
  });
  panel.addEventListener('mousedown', event => { if (event.target !== input) event.preventDefault(); });
  list.addEventListener('pointermove', event => {
    const index = [...list.children].indexOf(event.target);
    if (index >= 0 && index !== active) highlight(index);
  });
  input.addEventListener('input', () => filter());
  input.addEventListener('keydown', event => {
    if (event.isComposing) return;
    if (event.key === 'Tab') { close(); return; }
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step && event.key !== 'Enter' && event.key !== 'Escape') return;
    event.preventDefault();
    if (event.key === 'Escape') close();
    else if (step && matches.length) highlight((active + step + matches.length) % matches.length);
    else if (event.key === 'Enter' && !event.repeat && matches.length) choose(matches[active].key);
  });

  return {
    open, panel,
    follow() { if (panel.matches(':popover-open')) place(); },
    update(next) {
      const changed = JSON.stringify(next) !== JSON.stringify(items);
      items = next;
      open.disabled = !items.length;
      if (changed && panel.matches(':popover-open')) filter(active);
    },
  };
}

// Lists every trigger from left to right with the items it moves. Each bar shows how long a move takes. A `locked` sheet can be read but not changed.
export function createCueSheet({ focusTrigger, preview, setRepeat, connect, disconnect, editConnection, highlightItem, locked = false }) {
  const list = document.getElementById('cue-list'), ruler = document.getElementById('cue-axis');
  const cues = new Map();
  let timeScale = 1, shown = '';

  function createRow(triggerId, itemKey) {
    let connection, distance = 0, dragged = null, type;
    const setSpeed = speed => editConnection(connection, 'speed', speed);
    const icon = el('canvas', { width: 60, height: 60, className: 'brush-icon', 'aria-hidden': 'true' }), name = el('span');
    const select = button('cue-item', () => focusTrigger(triggerId, itemKey), icon, name);

    const offset = (field, label, [less, more, none]) => {
      const arrow = el('span', { 'aria-hidden': 'true' });
      const { input, show } = numberField(label, value => editConnection(connection, field, value));
      return { node: el('label', { className: 'offset' }, arrow, input), show(value) { show(value); arrow.textContent = value < 0 ? less : value > 0 ? more : none; } };
    };
    const across = offset('x', 'Horizontal offset', ['←', '→', '↔']), down = offset('y', 'Vertical offset', ['↑', '↓', '↕']);

    const presets = SPEED_PRESETS.map(([speed, title]) => {
      const label = `${title}, ${speed} cells per second${speed === DEFAULT_SPEED ? ' (default)' : ''}`;
      const preset = button(speed === DEFAULT_SPEED ? 'default' : '', () => setSpeed(speed), String(speed));
      preset.title = label; preset.setAttribute('aria-label', label);
      return preset;
    });
    const number = numberField('Speed (cells/s)', setSpeed, { min: MIN_SPEED, max: MAX_SPEED });

    const bar = el('div', { className: 'bar' }, el('span', { className: 'grip' })), time = el('output', { className: 'bar-time' });
    const lane = el('div', { className: 'lane', 'aria-hidden': 'true' });
    function showSpeed(speed, duration) {
      number.show(speed);
      SPEED_PRESETS.forEach(([value], index) => presets[index].setAttribute('aria-pressed', String(speed === value)));
      const end = `${Math.min(100, duration / timeScale * 100)}%`;
      bar.style.width = time.style.left = end;
      time.textContent = seconds(duration);
      time.classList.toggle('inside', duration > timeScale * .86);
    }
    // The end of the bar follows the pointer and catches on the preset speeds.
    function drag(event) {
      const box = lane.getBoundingClientRect(), pixels = box.width / timeScale, x = Math.max(1, event.clientX - box.left);
      const gap = ([speed]) => Math.abs(distance / speed * pixels - x);
      const nearest = SPEED_PRESETS.reduce((best, preset) => gap(preset) < gap(best) ? preset : best);
      dragged = gap(nearest) < SNAP_PIXELS ? nearest[0] : clampSpeed(distance / x * pixels);
      showSpeed(dragged, distance / dragged);
    }
    lane.addEventListener('pointerdown', event => {
      if (locked || event.button || !distance) return;
      event.preventDefault();
      lane.setPointerCapture(event.pointerId);
      drag(event);
    });
    lane.addEventListener('pointermove', event => { if (dragged !== null) drag(event); });
    lane.addEventListener('pointerup', () => {
      if (dragged === null) return;
      const speed = dragged;
      dragged = null;
      setSpeed(speed);
    });
    lane.addEventListener('pointercancel', () => { dragged = null; showSpeed(connection.speed, connection.duration); });

    const remove = button('remove', () => disconnect(triggerId, connection), '×');
    remove.hidden = locked;
    const node = el('div', { className: 'cue-row' }, select,
      el('div', { className: 'cue-move' }, across.node, down.node),
      el('div', { className: 'cue-speed' }, el('div', { className: 'cue-presets', role: 'group', 'aria-label': 'Common speeds' }, ...presets), number.input),
      lane, remove);

    function update(next, chosen) {
      connection = next;
      const { item } = connection, [tile] = item.tiles;
      distance = Math.max(...connection.tiles.map(tileDistance));
      name.textContent = select.title = item.name;
      select.setAttribute('aria-label', `Edit connection to ${item.name}`);
      remove.title = 'Remove';
      remove.setAttribute('aria-label', `Remove connection to ${item.name}`);
      if (tile.type !== type) drawBrushIcon(icon, type = tile.type);
      across.show(connection.dx); down.show(connection.dy);
      showSpeed(connection.speed, connection.duration);
      node.classList.toggle('chosen', chosen);
      select.setAttribute('aria-pressed', String(chosen));
      if (distance) lane.replaceChildren(...SPEED_PRESETS.filter(([speed]) => distance / speed <= timeScale).map(([speed]) => {
        const tick = el('i', { className: 'tick' });
        tick.style.left = `${distance / speed / timeScale * 100}%`;
        return tick;
      }), bar, time);
      else lane.replaceChildren(el('span', { className: 'lane-empty' }, locked ? 'Stays where it is' : 'Drag it on the page to set where it goes'));
      lane.classList.toggle('empty', !distance);
    }
    function playhead(elapsed) {
      const { duration } = connection, playing = elapsed !== null && distance > 0;
      lane.classList.toggle('playing', playing);
      if (playing) lane.style.setProperty('--head', `${Math.min(elapsed, duration) / timeScale * 100}%`);
    }
    return { node, update, playhead, focus: () => select.focus({ preventScroll: true }) };
  }

  function createCue(id) {
    const rows = new Map();
    let trigger;
    const title = el('span'), select = button('cue-name', () => focusTrigger(id), el('i', { 'aria-hidden': 'true' }, 'ϟ'), title);
    const play = button('', () => preview(trigger), '▶ Preview');
    const repeat = el('input', { type: 'checkbox', onchange: () => setRepeat(trigger, repeat.checked) });
    const add = createPicker(`add-connection-${id}`, 'Add connection', {
      pick(key) {
        connect(trigger, key);
        if (add.open.disabled) rows.get(key)?.focus();
      },
      point: highlightItem,
    });
    add.open.hidden = locked;
    const body = el('div'), node = el('section', { className: 'cue' },
      el('header', {}, select, play, el('label', { className: 'check' }, repeat, 'Repeatable'), add.open), add.panel, body);

    function update({ trigger: next, name, connections }, items, active, selection) {
      trigger = next;
      title.textContent = name;
      node.setAttribute('aria-label', name);
      play.setAttribute('aria-label', `Preview ${name}`);
      play.disabled = !connections.some(({ duration }) => duration);
      repeat.checked = trigger.repeat;
      node.classList.toggle('active', active);
      select.setAttribute('aria-pressed', String(active));

      const targeted = new Set(trigger.targets.map(target => target.id));
      add.update(items.filter(item => item.tiles.some(tile => isMovable(tile.type) && !targeted.has(tile.id))).map(({ key, name }) => ({ key, name })));

      const keys = new Set(connections.map(({ item }) => item.key));
      for (const key of rows.keys()) if (!keys.has(key)) rows.delete(key);
      arrange(body, connections.map(connection => {
        const { item } = connection;
        if (!rows.has(item.key)) rows.set(item.key, createRow(id, item.key));
        const row = rows.get(item.key);
        row.update(connection, active && selection.has(item.key));
        return row.node;
      }));
    }
    return { node, update, follow: add.follow, playhead: elapsed => { for (const row of rows.values()) row.playhead(elapsed); } };
  }

  const empty = el('p', { className: 'cue-empty' }, locked ? 'This page has no triggers.' : 'No cues yet. Draw a Trigger on the page, then add what it should move.');

  function render(level, items, activeId, selection) {
    const byId = connectionIndex(items), leftEdge = trigger => Math.min(...trigger.cells.map(cell => cell.x));
    const next = [...triggers(level)].sort((a, b) => leftEdge(a) - leftEdge(b)).map(trigger => {
      const item = items.find(candidate => candidate.key === triggerItemKey(trigger));
      return {
        trigger, name: item.triggers.length > 1 ? `${item.name}, trigger ${item.triggers.indexOf(trigger) + 1}` : item.name,
        connections: triggerConnections(trigger, byId).map(connection => ({
          ...connection, duration: Math.max(...connection.tiles.map(tile => tileDistance(tile) / targetSpeed(trigger, tile.target))),
        })),
      };
    });
    const longest = Math.max(0, ...next.flatMap(cue => cue.connections.map(({ duration }) => duration)));
    timeScale = TIME_SCALES.find(scale => scale >= longest * 1.05);
    ruler.replaceChildren(...[0, .25, .5, .75, 1].map(part => {
      const mark = el('span', {}, part ? `${+(timeScale * part).toFixed(2)}s` : 'Touch');
      mark.style.left = `${part * 100}%`;
      return mark;
    }));

    const ids = new Set(next.map(({ trigger }) => trigger.id));
    for (const id of cues.keys()) if (!ids.has(id)) cues.delete(id);
    arrange(list, next.length ? next.map(cue => {
      const { id } = cue.trigger;
      if (!cues.has(id)) cues.set(id, createCue(id));
      cues.get(id).update(cue, items, id === activeId, selection);
      return cues.get(id).node;
    }) : [empty]);
    if (locked) for (const control of list.querySelectorAll('input, .cue-presets button')) control.disabled = true;
    reveal(`${activeId} ${[...selection]}`);
  }

  // Scrolls only the sheet itself, so picking a trigger on the page never moves the page.
  function reveal(state) {
    if (state === shown) return;
    shown = state;
    const target = list.querySelector('.cue-row.chosen') ?? list.querySelector('.cue.active');
    if (!target) return;
    const view = list.getBoundingClientRect(), box = target.getBoundingClientRect();
    if (box.top < view.top) list.scrollTop += box.top - view.top;
    else if (box.bottom > view.bottom) list.scrollTop += Math.min(box.bottom - view.bottom, box.top - view.top);
  }

  // An open list stays with its button when the page scrolls or either one changes size.
  const follow = () => { for (const cue of cues.values()) cue.follow(); };
  window.addEventListener('scroll', follow, true);
  visualViewport.addEventListener('resize', follow);
  new ResizeObserver(follow).observe(list);

  return { render, playhead: (id, elapsed) => cues.get(id)?.playhead(elapsed) };
}
