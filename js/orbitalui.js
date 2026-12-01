// Orbital controls on the view (#vorbs; STYLE.md): the bottom-right corner
// on wide stages, a strip below the view on narrow ones. Two layouts, picked
// with ?orbs=config (default) or ?orbs=shape; the logic is in
// js/orbitalpick.js.
//
// Interaction (both layouts):
//   tap / click          show only this; tap the selection again: one level up
//   shift-click / long-press   add it to, or remove it from, what is shown
//   hover (mouse)        preview what a click would show, on the view
//   hold the hover       open a core's menu or a subshell's (shape's) axes
// A tap opens them too, so touch reaches everything without hover.
//
// Menus and axis fans open in a stack above the chips (.vo-pop), each new
// one above the last, so nothing under the pointer ever moves. Opened by
// hovering, they stay while the pointer is over the controls.
//
// The controls keep no state: what is shown is state.visible, what was
// picked is app.orbPick. Only what the hover opened lives here.

import { ORBITALS, SUBSHELL, orbitalsOf } from './orbitals.js';
import { atomsOf } from './selection.js';
import { configChips, shownState, L_LETTER } from './orbitalpick.js';
import { NOBLE_CORES } from './elements.js';
import { lobeIcon, axisLabel, FAMILY_SHAPE } from './orbicons.js';
import { onLongPress } from './press.js';

const PREVIEW_MS = 150, UNPREVIEW_MS = 120, UNFOLD_MS = 600, FOLD_MS = 400;
const SHELL_LETTER = { 1: 'K', 2: 'L', 3: 'M', 4: 'N', 5: 'O', 6: 'P' };
const FAN_SUBSHELL = { 1: '2p', 2: '3d', 3: '4f' };       // one subshell per l, for its m list
const HUND = { 1: 'x, y, z', 2: 'xy, yz, xz, x²−y², z²', 3: 'z³, xz², yz², xyz, z(x²−y²), x(x²−3y²), y(3x²−y²)' };

const $ = sel => document.querySelector(sel);
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v);
  }
  for (const c of children) el.append(c);
  return el;
}
const plain = html => html.replace(/<sup>(.*?)<\/sup>/g, '$1').replace(/<sub>(.*?)<\/sub>/g, '_$1');

let built = '';             // what the DOM was built for (layout and atoms)
let hoverOpen = null;       // the key whose menu or fan the hover opened (not a pick)

export function buildOrbitalControls(app) {
  const root = $('#vorbs');
  root.classList.add(`layout-${app.orbModel.name}`);
  hoverOpen = new URLSearchParams(location.search).get('unfold');
  new ResizeObserver(() => placeOrbitalControls()).observe($('#view'));

  let hovered = null, previewing = false;
  let previewTimer = null, unpreviewTimer = null, holdTimer = null, foldTimer = null;
  const atoms = () => atomsOf(app.state);
  // What a click on this button would show.
  const previewMask = btn => {
    const m = app.orbModel;
    if (btn.dataset.act === 'all') return m.mask(null, atoms());
    return m.mask(m.tap(app.orbPick, btn.dataset.key, atoms()), atoms());
  };

  root.addEventListener('pointerover', e => {
    if (e.pointerType !== 'mouse') return;
    if (foldTimer) { clearTimeout(foldTimer); foldTimer = null; }     // back over the controls
    const btn = e.target.closest('button');
    if (!btn || btn === hovered || btn.disabled) return;
    hovered = btn;
    clearTimeout(previewTimer); clearTimeout(unpreviewTimer); clearTimeout(holdTimer);
    const show = () => { if (hovered === btn) { previewing = true; app.previewOrbitals(previewMask(btn)); } };
    if (previewing) show(); else previewTimer = setTimeout(show, PREVIEW_MS);   // scrubbing: no wait
    const unfold = btn.dataset.unfold;
    if (unfold && unfold !== hoverOpen) {
      holdTimer = setTimeout(() => {
        if (hovered !== btn) return;
        hoverOpen = unfold;
        syncOrbitalControls(app);
      }, UNFOLD_MS);
    }
  });
  root.addEventListener('pointerout', e => {
    if (e.pointerType !== 'mouse') return;
    const to = e.relatedTarget;
    const btn = e.target.closest('button');
    if (btn && btn === hovered && !(to && btn.contains(to))) {
      hovered = null;
      clearTimeout(previewTimer); clearTimeout(holdTimer);
      unpreviewTimer = setTimeout(() => {
        if (!hovered) { previewing = false; app.previewOrbitals(null); }
      }, UNPREVIEW_MS);
    }
    // Leaving the controls (gaps between buttons count as leaving, but the
    // next button cancels this in time): what the hover opened closes.
    if (hoverOpen && !(to && to.closest?.('button') && root.contains(to)) && !foldTimer) {
      foldTimer = setTimeout(() => { foldTimer = null; hoverOpen = null; syncOrbitalControls(app); }, FOLD_MS);
    }
  });
  root.addEventListener('click', e => {
    const btn = e.target.closest('button');
    if (!btn || btn.disabled) return;
    if (btn.dataset.longpressed) { delete btn.dataset.longpressed; return; }   // handled on press
    previewing = false;
    clearTimeout(previewTimer);
    if (btn.dataset.act === 'all') app.setOrbPick(null);
    else app.tapOrb(btn.dataset.key, e.shiftKey);
  });
}

