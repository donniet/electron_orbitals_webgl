// Draws one frame of the probabilistic orbital image.

import { createContext, createProgram, createTableTexture, createEmptyVAO, createTextureTarget,
  resizeTextureTarget } from './gl.js';
import { VERT, FULLSCREEN, IMAGE, STREAK_DETECT, STREAK_DRAW, SHADER_DEFINES, STREAK_R } from './shaders.js';
import { ORBITALS, NUM_ORBITALS, angularCoefs, orbitalColor, radialPolyRef, POINT_SCHEMES,
  schemeBlockers, PALETTE_COLORS } from './orbitals.js';
import { ELEMENTS } from './elements.js';
import { viewToAtom, mat3ToGL, momentLookup, columnRef, angularMax2, BOHR_PM } from './math.js';

// Momentum streaks (prototype): streak half-length per unit of projected
// scaled momentum q = p / kappa (render-buffer pixels); <q^2> = 1.
export const STREAK_LEN = 2;

// state.streaks -> uStreakMode (see shaders/lib/momentum.glsl): a sample of the whole
// momentum distribution, or a sample of the local spread at the detection.
export const STREAK_MODES = { global: 0, local: 1 };

// URL value -> state.streaks: local | global (also 1) | anything else off.
export function streakParam( v ) {
  if( v === '1' || v === 'global' ) return 'global';
  return v === 'local' ? v : false;
}

// Palettes that color points (POINT_SCHEMES) -> uPalette.
const PALETTES = { phase: 1, momentum: 2 };

// Momentum palette range, shared by every pane: ln p (atomic units) at the
// slow and fast ends. An orbital's RMS momentum is kappa = Z_eff / n
// (<q^2> = 1), so the range runs from half the slowest occupied orbital's
// kappa to twice the fastest's (the 1s), the middle (neutral) at their
// geometric mean.
export function momentumRange( elements ) {
  let lo = Infinity, hi = 0;
  for( const el of elements ) {
    ORBITALS.forEach(( o, i ) => {
      if( !( el.occupancy[ i ] > 0 )) return;
      const kappa = el.zeff[ i ] / o.n;
      lo = Math.min( lo, kappa );
      hi = Math.max( hi, kappa );
    });
  }
  return [ Math.log( lo / 2 ), Math.log( hi * 2 )];
}

// ------------------------------------------------------------ peaks
// Peak column density per electron of each orbital *shape* in reference
// units (Z0 = n), maximised over all rays. Cached per tables object.
//  s: max_u I0 / 4pi
//  p: (e.P)^2 + (e.d)^2 <= |e|^2 when |P| = u, so max = |e|^2 max_u max(u^2 I0, I2)
//  d, f: numerical search over directions and image-plane points.
const PEAK_CACHE = new WeakMap();

function searchPeak( tables, orbital ) {
  let best = 0;
  const nDir = 120, nR = 48, nPhi = 24, uHi = 12;
  for( let k = 0; k < nDir; k++ ) {
    // Fibonacci hemisphere (column density is symmetric under d -> -d)
    const z = 1 - ( k + 0.5 ) / nDir;
    const r = Math.sqrt( 1 - z * z ), phi = k * 2.399963229728653;
    const d = [ r * Math.cos( phi ), r * Math.sin( phi ), z ];
    const a = Math.abs( d[ 0 ]) < 0.9 ? [ 1, 0, 0 ] : [ 0, 1, 0 ];
    let e1 = [ a[ 1 ] * d[ 2 ] - a[ 2 ] * d[ 1 ], a[ 2 ] * d[ 0 ] - a[ 0 ] * d[ 2 ], a[ 0 ] * d[ 1 ] - a[ 1 ] * d[ 0 ]];
    const n1 = Math.hypot( ...e1 );
    e1 = e1.map( c => c / n1 );
    const e2 = [ d[ 1 ] * e1[ 2 ] - d[ 2 ] * e1[ 1 ], d[ 2 ] * e1[ 0 ] - d[ 0 ] * e1[ 2 ], d[ 0 ] * e1[ 1 ] - d[ 1 ] * e1[ 0 ]];
    for( let i = 0; i < nR; i++ ) {
      const u = ( i / ( nR - 1 )) * uHi;
      for( let j = 0; j < nPhi; j++ ) {
        const t = ( 2 * Math.PI * j ) / nPhi;
        const P = [ 0, 1, 2 ].map( c => u * ( Math.cos( t ) * e1[ c ] + Math.sin( t ) * e2[ c ]));
        best = Math.max( best, columnRef( tables, orbital, P, d ));
      }
    }
  }
  return best;
}

