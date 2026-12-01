// Side panel (periodic table, element card, orbital legend, controls) and the
// 2D overlay drawn over the WebGL canvas (atomic-radius ring, axes, scale bar).

import { ELEMENTS, ORBITALS, stepElement } from './elements.js';
import { SUBSHELLS, orbitalsOf, orbitalColor, L_HUE, SHELL_COLORS, PALETTE_COLORS, NEAREST_ONLY_SCHEMES } from './orbitals.js';
import { atomsOf, occupiedAny, maxPeriod, collapsedRows, tableRow } from './selection.js';
import { qToMat3, meanR2, hslCss } from './math.js';
import { categoryClass, drawElementTile, renderTileCanvas, TILE_W } from './tile.js';
import { onLongPress } from './press.js';
import { createPopover } from './popover.js';
import { paneK, scaleBarY, detailLines, topRightPane } from './overlaylayout.js';
import { buildAtomNav, syncAtomNav } from './atomnav.js';
import { buildInfo, syncInfo } from './infoui.js';
import { buildDetails, syncPerf } from './details.js';
import { buildOrbitalControls, syncOrbitalControls } from './orbitalui.js';
import { buildPaletteControl, syncPaletteControl } from './paletteui.js';

const BOHR_PM = 52.9177;
export const CAPACITY = { 0: 2, 1: 6, 2: 10, 3: 14 };

// Swatch color for an orbital in a color scheme: paler for low-chroma
// (inner-shell) orbitals, approximating how they read in the render.
export function orbitalCss(o, el, scheme = 'shape') {
  const { hue, chroma: c } = orbitalColor(o, el, scheme);
  return hslCss(hue, Math.round(90 * c), Math.round(55 + 25 * (1 - c)));
}

// Color key under the Palette menu: [css color, label] chips, or a ramp
// for momentum. Shape and gray need none (the legend swatches show shape).
const keyCss = ([hue, c]) => hslCss(hue, Math.round(90 * c), Math.round(55 + 25 * (1 - c)));
function paletteKey(scheme) {
  const chip = (css, label) => h('span', {}, h('span', { class: 'chip', style: `background:${css}` }), label);
  const P = PALETTE_COLORS;
  switch (scheme) {
    case 'subshell': return ['s', 'p', 'd', 'f'].map((x, l) => chip(keyCss([L_HUE[l], 1]), x));
    case 'shell': return Object.entries(SHELL_COLORS).map(([n, css]) => chip(css, `n=${n}`));
    case 'valence': return [chip(keyCss(P.valence.core), 'core'), chip(keyCss(P.valence.valence), 'valence')];
    case 'phase': return [chip(keyCss(P.phase.plus), 'ψ > 0'), chip(keyCss(P.phase.minus), 'ψ < 0')];
    case 'momentum': return [h('span', {}, 'slow '), h('span', { class: 'ramp',
      style: `background:linear-gradient(to right, ${keyCss(P.momentum.slow)}, hsl(0 0% 70%), ${keyCss(P.momentum.fast)})` }),
      h('span', {}, ' fast')];
    default: return [];
  }
}

export const SHELL_LETTER = { 1: 'K', 2: 'L', 3: 'M', 4: 'N', 5: 'O', 6: 'P' };


const $ = sel => document.querySelector(sel);

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v);
  }
  for (const c of children) el.append(c);
  return el;
}


