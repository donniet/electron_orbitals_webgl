// Draws one frame of the probabilistic orbital image.

import { createContext, createProgram, createTableTexture, createEmptyVAO, createUintTarget,
  resizeUintTarget } from './gl.js';
import { VERT, FRAG, STREAK_FRAG, SHADER_DEFINES, STREAK_DEFINES, STREAK_R } from './shaders.js';
import { ORBITALS, NUM_ORBITALS, angularCoefs, orbitalColor, radialPolyRef, NEAREST_ONLY_SCHEMES,
  PALETTE_COLORS } from './orbitals.js';
import { ELEMENTS } from './elements.js';
import { viewToAtom, mat3ToGL, momentLookup, columnRef, angularMax2, BOHR_PM } from './math.js';

// Momentum streaks (prototype): streak half-length per unit of projected
// scaled momentum q = p / kappa (render-buffer pixels); <q^2> = 1.
export const STREAK_LEN = 2;

// state.streaks -> uStreakMode (see fragment.glsl): a sample of the whole
// momentum distribution, or a sample of the local spread at the detection.
export const STREAK_MODES = { global: 0, local: 1 };

// URL value -> state.streaks: local | global (also 1) | anything else off.
export function streakParam(v) {
  if (v === '1' || v === 'global') return 'global';
  return v === 'local' ? v : false;
}

// Per-detection palettes (nearest color only) -> uPalette.
const PALETTES = { phase: 1, momentum: 2 };

// Momentum palette range, shared by every pane: ln p (atomic units) at the
// slow and fast ends. An orbital's RMS momentum is kappa = Z_eff / n
// (<q^2> = 1), so the range runs from half the slowest occupied orbital's
// kappa to twice the fastest's (the 1s), the middle (neutral) at their
// geometric mean.
export function momentumRange(elements) {
  let lo = Infinity, hi = 0;
  for (const el of elements) {
    ORBITALS.forEach((o, i) => {
      if (!(el.occupancy[i] > 0)) return;
      const kappa = el.zeff[i] / o.n;
      lo = Math.min(lo, kappa);
      hi = Math.max(hi, kappa);
    });
  }
  return [Math.log(lo / 2), Math.log(hi * 2)];
}

// ------------------------------------------------------------ peaks
// Peak column density per electron of each orbital *shape* in reference
// units (Z0 = n), maximised over all rays. Cached per tables object.
//  s: max_u I0 / 4pi
//  p: (e.P)^2 + (e.d)^2 <= |e|^2 when |P| = u, so max = |e|^2 max_u max(u^2 I0, I2)
//  d, f: numerical search over directions and image-plane points.
const PEAK_CACHE = new WeakMap();