function computePeak( tables, o ) {
  const du = tables.uMax / ( tables.N - 1 );
  if( o.l >= 2 ) return searchPeak( tables, o );
  {
    let best = 0;
    for( let i = 0; i < tables.N; i++ ) {
      const u = i * du;
      const I0 = momentLookup( tables, o.row, 0, u );
      if( o.l === 0 ) best = Math.max( best, I0 / ( 4 * Math.PI ));
      else best = Math.max( best, u * u * I0, momentLookup( tables, o.row, 2, u ));
    }
    return o.l === 1 ? best * ( 3 / ( 4 * Math.PI )) : best;
  }
}

// Reference-unit peak of orbital shape i, computed lazily (the d search
// takes a moment, so atoms without d electrons never pay for it).
export function shapePeak( tables, i ) {
  if( !PEAK_CACHE.has( tables )) PEAK_CACHE.set( tables, new Array( ORBITALS.length ).fill( null ));
  const peaks = PEAK_CACHE.get( tables );
  if( peaks[ i ] === null ) peaks[ i ] = computePeak( tables, ORBITALS[ i ]);
  return peaks[ i ];
}

// Peak column density (electrons / Bohr^2) of orbital i of `element`.
export function orbitalPeak( tables, element, i ) {
  if( !element.occupancy[ i ]) return 0;
  const k = element.zeff[ i ] / ORBITALS[ i ].n;
  return element.occupancy[ i ] * k * k * shapePeak( tables, i );
}

// In equalized mode the exposure value `density` maps to this peak count.
export const EQUALIZE_PEAK_PER_DENSITY = 20;

// Per-orbital gain: lambda_i = occ * col_i * gain_i.
//  - physical: one shared gain; sum over pixels of lambda ~= density * pixels
//  - equalized: each orbital's peak lambda = density * EQUALIZE_PEAK_PER_DENSITY
export function orbitalGains( tables, element, density, viewArea, equalize ) {
  return ORBITALS.map(( o, i ) => {
    if( !equalize ) return ( density * viewArea ) / element.z;
    const peak = orbitalPeak( tables, element, i );
    return peak > 0 ? ( density * EQUALIZE_PEAK_PER_DENSITY ) / peak : 0;
  });
}

// ------------------------------------------------------------ view

// The view is sized to the element's Rahm atomic radius (free-atom density
// 0.001 e/bohr^3, in elements.json): that ring fills VIEW_FILL of the
// shorter half-dimension. (The model's own cloud can extend beyond it,
// e.g. the single-Z_eff 4s of the 3d metals.)
export const VIEW_FILL = 0.9;

// Rahm atomic radius in Bohr.
export function viewRadius( element ) {
  return element.atomicRadius / BOHR_PM;
}

// Largest atomic radius over all supported elements. Fixed-scale mode uses
// it for every element so that sizes can be compared directly.
export const MAX_VIEW_RADIUS = Math.max( ...ELEMENTS.filter( el => el.supported ).map( viewRadius ));

// Target half-extent (Bohr, shorter screen half-dimension) before zoom.
export function baseHalf( element, fixedScale = false ) {
  return ( fixedScale ? MAX_VIEW_RADIUS : viewRadius( element )) / VIEW_FILL;
}