export function buildUI(app) {
  // ---------------------------------------------------- periodic table
  // Standard 18-column layout; the f-block (La-Lu) sits in its own row below,
  // behind a "57–71" marker in group 3. Every cell records its row so the
  // strip can collapse to the current element's row.
  const pt = $('#ptable');
  const F_ROW = 8;                                   // row 7 is a visual gap
  for (const el of ELEMENTS) {
    const fBlock = el.group == null;
    const row = fBlock ? F_ROW : el.period;
    const col = fBlock ? 3 + (el.z - 57) : el.group;
    const cell = h('button', {
      class: `pt-cell ${categoryClass(el.category)}` + (el.supported ? '' : ' unsupported') +
        (fBlock ? ' f-row' : ''),
      title: el.supported ? el.name : `${el.name} — not available: ${el.unsupportedReason}`,
      'data-z': el.z, 'data-row': row, 'data-col': col,
      // A collapsed table shows the neighbouring rows as thin "peek" slivers;
      // clicking one expands the table rather than picking a tiny target.
      // Shift-click, long-press, or a tap while "Compare" is armed shows a
      // second atom side by side; a plain click goes back to a single atom.
      onclick: e => {
        const c = e.currentTarget;
        if (c.dataset.longpressed) { delete c.dataset.longpressed; return; }   // handled on press
        if (c.classList.contains('peek')) app.setTableCollapsed(false);
        else if (e.shiftKey || app.pickingSecond) app.toggleSecond(el.z);
        else { app.clearSecond(); app.setElement(el.z); }
      },
    },
    h('span', { class: 'pt-z' }, String(el.z)),
    h('span', { class: 'pt-sym' }, el.symbol));
    cell.dataset.title = cell.title;
    onLongPress(cell, () => { if (!cell.classList.contains('peek')) app.toggleSecond(el.z); });
    pt.append(cell);
  }
  if (ELEMENTS.some(el => el.group == null)) {
    pt.append(h('div', { class: 'pt-cell pt-marker cat-lanthanide', 'data-row': 6, 'data-col': 3,
      title: 'Lanthanides (57–71), shown in the row below' }, h('span', { class: 'pt-sym' }, '57–71')));
  }
  $('#ptable-toggle').addEventListener('click', () => app.setTableCollapsed(!app.tableCollapsed));
  pt.append(h('div', { id: 'pick-hint', class: 'pick-hint', hidden: '' }, 'Tap an element to compare'));

  // ---------------------------------------------------- controls
  const exposure = $('#exposure');
  exposure.addEventListener('input', () => app.setDensity(sliderToDensity(+exposure.value)));
  const gamma = $('#gamma');
  gamma.addEventListener('input', () => app.setGamma(+gamma.value));
  $('#equalize').addEventListener('change', e => app.setEqualize(e.target.checked));
  $('#fixed-scale').addEventListener('change', e => app.setFixedScale(e.target.checked));
  $('#cut').addEventListener('change', e => app.setCut(e.target.checked));
  for (const r of document.querySelectorAll('input[name=colormode]')) {
    r.addEventListener('change', e => { if (e.target.checked) app.setColor(e.target.value); });
  }
  $('#scheme').addEventListener('change', e => app.setScheme(e.target.value));
  for (const r of document.querySelectorAll('input[name=streakmode]')) {
    r.addEventListener('change', () => r.checked && app.setStreaks(r.value === 'off' ? false : r.value));
  }
  $('#fog').addEventListener('change', e => app.setFog(e.target.checked));
  const fogStrength = $('#fog-strength');
  fogStrength.addEventListener('input', () => app.setFogStrength(+fogStrength.value));
  for (const r of document.querySelectorAll('input[name=bgmode]')) {
    r.addEventListener('change', () => r.checked && app.setMode(r.value));
  }
  for (const r of document.querySelectorAll('input[name=resmode]')) {
    r.addEventListener('change', () => r.checked && app.setResMode(r.value));
  }
  buildViewControls(app);
  buildOrbitalControls(app);
  buildPaletteControl(app);
  buildAtomNav(app);
  buildInfo();
  buildDetails(app);
  $('#pause').addEventListener('click', () => app.setPaused(!app.state.paused));
  $('#step').addEventListener('click', () => app.step());
  $('#debug-seed').addEventListener('change', e => app.setDebugSeed(e.target.checked));
  $('#show-overlay').addEventListener('change', e => app.setOverlay(e.target.checked));
  $('#reset-view').addEventListener('click', () => app.reset());
  $('#save-png').addEventListener('click', () => app.savePng());
  $('#print-page').addEventListener('click', () => app.openPrintPage());
  $('#show-all').addEventListener('click', () => app.showAll());
  $('#show-valence').addEventListener('click', () => app.showValence());
  $('#radial-shells').addEventListener('click', () => app.setRadialMode('shell'));
  $('#radial-subshells').addEventListener('click', () => app.setRadialMode('subshell'));
  $('#radial-compare').addEventListener('click', () => app.setRadialMode('compare'));

  window.addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT') return;
    if (e.key === 'ArrowRight') app.stepAtom(0, +1);
    else if (e.key === 'ArrowLeft') app.stepAtom(0, -1);
    else if (e.key === ' ') { e.preventDefault(); app.setPaused(!app.state.paused); }
    else if (e.key === 'r') app.reset();
    else if (e.key === 's') app.savePng();
    else if (e.key === 'p') app.openPrintPage();
    else if (e.key === 'o') app.cycleLabels();
    else if (e.key === 'c') app.setCut(!app.state.cut);
    else if (e.key === 'n') app.setColor(app.state.color === 'nearest' ? 'blend' : 'nearest');
    else if (e.key === 'f') {
      // depth fog needs nearest color
      if (!app.state.fogOn && app.state.color !== 'nearest') app.setColor('nearest');
      app.setFog(!app.state.fogOn);
    }
    else if (e.key === 'm') {
      // off <-> local (momentum lines need nearest color)
      const next = app.state.streaks ? false : 'local';
      if (next && app.state.color !== 'nearest') app.setColor('nearest');
      app.setStreaks(next);
    }
    else if (e.key === 'v') app.orbValence();
    else if (e.key === 'a') app.setOrbPick(null);
    else if (e.key === 'Escape') { if (app.pickingSecond) app.togglePicking(); else app.clearSecond(); }
  });
}

// ------------------------------------------------------------ view controls
// The controls drawn on the view (#vbar, #v-play, #v-step; see STYLE.md).
// They call the same app setters as the panel, and syncControls() updates
// both, so the two stay in step while the panel copies remain.

// Exposure moves in third-stops: value n -> density 2^(n/3), within the
// model's range [0.01, 3]; 0 is the default (1).
const EXPOSURE_MIN = 0.01, EXPOSURE_MAX = 3;
const exposureToDensity = n => Math.min(EXPOSURE_MAX, Math.max(EXPOSURE_MIN, 2 ** (n / 3)));
const densityToExposure = d => Math.round(3 * Math.log2(d));
// Depth fog's slider: 0 is off, n = 1..19 is strength 0.05 (n + 1), so
// 0.10 to 1.00 in steps of 0.05 (the shader's uFog; 0.6 by default).
const fogToStrength = n => 0.05 * (n + 1);
const strengthToFog = s => Math.min(19, Math.max(1, Math.round(s / 0.05) - 1));
const RES_NEXT = { auto: 'full', full: 'half', half: 'auto' };
const RES_TEXT = {
  auto: 'Auto: full resolution, dropping to half only if frames are slow',
  full: 'Full: one sample per screen pixel',
  half: 'Half: one sample per 2×2 pixels (crisp grains, faster)',
};
const capital = s => s[0].toUpperCase() + s.slice(1);

function buildViewControls(app) {
  const exposure = $('#v-exposure'), gamma = $('#v-gamma');
  exposure.addEventListener('input', () => app.setDensity(exposureToDensity(+exposure.value)));
  gamma.addEventListener('input', () => app.setGamma(+gamma.value));
  // Double-click a slider's name to reset it.
  const defaults = { exposure: () => app.setDensity(1), gamma: () => app.setGamma(0.5), fog: () => app.setFog(false) };
  const fog = $('#v-fog');
  fog.addEventListener('input', () => {
    const n = +fog.value;
    if (n > 0) app.setFogStrength(fogToStrength(n));
    app.setFog(n > 0);
  });
  for (const lbl of document.querySelectorAll('#vbar [data-reset]')) {
    lbl.addEventListener('dblclick', e => { e.preventDefault(); defaults[lbl.dataset.reset](); });
  }
  // Each slider opens above its button: on hover, or pinned by a click / tap.
  const openParam = new URLSearchParams(location.search).get('open');     // for screenshots
  for (const [name, id] of [['exposure', 'exposure'], ['tone', 'gamma'], ['fog', 'fog']]) {
    const popover = createPopover({
      wrap: $(`#v-${id}-wrap`), btn: $(`#v-${id}-btn`), pop: $(`#v-${id}-pop`), hover: true,
    });
    popovers[id] = popover;
    if (openParam === name) requestAnimationFrame(() => popover.open(true));
  }
  const s = () => app.state;
  $('#v-equalize').addEventListener('click', () => app.setEqualize(!s().equalize));
  $('#v-fixed').addEventListener('click', () => app.setFixedScale(!s().fixedScale));
  $('#v-cut').addEventListener('click', () => app.setCut(!s().cut));
  $('#v-xray').addEventListener('click', () => app.setColor(s().color === 'blend' ? 'nearest' : 'blend'));
  $('#v-momentum').addEventListener('click', () => app.setStreaks(s().streaks ? false : 'local'));
  $('#v-bg').addEventListener('click', () => app.setMode(s().mode === 'white' ? 'dark' : 'white'));
  $('#v-res').addEventListener('click', () => app.setResMode(RES_NEXT[s().resMode]));
  $('#v-reset').addEventListener('click', () => app.reset());
  $('#v-save').addEventListener('click', () => app.savePng());
  $('#v-print').addEventListener('click', () => app.openPrintPage());
  $('#v-overlay').addEventListener('click', () => app.cycleLabels());
  $('#v-play').addEventListener('click', () => app.setPaused(!s().paused));
  $('#v-step').addEventListener('click', () => app.step());
}

