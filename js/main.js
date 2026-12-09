// App bootstrap and animation loop.
//
// URL parameters (handy for debugging / screenshots). The view's settings
// (z, z2, q, zoom, density, kmax, gamma, equalize, scale=fixed, cut,
// color=blend, streaks, fog, scheme, res, overlay=0|details, radial, hide,
// spin) are read by js/settings.js, as on the print page; a deep link's x=
// holds them packed (js/link.js). Only the app has:
//   ?debug=1      seed = frame number (reproducible frames)
//   ?mode=white   background mode ('dark' | 'white')
//   ?paused=1     start paused
//   ?spin=0       start without the slow default rotation (or spin=x,y,z,deg/s)
//   ?record=1     open the video recording controls
//   ?pick=3d      pick on the view at start (keys, comma-separated: the first
//                 is tapped, the rest added); ?unfold=3d (or core:Ar) opens
//                 a fan or menu as holding the hover does (for screenshots)
//   ?palettes=open  open the palette picker's row (for screenshots)
//   ?open=exposure  open the Exposure (or ?open=tone, ?open=fog) slider
//                 (for screenshots)
//   ?foot=hund    open a footnote of the model notes (hund, rel; for
//                 screenshots)

import { elementByZ, ORBITALS, stepElement } from './elements.js';
import { qAxisAngle, qMul, qNormalize, randomSeed } from './math.js';
import { createRenderer, baseHalf, viewGeometry, splitViews }
  from './renderer.js';
import { schemeBlockers } from './orbitals.js';
import { DEFAULTS, RES_K, readSettings, readSpin, settingsParams }
  from './settings.js';
import { expandLink } from './link.js';
import { createScaleAnimator, prefersReducedMotion, defaultOrientation }
  from './view.js';
import { loadTables } from './tables.js';
import { attachControls } from './controls.js';
import { buildUI, syncControls, updateElement, updateTable, updatePerf,
         fitLinks } from './ui.js';
import { drawOverlay, overlayKey } from './overlay.js';
import { atomsOf, paneViews } from './selection.js';
import { configModel } from './orbitalpick.js';
import { placeAtomNav } from './atomnav.js';
import { placeDetails, drawDetails, detailsShown, detailsImage }
  from './details.js';
import { deepLink } from './about.js';
import { createRecorderUI } from './recordui.js';

// The URL's parameters, with a deep link's x= expanded.
const params = expandLink( new URLSearchParams( location.search ));


// Default orientation: see view.js. Gentle spin at start (about view +y),
// or the URL's (settings.js readSpin; ?spin=0 none), unless the viewer
// prefers reduced motion. A fling replaces it; grabbing the atom stops it.
function defaultSpin() {
  return prefersReducedMotion() ? null : readSpin( params );
}

// The view's settings (js/settings.js) plus what only the live app has.
// element / second: atom A and the optional B shown beside it; radialMode:
// the details chart ('auto' | 'shell' | 'subshell' | 'compare'); overlay /
// details: the eye (labels and controls on the view, and the details).
const state = {
  ...readSettings( params ),
  // what the renderer reads: the fog strength, or 0 when it is off
  get fog() { return this.fogOn ? this.fogStrength : 0; },
  spin: defaultSpin(),    // { axis, rate } in view space, or null
  mode: params.get( 'mode' ) === 'white' ? 'white' : 'dark',
  preview: null,          // orbitals shown while hovering an orbital control
  schemePreview: null,    // palette shown while hovering the palette picker
  paused: params.get( 'paused' ) === '1',
  debugSeed: params.get( 'debug' ) === '1',
  frame: 0,
  seed: 0,
};

// After A or B changes: re-apply the orbital pick to the new atoms, re-try
// full resolution for the new workload, refresh the controls and redraw.
function selectionChanged() {
  // re-apply the pick to the new atoms (e.g. a new common core)
  if( app.orbPick ) {
    state.visible = configModel.mask( app.orbPick, atomsOf( state ));
  }
  if( state.resMode === 'auto' ) {
    renderK = 1;
    slowSince = null;
  }
  updateElement( app );
  dirty = true;
}

