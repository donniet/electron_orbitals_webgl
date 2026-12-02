// The page's UI: the periodic table, the controls on the view and in the dock
// (built here or in their own modules), keys, and the 2D overlay drawn over the
// WebGL canvas (labels, atomic-radius ring, axes, scale bar).

import { ELEMENTS, ORBITALS } from './elements.js';
import { SUBSHELLS, orbitalColor } from './orbitals.js';
import { atomsOf, collapsedRows, tableRow } from './selection.js';
import { qToMat3, meanR2, hslCss } from './math.js';
import { categoryClass, drawElementTile, TILE_W } from './tile.js';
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

  buildViewControls(app);
  buildOrbitalControls(app);
  buildPaletteControl(app);
  buildAtomNav(app);
  buildInfo();
  buildDetails(app);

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
// The controls on the view (#vbar) and in the tools dock (#vtools; see
// STYLE.md). syncControls() updates them from the state.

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

export function syncControls(state) {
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
  updateTable(app);
  syncInfo(modelNotes(atoms));
  syncOrbitalControls(app);
  syncAtomNav(app);
}

export const periodGroup = el => `${el.period} / ${el.group ?? 'f-block'}`;
export const en = el => (el.electronegativity == null ? '—' : el.electronegativity.toFixed(2));

// RMS radius of a subshell in pm ('' if the atom has no such electrons).
export function rmsPm(el, sh) {
  const z = el.zeffBySubshell[sh.id];
  return el.subshells[sh.id] ? (Math.sqrt(meanR2(sh.n, sh.l, z)) * BOHR_PM).toFixed(0) : '';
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

// Frame rate and render resolution: the eye's details (js/details.js).
export function updatePerf(fps, renderK = 1, paused = false) {
  const res = renderK > 1 ? `1/${renderK} resolution` : 'full resolution';
  const perf = (paused ? 'paused' : `${fps.toFixed(0)} fps`) + ` · ${res}`;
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
  // The scale is shared between panes, so one scale bar is drawn, in the
  // top-right pane (overlaylayout.js). Each pane's ring, labels and tile are clipped to the pane, so a ring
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

// Element tile (as on the print page) with name, category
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
