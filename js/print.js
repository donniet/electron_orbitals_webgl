// Printable page (print.html): one frame of the current view rendered on
// white at print resolution, in a box marking the bounds of the rendering,
// with ruled space for notes above and below and the element's details
// (element card, orbital table, radial density, model notes) underneath.
//
// The app's Print button passes the view in the URL, read as the app reads
// its own (js/settings.js: z, z2, q, zoom, density, … hide).
// Print-page options (also in its toolbar):
//   paper=letter|a4     grain=1|2|4 (image pixels per noise sample at 300/in)
//   seed=n              fixed random seed (default: a fresh sample)
//
// Page 2 ends with what the app is (js/about.js), the source and license,
// and a QR code of this view in the app (the deep link). Page 1's overlay
// has no about card: the eye's details are the app's.

import { ORBITALS } from './elements.js';
import { SUBSHELLS, CAPACITY, orbitalsOf, orbitalColor, SCHEME_LABELS,
         POINT_SCHEMES, schemeBlockers } from './orbitals.js';
import { loadTables } from './tables.js';
import { createRenderer, baseHalf, viewGeometry, splitViews }
  from './renderer.js';
import { hslCss, randomSeed } from './math.js';
import { readSettings, exposureText } from './settings.js';
import { expandLink } from './link.js';
import { drawOverlay } from './overlay.js';
import { periodGroup, en, rmsPm, modelNotes } from './facts.js';
import { renderTileCanvas } from './tile.js';
import { createRadialPlot, radialMode } from './radial.js';
import { paneViews } from './selection.js';
import { APP_NAME, APP_SUBTITLE, APP_DESCRIPTION, APP_NAMESAKE, QUIET,
         deepLink, qrOf, qrPath } from './about.js';
import { $, h } from './dom.js';

// The URL's parameters, with a deep link's x= expanded.
const params = expandLink( new URLSearchParams( location.search ));

// Paper sizes and margins (inches). The image is 300 pixels per inch. A
// pair fills the content width at 4:3 (two side-by-side panes); a single
// atom gets a box the size of one of those panes, centred, so it prints
// at the same size and with the same overlay as in a pair. Sizes are
// multiples of SIZE_STEP pixels so every grain divides them.
const PAPERS = {
  letter: { size: 'letter', w: 8.5, h: 11, margin: 0.5 },
  a4: { size: 'A4', w: 210 / 25.4, h: 297 / 25.4, margin: 12 / 25.4 },
};
const IMAGE_DPI = 300;
const CSS_DPI = 96;             // CSS px per inch
const ASPECT = 3 / 4;           // box height / width
const GRAINS = [ 1, 2, 4 ];     // image pixels per noise sample
const DEFAULT_GRAIN = 2;
const SIZE_STEP = 4;            // px: a multiple of every grain
const TILE_SCALE = 3;           // tile canvas pixels per CSS px (print-sharp)
const PAIR_TILE_SCALE = 0.6;    // a pair's tiles, relative to a single atom's
const RADIAL_DPR = 4;           // chart canvas pixels per CSS px (print-sharp)

const settings = readSettings( params );
const A = settings.element;
const B = settings.second;
const atoms = B ? [ A, B ] : [ A ];

// The orbitals hidden from the image (indices into ORBITALS).
const hidden = new Set(
  settings.visible.flatMap(( v, i ) => ( v ? [] : [ i ])));

const state = {
  ...settings,
  // what the renderer reads: the fog strength, or 0 when it is off
  get fog() { return this.fogOn ? this.fogStrength : 0; },
  // the eye's details are the app's; this page has its own
  details: false,
  mode: 'white',
  seed: 0,
};

// A pair shares one scale (the larger atom's), as in the app.
state.baseHalf =
  Math.max( ...atoms.map( el => baseHalf( el, state.fixedScale )));

const paperParam = params.get( 'paper' );
const grainParam = +params.get( 'grain' );
const opts = {
  paper: Object.hasOwn( PAPERS, paperParam ) ? paperParam : 'letter',
  grain: GRAINS.includes( grainParam ) ? grainParam : DEFAULT_GRAIN,
};
const fixedSeed = params.has( 'seed' ) ?
  parseInt( params.get( 'seed' ), 10 ) >>> 0 :
  null;

// ------------------------------------------------------------ page size
// Down to a multiple of SIZE_STEP.
const toStep = px => Math.floor( px / SIZE_STEP ) * SIZE_STEP;