// View geometry (Bohr) for a canvas of the given pixel size. `baseOverride`
// replaces baseHalf() (used to animate scale changes and to share one scale
// between two panes); `bohrPerPixel`, if given, fixes the scale outright
// (video recording: the output frame is a centre crop of the view at a
// different resolution). `radius` is always the element's own atomic radius.
export function viewGeometry( element, width, height, zoom = 1, fixedScale = false, baseOverride = null,
                              bohrPerPixel = null ) {
  let halfExtent;
  if( bohrPerPixel ) {
    halfExtent = [( width / 2 ) * bohrPerPixel, ( height / 2 ) * bohrPerPixel ];
  } else {
    const half = ( baseOverride ?? baseHalf( element, fixedScale )) / zoom;  // shorter half-dimension
    const aspect = width / height;
    halfExtent = aspect >= 1 ? [ half * aspect, half ] : [ half, half / aspect ];
  }
  return { radius: viewRadius( element ), halfExtent, bohrPerPixel: ( 2 * halfExtent[ 1 ]) / height };
}

// Split a W x H canvas (device px) into n panes for side-by-side atoms:
// left | right when wider than tall, otherwise top over bottom. Rects use
// the GL origin (bottom-left) and every split falls on a multiple of the
// render scale k, so each pane maps exactly onto k x k blocks. Pane 0 is
// the primary atom (left / top).
export function splitViews( W, H, k = 1, n = 1 ) {
  if( n < 2 ) return [{ x: 0, y: 0, w: W, h: H }];
  if( W >= H ) {
    const wl = Math.max( k, Math.floor( W / ( 2 * k )) * k );
    return [{ x: 0, y: 0, w: wl, h: H }, { x: wl, y: 0, w: W - wl, h: H }];
  }
  const hb = Math.max( k, Math.floor( H / ( 2 * k )) * k );       // bottom pane height
  return [{ x: 0, y: hb, w: W, h: H - hb }, { x: 0, y: 0, w: W, h: hb }];
}

