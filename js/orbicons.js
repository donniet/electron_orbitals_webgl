// Stippled orbital icons for the view's orbital controls: a fixed sample of
// dots from a hydrogen-like |ψ|² of each angular shape, seen from the app's
// default orientation (the start view), so the icon looks like the cloud.
// The view may rotate later; the axis label under an icon says which shape
// it is, and the axes gizmo shows the current frame.

import { ORBITALS } from './orbitals.js';
import { angularPoly, qToMat3, mat3MulVec } from './math.js';
import { defaultOrientation } from './view.js';

const NS = 'http://www.w3.org/2000/svg';
const ZERO = [0, 0, 0];
// Look, chosen on an icon sheet at 22 px in both themes (STYLE.md): dots
// and their radius (icon units), lobe peak radius and how sharply density
// falls off (|ψ|^(2·sharpen)), box scale, the s falloff, and the view:
// 'default' (the app's start orientation) or 'axes' (looking down z, x
// right; the textbook drawing, but p_z and d_z² are then seen end-on).
export const ICON_STYLE = { dots: 70, r: 0.65, reach: 0.68, sharpen: 2, scale: 9.6, sFall: 1.5, view: 'default' };

// One orbital of each angular shape (l, m), from the first subshell that has it.
const SHAPES = new Map();
for (const o of ORBITALS) {
  const key = `${o.l}:${o.m}`;
  if (!SHAPES.has(key)) SHAPES.set(key, o);
}

// Deterministic generator (mulberry32) so an icon never changes.
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash = s => [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261);

// Density |A(x) e^(-c r)|^(2·sharpen) in the unit ball: A is the orbital's
// angular polynomial (degree l), so lobes peak at r = l / c = reach.
// s: a plain falloff.
function density(o, x) {
  const r = Math.hypot(...x);
  const c = o.l === 0 ? ICON_STYLE.sFall : o.l / ICON_STYLE.reach;
  const a = o.l === 0 ? 1 : angularPoly(o, x, ZERO)[0];
  return Math.abs(a * Math.exp(-c * r)) ** (2 * ICON_STYLE.sharpen);
}

const DOTS = new Map();
/** Dots [x, y] in the 18-unit icon box for an angular shape. */
function dots(o, n = ICON_STYLE.dots) {
  const key = `${o.l}:${o.m}:${n}:${JSON.stringify(ICON_STYLE)}`;
  if (DOTS.has(key)) return DOTS.get(key);
  const R = ICON_STYLE.view === 'axes' ? [[1, 0, 0], [0, 1, 0], [0, 0, 1]] : qToMat3(defaultOrientation());
  const rand = rng(hash(key));
  // Envelope for rejection sampling: the density peaks where the lobes do,
  // on the sphere r = reach (s: at the centre); search it finely.
  let max = density(o, [0, 0, 0]);
  const rPeak = o.l === 0 ? 0 : ICON_STYLE.reach;
  for (let i = 0; i < 6000; i++) {                 // Fibonacci sphere directions
    const z = 1 - (2 * i + 1) / 6000, rho = Math.sqrt(1 - z * z), phi = i * 2.399963229728653;
    max = Math.max(max, density(o, [rPeak * rho * Math.cos(phi), rPeak * rho * Math.sin(phi), rPeak * z]));
  }
  const out = [];
  for (let tries = 0; out.length < n && tries < 400000; tries++) {
    const x = [rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1];
    if (Math.hypot(...x) > 1 || rand() * max * 1.05 > density(o, x)) continue;
    const v = mat3MulVec(R, x);                    // atom -> view (x right, y up)
    out.push([9 + ICON_STYLE.scale * v[0], 9 - ICON_STYLE.scale * v[1]]);
  }
  DOTS.set(key, out);
  return out;
}

/** The orbital (any shell) standing for shape key 'l:m' ('1:x', '2:z2', '0:'). */
export const shapeOrbital = key => SHAPES.get(key);

/** Family icons (s, p, d, f) use one familiar member. */
export const FAMILY_SHAPE = ['0:', '1:x', '2:xy', '3:xyz'];

/**
 * An SVG icon (size px, 18-unit view box) of an angular shape: key 'l:m'.
 * `core` draws a closed-shell core: a denser spherical stipple.
 */
export function orbitalIcon(key, size = 22, { core = false } = {}) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'v-ico vo-ico');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('viewBox', '0 0 18 18');
  const o = shapeOrbital(core ? '0:' : key);
  const g = document.createElementNS(NS, 'g');
  g.setAttribute('fill', 'currentColor');
  for (const [x, y] of dots(o, core ? Math.round(ICON_STYLE.dots * 1.5) : ICON_STYLE.dots)) {
    const c = document.createElementNS(NS, 'circle');
    c.setAttribute('cx', x.toFixed(2));
    c.setAttribute('cy', y.toFixed(2));
    c.setAttribute('r', String(core ? ICON_STYLE.r * 0.9 : ICON_STYLE.r));
    g.append(c);
  }
  svg.append(g);
  return svg;
}

/** Short axis label for shape key 'l:m' (HTML with superscripts). */
export function axisLabel(key) {
  const o = shapeOrbital(key);
  return o.l === 0 ? 's' : o.label.replace(/^\d[spdf]<sub>(.*)<\/sub>$/, '$1');
}