// Image size (px) and its width on paper (CSS px) for this paper.
function imageSize( paper ) {
  const p = PAPERS[ paper ];
  const contentIn = p.w - 2 * p.margin;
  const pairW = toStep( contentIn * IMAGE_DPI );
  const H = toStep( pairW * ASPECT );
  if( B )
    return { W: pairW, H, cssW: contentIn * CSS_DPI };
  // one pane of a pair
  const W = splitViews( pairW, H, SIZE_STEP, 2 )[ 0 ].w;
  return { W, H, cssW: ( W / pairW ) * contentIn * CSS_DPI };
}

function applyPaper() {
  const p = PAPERS[ opts.paper ];
  $( '.sim' ).style.width = `${ imageSize( opts.paper ).cssW }px`;
  $( '#page-size' ).textContent =
    `@page { size: ${ p.size }; margin: ${ p.margin }in; }\n` +
    `:root { --paper-w: ${ p.w }in; --paper-h: ${ p.h }in; ` +
    `--margin: ${ p.margin }in; }`;
}

// ------------------------------------------------------------ rendering
let renderer = null;
const glCanvas = document.createElement( 'canvas' );
const overlay = document.createElement( 'canvas' );
const compose = document.createElement( 'canvas' );
let imageUrl = null;

// Render one frame into the box image. Returns a promise that settles once
// the image has loaded (so printing right after shows it).
async function renderImage() {
  const { W, H, cssW } = imageSize( opts.paper );
  for( const c of [ glCanvas, overlay, compose ]) {
    c.width = W;
    c.height = H;
  }
  state.seed = fixedSeed ?? randomSeed();
  const k = opts.grain;
  const rects = splitViews( W, H, k, atoms.length );
  // visibility shared, as in the app
  const views =
    paneViews( state ).map(( v, i ) => ({ ...v, rect: rects[ i ]}));
  const geos = renderer.renderViews( state, k, views );

  // Overlay at the proportions it has in a view of the box's CSS width.
  const shown =
    views.map(( v, i ) => ({ element: v.element, geo: geos[ i ]}));
  drawOverlay( overlay, state, shown, W / cssW );
  const ctx = compose.getContext( '2d' );
  ctx.drawImage( glCanvas, 0, 0 );
  ctx.drawImage( overlay, 0, 0 );

  const blob = await new Promise( r => compose.toBlob( r, 'image/png' ));
  if( imageUrl ) {
    URL.revokeObjectURL( imageUrl );
  }
  imageUrl = URL.createObjectURL( blob );
  const img = $( '#sim-img' );
  await new Promise(( resolve, reject ) => {
    img.onload = resolve;
    img.onerror = reject;
    img.src = imageUrl;
  });
  const names = atoms.map( el => el.name ).join( ' and ' );
  const what = state.expected ?
    'the expected (noise-free) density' :
    'one frame of sampled detections';
  img.alt = `Electron orbitals of ${ names }: ${ what }`;
  $( '#caption' ).textContent = caption( W, H );
}

// What the palettes show, for the caption.
const PALETTE_NOTES = {
  valence: 'core blue, valence amber',
  phase: 'red ψ > 0, blue ψ < 0',
  momentum: 'local RMS momentum, slow blue to fast amber',
};
// The momentum palette under X-ray (with Expected).
const COLUMN_MOMENTUM_NOTE = 'RMS momentum along each line of sight, slow blue to fast amber';

const STREAK_NOTES = {
  local: 'momentum lines: local spread',
  global: 'momentum lines: whole-orbital sample',
};

function caption( W, H ) {
  const k = opts.grain;
  const equalized = state.equalize ? ' (equalized, not to scale)' : '';
  const parts = [
    state.expected ? 'Expected: mean detections, no noise' : 'One frame',
    `exposure ${ exposureText( state.density )}${ equalized }`,
    `full brightness at ${ state.kMax } counts`,
    `gamma ${ state.gamma.toFixed( 2 )}`,
    state.color === 'nearest' ? 'nearest color' : 'blended color',
  ];
  if( state.scheme !== 'shape' ) {
    // A palette that colors points draws as shape where it cannot be
    // drawn (schemeBlockers).
    if( POINT_SCHEMES.has( state.scheme ) && schemeBlockers( state.scheme, state ).length ) {
      parts.push( 'palette: shape' );
    } else {
      const label = SCHEME_LABELS[ state.scheme ].toLowerCase();
      const note = state.scheme === 'momentum' && state.color !== 'nearest'
        ? COLUMN_MOMENTUM_NOTE : PALETTE_NOTES[ state.scheme ];
      parts.push( `palette: ${ label }` + ( note ? ` (${ note })` : '' ));
    }
  }
  if( state.cut ) {
    parts.push( 'cut away: half behind the nucleus' );
  }
  if( state.fog > 0 && state.color === 'nearest' ) {
    parts.push( `depth fog ${ state.fog }` );
  }
  if( state.streaks && state.color === 'nearest' && !state.expected ) {
    parts.push( STREAK_NOTES[ state.streaks ]);
  }
  if( state.fixedScale ) {
    parts.push( 'fixed scale' );
  }
  if( state.zoom !== 1 ) {
    parts.push( `zoom ${ +state.zoom.toFixed( 2 )}×` );
  }
  parts.push( `${ IMAGE_DPI / k } samples/in (${ W / k } × ${ H / k })` );
  if( !state.expected ) {
    parts.push( `seed ${ state.seed }` );
  }
  return parts.join( ' · ' );
}