function searchPeak(tables, orbital) {
  let best = 0;
  const nDir = 120, nR = 48, nPhi = 24, uHi = 12;
  for (let k = 0; k < nDir; k++) {
    // Fibonacci hemisphere (column density is symmetric under d -> -d)
    const z = 1 - (k + 0.5) / nDir;
    const r = Math.sqrt(1 - z * z), phi = k * 2.399963229728653;
    const d = [r * Math.cos(phi), r * Math.sin(phi), z];
    const a = Math.abs(d[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    let e1 = [a[1] * d[2] - a[2] * d[1], a[2] * d[0] - a[0] * d[2], a[0] * d[1] - a[1] * d[0]];
    const n1 = Math.hypot(...e1);
    e1 = e1.map(c => c / n1);
    const e2 = [d[1] * e1[2] - d[2] * e1[1], d[2] * e1[0] - d[0] * e1[2], d[0] * e1[1] - d[1] * e1[0]];
    for (let i = 0; i < nR; i++) {
      const u = (i / (nR - 1)) * uHi;
      for (let j = 0; j < nPhi; j++) {
        const t = (2 * Math.PI * j) / nPhi;
        const P = [0, 1, 2].map(c => u * (Math.cos(t) * e1[c] + Math.sin(t) * e2[c]));
        best = Math.max(best, columnRef(tables, orbital, P, d));
      }
    }
  }
  return best;
}

function computePeak(tables, o) {
  const du = tables.uMax / (tables.N - 1);
  if (o.l >= 2) return searchPeak(tables, o);
  {
    let best = 0;
    for (let i = 0; i < tables.N; i++) {
      const u = i * du;
      const I0 = momentLookup(tables, o.row, 0, u);
      if (o.l === 0) best = Math.max(best, I0 / (4 * Math.PI));
      else best = Math.max(best, u * u * I0, momentLookup(tables, o.row, 2, u));
    }
    return o.l === 1 ? best * (3 / (4 * Math.PI)) : best;
  }
}

// Reference-unit peak of orbital shape i, computed lazily (the d search
// takes a moment, so atoms without d electrons never pay for it).
export function shapePeak(tables, i) {
  if (!PEAK_CACHE.has(tables)) PEAK_CACHE.set(tables, new Array(ORBITALS.length).fill(null));
  const peaks = PEAK_CACHE.get(tables);
  if (peaks[i] === null) peaks[i] = computePeak(tables, ORBITALS[i]);
  return peaks[i];
}

// Peak column density (electrons / Bohr^2) of orbital i of `element`.
export function orbitalPeak(tables, element, i) {
  if (!element.occupancy[i]) return 0;
  const k = element.zeff[i] / ORBITALS[i].n;
  return element.occupancy[i] * k * k * shapePeak(tables, i);
}

// In equalized mode the exposure value `density` maps to this peak count.
export const EQUALIZE_PEAK_PER_DENSITY = 20;

// Per-orbital gain: lambda_i = occ * col_i * gain_i.
//  - physical: one shared gain; sum over pixels of lambda ~= density * pixels
//  - equalized: each orbital's peak lambda = density * EQUALIZE_PEAK_PER_DENSITY
export function orbitalGains(tables, element, density, viewArea, equalize) {
  return ORBITALS.map((o, i) => {
    if (!equalize) return (density * viewArea) / element.z;
    const peak = orbitalPeak(tables, element, i);
    return peak > 0 ? (density * EQUALIZE_PEAK_PER_DENSITY) / peak : 0;
  });
}

// ------------------------------------------------------------ view

// The view is sized to the element's Rahm atomic radius (free-atom density
// 0.001 e/bohr^3, in elements.json): that ring fills VIEW_FILL of the
// shorter half-dimension. (The model's own cloud can extend beyond it,
// e.g. the single-Z_eff 4s of the 3d metals.)
export const VIEW_FILL = 0.9;

// Rahm atomic radius in Bohr.
export function viewRadius(element) {
  return element.atomicRadius / BOHR_PM;
}

// Largest atomic radius over all supported elements. Fixed-scale mode uses
// it for every element so that sizes can be compared directly.
export const MAX_VIEW_RADIUS = Math.max(...ELEMENTS.filter(el => el.supported).map(viewRadius));

// Target half-extent (Bohr, shorter screen half-dimension) before zoom.
export function baseHalf(element, fixedScale = false) {
  return (fixedScale ? MAX_VIEW_RADIUS : viewRadius(element)) / VIEW_FILL;
}

// View geometry (Bohr) for a canvas of the given pixel size. `baseOverride`
// replaces baseHalf() (used to animate scale changes and to share one scale
// between two panes); `bohrPerPixel`, if given, fixes the scale outright
// (video recording: the output frame is a centre crop of the view at a
// different resolution). `radius` is always the element's own atomic radius.
export function viewGeometry(element, width, height, zoom = 1, fixedScale = false, baseOverride = null,
                             bohrPerPixel = null) {
  let halfExtent;
  if (bohrPerPixel) {
    halfExtent = [(width / 2) * bohrPerPixel, (height / 2) * bohrPerPixel];
  } else {
    const half = (baseOverride ?? baseHalf(element, fixedScale)) / zoom;  // shorter half-dimension
    const aspect = width / height;
    halfExtent = aspect >= 1 ? [half * aspect, half] : [half, half / aspect];
  }
  return { radius: viewRadius(element), halfExtent, bohrPerPixel: (2 * halfExtent[1]) / height };
}

// Split a W x H canvas (device px) into n panes for side-by-side atoms:
// left | right when wider than tall, otherwise top over bottom. Rects use
// the GL origin (bottom-left) and every split falls on a multiple of the
// render scale k, so each pane maps exactly onto k x k blocks. Pane 0 is
// the primary atom (left / top).
export function splitViews(W, H, k = 1, n = 1) {
  if (n < 2) return [{ x: 0, y: 0, w: W, h: H }];
  if (W >= H) {
    const wl = Math.max(k, Math.floor(W / (2 * k)) * k);
    return [{ x: 0, y: 0, w: wl, h: H }, { x: wl, y: 0, w: W - wl, h: H }];
  }
  const hb = Math.max(k, Math.floor(H / (2 * k)) * k);       // bottom pane height
  return [{ x: 0, y: hb, w: W, h: H - hb }, { x: 0, y: 0, w: W, h: hb }];
}

// ------------------------------------------------------------ renderer
export function createRenderer(canvas, tables) {
  const gl = createContext(canvas);
  // The physics pass, compiled per feature set (see physicsProgram below):
  // plain, it writes colors; with STREAKS it writes packed detections that
  // the `streak` pass draws as lines; PALETTES adds the per-detection
  // palettes (phase, momentum), kept out of the default program, which is
  // measurably faster without them.
  const streak = createProgram(gl, VERT, STREAK_FRAG, { defines: { STREAK_R } });
  const tex = createTableTexture(gl, tables.data, tables.N, tables.rows.length);
  const oddTex = createTableTexture(gl, tables.odd, tables.N, tables.rows.length);
  const radialTex = createTableTexture(gl, tables.radial, tables.N, tables.rows.length, { channels: 1 });
  const momentumTex = createTableTexture(gl, tables.momentum, tables.N, tables.rows.length, { channels: 1 });
  createEmptyVAO(gl);

  // Texture units: 0-3 tables, 4 the detection texture of the streak pass.
  [tex, oddTex, radialTex, momentumTex].forEach((t, i) => {
    gl.activeTexture(gl.TEXTURE0 + i);
    gl.bindTexture(gl.TEXTURE_2D, t);
  });
  gl.activeTexture(gl.TEXTURE0);

  // Per-orbital data lives in a std140 uniform block: 5 vec4 per orbital
  // (orb, kind, c0, c1, c2). Static shape data is prepared once; each frame
  // only the occupied, visible orbitals are packed (in canonical order) into
  // the first uCount slots.
  const STRIDE = 20;                                   // floats per Orbital
  // Radial polynomials of every table row (palettes, local streak modes).
  const polys = new Float32Array(8 * tables.rows.length);
  tables.rows.forEach((r, i) => polys.set(radialPolyRef(r.n, r.l).poly, 8 * i));
  const physics = new Map();
  function physicsProgram(streaks, palettes) {
    const key = `${+streaks}${+palettes}`;
    if (!physics.has(key)) {
      const defines = { ...(streaks ? STREAK_DEFINES : SHADER_DEFINES) };
      if (palettes) defines.PALETTES = 1;
      if (streaks || palettes) defines.NUM_ROWS = tables.rows.length;
      const p = createProgram(gl, VERT, FRAG, { defines });
      const { prog, uniforms: u } = p;
      gl.useProgram(prog);
      gl.uniform1i(u.uTables, 0);
      gl.uniform1i(u.uOddTables, 1);
      gl.uniform1i(u.uRadialTables, 2);
      if (u.uMomentumTables) 
        gl.uniform1i(u.uMomentumTables, 3);
      gl.uniform1i(u.uTableN, tables.N);
      gl.uniform1f(u.uTableUMax, tables.uMax);
      if (u.uRadialPoly) 
        gl.uniform4fv(u.uRadialPoly, polys);
      gl.uniformBlockBinding(prog, gl.getUniformBlockIndex(prog, 'Orbitals'), 0);
      physics.set(key, p);
    }
    return physics.get(key);
  }
  physicsProgram(false, false);                        // the default, and
  physicsProgram(true, false);                         // streaks, up front
  gl.useProgram(streak.prog);
  gl.uniform1i(streak.uniforms.uDetections, 4);
  const ubo = gl.createBuffer();
  gl.bindBuffer(gl.UNIFORM_BUFFER, ubo);
  gl.bufferData(gl.UNIFORM_BUFFER, STRIDE * 4 * NUM_ORBITALS, gl.DYNAMIC_DRAW);
  gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, ubo);
  const blockData = new Float32Array(STRIDE * NUM_ORBITALS);
  // 14 floats: l, row, 12 angular coefficients; the last (c2.w, unused by
  // the coefficients) holds the bound on A^2 for momentum directions.
  const shapeData = ORBITALS.map(o => {
    const coefs = angularCoefs(o);
    coefs[11] = angularMax2(o);
    return [o.l, o.row, ...coefs];
  });

  /**
   * state: {
   *   element, orientation (quaternion), zoom, seed (uint32),
   *   density   - exposure: mean detections per pixel if the whole atom
   *               were in view (or peak counts / 20 when equalized),
   *   equalize  - give every orbital the same peak expected count,
   *   kMax      - detections giving full brightness,
   *   gamma     - tone curve exponent: amount = (k / kMax)^gamma,
   *   fixedScale - same view scale for every element (compare sizes),
   *   cut       - cut-away: only the half of the cloud behind the plane
   *               through the nucleus parallel to the screen (double gain),
   *   baseHalf  - optional animated base half-extent (see view.js),
   *   bohrPerPixel - optional fixed scale (video recording; overrides the above),
   *   mode      - 'dark' | 'white',
   *   color    - 'blend' (every orbital's detections mixed) | 'nearest'
   *               (only the orbital with the detection nearest the viewer),
   *   visible   - boolean per orbital,
   *   scheme    - color scheme (orbitals.js COLOR_SCHEMES; default 'shape';
   *               phase and momentum need 'nearest' color, else 'shape'),
   *   fog       - depth fog strength in [0, 1] ('nearest' color; 0 = off):
   *               brightness exp(-(3 fog d)^2), d the distance behind the front
   *               of the atom (its radius, or the cut plane) as a fraction
   *               of the depth to its back,
   *   streaks   - (prototype) in 'nearest' color, draw each detection as a
   *               short line along a momentum: false | 'global' (a sample of
   *               its orbital's momentum distribution) | 'local' (a sample of
   *               the local spread at the detection); true means 'global' 
   * }
   */
  // Low-resolution target for render scale k > 1. The result is copied to
  // the canvas with an exact integer nearest-neighbour blit (k x k blocks),
  // independent of CSS / browser scaling.
  let fbo = null, rbo = null, fboW = 0, fboH = 0;
  function lowResTarget(bw, bh) {
    if (!fbo) { fbo = gl.createFramebuffer(); rbo = gl.createRenderbuffer(); }
    if (bw !== fboW || bh !== fboH) {
      gl.bindRenderbuffer(gl.RENDERBUFFER, rbo);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, bw, bh);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rbo);
      fboW = bw; fboH = bh;
    }
    return fbo;
  }

  const ALL_VISIBLE = ORBITALS.map(() => true);
  const orderData = new Int32Array(NUM_ORBITALS);

  // Packed detections of the streak path (1/k buffer size).
  let detTarget = null;

  // Pack the occupied, visible orbitals of `el` into the uniform block (slot
  // order = canonical order; the random streams are keyed by slot) and
  // return their count and visiting order: in nearest color largest
  // physical extent (extent / kappa) first, see uOrder in fragment.glsl.
  function uploadOrbitals(el, visible, gains, scheme, nearest) {
    let count = 0;
    const reach = [];
    ORBITALS.forEach((o, i) => {
      if (!(el.occupancy[i] > 0) || !visible[i]) return;
      const b = STRIDE * count++;
      const [l, row, ...coefs] = shapeData[i];
      const { hue, chroma } = orbitalColor(o, el, scheme);
      blockData[b] = el.occupancy[i];
      blockData[b + 1] = el.zeff[i] / o.n;
      blockData[b + 2] = hue / 360;
      blockData[b + 3] = gains[i];
      blockData[b + 4] = l;
      blockData[b + 5] = row;
      blockData[b + 6] = chroma;
      blockData[b + 7] = tables.rows[row].extent;
      reach.push(tables.rows[row].extent / (el.zeff[i] / o.n));
      blockData.set(coefs, b + 8);
    });
    gl.bindBuffer(gl.UNIFORM_BUFFER, ubo);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, blockData, 0, Math.max(1, count) * STRIDE);
    const order = reach.map((r, slot) => slot);
    if (nearest) order.sort((a, b) => reach[b] - reach[a] || a - b);
    return { count, order };
  }

  /**
   * Draw one or more panes into the canvas. Each view is
   *   { element, visible (per orbital, optional), rect: { x, y, w, h } }
   * with rect in device pixels, GL origin (bottom-left); see splitViews().
   * All panes share orientation, seed and tone settings. At render scale
   * k > 1 every pane draws into the one 1/k buffer at rect / k (rect origins
   * are multiples of k), followed by a single exact blit.
   * Returns one geometry per view (radius, halfExtent, gains, rect).
   */
  function renderViews(state, k, views) {
    const W = canvas.width, H = canvas.height;
    const BW = Math.ceil(W / k), BH = Math.ceil(H / k);
    const colorTarget = k > 1 ? lowResTarget(BW, BH) : null;
    const nearest = state.color === 'nearest';
    const streaks = !!state.streaks && nearest;
    // Phase and momentum color detections, so need nearest color; in blend
    // they fall back to the orbitals' shape colors.
    const perDetection = nearest && NEAREST_ONLY_SCHEMES.has(state.scheme);
    const scheme = !nearest && NEAREST_ONLY_SCHEMES.has(state.scheme) ? 'shape' : state.scheme;
    const { prog, uniforms: u } = physicsProgram(streaks, perDetection);
    gl.useProgram(prog);
    if (streaks) {
      gl.activeTexture(gl.TEXTURE4);                       // its unit (see above)
      if (!detTarget) detTarget = createUintTarget(gl, BW, BH);
      resizeUintTarget(gl, detTarget, BW, BH);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, detTarget.fbo);
      gl.uniform1f(u.uStreakLen, STREAK_LEN);
      gl.uniform1i(u.uStreakMode, STREAK_MODES[state.streaks === true ? 'global' : state.streaks]);
    } else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, colorTarget);
    }

    gl.uniformMatrix3fv(u.uRot, false, mat3ToGL(viewToAtom(state.orientation)));
    gl.uniform1ui(u.uSeed, state.seed >>> 0);
    gl.uniform1f(u.uKMax, state.kMax);
    gl.uniform1f(u.uGamma, state.gamma);
    gl.uniform1i(u.uMode, state.mode === 'white' ? 1 : 0);
    gl.uniform1f(u.uCut, state.cut ? -1 : 0);              // every pane
    gl.uniform1i(u.uColorMode, state.color === 'nearest' ? 1 : 0);
    gl.uniform1f(u.uFog, state.fog ?? 0);
    if (perDetection) {
      gl.uniform1i(u.uPalette, PALETTES[state.scheme]);
      const [a, b] = Object.values(PALETTE_COLORS[state.scheme]);
      gl.uniform2f(u.uPaletteHues, a[0] / 360, b[0] / 360);
      gl.uniform2f(u.uMomentumRange, ...momentumRange(views.map(v => v.element)));
    }

    const geos = views.map(({ element: el, visible = ALL_VISIBLE, rect }) => {
      const bw = Math.ceil(rect.w / k), bh = Math.ceil(rect.h / k);
      gl.viewport(rect.x / k, rect.y / k, bw, bh);
      const geo = viewGeometry(el, rect.w, rect.h, state.zoom, state.fixedScale, state.baseHalf ?? null,
        state.bohrPerPixel ?? null);
      const viewArea = 4 * geo.halfExtent[0] * geo.halfExtent[1];
      const gains = orbitalGains(tables, el, state.density, viewArea, state.equalize);
      const { count, order } = uploadOrbitals(el, visible, gains, scheme, nearest);
      orderData.fill(0).set(order);
      gl.uniform1iv(u.uOrder, orderData);

      // The pane's 1/k buffer region covers bw*k x bh*k device pixels
      // (>= rect); the vertex shader scales its NDC so geometry matches
      // the native view.
      gl.uniform2f(u.uNdcScale, (bw * k) / rect.w, (bh * k) / rect.h);
      gl.uniform2f(u.uHalfExtent, geo.halfExtent[0], geo.halfExtent[1]);
      gl.uniform1f(u.uFogRadius, geo.radius);
      gl.uniform1i(u.uCount, count);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      geo.gains = gains;
      geo.rect = rect;
      return geo;
    });

    if (streaks) {
      // Second pass: the detections as streaks, pane by pane (no streak
      // reaches across a pane boundary).
      gl.bindFramebuffer(gl.FRAMEBUFFER, colorTarget);
      gl.useProgram(streak.prog);
      for (const { rect } of views) {
        const x = rect.x / k, y = rect.y / k, bw = Math.ceil(rect.w / k), bh = Math.ceil(rect.h / k);
        gl.viewport(x, y, bw, bh);
        gl.uniform4i(streak.uniforms.uPane, x, y, bw, bh);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    }

    if (k > 1) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fbo);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
      gl.blitFramebuffer(0, 0, BW, BH, 0, 0, BW * k, BH * k, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    return geos;
  }

  // Single atom filling the canvas.
  function render(state, k = 1) {
    const rect = { x: 0, y: 0, w: canvas.width, h: canvas.height };
    return renderViews(state, k, [{ element: state.element, visible: state.visible, rect }])[0];
  }

  // Tests: the packed detections of the last streak frame (RGBA32UI texels,
  // see fragment.glsl), or null.
  function readDetections() {
    if (!detTarget) return null;
    const out = new Uint32Array(detTarget.w * detTarget.h * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, detTarget.fbo);
    gl.readPixels(0, 0, detTarget.w, detTarget.h, gl.RGBA_INTEGER, gl.UNSIGNED_INT, out);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { data: out, w: detTarget.w, h: detTarget.h };
  }

  return { gl, render, renderViews, readDetections };
}
