// Element steppers on the view (#vnav-a, #vnav-b; STYLE.md): ‹ › under each
// pane's element tile step that pane's atom (A or B) on its own, past the
// other atom so a pair stays a pair. After A's: with one atom, Compare
// (then tap an element in the table); with two, ⇆ swaps them and × goes
// back to one. The tile is drawn by the overlay (drawPaneLabel in
// ui.js); placeAtomNav puts the buttons under it whenever the overlay is
// drawn.

import { stepElement, elementByZ } from './elements.js';
import { TILE_W, TILE_H } from './tile.js';

const $ = sel => document.querySelector(sel);
const ICON = {
  prev: '<path d="M10.5 2.5 5 8l5.5 5.5"/>',
  next: '<path d="M5.5 2.5 11 8l-5.5 5.5"/>',
  swap: '<path d="M2.5 5h10.5M10.5 2.2 13.3 5l-2.8 2.8M13.5 11H3M5.5 8.2 2.7 11l2.8 2.8"/>',
  // A tile and a dashed one, as the periodic table marks atom B.
  compare: '<rect x="1.5" y="3.5" width="6" height="9" rx="1.2" fill="currentColor" stroke="none"/>' +
    '<rect x="9" y="3.5" width="5.5" height="9" rx="1.2" stroke-width="1.5" stroke-dasharray="2 1.6"/>',
  close: '<path d="M4 4l8 8M12 4l-8 8"/>',
};
const icon = path => '<svg class="v-ico" aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" ' +
  `fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;
const NAVS = ['#vnav-a', '#vnav-b'];

export function buildAtomNav(app) {
  NAVS.forEach((sel, i) => {
    const nav = $(sel);
    const button = (cls, path, onclick) => {
      const b = document.createElement('button');
      b.className = `vt ${cls}`;
      b.innerHTML = icon(path);
      b.addEventListener('click', onclick);
      return b;
    };
    nav.append(
      button('vnav-prev', ICON.prev, () => app.stepAtom(i, -1)),
      button('vnav-next', ICON.next, () => app.stepAtom(i, +1)));
    if (i === 0) {
      nav.append(
        button('vnav-swap', ICON.swap, () => app.swapAtoms()),
        button('vnav-close', ICON.close, () => app.clearSecond()),
        button('vnav-compare', ICON.compare, () => app.togglePicking()));
    }
  });
}

/** After the atoms change: which steps exist, and their tooltips. */
export function syncAtomNav(app) {
  const A = app.state.element, B = app.state.second;
  [[A, B], [B, A]].forEach(([el, other], i) => {
    const nav = $(NAVS[i]);
    nav.hidden = !el;
    if (!el) return;
    const who = B ? `${'AB'[i]}: ` : '';
    for (const [cls, dir, word, key] of [['prev', -1, 'Previous', '←'], ['next', +1, 'Next', '→']]) {
      const b = nav.querySelector(`.vnav-${cls}`);
      const z = stepElement(el.z, dir, other?.z);
      b.disabled = !z;
      b.title = z
        ? `${who}${word} element: ${elementByZ(z).name}${i === 0 ? ` (${key})` : ''}`
        : `${who}no ${word.toLowerCase()} element to show`;
      b.setAttribute('aria-label', b.title);
    }
  });
  const label = (b, title) => { b.title = title; b.setAttribute('aria-label', title.replace(/ \(.*\)$/, '')); };
  const swap = $('#vnav-a .vnav-swap'), close = $('#vnav-a .vnav-close'), cmp = $('#vnav-a .vnav-compare');
  swap.hidden = close.hidden = !B;
  cmp.hidden = !!B;
  label(swap, 'Swap A and B');
  label(close, 'Stop comparing: back to one atom (Esc)');
  const picking = !!app.pickingSecond;
  cmp.setAttribute('aria-pressed', String(picking));
  cmp.classList.toggle('on', picking);
  label(cmp, picking
    ? 'Compare: now tap an element in the periodic table to show it beside this one (Esc cancels)'
    : 'Compare with another element: click, then tap one in the periodic table (or shift-click / long-press it there)');
}

/**
 * Where each pane's steppers go: under its tile, as drawOverlay /
 * drawPaneLabel draw it, as fractions of the canvas ({ x, y, w }: left,
 * top of the gap below the tile, width). rects: the panes (canvas pixels,
 * y up); canvas: { width, height } in pixels, { clientWidth } in CSS
 * pixels (the overlay's scale, as drawn). Placed in % of the view, the
 * buttons follow the canvas even when the browser scales it before the
 * next redraw (a resize while paused).
 */
export function navSpots(rects, canvas) {
  const dpr = canvas.width / canvas.clientWidth || 1;
  return rects.map(r => {
    const k = r.w / dpr < 520 ? 0.7 : 1;    // drawPane's compact overlay
    return {
      x: (r.x + 16 * k * dpr) / canvas.width,
      y: (canvas.height - r.y - r.h + (16 + TILE_H) * k * dpr) / canvas.height,
      w: (TILE_W * k * dpr) / canvas.width,
    };
  });
}

let placed = '';
/** Put the steppers under the tiles (views: the overlay's panes). Hidden with the overlay. */
export function placeAtomNav(views, canvas, shown) {
  if (!canvas.clientWidth) return;
  const spots = navSpots(views.map(v => v.geo.rect), canvas);
  const key = `${shown}|${JSON.stringify(spots)}`;
  if (key === placed) return;
  placed = key;
  const pc = f => `${(100 * f).toFixed(4)}%`;
  NAVS.forEach((sel, i) => {
    const nav = $(sel), s = spots[i];
    nav.classList.toggle('off', !shown || !s);
    if (!s) return;
    nav.style.left = pc(s.x);
    nav.style.top = `calc(${pc(s.y)} + 4px)`;
    nav.style.width = pc(s.w);
  });
}