// ------------------------------------------------------------ details
const SHELL_LETTER = { 1: 'K', 2: 'L', 3: 'M', 4: 'N', 5: 'O', 6: 'P' };

// Swatch color for an orbital in a color scheme: paler for low-chroma
// (inner-shell) orbitals, approximating how they read in the render
// (saturation up to 90%; lightness 55% when vivid to 80% when pale).
function orbitalCss( o, el, scheme = 'shape' ) {
  const { hue, chroma: c } = orbitalColor( o, el, scheme );
  return hslCss( hue, Math.round( 90 * c ), Math.round( 55 + 25 * ( 1 - c )));
}

function tile( el, scale = 1 ) {
  const label = `${ el.name }, atomic number ${ el.z }, mass ${ el.mass }`;
  const c = h( 'canvas', { class: 'tile', role: 'img', 'aria-label': label });
  renderTileCanvas( c, el, scale, TILE_SCALE );
  return c;
}

const ion = el => `${ el.ionizationEnergy.toFixed( 3 )} eV`;
const radius = el => `${ el.atomicRadius.toFixed( 0 )} pm`;

function renderCard() {
  const card = $( '#element-card' );
  if( !B ) {
    const row = ( k, v ) => h( 'div', { class: 'info-row' },
      h( 'span', { class: 'k' }, k ),
      h( 'span', { class: 'v' }, v ));
    const info = h( 'div', { class: 'card-info' },
      h( 'div', { class: 'card-name' }, A.name ),
      h( 'div', { class: 'card-cat' }, A.category ),
      row( 'Configuration', A.config ),
      row( 'Period / Group', periodGroup( A )),
      row( 'Electronegativity', en( A )),
      row( '1st ionization', ion( A )),
      row( 'Atomic radius (Rahm)', radius( A )));
    card.replaceChildren( tile( A ), info );
    return;
  }

  card.classList.add( 'cmp' );
  const side = ( el, badge ) => h( 'div', { class: 'cmp-atom' },
    h( 'span', { class: 'badge' }, badge ),
    tile( el, PAIR_TILE_SCALE ),
    h( 'div', {},
      h( 'div', { class: 'card-name' }, el.name ),
      h( 'div', { class: 'card-cat' }, el.category )));
  const row = ( k, f ) => h( 'tr', {},
    h( 'th', {}, k ),
    h( 'td', {}, f( A )),
    h( 'td', {}, f( B )));
  const head = h( 'tr', {},
    h( 'th', {}),
    h( 'th', {}, `A · ${ A.symbol }` ),
    h( 'th', {}, `B · ${ B.symbol }` ));
  card.replaceChildren(
    h( 'div', { class: 'cmp-head' }, side( A, 'A' ), side( B, 'B' )),
    h( 'table', { class: 'cmp-table' },
      h( 'thead', {}, head ),
      h( 'tbody', {},
        row( 'Configuration', el => el.configShort ),
        row( 'Period / Group', periodGroup ),
        row( 'Electronegativity', en ),
        row( '1st ionization', ion ),
        row( 'Atomic radius (Rahm)', radius ))));
}