const popovers = {};      // the value buttons' slider rows, by id

// Tone icon: the curve brightness = t^gamma in the icon's 18-unit box.
function toneCurve(gamma) {
  let d = '';
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    d += `${i ? 'L' : 'M'}${(3 + 12 * t).toFixed(2)} ${(15 - 12 * t ** gamma).toFixed(2)}`;
  }
  return d;
}

// Depth fog icon: brightness exp(-(3 s d)^2) against depth d (front at
// the left), as the shader dims detections; s = 0 (off) is flat. Returns
// the curve and the region under it.
function fogCurve(s) {
  let d = '';
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    d += `${i ? 'L' : 'M'}${(3 + 12 * t).toFixed(2)} ${(15 - 12 * Math.exp(-((3 * s * t) ** 2))).toFixed(2)}`;
  }
  return { curve: d, fill: `${d}L15 15L3 15Z` };
}

function syncViewControls(state) {
  const set = (el, pressed, tip) => {
    el.setAttribute('aria-pressed', String(pressed));
    el.classList.toggle('on', pressed);
    el.title = tip;
  };
  const d = state.density;
  $('#v-exposure').value = densityToExposure(d);
  const dText = d.toFixed(d < 0.1 ? 3 : 2);
  $('#v-exposure-val').textContent = dText;
  $('#v-exposure-cap').textContent = dText;
  const exposureWhat = state.equalize
    ? 'with Equalize on, each orbital\'s peak expected detections per pixel is exposure × 20.'
    : 'mean electron detections per pixel per frame (if the whole atom were in view). More exposure, less noise.';
  $('#v-exposure-slider').title = `Exposure: ${exposureWhat} Double-click the name to reset.`;
  $('#v-exposure-btn').title = `Exposure ${dText}: ${exposureWhat} Hover or click to adjust.`;
  $('#v-exposure-btn').setAttribute('aria-label', `Exposure ${dText}`);
  const g = state.gamma.toFixed(2);
  $('#v-gamma').value = state.gamma;
  $('#v-gamma-val').textContent = `γ ${g}`;
  $('#v-gamma-cap').textContent = `γ\u2009${g}`;      // thin space: fits the ring
  $('#v-tone-curve').setAttribute('d', toneCurve(state.gamma));
  const toneWhat = 'brightness = (count ÷ full)^γ. Lower lifts single detections; 1 is linear.';
  $('#v-gamma-slider').title = `Tone: ${toneWhat} Double-click the name to reset.`;
  $('#v-gamma-btn').title = `Tone γ ${g}: ${toneWhat} Hover or click to adjust.`;
  $('#v-gamma-btn').setAttribute('aria-label', `Tone γ ${g}`);
  syncFogControl(state);
  // The eye: labels and controls shown, with details, or a clean picture.
  const labels = !state.overlay ? 'hidden' : state.details ? 'details' : 'shown';
  const eye = $('#v-overlay');
  eye.dataset.labels = labels;
  eye.title = {
    shown: 'Labels: shown. Click to add the details: period and group, electronegativity, ionization ' +
      'energy, the radial density chart and the frame rate. (o)',
    details: 'Labels: shown with details. Click for a clean picture: the labels, scale, axes and the controls ' +
      'over the view hide (saved pictures and videos leave the labels out too). (o)',
    hidden: 'Labels: hidden, a clean picture. Click to show the labels and controls again. (o)',
  }[labels];
  eye.setAttribute('aria-label', `Labels: ${labels}`);
  $('#viewport').classList.toggle('labels-off', !state.overlay);

  set($('#v-equalize'), state.equalize, state.equalize
    ? 'Equalize orbitals: on. Each orbital is scaled so its peak expected count is the same, which brings out the faint outer orbitals; brightness is no longer to scale. Click for true relative densities.'
    : 'Equalize orbitals: scale each orbital so its peak expected count is the same, bringing out the faint outer orbitals next to the dense core (brightness is then no longer to scale).');
  set($('#v-fixed'), state.fixedScale, state.fixedScale
    ? 'Fixed scale: on. Every element is drawn at the same scale (sized for the largest atom), so sizes compare. Click to fit each element to the view.'
    : 'Fixed scale: draw every element at the same scale (sized for the largest atom), so atom sizes can be compared. Off fits each element to the view.');
  set($('#v-cut'), state.cut, state.cut
    ? 'Cut away front half: on. Showing only the cloud behind a plane through the nucleus, parallel to the screen, at double brightness. Click to show the whole atom. (c)'
    : 'Cut away front half: show only the cloud behind a plane through the nucleus, parallel to the screen (at double brightness). Rotate to see the depth structure. (c)');
  const xray = state.color === 'blend';
  set($('#v-xray'), xray, xray
    ? 'X-ray: on. Mixing the colors of every orbital detected along each line of sight. Click to show only the nearest detection, like an opaque surface. (n)'
    : 'X-ray: see through the cloud, mixing the colors of every orbital detected along each line of sight. Off shows only the nearest detection, like an opaque surface. (n)');
  // Momentum lines draw the nearest detection, so they need X-ray off.
  const mom = $('#v-momentum'), momOn = !!state.streaks && !xray;
  const momWhat = 'Draws each detection as a short line along a momentum the electron could have there (from its local momentum spread, the Wigner function). No arrowheads: +p and −p are equally likely. (m)';
  mom.disabled = xray;
  set(mom, momOn, xray ? `Momentum lines need X-ray off (they draw the nearest detection). ${momWhat}`
    : `Momentum lines: ${momOn ? 'on. Click for detection dots.' : 'off. Click to show them.'} ${momWhat}`);
  const white = state.mode === 'white';
  set($('#v-bg'), white, white
    ? 'Background: white, the exact negative of the dark image (hues rotated 180°), for print and bright rooms. Click for dark.'
    : 'Background: dark. Click for white, the exact negative of the dark image (hues rotated 180°), for print and bright rooms.');
  const res = $('#v-res');
  res.toggleAttribute('data-auto', state.resMode === 'auto');
  if (state.resMode !== 'auto') res.dataset.k = state.resMode === 'half' ? '2' : '1';
  res.title = `Resolution — ${RES_TEXT[state.resMode]}. Click for ${capital(RES_NEXT[state.resMode])}.`;
  res.setAttribute('aria-label', `Resolution: ${state.resMode}`);

  const play = $('#v-play');
  play.classList.toggle('on', state.paused);       // on: show the play glyph
  play.setAttribute('aria-label', state.paused ? 'Play' : 'Pause');
  play.title = state.paused ? 'Play (space)' : 'Pause (space)';
  $('#v-step').disabled = !state.paused;
  $('#v-step').title = state.paused ? 'Step: draw one new frame' : 'Step: draw one new frame (pause first)';
}

