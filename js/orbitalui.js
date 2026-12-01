// Orbital controls on the view's right edge (#vorbs; STYLE.md). Prototype
// of two layouts, picked with ?orbs=config (default) or ?orbs=shape; the
// logic is in js/orbitalpick.js.
//
// Interaction (both layouts):
//   tap / click          show only this; tap the selection again: one level up
//   shift-click / long-press   add it to, or remove it from, what is shown
//   hover (mouse)        preview what a click would show, on the view
//   hold the hover       unfold a subshell's (or shape's) axes, or the core
// A tap also unfolds, so touch reaches everything without hover.
//
// The controls keep no state: what is shown is state.visible, what was
// picked is app.orbPick. Only the hover-opened fan lives here.

import { ORBITALS, SUBSHELL, orbitalsOf } from './orbitals.js';
import { atomsOf } from './selection.js';
import { configChips, commonCore, shownState, L_LETTER } from './orbitalpick.js';
import { lobeIcon, axisLabel, FAMILY_SHAPE } from './orbicons.js';
import { onLongPress } from './press.js';

const PREVIEW_MS = 150, UNPREVIEW_MS = 120, UNFOLD_MS = 600, FOLD_MS = 300;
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
let hoverUnfold = null;     // the fan opened by holding the hover (not by a pick)