// Occupied subshells (of either atom), grouped by shell n. Subshells hidden
// from the image are marked; a note lists them (and single hidden orbitals).
function renderLegend() {
  const cmp = !!B;
  const occOf = ( el, idx ) =>
    idx.reduce(( a, i ) => a + el.occupancy[ i ], 0 );
  const owner = i => atoms.find( el => el.occupancy[ i ] > 0 ) ?? A;
  // an electron count, or a dash for none
  const count = c => ( c ? String( c ) : '—' );
  const th = ( text, cls = '' ) => h( 'th', { class: cls, html: text });
  const tag = text => h( 'span', { class: 'tag' }, text );

  let head;
  if( cmp ) {
    head = [
      th( '' ), th( 'Subshell' ),
      th( `e⁻ ${ A.symbol }`, 'num' ), th( `e⁻ ${ B.symbol }`, 'num' ),
      th( `Z<sub>eff</sub> ${ A.symbol }`, 'num' ),
      th( `Z<sub>eff</sub> ${ B.symbol }`, 'num' ),
      th( `r<sub>rms</sub> ${ A.symbol }`, 'num' ),
      th( `r<sub>rms</sub> ${ B.symbol }`, 'num' ),
    ];
  } else {
    head = [
      th( '' ), th( 'Subshell' ), th( 'e⁻', 'num' ),
      th( 'Z<sub>eff</sub>', 'num' ), th( 'r<sub>rms</sub> pm', 'num' ),
    ];
  }
  const cols = head.length;

  const rows = [];
  const hiddenNames = [];
  const occupied =
    SUBSHELLS.filter( sh => atoms.some( el => el.subshells[ sh.id ]));
  const ns = [ ...new Set( occupied.map( sh => sh.n ))]
    .sort(( a, b ) => a - b );

  for( const n of ns ) {
    const shells = occupied.filter( sh => sh.n === n );
    const idxAll = shells.flatMap( sh => orbitalsOf( sh.id ));
    const totals = atoms.map( el => occOf( el, idxAll ));
    const letter = `<span class="shell-letter">${ SHELL_LETTER[ n ]}</span>`;
    const blanks = Array.from({ length: cols - 2 - totals.length },
      () => h( 'td' ));
    rows.push( h( 'tr', { class: 'shell' },
      h( 'td', { colspan: '2', html: `n = ${ n } ${ letter }` }),
      ...totals.map( t => h( 'td', { class: 'num' }, count( t ))),
      ...blanks ));

    for( const sh of shells ) {
      const idx = orbitalsOf( sh.id );
      const occ = atoms.map( el => occOf( el, idx ));
      // Hidden (in both panes): of the orbitals either atom occupies.
      const occAny =
        idx.filter( i => atoms.some( el => el.occupancy[ i ] > 0 ));
      const hid = occAny.filter( i => hidden.has( i ));
      const allHidden = occAny.length > 0 && hid.length === occAny.length;
      const label = h( 'td', { class: 'orb-label' }, sh.id );
      if( allHidden ) {
        hiddenNames.push( sh.id );
        label.append( tag( ' hidden' ));
      } else {
        hiddenNames.push( ...hid.map( i => ORBITALS[ i ].label ));
        if( hid.length ) {
          label.append( tag( ' partly hidden' ));
        }
      }

      // an occupied subshell's Z_eff, else blank
      const zeff = ( el, c ) =>
        ( c ? el.zeffBySubshell[ sh.id ].toFixed( 3 ) : '' );

      let numbers;
      if( cmp ) {
        numbers = [
          count( occ[ 0 ]), count( occ[ 1 ]),
          zeff( A, occ[ 0 ]), zeff( B, occ[ 1 ]),
          rmsPm( A, sh ), rmsPm( B, sh ),
        ];
      } else {
        numbers = [
          occ[ 0 ] ? `${ occ[ 0 ]}/${ CAPACITY[ sh.l ]}` : '—',
          zeff( A, occ[ 0 ]),
          rmsPm( A, sh ),
        ];
      }

      const swatches = idx.map( i => {
        const color = orbitalCss( ORBITALS[ i ], owner( i ), state.scheme );
        return h( 'span', { class: 'swatch', style: `background:${ color }` });
      });

      rows.push( h( 'tr', { class: 'sub' + ( allHidden ? ' hidden' : '' )},
        h( 'td', { class: 'swatches' }, ...swatches ),
        label,
        ...numbers.map( v => h( 'td', { class: 'num' }, v ))));
    }
  }

  $( '#legend' ).replaceChildren(
    h( 'thead', {}, h( 'tr', {}, ...head )),
    h( 'tbody', {}, ...rows ));
  const note = $( '#hidden-note' );
  note.hidden = hiddenNames.length === 0;
  note.innerHTML = hiddenNames.length ?
    `Not shown in the image: ${ hiddenNames.join( ', ' )}.` :
    '';
}

