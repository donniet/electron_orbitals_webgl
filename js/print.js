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
import { SUBSHELLS, CAPACITY, orbitalsOf, orbitalColor, SCHEME_LABELS, NEAREST_ONLY_SCHEMES } from './orbitals.js';
import { loadTables } from './tables.js';
import { createRenderer, baseHalf, viewGeometry, splitViews } from './renderer.js';
import { hslCss } from './math.js';
import { readSettings, exposureText } from './settings.js';
import { expandLink } from './link.js';
import { drawOverlay } from './overlay.js';
import { periodGroup, en, rmsPm, modelNotes } from './facts.js';
import { renderTileCanvas } from './tile.js';
import { createRadialPlot, radialMode } from './radial.js';
import { paneViews } from './selection.js';
import { APP_NAME, APP_SUBTITLE, APP_DESCRIPTION, APP_NAMESAKE, deepLink, qrOf, qrPath } from './about.js';
import { $, h } from './dom.js';

const params = expandLink( new URLSearchParams( location.search ));     // a deep link's x= too

// Paper sizes and margins (inches). The image is 300 pixels per inch. A
// pair fills the content width at 4:3 (two side-by-side panes); a single
// atom gets a box the size of one of those panes, centred, so it prints
// at the same size and with the same overlay as in a pair. Sizes are
// multiples of 4 pixels so every grain divides them.
const PAPERS = {
  letter: { size: 'letter', w: 8.5, h: 11, margin: 0.5 },
  a4: { size: 'A4', w: 210 / 25.4, h: 297 / 25.4, margin: 12 / 25.4 },
};
const IMAGE_DPI = 300;
const CSS_DPI = 96;             // CSS px per inch
const ASPECT = 3 / 4;           // box height / width
const TILE_SCALE = 3;           // tile canvas pixels per CSS px (print-sharp)

const settings = readSettings( params );
const A = settings.element;
const B = settings.second;
const atoms = B ? [ A, B ] : [ A ];
const hidden = new Set( settings.visible.flatMap(( v, i ) => ( v ? [] : [ i ])));

const state = {
  ...settings,
  get fog() { return this.fogOn ? this.fogStrength : 0; },
  details: false,              // the eye's details are the app's; this page has its own
  mode: 'white',
  seed: 0,
};
// A pair shares one scale (the larger atom's), as in the app.
state.baseHalf = Math.max( ...atoms.map( el => baseHalf( el, state.fixedScale )));

const opts = {
  paper: PAPERS[ params.get( 'paper' )] ? params.get( 'paper' ) : 'letter',
  grain: [ 1, 2, 4 ].includes( +params.get( 'grain' )) ? +params.get( 'grain' ) : 2,
};
const fixedSeed = params.has( 'seed' ) ? parseInt( params.get( 'seed' ), 10 ) >>> 0 : null;

// ------------------------------------------------------------ page size
// Image size (px) and its width on paper (CSS px) for this paper.
function imageSize( paper ) {
  const p = PAPERS[ paper ];
  const contentIn = p.w - 2 * p.margin;
  const pairW = Math.floor(( contentIn * IMAGE_DPI ) / 4 ) * 4;
  const H = Math.floor(( pairW * ASPECT ) / 4 ) * 4;
  if( B ) return { W: pairW, H, cssW: contentIn * CSS_DPI };
  const W = splitViews( pairW, H, 4, 2 )[ 0 ].w;           // one pane of a pair
  return { W, H, cssW: ( W / pairW ) * contentIn * CSS_DPI };
}