function loadCollapsed() {
  try {
    const v = localStorage.getItem( 'orbitals.tableCollapsed' );
    if( v === '1' || v === '0' )
      return v === '1';
  } catch { /* storage unavailable */ }

  // Starts collapsed where the full table would crowd the view: phones (either
  // way up) and short windows.
  return matchMedia(
    '(max-width: 640px), ' +
    '(orientation: portrait) and (max-width: 1024px), ' +
    '(max-height: 600px)' ).matches;
}

const glCanvas = document.getElementById( 'gl' );
const overlay = document.getElementById( 'overlay' );
const view = document.getElementById( 'view' );

// Exact device-pixel size of the view. Per-pixel noise must map 1:1 onto
// device pixels: any non-integer browser rescale (e.g. a 2x canvas on a 3x
// screen) turns white noise into a periodic moire.
let deviceSize = null;
try {
  const ro = new ResizeObserver( entries => {
    const box = entries[ 0 ].devicePixelContentBoxSize?.[ 0 ];
    deviceSize = box ? [ box.inlineSize, box.blockSize ] : null;
  });
  try {
    ro.observe( view, { box: 'device-pixel-content-box' });
  } catch {
    ro.observe( view );
  }
} catch { /* no ResizeObserver: fall back to clientWidth * devicePixelRatio */ }

// Render scale k (1 = native): the noise is rendered at 1/k of the device
// resolution and blitted up by exactly k with nearest-neighbour sampling, so
// each sample becomes a clean k x k block (never a moire).
let renderK = RES_K[ state.resMode ] ?? 1;

// The scale drawn at: Auto renders Expected at half resolution or lower (it
// has no noise to keep at one sample per pixel, is smoothed when scaled up,
// and costs far more per pixel in nearest color).
function viewK() {
  if( state.resMode === 'auto' && state.expected )
    return Math.max( 2, renderK );
  return renderK;
}

let slowSince = null;                  // Auto: when frames started being slow
let lastDevice = '';                   // the device-pixel size last seen ("WxH")
let renderer, tables;
try {
  tables = await loadTables();
  renderer = createRenderer( glCanvas, tables );
  // Momentum lines need float render targets (js/renderer.js canStreak).
  state.canStreak = renderer.canStreak;
  if( !state.canStreak ) {
    state.streaks = false;
  }
} catch( err ) {
  document.getElementById( 'error' ).textContent = err.message;
  document.getElementById( 'error' ).hidden = false;
  throw err;
}

let dirty = true;          // re-render while paused when something changes
let lastViews = null;      // [{ element, geo }] of the last rendered frame
// overlayKey (and crop) of what the overlay canvas shows
let overlayDrawn = '';