// Exposure slider is logarithmic: value in [0, 100] -> density in [0.01, 3].
export function sliderToDensity(v) { return 0.01 * Math.pow(300, v / 100); }
export function densityToSlider(d) { return 100 * Math.log(d / 0.01) / Math.log(300); }

export function syncControls(state) {
  $('#exposure').value = densityToSlider(state.density);
  $('#exposure-val').textContent = state.density.toFixed(state.density < 0.1 ? 3 : 2);
  $('#gamma').value = state.gamma;
  $('#gamma-val').textContent = state.gamma.toFixed(2);
  $('#equalize').checked = state.equalize;
  $('#fixed-scale').checked = state.fixedScale;
  $('#cut').checked = state.cut;
  $('#exposure').title = state.equalize
    ? 'Peak expected detections per pixel = exposure x 20'
    : 'Mean detections per pixel per frame (if the whole atom were in view)';
  for (const r of document.querySelectorAll('input[name=colormode]')) r.checked = r.value === state.color;
  $('#scheme').value = state.scheme;
  const key = paletteKey(state.scheme);
  $('#palette-key').replaceChildren(...key);
  $('#palette-key').hidden = key.length === 0;
  $('#palette-note').hidden = !(state.color !== 'nearest' && NEAREST_ONLY_SCHEMES.has(state.scheme));
  // Momentum lines exist only in nearest color.
  const nearest = state.color === 'nearest';
  for (const r of document.querySelectorAll('input[name=streakmode]')) {
    r.checked = r.value === (state.streaks || 'off');
    r.disabled = !nearest;
  }
  $('#streak-row').classList.toggle('disabled', !nearest);
  // Depth fog likewise (a blended pixel has no single depth).
  $('#fog').checked = state.fogOn;
  $('#fog').disabled = !nearest;
  $('#fog-strength').value = state.fogStrength;
  $('#fog-strength').disabled = !nearest || !state.fogOn;
  $('#fog-val').textContent = state.fogStrength.toFixed(2);
  $('#fog-row').classList.toggle('disabled', !nearest);
  $('#streak-note').hidden = !(nearest && state.streaks);
  for (const r of document.querySelectorAll('input[name=bgmode]')) r.checked = r.value === state.mode;
  for (const r of document.querySelectorAll('input[name=resmode]')) r.checked = r.value === state.resMode;
  $('#pause').textContent = state.paused ? 'Play' : 'Pause';
  $('#step').disabled = !state.paused;
  $('#debug-seed').checked = state.debugSeed;
  $('#show-overlay').checked = state.overlay;
  document.body.classList.toggle('mode-white', state.mode === 'white');
  syncViewControls(state);
  syncPaletteControl(state);
}

export function updateTable(app) {
  const atoms = atomsOf(app.state);
  const [A, B] = atoms;
  const cells = [...document.querySelectorAll('#ptable .pt-cell')];
  // Collapsed: the rows of the selected atoms in full, plus thin "peek"
  // slivers of their neighbouring rows (in table order: periods, then the
  // f-block row), hinting that there is a whole table to expand.
  const layout = app.tableCollapsed
    ? new Map(collapsedRows(cells.map(c => +c.dataset.row), atoms.map(tableRow)).map(r => [r.row, r]))
    : null;
  for (const c of cells) {
    const z = +c.dataset.z;
    c.classList.toggle('active', z === A.z);
    c.classList.toggle('second', !!B && z === B.z);
    if (B && (z === A.z || z === B.z)) c.dataset.badge = z === A.z ? 'A' : 'B';
    else delete c.dataset.badge;
    const row = +c.dataset.row;
    const info = layout?.get(row);
    const peek = !!info?.peek;
    c.classList.toggle('peek', peek);
    c.hidden = !!layout && !info;
    if (c.tagName === 'BUTTON') c.tabIndex = peek ? -1 : 0;
    if (peek) c.title = 'Show the whole periodic table';
    else if (c.dataset.title) c.title = c.dataset.title;
    c.style.gridColumn = c.dataset.col;
    c.style.gridRow = layout ? (info ? info.gridRow : 1) : row;
  }
  const t = $('#ptable-toggle');
  t.textContent = app.tableCollapsed ? '▴' : '▾';     // the table sits below the view: it opens upward
  t.title = app.tableCollapsed ? 'Show the whole periodic table' : 'Collapse to the current row';
  t.setAttribute('aria-expanded', String(!app.tableCollapsed));
  $('#ptable').classList.toggle('collapsed', app.tableCollapsed);
  $('#ptable').classList.toggle('picking', !!app.pickingSecond);
  $('#pick-hint').hidden = !app.pickingSecond;
}

export function updateElement(app) {
  const { state } = app;
  const atoms = atomsOf(state);
  const [A, B] = atoms;
  updateTable(app);
  renderCard(app, A, B);
  renderLegend(app, atoms);
  renderNotes(atoms);
  syncOrbitalControls(app);
  syncAtomNav(app);
}