/** Rebuild for new atoms or layout, then show the current state. */
export function syncOrbitalControls(app) {
  const root = $('#vorbs');
  if (!root) return;
  const atoms = atomsOf(app.state);
  const key = `${app.orbModel.name}|${atoms.map(el => el.z).join(',')}`;
  if (key !== built) {
    built = key;
    root.replaceChildren(...(app.orbModel.name === 'shape' ? buildShape(app, atoms) : buildConfig(app, atoms)));
    if (hoverOpen && !root.querySelector(`[data-unfold="${hoverOpen}"]`)) hoverOpen = null;
    for (const btn of root.querySelectorAll('button[data-key]')) {
      onLongPress(btn, () => { if (!btn.disabled) app.tapOrb(btn.dataset.key, true); });
    }
  }
  syncState(app, root, atoms);
  placeOrbitalControls();
}

// Over the view (wide stages) the controls hold the bottom-right corner, so
// the overlay draws the scale bar on the left; in the strip below a narrow
// view they cover nothing and the scale bar stays bottom-right.
function placeOrbitalControls() {
  const root = $('#vorbs');
  $('#view').dataset.scalebar = getComputedStyle(root).position === 'absolute' ? 'left' : 'right';
}

// ------------------------------------------------------------ building

// A chip: the shape's lobes with the name inside, and the electron count
// (one per atom) as a superscript, as in the written configuration.
const chip = (key, label, shape, { unfold = null, count = null, core = 0 } = {}) =>
  h('button', { class: 'vchip', 'data-key': key, 'data-unfold': unfold, 'aria-pressed': 'false' },
    lobeIcon(shape, label, 34, { core }),
    ...(count != null ? [h('sup', { class: 'vo-cnt' }, count)] : []));

const textButton = (attrs, label) =>
  h('button', { class: 'vo-txt', 'aria-pressed': 'false', ...attrs }, label);

// Axis fan for a subshell (config) or a shape family (shape): one button per
// angular shape.
function fan(fanKey, items) {
  return h('div', { class: 'vo-fan', 'data-fan': fanKey, hidden: '' }, ...items.map(({ key, shape, pips }) =>
    h('button', { class: 'vaxis', 'data-key': key, 'aria-pressed': 'false' },
      // Names too long to read inside the icon (most f) go under it.
      ...([...axisLabel(shape)].length > 5
        ? [lobeIcon(shape, null, 34), h('span', { class: 'vo-ax' }, axisLabel(shape))]
        : [lobeIcon(shape, axisLabel(shape), 34)]),
      ...(pips ? [h('span', { class: 'vo-pips', html: pips })] : []))));
}

const pip = n => (n === 2 ? '↑↓' : n === 1 ? '↑' : '·');
const shellsIn = symbol => new Set(Object.keys(NOBLE_CORES.find(([s]) => s === symbol)[2]).map(id => id[0])).size;

function buildConfig(app, atoms) {
  const { cores, subs } = configChips(atoms);
  const cmp = atoms.length > 1;
  const count = counts => (cmp ? counts.map(c => c || '–').join('|') : String(counts[0]));
  const subChip = c => chip(c.id, c.id, FAMILY_SHAPE[c.l], { unfold: c.l > 0 ? c.id : null, count: count(c.counts) });
  const coreChip = symbol => chip(`core:${symbol}`, `[${symbol}]`, '0:', { unfold: `core:${symbol}`, core: shellsIn(symbol) });
  // The stack above the chips (bottom first): each core's menu, outermost
  // first, then every p/d/f subshell's axes.
  const all = [...cores.flatMap(c => c.own), ...subs];
  const pop = h('div', { class: 'vo-pop' },
    ...cores.map(c => h('div', { class: 'vo-menu', 'data-menu': c.symbol, hidden: '' },
      ...(c.inner ? [coreChip(c.inner)] : []), ...c.own.map(subChip))),
    ...all.filter(c => c.l > 0).map(c => fan(c.id, orbitalsOf(c.id).map(i => ({
      key: ORBITALS[i].id, shape: `${c.l}:${ORBITALS[i].m}`,
      pips: atoms.map(el => pip(el.occupancy[i])).join('<br>'),
    })))));
  return [pop,
    h('div', { class: 'vo-presets' },
      textButton({ 'data-key': 'valence' }, 'Valence'),
      textButton({ 'data-act': 'all' }, 'All')),
    h('div', { class: 'vo-list' }, ...(cores.length ? [coreChip(cores[0].symbol)] : []), ...subs.map(subChip))];
}