const app = {
  state,
  // The render scale the view is drawn at:
  //   1 = full resolution
  //   2 = half
  //   4 = quarter
  renderScale: () => viewK(),

  setResMode( m ) {
    state.resMode = m;
    renderK = RES_K[ m ] ?? 1;
    slowSince = null;
    syncControls( state );
    dirty = true;
  },

  // Side-by-side comparison (undocumented): shift-click another element to
  // show it next to the primary; shift-click it again or press Esc to clear.
  // Shift-click / long-press an element, or tap one while "Compare" is
  // armed: it becomes atom B (or stops being B if it already is).
  toggleSecond( z ) {
    const el = z && elementByZ( z );
    app.pickingSecond = false;
    if( el && el.supported && el !== state.element ) {
      state.second = state.second === el ? null : el;
      selectionChanged();
    } else {
      updateTable( app );
      updateElement( app );
    }
  },

  clearSecond() {
    const had = !!state.second;
    state.second = null;
    if( had ) {
      selectionChanged();
    }
  },

  // ‹ › (on the view, ← →): step atom A (which = 0) or B (1)
  // to the next selectable element, past the other atom, so a pair stays a
  // pair. What is shown carries over (a pick is re-applied to the new
  // atoms), so one subshell can be followed along a period.
  stepAtom( which, dir ) {
    const [ el, other ] = which ? [ state.second, state.element ] :
      [ state.element, state.second ];
    const z = el && stepElement( el.z, dir, other?.z );

    if( !z )
      return;

    if( which ) {
      state.second = elementByZ( z );
    } else {
      state.element = elementByZ( z );
    }

    selectionChanged();
  },

  swapAtoms() {
    if( !state.second )
      return;
    [ state.element, state.second ] = [ state.second, state.element ];
    selectionChanged();
  },

  pickingSecond: false,

  togglePicking() {
    app.pickingSecond = !app.pickingSecond;
    updateElement( app );
  },

  setElement( z ) {
    const el = z && elementByZ( z );
    // greyed-out elements can't be selected
    if( !el || !el.supported )
      return;
    // stepping onto the second atom
    if( state.second === el ) {
      state.second = null;
    }
    state.element = el;
    state.visible = ORBITALS.map(() => true );
    app.orbPick = null;
    selectionChanged();
  },

  setDensity( d ) {
    state.density = d;
    syncControls( state );
    dirty = true;
  },

  setGamma( g ) {
    state.gamma = g;
    syncControls( state );
    dirty = true;
  },

  setEqualize( b ) {
    state.equalize = b;
    syncControls( state );
    dirty = true;
  },

  setFixedScale( b ) {
    state.fixedScale = b;
    syncControls( state );
    dirty = true;
  },

  setCut( b ) {
    state.cut = b;
    syncControls( state );
    dirty = true;
  },

  setColor( m ) {
    state.color = m;
    syncControls( state );
    dirty = true;
  },

  setExpected( b ) {
    state.expected = b;
    // a new workload: re-try
    if( state.resMode === 'auto' ) {
      renderK = 1;
      slowSince = null;
    }
    syncControls( state );
    recorder?.refresh();
    dirty = true;
  },

  setScheme( s ) {
    state.scheme = s;
    state.schemePreview = null;
    // Phase and momentum color points: turn off what stops them.
    const off = schemeBlockers( s, state );
    if( off.includes( 'X-ray' )) {
      state.color = 'nearest';
    }
    if( off.includes( 'Expected' )) {
      state.expected = false;
    }
    syncControls( state );
    updateElement( app );
    dirty = true;
  },

  setStreaks( m ) {
    state.streaks = m;
    syncControls( state );
    dirty = true;
  },

  setFog( on ) {
    state.fogOn = on;
    syncControls( state );
    dirty = true;
  },

  setFogStrength( s ) {
    state.fogStrength = s;
    syncControls( state );
    dirty = true;
  },

  // the details chart: shell | subshell | compare
  setRadialMode( m ) {
    state.radialMode = m;
    dirty = true;
  },

  setMode( m ) {
    state.mode = m;
    syncControls( state );
    dirty = true;
  },

  setPaused( p ) {
    state.paused = p;
    syncControls( state );
  },

  // The eye: 'shown' (labels and controls), 'details' (and the element
  // facts, radial chart and frame rate), 'hidden' (a clean picture).
  setLabels( mode ) {
    state.overlay = mode !== 'hidden';
    state.details = mode === 'details';
    syncControls( state );
    dirty = true;
  },

  cycleLabels() {
    const now = !state.overlay ? 'hidden' : state.details ? 'details' : 'shown';
    app.setLabels({ shown: 'details', details: 'hidden', hidden: 'shown' }[ now ]);
  },

  // Orbital controls on the view (js/orbitalpick.js, js/orbitalui.js): the
  // pick says what was chosen; state.visible is written from it.
  orbPick: null,
  setOrbPick( pick ) {
    app.orbPick = pick;
    state.visible = configModel.mask( pick, atomsOf( state ));
    state.preview = null;
    updateElement( app );
    dirty = true;
  },

  // Tap (show only key; again: one level up) or, with add, add / remove it.
  tapOrb( key, add = false ) {
    const m = configModel;
    if( add ) {
      app.setOrbPick( m.toggle( app.orbPick, key ));
    } else {
      app.setOrbPick( m.tap( app.orbPick, key, atomsOf( state )));
    }
  },

  orbValence() {
    app.setOrbPick( configModel.valence());
  },

  previewOrbitals( mask ) {
    state.preview = mask;
    dirty = true;
  },

  // Palette picker hover: draw with this palette (and nearest color if it
  // needs it) without changing either.
  previewScheme( s ) {
    state.schemePreview = s;
    dirty = true;
  },

  // Periodic-table strip: collapsed shows only the current row. Remembered
  // per viewer; starts collapsed on phones.
  tableCollapsed: loadCollapsed(),
  setTableCollapsed( b ) {
    app.tableCollapsed = b;
    try { localStorage.setItem( 'orbitals.tableCollapsed', b ? '1' : '0' ); } catch { /* storage unavailable */ }
    updateTable( app );
  },

  // Reset: the view (orientation, zoom, spin), every rendering setting and
  // the orbitals shown go back to the defaults. The atoms, the background,
  // play / pause, the eye and the table's layout stay.
  reset() {
    Object.assign( state, DEFAULTS );
    state.schemePreview = null;
    state.orientation = defaultOrientation();
    state.zoom = 1;
    state.spin = defaultSpin();
    renderK = 1;
    slowSince = null;
    app.setOrbPick( null );              // every orbital; refreshes the controls
    syncControls( state );
    recorder.refresh();
    dirty = true;
  },

  step() {
    advance();
    dirty = true;
  },

  // Download what is on screen: the WebGL frame (kept by
  // preserveDrawingBuffer) plus the 2D overlay when it is shown.
  savePng() {
    const out = document.createElement( 'canvas' );
    out.width = glCanvas.width;
    out.height = glCanvas.height;
    const ctx = out.getContext( '2d' );
    ctx.drawImage( glCanvas, 0, 0 );
    if( state.overlay ) {
      ctx.drawImage( overlay, 0, 0 );
    }

    // the details chart is a canvas of its own
    const d = detailsImage( state );
    if( d ) {
      const k = out.width / overlay.clientWidth;
      ctx.drawImage( d.canvas, d.x * k, d.y * k, d.w * k, d.h * k );
    }

    out.toBlob( blob => {
      const a = document.createElement( 'a' );
      a.href = URL.createObjectURL( blob );
      a.download = `orbitals-${ state.element.symbol }-${ state.mode }.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL( a.href ), 1000 );
    }, 'image/png' );
  },

  // Printable page (print.html) in a new tab: this view on white, with
  // the element details. Everything it needs is in the URL (see
  // settingsParams in js/settings.js), so the page can be reloaded or
  // bookmarked.
  openPrintPage() {
    window.open( `print.html?${ settingsParams( state )}`, '_blank',
      'noopener' );
  },
};

attachControls( glCanvas, {
  getOrientation: () => state.orientation,
  setOrientation: q => { state.orientation = q; dirty = true; },
  getZoom: () => state.zoom,
  setZoom: z => { state.zoom = z; dirty = true; },
  setSpin: s => { state.spin = s; recorder?.refresh(); },
});

buildUI( app );
app.tables = tables;

// Video recording (red dot over the view). While it renders, the live view
// is frozen (see frame()).
const recorder = createRecorderUI({
  app,
  viewInfo: () => ({
    width: glCanvas.width, height: glCanvas.height,
    bohrPerPixel: lastViews?.[ 0 ]?.geo.bohrPerPixel ??
      viewGeometry( state.element, glCanvas.width, glCanvas.height, state.zoom,
        state.fixedScale ).bohrPerPixel,
    dpr: glCanvas.width / view.clientWidth || 1,
    panes: lastViews?.map( v => v.geo.rect ) ??
      [{ x: 0, y: 0, w: glCanvas.width, h: glCanvas.height }],
  }),
  views: () => paneViews( state ),
  changed: () => { dirty = true; },

  // While a video renders, the view shows each finished frame, scaled to
  // fit and letterboxed, on the overlay canvas (the live view is paused
  // underneath; it is redrawn when rendering ends). Smoothing averages the
  // noise when scaling down, which avoids moiré in this preview.
  preview: frame => {
    const g = overlay.getContext( '2d' );
    const W = overlay.width, H = overlay.height;
    const s = Math.min( W / frame.width, H / frame.height );
    const w = Math.round( frame.width * s ),
          h = Math.round( frame.height * s );
    g.save();
    g.fillStyle = '#000';
    g.fillRect( 0, 0, W, H );
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage( frame,
      Math.round(( W - w ) / 2 ), Math.round(( H - h ) / 2 ), w, h );
    g.restore();
    overlayDrawn = '';             // redraw the overlay over it afterwards
  },

  // Lay the strip out collapsed for a moment (no paint happens in between)
  // to measure it, whatever its current state; in its own place, the bar
  // hidden (else the two share the width, and the strip's cells shrink).
  tableHeight: () => {
    const pt = document.getElementById( 'ptable' ),
          bar = document.getElementById( 'recbar' ),
          hidden = pt.hidden,
          barHidden = bar.hidden,
          collapsed = app.tableCollapsed;
    pt.hidden = false;
    bar.hidden = true;
    if( !collapsed ) {
      app.tableCollapsed = true;
      updateTable( app );
    }
    const h = pt.getBoundingClientRect().height;
    if( !collapsed ) {
      app.tableCollapsed = false;
      updateTable( app );
    }
    pt.hidden = hidden;
    bar.hidden = barHidden;
    return h;
  },
  fitDock: fitLinks,
});

let detailsKey = '';
syncControls( state );
updateElement( app );

if( params.get( 'record' ) === '1' ) {
  recorder.open();
}
if( params.get( 'pick' )) {
  const pickKeys = params.get( 'pick' ).split( ',' );
  pickKeys.forEach(( key, i ) => app.tapOrb( key, i > 0 ));
}

// The state to draw: with a palette preview, that palette (without the
// modes that stop it, as picking it would) over the real state, which is
// left unchanged.
function previewed( s ) {
  const p = s.schemePreview;
  if( !p )
    return s;
  const off = schemeBlockers( p, s );
  return Object.create( s, {
    scheme: { value: p },
    color: { value: off.includes( 'X-ray' ) ? 'nearest' : s.color },
    expected: { value: off.includes( 'Expected' ) ? false : s.expected },
  });
}

function advance() {
  state.frame++;
  state.seed = !state.debugSeed ? randomSeed() : state.frame;
}

function resize() {
  const dpr = window.devicePixelRatio || 1;
  const [ dw, dh ] = deviceSize || [
    Math.round( view.clientWidth * dpr ),
    Math.round( view.clientHeight * dpr )];

  if( `${ dw }x${ dh }` !== lastDevice ) {
    lastDevice = `${ dw }x${ dh }`;
    if( state.resMode === 'auto' ) {
      renderK = 1;
      slowSince = null;
    }
    recorder.refresh();
  }
  if( overlay.width !== dw || overlay.height !== dh ) {
    overlay.width = dw;
    overlay.height = dh;
    dirty = true;
  }
  // The canvas always matches device pixels exactly; render scale is
  // applied inside the renderer (low-res pass + exact integer blit).
  if( glCanvas.width !== dw || glCanvas.height !== dh ) {
    glCanvas.width = dw;
    glCanvas.height = dh;
    dirty = true;
  }
}

// Auto resolution: if frames stay under ~45 fps for 1.5 s, halve the
// noise-canvas resolution (k = 1 -> 2 -> 4: full, half, quarter; Expected
// starts at 2). It is reset to full on element changes, resizes and
// Expected switches rather than probing upward, so it never oscillates.
function autoResolution( t ) {
  if( state.resMode !== 'auto' || state.paused ) {
    slowSince = null;
    return;
  }
  if( fps > 0 && fps < 45 ) {
    if( slowSince == null ) {
      slowSince = t;
    } else if( t - slowSince > 1500 && viewK() < 4 ) {
      renderK = 2 * viewK();
      slowSince = null;
      fps = 50;
      dirty = true;
    }
  } else {
    slowSince = null;
  }
}

let fps = 0,
    lastT = performance.now();
const scaleAnim = createScaleAnimator({
  duration: prefersReducedMotion() ? 0 : 450 });

let lastFrameT = null;

function frame( t ) {
  if( recorder.phase() === 'rendering' ) {
    // frozen while a video renders
    lastFrameT = null;
    requestAnimationFrame( frame );
    return;
  }
  resize();

  if( !state.paused ) {
    advance();
  }

  // Keep spinning (paused stops it too; dt capped so a background tab
  // doesn't jump on return).
  const dtSpin = lastFrameT == null ? 0 : Math.min( 100, t - lastFrameT );
  lastFrameT = t;
  if( state.spin && !state.paused && dtSpin > 0 ) {
    const dq = qAxisAngle( state.spin.axis, state.spin.rate * dtSpin );
    state.orientation = qNormalize( qMul( dq, state.orientation ));
    dirty = true;
  }
  // Ease the view scale toward the element's (or fixed) scale; with two
  // atoms, the larger of the two so their sizes compare directly.
  const atoms = atomsOf( state );
  state.baseHalf = scaleAnim.value( Math.max( ...atoms
    .map( el => baseHalf( el, state.fixedScale ))), t );

  if( scaleAnim.animating ) {
    dirty = true;
  }

  // A new sample every frame while playing; an Expected frame has no noise,
  // so it is drawn again only when something changed (dirty: a setting, a
  // resize, the spin).
  if(( !state.paused && !state.expected ) || dirty ) {
    // keep reproducible
    if( state.paused && state.debugSeed ) {
      state.seed = state.frame;
    }

    const k = viewK();
    const rects =
      splitViews( glCanvas.width, glCanvas.height, k, atoms.length );
    const views =
      paneViews( state ).map(( v, i ) => ({ ...v, rect: rects[ i ]}));
    const geos = renderer.renderViews( previewed( state ), k, views );
    lastViews = views.map(( v, i ) => ({ element: v.element, geo: geos[ i ]}));

    // The overlay (and the Render crop dimmed over it) is redrawn only when
    // something it shows has changed.
    // In the details, the about card: under the chart, with the view's
    // deep link (its orientation only while it is not turning).
    // While a render is set up, the overlay, the steppers and the view's
    // controls are laid out as the output frame has them (in the crop; no
    // details chart, which the frames leave out, and the frames' link).
    const pre = recorder.layout( lastViews );
    const shown = pre?.views ?? lastViews;

    let card = { frame: pre?.frame };
    if( state.details ) {
      if( pre ) {
        card = {
          link: deepLink( state, { still: !state.spin }),
          frame: pre.frame
        };
      } else {
        card = {
          link: deepLink( state, { still: !state.spin || state.paused }),
          chart: detailsShown( state )
        };
      }
    }

    const drawnOverlayKey = overlayKey( overlay, state, shown, null, card );
    const drawn = `${ drawnOverlayKey }|${ JSON.stringify( recorder.crop())}`;

    if( drawn !== overlayDrawn ) {
      app.aboutCard =
        drawOverlay( overlay, state, shown, null, card ).card;
      recorder.drawCrop( overlay );
      overlayDrawn = drawn;
    }
    placeAtomNav( shown, overlay, state.overlay );
    recorder.placeControls( pre );
    const detailsState = pre ? { ...state, details: false } : state;
    if( placeDetails( shown, overlay, detailsState )) {
      detailsKey = '';
    }

    // reset the dirty flag after rendering the frame
    dirty = false;

    // The details chart only changes with the atoms, the *target* view
    // scale, its mode and the theme, so it redraws once per switch rather
    // than every animation frame (or when placeDetails resized it).
    const target = viewGeometry( state.element, glCanvas.width,
      glCanvas.height, state.zoom, state.fixedScale );

    const key = [
      state.element.z,
      state.second?.z ?? 0,
      state.fixedScale,
      target.halfExtent[ 1 ].toFixed( 4 ),
      state.radialMode,
      state.mode,
      detailsShown( state )]
        .join( '|' );

    if( key !== detailsKey ) {
      detailsKey = key;
      drawDetails( state, target );
    }
  }

  const dt = t - lastT;
  lastT = t;

  if( dt > 0 ) {
    fps = fps * 0.9 + ( 1000 / dt ) * 0.1;
  }

  autoResolution( t );
  updatePerf( fps, viewK(), state.paused );
  requestAnimationFrame( frame );
}

if( state.paused ) {
  advance();
}

requestAnimationFrame( frame );

// Expose for the console / tests.
window.orbitalsApp = app;