function applyPaper() {
  const p = PAPERS[ opts.paper ];
  $( '.sim' ).style.width = `${ imageSize( opts.paper ).cssW }px`;
  $( '#page-size' ).textContent =
    `@page { size: ${ p.size }; margin: ${ p.margin }in; }\n` +
    `:root { --paper-w: ${ p.w }in; --paper-h: ${ p.h }in; --margin: ${ p.margin }in; }`;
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
  for( const c of [ glCanvas, overlay, compose ]) { c.width = W; c.height = H; }
  state.seed = fixedSeed ?? (( Math.random() * 4294967296 ) >>> 0 );
  const k = opts.grain;
  const rects = splitViews( W, H, k, atoms.length );
  const views = paneViews( state ).map(( v, i ) => ({ ...v, rect: rects[ i ]}));   // visibility shared, as in the app
  const geos = renderer.renderViews( state, k, views );
  // Overlay at the proportions it has in a view of the box's CSS width.
  drawOverlay( overlay, state, views.map(( v, i ) => ({ element: v.element, geo: geos[ i ]})), W / cssW );
  const ctx = compose.getContext( '2d' );
  ctx.drawImage( glCanvas, 0, 0 );
  ctx.drawImage( overlay, 0, 0 );

  const blob = await new Promise( r => compose.toBlob( r, 'image/png' ));
  if( imageUrl ) URL.revokeObjectURL( imageUrl );
  imageUrl = URL.createObjectURL( blob );
  const img = $( '#sim-img' );
  await new Promise(( resolve, reject ) => {
    img.onload = resolve;
    img.onerror = reject;
    img.src = imageUrl;
  });
  img.alt = `Electron orbitals of ${ atoms.map( el => el.name ).join( ' and ' )}: ${ state.expected ? 'the expected (noise-free) density' : 'one frame of sampled detections' }`;
  $( '#caption' ).textContent = caption( W, H );
}

function caption( W, H ) {
  const k = opts.grain;
  const parts = [
    state.expected ? 'Expected: mean detections, no noise' : 'One frame',
    `exposure ${ exposureText( state.density )}` + ( state.equalize ? ' (equalized, not to scale)' : '' ),
    `full brightness at ${ state.kMax } counts`,
    `gamma ${ state.gamma.toFixed( 2 )}`,
    state.color === 'nearest' ? 'nearest color' : 'blended color',
  ];
  if( state.scheme !== 'shape' ) {
    const caption = {
      valence: 'core blue, valence amber',
      phase: 'red ψ > 0, blue ψ < 0',
      momentum: 'local RMS momentum, slow blue to fast amber',
    }[ state.scheme ];
    if( NEAREST_ONLY_SCHEMES.has( state.scheme ) && ( state.color !== 'nearest' || state.expected )) parts.push( 'palette: shape' );
    else parts.push( `palette: ${ SCHEME_LABELS[ state.scheme ].toLowerCase()}` + ( caption ? ` (${ caption })` : '' ));
  }
  if( state.cut ) parts.push( 'cut away: half behind the nucleus' );
  if( state.fog > 0 && state.color === 'nearest' ) parts.push( `depth fog ${ state.fog }` );
  if( state.streaks && state.color === 'nearest' && !state.expected ) {
    parts.push({ local: 'momentum lines: local spread',
      global: 'momentum lines: whole-orbital sample' }[ state.streaks ]);
  }
  if( state.fixedScale ) parts.push( 'fixed scale' );
  if( state.zoom !== 1 ) parts.push( `zoom ${ +state.zoom.toFixed( 2 )}×` );
  parts.push( `${ IMAGE_DPI / k } samples/in (${ W / k } × ${ H / k })` );
  if( !state.expected ) parts.push( `seed ${ state.seed }` );
  return parts.join( ' · ' );
}

// ------------------------------------------------------------ details
const SHELL_LETTER = { 1: 'K', 2: 'L', 3: 'M', 4: 'N', 5: 'O', 6: 'P' };

// Swatch color for an orbital in a color scheme: paler for low-chroma
// (inner-shell) orbitals, approximating how they read in the render.
function orbitalCss( o, el, scheme = 'shape' ) {
  const { hue, chroma: c } = orbitalColor( o, el, scheme );
  return hslCss( hue, Math.round( 90 * c ), Math.round( 55 + 25 * ( 1 - c )));
}

function tile( el, scale = 1 ) {
  const c = h( 'canvas', { class: 'tile', role: 'img', 'aria-label': `${ el.name }, atomic number ${ el.z }, mass ${ el.mass }` });
  renderTileCanvas( c, el, scale, TILE_SCALE );
  return c;
}

const ion = el => `${ el.ionizationEnergy.toFixed( 3 )} eV`;
const radius = el => `${ el.atomicRadius.toFixed( 0 )} pm`;