// ------------------------------------------------------------ element card
// One atom: the tile and its data, with prev/next and Compare (⇄) buttons.
// Two atoms: both tiles (A, B) with swap / remove, and a two-column table.
function renderCard(app, A, B) {
  const card = $('#element-card');
  card.classList.toggle('cmp', !!B);
  const steppers = [
    stepButton('‹', `${B ? 'A: p' : 'P'}revious element (←)`, -1, stepElement(A.z, -1, B?.z), app),
    stepButton('›', `${B ? 'A: n' : 'N'}ext element (→)`, +1, stepElement(A.z, +1, B?.z), app),
  ];
  if (!B) {
    const cmp = h('button', { class: 'step' + (app.pickingSecond ? ' on' : ''),
      title: 'Compare with another element: then tap it in the periodic table ' +
        '(or shift-click / long-press an element)', 'aria-pressed': String(!!app.pickingSecond),
      onclick: () => app.togglePicking() }, '⇄');
    card.replaceChildren(
      tileCanvas(A),
      h('div', { class: 'card-info' },
        h('div', { class: 'card-name-row' },
          h('div', { class: 'card-name' }, A.name),
          h('span', { class: 'stepper' }, ...steppers, cmp)),
        h('div', { class: 'card-cat' }, A.category),
        infoRow('Configuration', A.configShort, A.config),
        infoRow('Period / Group', periodGroup(A)),
        infoRow('Electronegativity', en(A)),
        infoRow('1st ionization', `${A.ionizationEnergy.toFixed(3)} eV`),
        infoRow('Atomic radius', `${A.atomicRadius.toFixed(0)} pm`, RADIUS_TITLE)),
    );
    return;
  }
  const side = (el, badge) => h('div', { class: 'cmp-atom' },
    h('span', { class: 'badge' }, badge), tileCanvas(el, 0.6),
    h('div', { class: 'cmp-name' }, el.name), h('div', { class: 'card-cat' }, el.category));
  const row = (k, a, b, titleA, titleB) => h('tr', {},
    h('th', {}, k), h('td', { title: titleA || '' }, a), h('td', { title: titleB || '' }, b));
  card.replaceChildren(
    h('div', { class: 'cmp-head' },
      side(A, 'A'), side(B, 'B'),
      h('span', { class: 'stepper cmp-actions' }, ...steppers,
        h('button', { class: 'step', title: 'Swap A and B', onclick: () => app.swapAtoms() }, '⇆'),
        h('button', { class: 'step', title: 'Stop comparing (Esc)', onclick: () => app.clearSecond() }, '×'))),
    h('table', { class: 'cmp-table' },
      h('thead', {}, h('tr', {}, h('th', {}), h('th', {}, `A · ${A.symbol}`), h('th', {}, `B · ${B.symbol}`))),
      h('tbody', {},
        row('Configuration', A.configShort, B.configShort, A.config, B.config),
        row('Period / Group', periodGroup(A), periodGroup(B)),
        row('Electronegativity', en(A), en(B)),
        row('1st ionization', `${A.ionizationEnergy.toFixed(3)} eV`, `${B.ionizationEnergy.toFixed(3)} eV`),
        row('Atomic radius', `${A.atomicRadius.toFixed(0)} pm`, `${B.atomicRadius.toFixed(0)} pm`, RADIUS_TITLE, RADIUS_TITLE))),
  );
}

function tileCanvas(el, scale = 1) {
  const c = h('canvas', { class: 'card-symbol', role: 'img',
    'aria-label': `${el.name}, atomic number ${el.z}, mass ${el.mass}` });
  renderTileCanvas(c, el, scale);
  return c;
}
export const periodGroup = el => `${el.period} / ${el.group ?? 'f-block'}`;
export const RADIUS_TITLE = 'Rahm atomic radius: where the free atom\'s electron density falls to ' +
  '0.001 e/bohr³ (Rahm, Hoffmann & Ashcroft 2016)';
export const en = el => (el.electronegativity == null ? '—' : el.electronegativity.toFixed(2));