export function buildOrbitalControls(app) {
  const root = $('#vorbs');
  root.classList.add(`layout-${app.orbModel.name}`,
    new URLSearchParams(location.search).get('orbpos') === 'edge' ? 'pos-edge' : 'pos-corner');
  hoverUnfold = new URLSearchParams(location.search).get('unfold');

  // Centred on the view: #vorbs sits in #stage (so that on narrow stages it
  // can become a strip below the view, like #vbar).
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
  // The row holding a key's chip and its fan (hover inside it keeps the fan open).
  const rowOf = key => key && root.querySelector(`[data-rows~="${key}"]`);

  root.addEventListener('pointerover', e => {
    if (e.pointerType !== 'mouse') return;
    if (foldTimer && rowOf(hoverUnfold)?.contains(e.target)) { clearTimeout(foldTimer); foldTimer = null; }
    const btn = e.target.closest('button');
    if (!btn || btn === hovered || btn.disabled) return;
    hovered = btn;
    clearTimeout(previewTimer); clearTimeout(unpreviewTimer); clearTimeout(holdTimer);
    const show = () => { if (hovered === btn) { previewing = true; app.previewOrbitals(previewMask(btn)); } };
    if (previewing) show(); else previewTimer = setTimeout(show, PREVIEW_MS);   // scrubbing: no wait
    const unfold = btn.dataset.unfold;
    if (unfold && unfold !== hoverUnfold) {
      holdTimer = setTimeout(() => {
        if (hovered !== btn) return;
        hoverUnfold = unfold;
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
    const row = rowOf(hoverUnfold);
    if (row && !(to && row.contains(to)) && !foldTimer) {
      foldTimer = setTimeout(() => { foldTimer = null; hoverUnfold = null; syncOrbitalControls(app); }, FOLD_MS);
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
    if (hoverUnfold && !root.querySelector(`[data-fan="${hoverUnfold}"], [data-sub="${hoverUnfold}"]`)) hoverUnfold = null;
    for (const btn of root.querySelectorAll('button[data-key]')) {
      onLongPress(btn, () => { if (!btn.disabled) app.tapOrb(btn.dataset.key, true); });
    }
  }
  syncState(app, root, atoms);
  placeOrbitalControls();
}

// Corner placement (CSS): the controls take the bottom-right corner over the
// view, so the overlay draws the scale bar on the left; in the strip below a
// narrow view they cover nothing and the scale bar stays.
// Edge placement: centre the column on the view, between the transport (top)
// and the scale bar (bottom); if it does not fit there, use denser rows, then
// pin it below the transport.
const TOP_CLEAR = 62, BOTTOM_CLEAR = 50;
function placeOrbitalControls() {
  const root = $('#vorbs'), view = $('#view');
  const over = getComputedStyle(root).position === 'absolute';
  view.dataset.scalebar = over && root.classList.contains('pos-corner') ? 'left' : 'right';
  if (!root.classList.contains('pos-edge')) return;
  const room = view.offsetHeight - TOP_CLEAR - BOTTOM_CLEAR;
  root.classList.remove('dense');
  if (root.offsetHeight > room) root.classList.add('dense');
  const mid = Math.max(view.offsetHeight / 2, TOP_CLEAR + root.offsetHeight / 2);
  $('#stage').style.setProperty('--view-mid', `${view.offsetTop + mid}px`);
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
// angular shape, to the left of its chip.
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

function buildConfig(app, atoms) {
  const { core, subs } = configChips(atoms);
  const cmp = atoms.length > 1;
  const count = counts => (cmp ? counts.map(c => c || '–').join('|') : String(counts[0]));
  // A row of subshell chips; their fans open to the left of the whole row.
  const row = chips => h('div', { class: 'vo-row', 'data-rows': chips.map(c => c.id).join(' ') },
    ...chips.flatMap(c => (c.l === 0 ? [] : [fan(c.id, orbitalsOf(c.id).map(i => ({
      key: ORBITALS[i].id, shape: `${c.l}:${ORBITALS[i].m}`,
      pips: atoms.map(el => pip(el.occupancy[i])).join('<br>'),
    })))])),
    ...chips.map(c => chip(c.id, c.id, FAMILY_SHAPE[c.l], { unfold: c.l > 0 ? c.id : null, count: count(c.counts) })));
  const out = [h('div', { class: 'vo-presets' },
    textButton({ 'data-key': 'valence' }, 'Valence'),
    textButton({ 'data-act': 'all' }, 'All'))];
  const list = h('div', { class: 'vo-list' });
  if (core) {
    // The unfolded core: one row per shell, like a small Aufbau table.
    const shells = [...new Set(core.subshells.map(c => +c.id[0]))];
    list.append(h('div', { class: 'vo-group', 'data-rows': 'core' },
      h('div', { class: 'vo-row' }, chip('core', core.label, '0:', { unfold: 'core', core: shells.length })),
      h('div', { class: 'vo-sub', 'data-sub': 'core', hidden: '' },
        ...shells.map(n => row(core.subshells.filter(c => +c.id[0] === n))))));
  }
  // The rest, one row per shell too: [Xe] / 4f¹⁴ / 5d¹⁰ / 6s² 6p⁶.
  for (const n of [...new Set(subs.map(c => +c.id[0]))]) list.append(row(subs.filter(c => +c.id[0] === n)));
  out.push(list);
  return out;
}

function buildShape(app, atoms) {
  const shapes = h('div', { class: 'vo-shapes' }, ...L_LETTER.map((letter, l) => {
    const items = l === 0 ? null : orbitalsOf(FAN_SUBSHELL[l]).map(i => ({
      key: `${letter}:${ORBITALS[i].m}`, shape: `${l}:${ORBITALS[i].m}`,
    }));
    return h('div', { class: 'vo-row', 'data-rows': letter },
      ...(items ? [fan(letter, items)] : []),
      chip(letter, letter, FAMILY_SHAPE[l], { unfold: items ? letter : null }));
  }));
  const maxP = Math.max(...atoms.map(el => el.period));
  const shells = h('div', { class: 'vo-shells' },
    textButton({ 'data-act': 'all' }, 'All'),
    textButton({ 'data-key': 'val' }, 'Val'),
    ...Array.from({ length: maxP }, (_, k) => textButton({ 'data-key': `n${k + 1}` }, String(k + 1))));
  return [h('div', { class: 'vo-cols' }, shapes, shells)];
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

  const open = m.unfolded(pick);
  if (hoverUnfold) open.add(hoverUnfold);
  for (const f of root.querySelectorAll('[data-fan]')) f.hidden = !open.has(f.dataset.fan);
  const sub = root.querySelector('[data-sub=core]');
  if (sub) {
    const core = commonCore(atoms);
    sub.hidden = !(m.coreOpen(pick, atoms) || hoverUnfold === 'core' ||
      [...open].some(id => core && id in core.subshells));
  }
}

const SHOWN = { all: 'shown', some: 'partly shown', none: 'hidden' };
const HOW = 'Shift-click or long-press: add or remove. Hover to preview it on the view.';

function tooltip(layout, key, st, pressed, atoms, names) {
  const again = pressed ? ' Click again to go one level up.' : '';
  if (key === 'valence' || key === 'val') {
    return `Valence: ${SHOWN[st]}. The outer shell, plus an open d or f subshell: the electrons chemistry is about. ` +
      `Click to show only them.${again} ${HOW} (v)`;
  }
  if (key === 'core') {
    const core = commonCore(atoms);
    return `[${core.symbol}] core: ${SHOWN[st]}. The ${core.z} electrons of ${core.symbol}'s closed shells; ` +
      `together they are spherical. Click to show only the core and unfold its subshells.${again} ${HOW}`;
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