function renderCard() {
  const card = $( '#element-card' );
  if( !B ) {
    const row = ( k, v ) => h( 'div', { class: 'info-row' }, h( 'span', { class: 'k' }, k ), h( 'span', { class: 'v' }, v ));
    card.replaceChildren( tile( A ), h( 'div', { class: 'card-info' },
      h( 'div', { class: 'card-name' }, A.name ),
      h( 'div', { class: 'card-cat' }, A.category ),
      row( 'Configuration', A.config ),
      row( 'Period / Group', periodGroup( A )),
      row( 'Electronegativity', en( A )),
      row( '1st ionization', ion( A )),
      row( 'Atomic radius (Rahm)', radius( A ))));
    return;
  }
  card.classList.add( 'cmp' );
  const side = ( el, badge ) => h( 'div', { class: 'cmp-atom' },
    h( 'span', { class: 'badge' }, badge ), tile( el, 0.6 ),
    h( 'div', {}, h( 'div', { class: 'card-name' }, el.name ), h( 'div', { class: 'card-cat' }, el.category )));
  const row = ( k, f ) => h( 'tr', {}, h( 'th', {}, k ), h( 'td', {}, f( A )), h( 'td', {}, f( B )));
  card.replaceChildren(
    h( 'div', { class: 'cmp-head' }, side( A, 'A' ), side( B, 'B' )),
    h( 'table', { class: 'cmp-table' },
      h( 'thead', {}, h( 'tr', {}, h( 'th', {}), h( 'th', {}, `A · ${ A.symbol }` ), h( 'th', {}, `B · ${ B.symbol }` ))),
      h( 'tbody', {},
        row( 'Configuration', el => el.configShort ),
        row( 'Period / Group', periodGroup ),
        row( 'Electronegativity', en ),
        row( '1st ionization', ion ),
        row( 'Atomic radius (Rahm)', radius ))));
}

// Occupied subshells (of either atom), grouped by shell n. Subshells hidden from the image are
// marked; a note lists them (and single hidden orbitals).
function renderLegend() {
  const cmp = !!B;
  const occOf = ( el, idx ) => idx.reduce(( a, i ) => a + el.occupancy[ i ], 0 );
  const owner = i => atoms.find( el => el.occupancy[ i ] > 0 ) || A;
  const th = ( text, cls = '' ) => h( 'th', { class: cls, html: text });
  const head = cmp
    ? [ th( '' ), th( 'Subshell' ), th( `e⁻ ${ A.symbol }`, 'num' ), th( `e⁻ ${ B.symbol }`, 'num' ),
      th( `r<sub>rms</sub> ${ A.symbol }`, 'num' ), th( `r<sub>rms</sub> ${ B.symbol }`, 'num' )]
    : [ th( '' ), th( 'Subshell' ), th( 'e⁻', 'num' ), th( 'Z<sub>eff</sub>', 'num' ), th( 'r<sub>rms</sub> pm', 'num' )];
  const cols = head.length;

  const rows = [];
  const hiddenNames = [];
  const occupied = SUBSHELLS.filter( sh => atoms.some( el => el.subshells[ sh.id ]));
  for( const n of [ ...new Set( occupied.map( sh => sh.n ))].sort(( a, b ) => a - b )) {
    const shells = occupied.filter( sh => sh.n === n );
    const idxAll = shells.flatMap( sh => orbitalsOf( sh.id ));
    const totals = atoms.map( el => occOf( el, idxAll ));
    rows.push( h( 'tr', { class: 'shell' },
      h( 'td', { colspan: '2', html: `n = ${ n } <span class="shell-letter">${ SHELL_LETTER[ n ]}</span>` }),
      ...totals.map( t => h( 'td', { class: 'num' }, t ? String( t ) : '—' )),
      ...Array.from({ length: cols - 2 - totals.length }, () => h( 'td' ))));
    for( const sh of shells ) {
      const idx = orbitalsOf( sh.id );
      const occ = atoms.map( el => occOf( el, idx ));
      // Hidden (in both panes): of the orbitals either atom occupies.
      const occAny = idx.filter( i => atoms.some( el => el.occupancy[ i ] > 0 ));
      const hid = occAny.filter( i => hidden.has( i ));
      const allHidden = occAny.length > 0 && hid.length === occAny.length;
      if( allHidden ) hiddenNames.push( sh.id );
      else hiddenNames.push( ...hid.map( i => ORBITALS[ i ].label ));
      const label = h( 'td', { class: 'orb-label' }, sh.id );
      if( allHidden ) label.append( h( 'span', { class: 'tag' }, ' hidden' ));
      else if( hid.length ) label.append( h( 'span', { class: 'tag' }, ' partly hidden' ));
      const numbers = cmp
        ? [ occ[ 0 ] ? String( occ[ 0 ]) : '—', occ[ 1 ] ? String( occ[ 1 ]) : '—', rmsPm( A, sh ), rmsPm( B, sh )]
        : [ occ[ 0 ] ? `${ occ[ 0 ]}/${ CAPACITY[ sh.l ]}` : '—', occ[ 0 ] ? A.zeffBySubshell[ sh.id ].toFixed( 3 ) : '', rmsPm( A, sh )];
      rows.push( h( 'tr', { class: 'sub' + ( allHidden ? ' hidden' : '' )},
        h( 'td', { class: 'swatches' }, ...idx.map( i =>
          h( 'span', { class: 'swatch', style: `background:${ orbitalCss( ORBITALS[ i ], owner( i ), state.scheme )}` }))),
        label, ...numbers.map( v => h( 'td', { class: 'num' }, v ))));
    }
  }
  $( '#legend' ).replaceChildren( h( 'thead', {}, h( 'tr', {}, ...head )), h( 'tbody', {}, ...rows ));
  const note = $( '#hidden-note' );
  note.hidden = hiddenNames.length === 0;
  note.innerHTML = hiddenNames.length
    ? `Not shown in the image: ${ hiddenNames.join( ', ' )}.` : '';
}