function buildShape(app, atoms) {
  const pop = h('div', { class: 'vo-pop' }, ...L_LETTER.slice(1).map((letter, k) =>
    fan(letter, orbitalsOf(FAN_SUBSHELL[k + 1]).map(i => ({
      key: `${letter}:${ORBITALS[i].m}`, shape: `${k + 1}:${ORBITALS[i].m}`,
    })))));
  const shapes = h('div', { class: 'vo-shapes' }, ...L_LETTER.map((letter, l) =>
    chip(letter, letter, FAMILY_SHAPE[l], { unfold: l > 0 ? letter : null })));
  const maxP = Math.max(...atoms.map(el => el.period));
  const shells = h('div', { class: 'vo-shells' },
    textButton({ 'data-act': 'all' }, 'All'),
    textButton({ 'data-key': 'val' }, 'Val'),
    ...Array.from({ length: maxP }, (_, k) => textButton({ 'data-key': `n${k + 1}` }, String(k + 1))));
  return [pop, h('div', { class: 'vo-cols' }, shapes, shells)];
}

// ------------------------------------------------------------ state

function syncState(app, root, atoms) {
  const { state } = app;
  const m = app.orbModel, pick = app.orbPick;
  const names = atoms.map(el => el.symbol).join(' or ');
  for (const btn of root.querySelectorAll('button[data-key]')) {
    const key = btn.dataset.key;
    const st = shownState(m.keyOrbitals(key, atoms), state.visible, atoms);
    btn.dataset.shown = st;
    btn.disabled = st === 'empty';
    const pressed = m.pressed(pick, key);
    btn.setAttribute('aria-pressed', String(pressed));
    btn.title = tooltip(m.name, key, st, pressed, atoms, names);
    btn.setAttribute('aria-label', plain(btn.title.split(':')[0]));
  }
  const all = root.querySelector('[data-act=all]');
  const everything = shownState(ORBITALS.map((o, i) => i), state.visible, atoms) === 'all';
  all.setAttribute('aria-pressed', String(everything));
  all.title = 'All: show every orbital. (a)';

  // Open: what the pick opens, plus what the hover opened.
  const open = m.opens(pick, atoms);
  if (hoverOpen) {
    const more = m.opens(m.name === 'shape' ? { shapes: new Set([hoverOpen]) } : { keys: new Set([hoverOpen]) }, atoms);
    for (const k of more.menus) open.menus.add(k);
    for (const k of more.fans) open.fans.add(k);
  }
  for (const f of root.querySelectorAll('[data-fan]')) f.hidden = !open.fans.has(f.dataset.fan);
  for (const mn of root.querySelectorAll('[data-menu]')) mn.hidden = !open.menus.has(mn.dataset.menu);
}

const SHOWN = { all: 'shown', some: 'partly shown', none: 'hidden' };
const HOW = 'Shift-click or long-press: add or remove. Hover to preview it on the view.';

function tooltip(layout, key, st, pressed, atoms, names) {
  const again = pressed ? ' Click again to go one level up.' : '';
  if (key === 'valence' || key === 'val') {
    return `Valence: ${SHOWN[st]}. The outer shell, plus an open d or f subshell: the electrons chemistry is about. ` +
      `Click to show only them.${again} ${HOW} (v)`;
  }
  if (key.startsWith('core:')) {
    const [symbol, z] = NOBLE_CORES.find(([sym]) => `core:${sym}` === key);
    return `[${symbol}] core: ${SHOWN[st]}. The ${z} electrons of ${symbol}'s closed shells; ` +
      `together they are spherical. Click to show only them and open the menu of what is inside.${again} ${HOW} ` +
      'Hold the hover to open the menu.';
  }
  if (layout === 'shape' && /^n\d$/.test(key)) {
    const n = +key[1];
    if (st === 'empty') return `Shell n = ${n}: empty in ${names}.`;
    return `Shell n = ${n} (${SHELL_LETTER[n]}): ${SHOWN[st]}. Its size and number of radial nodes; ` +
      `the shape buttons pick the angular shape. Click to show only this shell.${again} ${HOW} (${n})`;
  }
  if (layout === 'shape') {
    const [letter, mm] = key.split(':');
    const l = L_LETTER.indexOf(letter);
    const what = mm ? `${letter}_${plain(axisLabel(`${l}:${mm}`))}` : `${letter} orbitals`;
    if (st === 'empty') return `${what}: none occupied in ${names}.`;
    return `${what}: ${SHOWN[st]}. The angular shape, in every shell picked on the right. ` +
      `Click to show only ${what}${mm ? '' : ' (and unfold their axes)'}.${again} ${HOW}` +
      (mm ? '' : ' Hold the hover to unfold.');
  }
  // config: a subshell or one orbital
  const sub = SUBSHELL[key];
  const o = sub ? null : ORBITALS.find(x => x.id === key);
  const l = sub ? sub.l : o.l;
  const name = sub ? key : plain(o.label);
  if (st === 'empty') {
    return `${name}: empty in ${names}. A partly filled subshell fills one electron per orbital, ` +
      `in a fixed order (Hund's rule): ${HUND[l]}.`;
  }
  const unfolds = sub && l > 0;
  return `${name}: ${SHOWN[st]}. Click to show only ${name}${unfolds ? ' and unfold its orbitals' : ''}.` +
    `${again} ${HOW}${unfolds ? ' Hold the hover to unfold.' : ''}`;
}