// ------------------------------------------------------------ renderer
// Two render paths draw a frame:
//  image    one pass, shaders/image.glsl: every pixel's color (blend or
//           nearest color);
//  streaks  nearest color with momentum streaks, two passes:
//           streaks/detect.glsl writes each pixel's color and its nearest
//           detection's streak (half-vector, depth) into two textures, and
//           streaks/draw.glsl draws those detections as short lines.
// Both share the tables, the per-orbital uniform block and the per-pane
// setup (drawPhysics). The streak path needs float render targets
// (EXT_color_buffer_float); without them renderer.canStreak is false and
// streaks are not drawn (the plain nearest image instead).
export function createRenderer( canvas, tables ) {
  const gl = createContext( canvas );
  const canStreak = !!gl.getExtension( 'EXT_color_buffer_float' );
  const tex = createTableTexture( gl, tables.data, tables.N, tables.rows.length );
  const oddTex = createTableTexture( gl, tables.odd, tables.N, tables.rows.length );
  const radialTex = createTableTexture( gl, tables.radial, tables.N, tables.rows.length, { channels: 1 });
  const momentumTex = createTableTexture( gl, tables.momentum, tables.N, tables.rows.length, { channels: 1 });
  createEmptyVAO( gl );

  // Texture units: 0-3 the tables; 4-5 the streak path's targets (below).
  [ tex, oddTex, radialTex, momentumTex ].forEach(( t, i ) => {
    gl.activeTexture( gl.TEXTURE0 + i );
    gl.bindTexture( gl.TEXTURE_2D, t );
  });
  gl.activeTexture( gl.TEXTURE0 );

  // Per-orbital data lives in a std140 uniform block: 5 vec4 per orbital
  // (orb, kind, c0, c1, c2), one buffer per pane. Static shape data is
  // prepared once; the occupied, visible orbitals are packed (in canonical
  // order) into the first uCount slots whenever a pane's inputs change.
  const STRIDE = 20;                                   // floats per Orbital
  // Radial polynomials of every table row (palettes, local streak modes).
  const polys = new Float32Array( 8 * tables.rows.length );
  tables.rows.forEach(( r, i ) => polys.set( radialPolyRef( r.n, r.l ).poly, 8 * i ));

  // The physics programs (image, and the streak path's detect pass),
  // compiled on first use per feature set: PALETTES adds the point
  // palettes (phase, momentum), kept out of the default programs, which are
  // measurably faster without them.
  const physics = new Map();
  function physicsProgram( frag, palettes ) {
    const streaks = frag === STREAK_DETECT;
    const key = `${ streaks ? 'streaks' : 'image' }${ palettes ? '+palettes' : '' }`;
    if( !physics.has( key )) {
      const defines = { ...SHADER_DEFINES, NUM_ROWS: tables.rows.length };
      if( streaks ) defines.STREAK_R = STREAK_R;
      if( palettes ) defines.PALETTES = 1;
      const p = createProgram( gl, VERT, frag, { defines });
      const { prog, uniforms: u } = p;
      gl.useProgram( prog );
      gl.uniform1i( u.uTables, 0 );
      gl.uniform1i( u.uOddTables, 1 );
      gl.uniform1i( u.uRadialTables, 2 );
      gl.uniform1i( u.uMomentumTables, 3 );
      gl.uniform1i( u.uTableN, tables.N );
      gl.uniform1f( u.uTableUMax, tables.uMax );
      if( u.uRadialPoly ) gl.uniform4fv( u.uRadialPoly, polys );
      if( streaks ) gl.uniform1f( u.uStreakLen, STREAK_LEN );
      gl.uniformBlockBinding( prog, gl.getUniformBlockIndex( prog, 'Orbitals' ), 0 );
      physics.set( key, p );
    }
    return physics.get( key );
  }
  physicsProgram( IMAGE, false );                        // the default up front

  // The streak path: its pass-1 targets (color; streak) and its draw pass.
  const STREAK_TARGETS = [
    { internal: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE, unit: 4 },   // color
    { internal: gl.RGBA32F, format: gl.RGBA, type: gl.FLOAT, unit: 5 },         // half-vector, depth, slot
  ];
  let streakTargets = null;                            // created on first use, 1/k buffer size
  let streakDraw = null;
  if( canStreak ) {
    physicsProgram( STREAK_DETECT, false );
    streakDraw = createProgram( gl, FULLSCREEN, STREAK_DRAW, { defines: { STREAK_R }});
    gl.useProgram( streakDraw.prog );
    gl.uniform1i( streakDraw.uniforms.uColors, STREAK_TARGETS[ 0 ].unit );
    gl.uniform1i( streakDraw.uniforms.uStreaks, STREAK_TARGETS[ 1 ].unit );
  }

  // 14 floats: l, row, 12 angular coefficients; the last (c2.w, unused by
  // the coefficients) holds the bound on A^2 for momentum directions.
  const shapeData = ORBITALS.map( o => {
    const coefs = angularCoefs( o );
    coefs[ 11 ] = angularMax2( o );
    return [ o.l, o.row, ...coefs ];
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
   *               (only where canStreak)
   * }
   */
  // Low-resolution target for render scale k > 1. The result is copied to
  // the canvas with an exact integer nearest-neighbour blit (k x k blocks;
  // with Expected, which has no per-pixel noise, a bilinear one),
  // independent of CSS / browser scaling.
  let fbo = null, rbo = null, fboW = 0, fboH = 0;
  function lowResTarget( bw, bh ) {
    if( !fbo ) { fbo = gl.createFramebuffer(); rbo = gl.createRenderbuffer(); }
    if( bw !== fboW || bh !== fboH ) {
      gl.bindRenderbuffer( gl.RENDERBUFFER, rbo );
      gl.renderbufferStorage( gl.RENDERBUFFER, gl.RGBA8, bw, bh );
      gl.bindFramebuffer( gl.FRAMEBUFFER, fbo );
      gl.framebufferRenderbuffer( gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rbo );
      fboW = bw; fboH = bh;
    }
    return fbo;
  }

  const ALL_VISIBLE = ORBITALS.map(() => true );

  // Per pane (A, B): its own uniform buffer and what was last packed into
  // it, so a pane whose orbitals, gains and colors are unchanged since the
  // last frame is not packed or uploaded again. Created on first use.
  const panes = [];
  function pane( i ) {
    if( !panes[ i ]) {
      const ubo = gl.createBuffer();
      gl.bindBuffer( gl.UNIFORM_BUFFER, ubo );
      gl.bufferData( gl.UNIFORM_BUFFER, STRIDE * 4 * NUM_ORBITALS, gl.DYNAMIC_DRAW );
      panes[ i ] = {
        ubo, data: new Float32Array( STRIDE * NUM_ORBITALS ), order: new Int32Array( NUM_ORBITALS ), count: 0,
        packed: null,            // { el, visible (a copy), gains, scheme, nearest } of the packed data
        gains: null, gainsFor: null,    // orbitalGains and its { el, density, viewArea, equalize }
      };
    }
    return panes[ i ];
  }

  // The pane's per-orbital gains, recomputed only when an input changes (the
  // same array otherwise, which also tells uploadOrbitals they are unchanged).
  function paneGains( p, el, density, viewArea, equalize ) {
    const f = p.gainsFor;
    if( !f || f.el !== el || f.density !== density || f.viewArea !== viewArea || f.equalize !== equalize ) {
      p.gains = orbitalGains( tables, el, density, viewArea, equalize );
      p.gainsFor = { el, density, viewArea, equalize };
    }
    return p.gains;
  }

  const sameMask = ( a, b ) => a.length === b.length && a.every(( v, i ) => !!v === !!b[ i ]);

  // Pack the occupied, visible orbitals of `el` into the pane's uniform
  // block (slot order = canonical order; the random streams are keyed by
  // slot), with their count and visiting order: in nearest color largest
  // physical extent (extent / kappa) first, see uOrder in lib/nearest.glsl.
  // Skipped when nothing it depends on has changed since the pane's last pack.
  function uploadOrbitals( p, el, visible, gains, scheme, nearest ) {
    const k = p.packed;
    if( k && k.el === el && k.gains === gains && k.scheme === scheme && k.nearest === nearest &&
        sameMask( k.visible, visible )) return;
    let count = 0;
    const reach = [];
    ORBITALS.forEach(( o, i ) => {
      if( !( el.occupancy[ i ] > 0 ) || !visible[ i ]) return;
      const b = STRIDE * count++;
      const [ l, row, ...coefs ] = shapeData[ i ];
      const { hue, chroma } = orbitalColor( o, el, scheme );
      p.data[ b ] = el.occupancy[ i ];
      p.data[ b + 1 ] = el.zeff[ i ] / o.n;
      p.data[ b + 2 ] = hue / 360;
      p.data[ b + 3 ] = gains[ i ];
      p.data[ b + 4 ] = l;
      p.data[ b + 5 ] = row;
      p.data[ b + 6 ] = chroma;
      p.data[ b + 7 ] = tables.rows[ row ].extent;
      reach.push( tables.rows[ row ].extent / ( el.zeff[ i ] / o.n ));
      p.data.set( coefs, b + 8 );
    });
    gl.bindBuffer( gl.UNIFORM_BUFFER, p.ubo );
    gl.bufferSubData( gl.UNIFORM_BUFFER, 0, p.data, 0, Math.max( 1, count ) * STRIDE );
    const order = reach.map(( r, slot ) => slot );
    if( nearest ) order.sort(( a, b ) => reach[ b ] - reach[ a ] || a - b );
    p.order.fill( 0 ).set( order );
    p.count = count;
    p.packed = { el, visible: Array.from( visible ), gains, scheme, nearest };
  }

  // The view rotation (uRot) and the momentum palette's range, kept until
  // the orientation or the atoms change.
  let rotFor = null, rot = null;
  function rotation( q ) {
    if( !rotFor || q.some(( v, i ) => v !== rotFor[ i ])) {
      rot = mat3ToGL( viewToAtom( q ));
      rotFor = [ ...q ];
    }
    return rot;
  }
  let rangeFor = [], range = null;
  function paneMomentumRange( elements ) {
    if( elements.length !== rangeFor.length || elements.some(( el, i ) => el !== rangeFor[ i ])) {
      range = momentumRange( elements );
      rangeFor = elements;
    }
    return range;
  }

  // Phase and momentum palettes color points (the nearest detection, or a
  // line of sight), so need the PALETTES programs and a state they can be
  // drawn in (schemeBlockers); else they fall back to the orbitals' shape
  // colors.
  const palettesOn = state => POINT_SCHEMES.has( state.scheme ) && !schemeBlockers( state.scheme, state ).length;

  // Run a physics program (image or streak detect) over every pane into
  // the bound framebuffer: the uniforms shared by all panes, then each
  // pane's orbitals and view geometry. Returns one geometry per view.
  // It sets the uniforms of both programs: a uniform a program does not
  // have has a null location, and WebGL ignores values set through it.
  function drawPhysics({ prog, uniforms: u }, state, k, views ) {
    const nearest = state.color === 'nearest';
    const pointPalette = palettesOn( state );
    const scheme = !pointPalette && POINT_SCHEMES.has( state.scheme ) ? 'shape' : state.scheme;
    gl.useProgram( prog );
    gl.uniformMatrix3fv( u.uRot, false, rotation( state.orientation ));
    gl.uniform1ui( u.uSeed, state.seed >>> 0 );
    gl.uniform1f( u.uKMax, state.kMax );
    gl.uniform1f( u.uGamma, state.gamma );
    gl.uniform1i( u.uMode, state.mode === 'white' ? 1 : 0 );
    gl.uniform1f( u.uCut, state.cut ? -1 : 0 );              // every pane
    gl.uniform1i( u.uColorMode, nearest ? 1 : 0 );           // image only
    gl.uniform1i( u.uExpected, state.expected ? 1 : 0 );     // image only
    gl.uniform1f( u.uFog, state.fog ?? 0 );
    gl.uniform1i( u.uStreakMode, STREAK_MODES[ state.streaks === true ? 'global' : state.streaks ] ?? 0 );
    if( pointPalette ) {
      gl.uniform1i( u.uPalette, PALETTES[ state.scheme ]);
      const [ a, b ] = Object.values( PALETTE_COLORS[ state.scheme ]);
      gl.uniform2f( u.uPaletteHues, a[ 0 ] / 360, b[ 0 ] / 360 );
      gl.uniform2f( u.uMomentumRange, ...paneMomentumRange( views.map( v => v.element )));
    }

    return views.map(({ element: el, visible = ALL_VISIBLE, rect }, i ) => {
      const bw = Math.ceil( rect.w / k ), bh = Math.ceil( rect.h / k );
      gl.viewport( rect.x / k, rect.y / k, bw, bh );
      const geo = viewGeometry( el, rect.w, rect.h, state.zoom, state.fixedScale, state.baseHalf ?? null,
        state.bohrPerPixel ?? null );
      const viewArea = 4 * geo.halfExtent[ 0 ] * geo.halfExtent[ 1 ];
      const p = pane( i );
      const gains = paneGains( p, el, state.density, viewArea, state.equalize );
      uploadOrbitals( p, el, visible, gains, scheme, nearest );
      gl.bindBufferBase( gl.UNIFORM_BUFFER, 0, p.ubo );
      gl.uniform1iv( u.uOrder, p.order );

      // The pane's 1/k buffer region covers bw*k x bh*k device pixels
      // (>= rect); the vertex shader scales its NDC so geometry matches
      // the native view.
      gl.uniform2f( u.uNdcScale, ( bw * k ) / rect.w, ( bh * k ) / rect.h );
      gl.uniform2f( u.uHalfExtent, geo.halfExtent[ 0 ], geo.halfExtent[ 1 ]);
      gl.uniform1f( u.uFogRadius, geo.radius );
      gl.uniform1i( u.uCount, p.count );
      gl.drawArrays( gl.TRIANGLES, 0, 3 );
      geo.gains = gains;
      geo.rect = rect;
      return geo;
    });
  }

  // The image path: one pass straight into `output`.
  function renderImage( state, k, views, output ) {
    gl.bindFramebuffer( gl.FRAMEBUFFER, output );
    return drawPhysics( physicsProgram( IMAGE, palettesOn( state )), state, k, views );
  }

  // The streak path: pass 1 (detect) into the two streak targets, pass 2
  // (draw) from them into `output`, pane by pane: a pane's draw reads only
  // its own detections, so no streak reaches across a pane boundary.
  function renderStreaks( state, k, views, output, BW, BH ) {
    streakTargets ??= createTextureTarget( gl, STREAK_TARGETS );
    resizeTextureTarget( gl, streakTargets, BW, BH );       // binds it
    const geos = drawPhysics( physicsProgram( STREAK_DETECT, palettesOn( state )), state, k, views );

    gl.bindFramebuffer( gl.FRAMEBUFFER, output );
    gl.useProgram( streakDraw.prog );
    for( const { rect } of views ) {
      const x = rect.x / k, y = rect.y / k, bw = Math.ceil( rect.w / k ), bh = Math.ceil( rect.h / k );
      gl.viewport( x, y, bw, bh );
      gl.uniform4i( streakDraw.uniforms.uPane, x, y, bw, bh );
      gl.drawArrays( gl.TRIANGLES, 0, 3 );
    }
    return geos;
  }

  /**
   * Draw one or more panes into the canvas. Each view is
   *   { element, visible (per orbital, optional), rect: { x, y, w, h } }
   * with rect in device pixels, GL origin (bottom-left); see splitViews().
   * All panes share orientation, seed and tone settings. At render scale
   * k > 1 every pane draws into the one 1/k buffer at rect / k (rect origins
   * are multiples of k), followed by a single exact blit (k x k blocks;
   * smoothed with Expected, whose picture has no noise to keep crisp).
   * Returns one geometry per view (radius, halfExtent, gains, rect).
   */
  function renderViews( state, k, views ) {
    const W = canvas.width, H = canvas.height;
    const BW = Math.ceil( W / k ), BH = Math.ceil( H / k );
    const output = k > 1 ? lowResTarget( BW, BH ) : null;
    const streaks = canStreak && state.color === 'nearest' && !!state.streaks && !state.expected;
    const geos = streaks ? renderStreaks( state, k, views, output, BW, BH ) : renderImage( state, k, views, output );

    if( k > 1 ) {
      gl.bindFramebuffer( gl.READ_FRAMEBUFFER, fbo );
      gl.bindFramebuffer( gl.DRAW_FRAMEBUFFER, null );
      gl.blitFramebuffer( 0, 0, BW, BH, 0, 0, BW * k, BH * k, gl.COLOR_BUFFER_BIT,
        state.expected ? gl.LINEAR : gl.NEAREST );
      gl.bindFramebuffer( gl.FRAMEBUFFER, null );
    }
    return geos;
  }

  // Single atom filling the canvas.
  function render( state, k = 1 ) {
    const rect = { x: 0, y: 0, w: canvas.width, h: canvas.height };
    return renderViews( state, k, [{ element: state.element, visible: state.visible, rect }])[ 0 ];
  }

  // Tests: the streak path's pass-1 targets of the last streak frame, or
  // null: color (RGBA8 bytes) and streak (RGBA32F: half-vector x, y, depth,
  // slot; see streaks/detect.glsl), w x h texels each.
  function readStreakTargets() {
    if( !streakTargets ) return null;
    const { w, h } = streakTargets;
    const color = new Uint8Array( w * h * 4 ), streak = new Float32Array( w * h * 4 );
    gl.bindFramebuffer( gl.FRAMEBUFFER, streakTargets.fbo );
    gl.readBuffer( gl.COLOR_ATTACHMENT0 );
    gl.readPixels( 0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, color );
    gl.readBuffer( gl.COLOR_ATTACHMENT1 );
    gl.readPixels( 0, 0, w, h, gl.RGBA, gl.FLOAT, streak );
    gl.readBuffer( gl.COLOR_ATTACHMENT0 );
    gl.bindFramebuffer( gl.FRAMEBUFFER, null );
    return { color, streak, w, h };
  }

  return { gl, canStreak, render, renderViews, readStreakTargets };
}