// ------------------------------------------------------------ orbital legend
// The union of the selected atoms' subshells, grouped by shell (n). Shell
// rows collapse; p/d/f rows expand to single orbitals. Visibility is shared:
// hiding an orbital hides it in every pane. With two atoms the numeric
// columns are per atom (electrons and r_rms for A and for B).
function renderLegend(app, atoms) {
  const { state } = app;
  const cmp = atoms.length > 1;
  const [A, B] = atoms;
  $('#legend thead').replaceChildren(cmp
    ? h('tr', {}, h('th', {}), h('th', {}), h('th', {}, 'Subshell'),
      h('th', { class: 'num' }, `e⁻ ${A.symbol}`), h('th', { class: 'num' }, `e⁻ ${B.symbol}`),
      h('th', { class: 'num', html: `r<sub>rms</sub> ${A.symbol}` }), h('th', { class: 'num', html: `r<sub>rms</sub> ${B.symbol}` }))
    : h('tr', {}, h('th', {}), h('th', {}), h('th', {}, 'Subshell'), h('th', {}, 'e⁻'),
      h('th', { class: 'num', html: 'Z<sub>eff</sub>' }),
      h('th', { class: 'num', title: 'RMS radius √⟨r²⟩', html: 'r<sub>rms</sub> pm' })));

  const occOf = (el, idx) => idx.reduce((a, i) => a + el.occupancy[i], 0);
  // Swatch color (depth-based chroma) from the first atom that has it.
  const owner = i => atoms.find(el => el.occupancy[i] > 0) || A;
  const checkbox = (title, idx, onChange) => {
    const occupied = idx.filter(i => occupiedAny(atoms, i));
    const vis = occupied.filter(i => state.visible[i]).length;
    const cb = h('input', { type: 'checkbox', title });
    cb.checked = occupied.length > 0 && vis === occupied.length;
    cb.indeterminate = vis > 0 && vis < occupied.length;
    cb.disabled = occupied.length === 0;
    cb.addEventListener('change', () => onChange(cb.checked));
    return cb;
  };

  const rows = [];
  const shown = SUBSHELLS.filter(x => x.period <= Math.max(2, maxPeriod(atoms)));
  for (const n of [...new Set(shown.map(x => x.n))].sort((a, b) => a - b)) {
    const shells = shown.filter(x => x.n === n);
    const idxAll = shells.flatMap(sh => orbitalsOf(sh.id));
    const totals = atoms.map(el => occOf(el, idxAll));
    const any = totals.some(t => t > 0);
    const openShell = app.expandedShells.has(n);
    const scb = checkbox(`Show / hide shell n = ${n}`, idxAll, on => app.setVisibleMany(idxAll, on));
    const label = h('td', { class: 'orb-label', colspan: '2' },
      h('button', { class: 'caret', title: openShell ? 'Collapse shell' : 'Show subshells',
        'aria-expanded': String(openShell), onclick: () => app.toggleShell(n) }, openShell ? '▾' : '▸'),
      `n = ${n}`, h('span', { class: 'shell-letter' }, ` ${SHELL_LETTER[n]}`));
    rows.push(h('tr', { class: 'shell' + (any ? '' : ' empty') },
      h('td', {}, scb), label,
      ...(cmp
        ? [h('td', { class: 'num' }, totals[0] ? String(totals[0]) : '—'),
          h('td', { class: 'num' }, totals[1] ? String(totals[1]) : '—'), h('td', {}), h('td', {})]
        : [h('td', { class: 'num' }, totals[0] ? String(totals[0]) : '—'), h('td', {}), h('td', {})])));
    if (!openShell) continue;

    for (const sh of shells) {
      const idx = orbitalsOf(sh.id);
      const occs = atoms.map(el => occOf(el, idx));
      const any = occs.some(o => o > 0);
      const cb = checkbox('Show / hide this subshell', idx, on => app.setVisibleMany(idx, on));
      const expandable = sh.l > 0 && any;
      const open = expandable && app.expanded.has(sh.id);
      const caret = expandable
        ? h('button', { class: 'caret', title: open ? 'Collapse' : 'Show individual orbitals',
            'aria-expanded': String(open), onclick: () => app.toggleExpanded(sh.id) }, open ? '▾' : '▸')
        : h('span', { class: 'caret' });
      const cap = CAPACITY[sh.l];
      const numbers = cmp
        ? [h('td', { class: 'num' }, occs[0] ? String(occs[0]) : '—'),
          h('td', { class: 'num' }, occs[1] ? String(occs[1]) : '—'),
          h('td', { class: 'num' }, rmsPm(A, sh)), h('td', { class: 'num' }, rmsPm(B, sh))]
        : [h('td', { class: 'num' }, occs[0] ? `${occs[0]}/${cap}` : '—'),
          h('td', { class: 'num' }, occs[0] ? A.zeffBySubshell[sh.id].toFixed(3) : ''),
          h('td', { class: 'num' }, rmsPm(A, sh))];
      rows.push(h('tr', { class: 'sub' + (any ? '' : ' empty') },
        h('td', {}, cb),
        h('td', { class: 'swatches' }, ...idx.map(i =>
          h('span', { class: 'swatch', style: `background:${orbitalCss(ORBITALS[i], owner(i), app.state.scheme)}` }))),
        h('td', { class: 'orb-label' }, caret, sh.id), ...numbers));

      if (open) {
        for (const i of idx) {
          const o = ORBITALS[i];
          const pips = el => (el.occupancy[i] === 0 ? '—' : (el.occupancy[i] === 2 ? '↑↓' : '↑'));
          const ocb = checkbox('Show / hide this orbital', [i], on => app.setVisible(i, on));
          rows.push(h('tr', { class: 'child' + (occupiedAny(atoms, i) ? '' : ' empty') },
            h('td', {}, ocb),
            h('td', { class: 'swatches' }, h('span', { class: 'swatch', style: `background:${orbitalCss(o, owner(i), app.state.scheme)}` })),
            h('td', { class: 'orb-label', html: o.label }),
            ...(cmp
              ? [h('td', { class: 'pips num' }, pips(A)), h('td', { class: 'pips num' }, pips(B)), h('td', {}), h('td', {})]
              : [h('td', { class: 'pips' }, pips(A)), h('td', {}), h('td', {})])));
        }
      }
    }
  }
  $('#legend tbody').replaceChildren(...rows);
}

// RMS radius of a subshell in pm ('' if the atom has no such electrons).
export function rmsPm(el, sh) {
  const z = el.zeffBySubshell[sh.id];
  return el.subshells[sh.id] ? (Math.sqrt(meanR2(sh.n, sh.l, z)) * BOHR_PM).toFixed(0) : '';
}

function renderNotes(atoms) {
  const notes = modelNotes(atoms);
  syncInfo(notes);
  const note = $('#fill-note');
  note.hidden = notes.length === 0;
  note.textContent = notes.join(' ');
}

// Model caveats for these atoms, as sentences. Partly filled p/d/f
// subshells: which orbitals hold the electrons is one of several equivalent
// (degenerate) choices; say which convention is shown.
export function modelNotes(atoms) {
  const HUND_ORDER = { 1: 'p: x, y, z', 2: 'd: xy, yz, xz, x²−y², z²',
    3: 'f: z³, xz², yz², xyz, z(x²−y²), x(x²−3y²), y(3x²−y²)' };
  const notes = [];
  const partial = [];
  for (const el of atoms) {
    for (const sh of SUBSHELLS) {
      const c = el.subshells[sh.id] || 0;
      if (sh.l > 0 && c > 0 && c < CAPACITY[sh.l]) partial.push({ el, sh });
    }
  }
  if (partial.length) {
    const names = partial.map(({ el, sh }) => (atoms.length > 1 ? `${el.symbol} ${sh.id}` : sh.id));
    const order = [...new Set(partial.map(({ sh }) => HUND_ORDER[sh.l]))].join('; ');
    notes.push(`Partly filled ${names.join(', ')}: shown is one of several ` +
      `equivalent fillings (Hund's rule in the order ${order}).`);
  }
  if (atoms.some(el => el.z >= 55)) {
    notes.push('Non-relativistic hydrogen-like model: relativistic contraction / expansion of ' +
      'heavy-atom orbitals (e.g. 6s, 5d) is not included.');
  }
  return notes;
}

// Panel ‹ ›: step atom A (as ← → do), past B.
function stepButton(label, title, dir, z, app) {
  const b = h('button', { class: 'step', title, 'aria-label': title }, label);
  if (!z) b.disabled = true;
  else b.addEventListener('click', () => app.stepAtom(0, dir));
  return b;
}