function renderRadial() {
  const { W, H } = imageSize( opts.paper );
  const plot = createRadialPlot( $( '#radial' ), null, { theme: 'light', dpr: 4 });
  // x range: A's view radius (the shorter half-dimension of a view at this
  // zoom), as in the app's details chart, whatever the box's shape.
  const side = Math.min( W, H );
  plot.draw( state, viewGeometry( A, side, side, state.zoom, state.fixedScale ));
  if( radialMode( state, A ) === 'compare' ) $( '#radial' ).setAttribute( 'aria-label',
    `Total radial electron density of ${ A.name } and ${ B.name } versus distance from the nucleus` );
}

function renderText() {
  const name = el => `${ el.name } (${ el.symbol }) · Z = ${ el.z }`;
  for( const t of document.querySelectorAll( '.title' )) t.textContent = B ? `${ name( A )}  vs  ${ name( B )}` : name( A );
  document.title = `${ atoms.map( el => el.symbol ).join( ' vs ' )} · ${ APP_NAME } · Print`;
  $( '#date' ).textContent = new Date().toLocaleDateString( undefined, { year: 'numeric', month: 'long', day: 'numeric' });
  const notes = modelNotes( atoms );
  $( '#model-notes' ).hidden = notes.length === 0;
  $( '#model-notes' ).textContent = notes.join( ' ' );
}

// What the app is, and this view in it: the deep link (as still, and on
// the app's own dark background) as a QR code and as text.
function renderAbout() {
  const link = deepLink( state, { still: true, theme: false });
  const qr = qrOf( link ), n = qr.size + 8;
  const svg = $( '#about-qr' ), NS = 'http://www.w3.org/2000/svg';
  svg.setAttribute( 'viewBox', `0 0 ${ n } ${ n }` );
  const rect = document.createElementNS( NS, 'rect' ), path = document.createElementNS( NS, 'path' );
  Object.entries({ width: n, height: n, fill: '#fff' }).forEach(([ k, v ]) => rect.setAttribute( k, v ));
  path.setAttribute( 'd', qrPath( qr ));
  svg.replaceChildren( rect, path );
  $( '#about-name' ).textContent = APP_NAME;
  $( '#about-sub' ).textContent = `· ${ APP_SUBTITLE }`;
  $( '#about-desc' ).textContent = `${ APP_DESCRIPTION } ${ APP_NAMESAKE }`;
  $( '#about-url' ).textContent = link;
}

// ------------------------------------------------------------ toolbar
function setStatus( text ) { $( '#status' ).textContent = text; }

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
    if( what === 'paper' ) renderRadial();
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
$( '#paper' ).addEventListener( 'change', e => { opts.paper = e.target.value; applyPaper(); syncUrl(); rerender( 'paper' ); });
$( '#grain' ).addEventListener( 'change', e => { opts.grain = +e.target.value; syncUrl(); rerender(); });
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
  if( !renderer.canStreak ) state.streaks = false;  // momentum lines need float render targets
  await rerender();
  document.body.dataset.ready = '1';           // for tests / headless capture
} catch( err ) {
  showError( err );
}

window.printPage = { state, opts };