function renderRadial() {
  const { W, H } = imageSize( opts.paper );
  const plot = createRadialPlot( $( '#radial' ), null,
    { theme: 'light', dpr: RADIAL_DPR });
  // x range: A's view radius (the shorter half-dimension of a view at this
  // zoom), as in the app's details chart, whatever the box's shape.
  const side = Math.min( W, H );
  const view = viewGeometry( A, side, side, state.zoom, state.fixedScale );
  plot.draw( state, view );
  if( radialMode( state, A ) === 'compare' ) {
    $( '#radial' ).setAttribute( 'aria-label',
      `Total radial electron density of ${ A.name } and ${ B.name } ` +
      'versus distance from the nucleus' );
  }
}

const DATE_FORMAT = { year: 'numeric', month: 'long', day: 'numeric' };

function renderText() {
  const name = el => `${ el.name } (${ el.symbol }) · Z = ${ el.z }`;
  const title = B ? `${ name( A )}  vs  ${ name( B )}` : name( A );
  for( const t of document.querySelectorAll( '.title' )) {
    t.textContent = title;
  }
  const symbols = atoms.map( el => el.symbol ).join( ' vs ' );
  document.title = `${ symbols } · ${ APP_NAME } · Print`;
  $( '#date' ).textContent =
    new Date().toLocaleDateString( undefined, DATE_FORMAT );
  const notes = modelNotes( atoms );
  $( '#model-notes' ).hidden = notes.length === 0;
  $( '#model-notes' ).textContent = notes.join( ' ' );
}

const SVG_NS = 'http://www.w3.org/2000/svg';

// What the app is, and this view in it: the deep link (as still, and on
// the app's own dark background) as a QR code and as text.
function renderAbout() {
  const link = deepLink( state, { still: true, theme: false });
  const qr = qrOf( link );
  // modules across, the quiet zone included
  const n = qr.size + 2 * QUIET;
  const svg = $( '#about-qr' );
  svg.setAttribute( 'viewBox', `0 0 ${ n } ${ n }` );
  const rect = document.createElementNS( SVG_NS, 'rect' );
  rect.setAttribute( 'width', n );
  rect.setAttribute( 'height', n );
  rect.setAttribute( 'fill', '#fff' );
  const path = document.createElementNS( SVG_NS, 'path' );
  path.setAttribute( 'd', qrPath( qr ));
  svg.replaceChildren( rect, path );
  $( '#about-name' ).textContent = APP_NAME;
  $( '#about-sub' ).textContent = `· ${ APP_SUBTITLE }`;
  $( '#about-desc' ).textContent = `${ APP_DESCRIPTION } ${ APP_NAMESAKE }`;
  $( '#about-url' ).textContent = link;
}

// ------------------------------------------------------------ toolbar
function setStatus( text ) {
  $( '#status' ).textContent = text;
}

// Reflect the options in the URL so a reload keeps them.
function syncUrl() {
  const p = new URLSearchParams( location.search );
  p.set( 'paper', opts.paper );
  p.set( 'grain', String( opts.grain ));
  history.replaceState( null, '', `${ location.pathname }?${ p }` );
}

async function rerender( what ) {
  setStatus( 'Rendering…' );
  try {
    await renderImage();
    if( what === 'paper' ) {
      renderRadial();
    }
    setStatus( '' );
  } catch( err ) {
    showError( err );
  }
}

function showError( err ) {
  $( '#error' ).textContent = err.message || String( err );
  $( '#error' ).hidden = false;
  setStatus( '' );
}

$( '#paper' ).value = opts.paper;
$( '#grain' ).value = String( opts.grain );
$( '#paper' ).addEventListener( 'change', e => {
  opts.paper = e.target.value;
  applyPaper();
  syncUrl();
  rerender( 'paper' );
});
$( '#grain' ).addEventListener( 'change', e => {
  opts.grain = +e.target.value;
  syncUrl();
  rerender();
});
$( '#resample' ).addEventListener( 'click', () => rerender());
$( '#do-print' ).addEventListener( 'click', () => window.print());

applyPaper();
renderText();
renderAbout();
renderCard();
renderLegend();
renderRadial();

try {
  renderer = createRenderer( glCanvas, await loadTables());
  // momentum lines need float render targets
  if( !renderer.canStreak ) {
    state.streaks = false;
  }
  await rerender();
  // for tests / headless capture
  document.body.dataset.ready = '1';
} catch( err ) {
  showError( err );
}

window.printPage = { state, opts };