function infoRow(k, v, title) {
  const val = h('span', { class: 'v' }, v);
  if (title) val.title = title;
  return h('div', { class: 'info-row' }, h('span', { class: 'k' }, k), val);
}

// Frame rate and render resolution, under the Resolution selector.
export function updatePerf(fps, renderK = 1, paused = false) {
  const res = renderK > 1 ? `1/${renderK} resolution` : 'full resolution';
  const perf = (paused ? 'paused' : `${fps.toFixed(0)} fps`) + ` · ${res}`;
  $('#perf').textContent = perf;
  syncPerf(perf);
  // The resolution icon shows what is drawn (Auto may have dropped to half).
  const v = $('#v-res'), k = String(renderK > 1 ? 2 : 1);
  if (v.dataset.k !== k) v.dataset.k = k;
}

// ------------------------------------------------------------ overlay
// Fill text with a halo in the background color so labels stay legible
// over the atomic-radius ring and the speckle.
function haloText(ctx, text, x, y, halo, width) {
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.strokeStyle = halo;
  ctx.lineWidth = width;
  ctx.strokeText(text, x, y);
  ctx.restore();
  ctx.fillText(text, x, y);
}

// views: [{ element, geo }] with geo.rect in device px, GL origin
// (bottom-left), from renderer.renderViews. Each pane gets its own atomic-radius
// ring, element tile and scale bar; the axes marker (shared orientation) is
// drawn once, and two panes are separated by a thin divider.
// `scale`: device pixels per CSS pixel. Defaults to the canvas' on-screen
// ratio; give it for canvases that are not in the page (video frames).
// The scale bar sits top-right, under the radius label (overlaylayout.js).
export function drawOverlay(canvas, state, views, scale = null) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width, hgt = canvas.height;
  ctx.clearRect(0, 0, w, hgt);
  if (!state.overlay) return;
  const dpr = scale ?? (w / canvas.clientWidth || 1);
  const cssWidth = w / dpr;
  const fg = state.mode === 'white' ? 'rgba(0,0,0,0.55)' : 'rgba(255,255,255,0.55)';
  const halo = state.mode === 'white' ? 'rgba(255,255,255,0.9)' : 'rgba(0,0,0,0.9)';
  const hw = 4 * dpr;

  // Canvas text/line state persists between frames, so isolate this draw
  // and start from known settings.
  ctx.save();
  // The scale is shared between panes, so only the last pane (bottom-right
  // of the canvas) draws a scale bar.
  // Each pane's ring, labels and tile are clipped to the pane, so a ring
  // larger than its pane (zoomed in, or sized for the bigger atom) never
  // spills into the neighbouring pane.
  const tr = topRightPane(views.map(v => v.geo.rect));    // the scale bar goes there, under the radius label
  views.forEach(({ element, geo }, i) => {
    const r = geo.rect;
    const box = { left: r.x, top: hgt - r.y - r.h, w: r.w, h: r.h };
    ctx.save();
    ctx.beginPath();
    ctx.rect(box.left, box.top, box.w, box.h);
    ctx.clip();
    drawPane(ctx, state, element, geo, box,
      { dpr, fg, halo, hw, badge: views.length > 1 ? 'AB'[i] : null,
        scaleBar: i === tr });
    ctx.restore();
  });

  // Divider between two panes.
  if (views.length > 1) {
    const r = views[1].geo.rect;
    ctx.strokeStyle = fg;
    ctx.lineWidth = 1 * dpr;
    ctx.beginPath();
    if (r.x > 0) { ctx.moveTo(r.x + 0.5, 0); ctx.lineTo(r.x + 0.5, hgt); }
    else { const yTop = hgt - r.h; ctx.moveTo(0, yTop + 0.5); ctx.lineTo(w, yTop + 0.5); }
    ctx.stroke();
  }

  // Axes gizmo (atom frame axes projected to the screen), bottom-left.
  const k = paneK(cssWidth);
  const m = qToMat3(state.orientation);   // atom -> view
  const gx = 50 * k * dpr, gy = hgt - 50 * k * dpr, gl = 34 * k * dpr;
  ctx.font = `${12 * dpr}px system-ui, sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  const axes = [0, 1, 2]
    .map(a => ({ a, v: [m[0][a], m[1][a], m[2][a]] }))
    .sort((p, q) => p.v[2] - q.v[2]);      // draw back-to-front
  for (const { a, v } of axes) {
    const o = ORBITALS.find(orb => orb.subshell === '2p' && orb.axis === a);
    ctx.strokeStyle = ctx.fillStyle = hslCss(o.hue, 90, state.mode === 'white' ? 40 : 60);
    ctx.lineWidth = 2 * dpr;
    ctx.beginPath();
    ctx.moveTo(gx, gy);
    ctx.lineTo(gx + v[0] * gl, gy - v[1] * gl);
    ctx.stroke();
    ctx.fillText('xyz'[a], gx + v[0] * (gl + 9 * dpr) - 3 * dpr, gy - v[1] * (gl + 9 * dpr) + 4 * dpr);
  }
  ctx.restore();
}

// One pane: atomic-radius ring, scale bar and element tile within `box`
// (device px, top-left origin).
function drawPane(ctx, state, el, geo, box, { dpr, fg, halo, hw, scaleBar = true, badge = null }) {
  const pxPerBohr = box.h / (2 * geo.halfExtent[1]);
  const cx = box.left + box.w / 2, cy = box.top + box.h / 2;
  // Compact overlay on narrow panes (phones in portrait, split views).
  const k = paneK(box.w / dpr);           // tile and margins
  const compact = k < 1;
  const kt = compact ? 0.8 : 1;           // label text

  ctx.font = `${12 * dpr}px system-ui, sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.lineWidth = 1 * dpr;

  // Ring at the element's Rahm atomic radius (free-atom density 0.001
  // e/bohr^3); the view itself is still sized to fit the model's cloud.
  const r = (el.atomicRadius / BOHR_PM) * pxPerBohr;
  ctx.strokeStyle = fg;
  ctx.setLineDash([6 * dpr, 6 * dpr]);
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, 2 * Math.PI);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = fg;
  haloText(ctx, `${Math.round(el.atomicRadius)} pm`, cx + r * 0.707 + 4 * dpr, cy - r * 0.707 - 4 * dpr, halo, hw);

  // Scale bar: 1 Å, or 1 a0 if that is too long; top-right, under the
  // radius label (overlaylayout.js).
  if (scaleBar) drawScaleBar(ctx, box, pxPerBohr, k, { dpr, fg, halo, hw });
  drawPaneLabel(ctx, state, el, box, k, kt, { dpr, fg, halo, hw, badge, compact });

  // An atom with none of the shown orbitals occupied draws nothing: say so,
  // rather than leave an empty pane that looks broken.
  const visible = state.preview ?? state.visible;
  if (visible && !el.occupancy.some((c, i) => c > 0 && visible[i])) {
    ctx.font = `${13 * kt * dpr}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = fg;
    haloText(ctx, `${el.name} has no electrons in the orbitals shown`, cx, cy, halo, hw);
  }
}

function drawScaleBar(ctx, box, pxPerBohr, k, { dpr, fg, halo, hw }) {
  let len = 100 / BOHR_PM, label = '1 Å';
  if (len * pxPerBohr > box.w * 0.3) { len = 1; label = '1 a₀'; }
  const bx = box.left + box.w - 12 * dpr - len * pxPerBohr;
  const by = box.top + scaleBarY(k) * dpr;
  ctx.strokeStyle = ctx.fillStyle = fg;
  ctx.lineWidth = 2 * dpr;
  ctx.beginPath();
  ctx.moveTo(bx, by); ctx.lineTo(bx + len * pxPerBohr, by);
  ctx.moveTo(bx, by - 4 * dpr); ctx.lineTo(bx, by + 4 * dpr);
  ctx.moveTo(bx + len * pxPerBohr, by - 4 * dpr); ctx.lineTo(bx + len * pxPerBohr, by + 4 * dpr);
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  haloText(ctx, label, bx + (len * pxPerBohr) / 2, by - 7 * dpr, halo, hw);   // centred above the bar
}

// Element tile (same rendering as the side-panel card) with name, category
// and configuration beside it, top-left of the pane.
function drawPaneLabel(ctx, state, el, box, k, kt, { dpr, fg, halo, hw, badge, compact }) {
  const tx = box.left + 16 * k * dpr, ty = box.top + 16 * k * dpr;
  drawElementTile(ctx, el, tx, ty, k * dpr);
  if (badge) {                              // A / B, matching the periodic table
    const r = 9 * k * dpr, bx = tx + TILE_W * k * dpr, by = ty;
    ctx.beginPath();
    ctx.arc(bx, by, r, 0, 2 * Math.PI);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.fillStyle = '#111';
    ctx.font = `700 ${11 * k * dpr}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(badge, bx, by + 0.5 * dpr);
  }
  const lx = tx + (TILE_W * k + 10) * dpr;
  ctx.fillStyle = state.mode === 'white' ? 'rgba(0,0,0,0.8)' : 'rgba(255,255,255,0.85)';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = `600 ${18 * kt * dpr}px system-ui, sans-serif`;
  haloText(ctx, el.name, lx, ty + 4 * kt * dpr, halo, hw);
  ctx.fillStyle = fg;
  ctx.font = `${12 * kt * dpr}px system-ui, sans-serif`;
  haloText(ctx, el.category, lx, ty + 28 * kt * dpr, halo, hw);
  haloText(ctx, el.configShort, lx, ty + 46 * kt * dpr, halo, hw);

  // Rahm atomic radius of this pane's atom: top-right of the pane, or (on
  // compact panes, where it would collide with the name) a fourth line
  // under the configuration.
  const pm = Math.round(el.atomicRadius), a0 = (el.atomicRadius / BOHR_PM).toFixed(2);
  ctx.fillStyle = state.mode === 'white' ? 'rgba(0,0,0,0.6)' : 'rgba(255,255,255,0.6)';
  if (compact) {
    ctx.font = `${10 * dpr}px ui-monospace, monospace`;
    haloText(ctx, `Rahm radius ${pm} pm`, lx, ty + 64 * kt * dpr, halo, hw);
  } else {
    ctx.font = `${12 * dpr}px ui-monospace, monospace`;
    ctx.textAlign = 'right';
    haloText(ctx, `Rahm atomic radius = ${pm} pm (${a0} a₀)`, box.left + box.w - 12 * dpr, box.top + 10 * dpr, halo, hw);
  }

  // The eye's details: period / group, electronegativity and first
  // ionization energy, beside the tile (or under the steppers, compact).
  if (state.details) {
    const d = detailLines(k);
    const x = compact ? tx : lx;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = `${12 * kt * dpr}px system-ui, sans-serif`;
    ctx.fillStyle = fg;
    [`Period / group ${periodGroup(el)}`, `χ ${en(el)} · IE ${el.ionizationEnergy.toFixed(2)} eV`]
      .forEach((line, n) => haloText(ctx, line, x, box.top + (d.top + n * d.pitch) * dpr, halo, hw));
  }
}

