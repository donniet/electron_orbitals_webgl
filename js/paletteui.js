// Palette picker on the view (#v-palette in the bar; STYLE.md): one button
// showing the current palette's icon; clicking it opens every palette in a
// row above it. Hovering one previews it on the view (state.schemePreview,
// never the palette itself); clicking picks it (app.setScheme, the panel
// menu's setter). Phase and Momentum color the nearest detection, so
// picking them turns X-ray off, as the panel menu does.

import { COLOR_SCHEMES, NEAREST_ONLY_SCHEMES } from './orbitals.js';
import { paletteIcon } from './paletteicons.js';

const PREVIEW_MS = 150, UNPREVIEW_MS = 120;
const NAME = {
  shape: 'Shape', gray: 'Gray', subshell: 'Subshell', shell: 'Shell', valence: 'Valence',
  phase: 'Phase', momentum: 'Momentum',
};
const WHAT = {
  shape: 'hue shows each orbital\'s angular shape (p_x, p_y, p_z, …); inner shells paler.',
  gray: 'no hue: brightness only.',
  subshell: 'hue shows the subshell: s red, p blue, d green, f violet; inner shells paler.',
  shell: 'hue shows the shell n, in the radial chart\'s colors.',
  valence: 'inner (core) electrons blue, valence electrons amber.',
  phase: 'the sign of the wavefunction at each detection, red + and blue − (which lobe is + is a convention; the pattern is not).',
  momentum: 'the local RMS momentum at each detection, slow blue to fast amber.',
};
const NEAREST_NOTE = 'It colors the nearest detection, so it needs X-ray off.';

const $ = sel => document.querySelector(sel);
let shownIcon = '';

export function buildPaletteControl(app) {
  const btn = $('#v-palette'), pop = $('#v-palpop'), wrap = btn.parentElement;
  for (const s of COLOR_SCHEMES) {
    const b = document.createElement('button');
    b.className = 'vpal';
    b.dataset.scheme = s;
    b.setAttribute('aria-pressed', 'false');
    const label = document.createElement('span');
    label.textContent = NAME[s];
    b.append(paletteIcon(s, 30), label);
    pop.append(b);
  }
  let hovered = null, previewing = false, previewTimer = null, unpreviewTimer = null;
  // Keep the row on the stage: shift it if centring on the button would clip
  // it (again whenever it or the stage changes size: fonts loading, a phone
  // turning).
  const clamp = () => {
    if (pop.hidden) return;
    pop.style.marginLeft = '0px';
    const r = pop.getBoundingClientRect(), stage = $('#stage').getBoundingClientRect();
    const shift = Math.max(stage.left + 8 - r.left, 0) + Math.min(stage.right - 8 - r.right, 0);
    pop.style.marginLeft = `${shift}px`;
  };
  const ro = new ResizeObserver(clamp);
  ro.observe(pop);
  ro.observe($('#stage'));
  const open = on => {
    pop.hidden = !on;
    btn.setAttribute('aria-expanded', String(on));
    if (!on) { clearTimeout(previewTimer); previewing = false; hovered = null; app.previewScheme(null); return; }
    clamp();
  };
  btn.addEventListener('click', () => open(pop.hidden));
  pop.addEventListener('click', e => {
    const b = e.target.closest('.vpal');
    if (!b) return;
    app.setScheme(b.dataset.scheme);
    open(false);
  });
  pop.addEventListener('pointerover', e => {
    if (e.pointerType !== 'mouse') return;
    const b = e.target.closest('.vpal');
    if (!b || b === hovered) return;
    hovered = b;
    clearTimeout(previewTimer); clearTimeout(unpreviewTimer);
    const show = () => { if (hovered === b) { previewing = true; app.previewScheme(b.dataset.scheme); } };
    if (previewing) show(); else previewTimer = setTimeout(show, PREVIEW_MS);
  });
  pop.addEventListener('pointerout', e => {
    if (e.pointerType !== 'mouse') return;
    const b = e.target.closest('.vpal');
    if (!b || b !== hovered || (e.relatedTarget && b.contains(e.relatedTarget))) return;
    hovered = null;
    clearTimeout(previewTimer);
    unpreviewTimer = setTimeout(() => { if (!hovered) { previewing = false; app.previewScheme(null); } }, UNPREVIEW_MS);
  });
  // Close on a click elsewhere, or Esc (before the app's own Esc handling).
  document.addEventListener('pointerdown', e => { if (!pop.hidden && !wrap.contains(e.target)) open(false); });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !pop.hidden) { open(false); e.stopPropagation(); }
  }, true);
  if (new URLSearchParams(location.search).get('palettes') === 'open') requestAnimationFrame(() => open(true));
}

export function syncPaletteControl(state) {
  const btn = $('#v-palette');
  if (!btn) return;
  // Under X-ray a nearest-only palette falls back to Shape: show what is drawn.
  const fallback = state.color !== 'nearest' && NEAREST_ONLY_SCHEMES.has(state.scheme);
  const drawn = fallback ? 'shape' : state.scheme;
  if (shownIcon !== drawn) {
    btn.querySelector('.v-pal')?.remove();
    btn.append(paletteIcon(drawn, 22));
    shownIcon = drawn;
  }
  btn.title = `Palette: ${NAME[state.scheme]}, ${WHAT[state.scheme]}` +
    (fallback ? ` ${NEAREST_NOTE} With X-ray on, Shape is drawn.` : '') +
    ' Click to choose another; hover one to preview it.';
  btn.setAttribute('aria-label', `Palette: ${NAME[state.scheme]}`);
  for (const b of document.querySelectorAll('#v-palpop .vpal')) {
    const s = b.dataset.scheme;
    b.setAttribute('aria-pressed', String(s === state.scheme));
    b.title = `${NAME[s]}: ${WHAT[s]}` +
      (NEAREST_ONLY_SCHEMES.has(s) ? ` ${NEAREST_NOTE}${state.color !== 'nearest' ? ' Picking it turns X-ray off.' : ''}` : '');
  }
}