// Depth fog on the view: a value button whose slider starts at Off. It needs
// nearest color (a blended pixel has no single depth), so under X-ray it is
// disabled and says why.
function syncFogControl(state) {
  const on = state.fogOn, s = state.fogStrength, nearest = state.color === 'nearest';
  const text = on ? s.toFixed(2) : 'off';
  $('#v-fog').value = on ? strengthToFog(s) : 0;
  $('#v-fog-val').textContent = text;
  $('#v-fog-cap').textContent = text;
  const { curve, fill } = fogCurve(on ? s : 0);
  $('#v-fog-curve').setAttribute('d', curve);
  $('#v-fog-fill').setAttribute('d', fill);
  const what = 'dims each detection by how far it lies behind the front of the atom (or the cut plane), ' +
    'falling off with depth squared: a depth cue, not physics.';
  const btn = $('#v-fog-btn');
  btn.disabled = !nearest;
  if (!nearest) popovers.fog?.close();
  btn.title = nearest
    ? `Depth fog ${text}: ${what} Hover or click to adjust; the far left is off. (f)`
    : `Depth fog needs X-ray off: a blended pixel has no single depth. It ${what} (f turns X-ray off and fog on.)`;
  btn.setAttribute('aria-label', `Depth fog ${text}`);
  $('#v-fog-slider').title = `Depth fog: ${what} The far left is off. Double-click the name to turn it off.`;
}
