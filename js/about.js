// What the app is called and what it shows, and the about card: the name,
// a line on the picture and a QR code of the deep link (the view as a
// URL), drawn by the overlay in the eye's details state (overlay.js), so
// it is in the view, saved pictures and video frames alike; the print
// page puts it on its second page.

import { encodeQr } from './qr.js';
import { linkQuery } from './link.js';
import { INKS } from './radial.js';

export const APP_NAME = 'Heisenberg Scope';
export const APP_SUBTITLE = 'electron orbitals, H to Rn';
export const APP_URL = 'http://difficult-tech.com/eo/';
export const APP_DESCRIPTION = 'Each dot is one simulated detection of an electron, drawn at random from |ψ|² ' +
  'of hydrogen-like orbitals; every frame is a new sample.';
export const APP_NAMESAKE = "Named after Heisenberg's 1927 thought-experiment microscope for locating an electron.";

/**
 * The view as a URL on the app's site, packed into x= (js/link.js): the
 * atoms, the orbitals shown, every setting on the view, and the rotation.
 * still: the view is not turning, so the link has its orientation and no
 * spin; a turning view links its spin instead (the orientation changes
 * every frame, and the code would with it). It always opens with the eye's
 * details, so the page it opens shows this card and the same code. theme:
 * keep a white background.
 */
export function deepLink( state, { still, theme = true }) {
  return `${ APP_URL }?${ linkQuery({
    ...state, overlay: true, details: true, mode: theme ? state.mode : 'dark',
    orientation: still ? state.orientation : null, spin: still ? null : state.spin,
  })}`;
}

let cached = { text: null, qr: null };
/** The QR code of a link (the last one is kept: the card redraws often). */
export function qrOf( text ) {
  if( cached.text !== text ) cached = { text, qr: encodeQr( text ) };
  return cached.qr;
}

/**
 * Draw a QR code with its quiet zone (four light modules) at (x, y),
 * device px, m px a module: dark on white, whatever the theme, since not
 * every scanner reads light-on-dark codes.
 */
export function drawQr( ctx, qr, x, y, m ) {
  const n = qr.size + 8;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect( x, y, n * m, n * m );
  ctx.fillStyle = '#000000';
  for( let r = 0; r < qr.size; r++ ) {
    for( let c = 0; c < qr.size; c++ ) if( qr.dark[ r ][ c ]) ctx.fillRect( x + ( c + 4 ) * m, y + ( r + 4 ) * m, m, m );
  }
}

/** SVG path data of a code's dark modules, one unit a module, the quiet zone included (viewBox 0 0 size+8 size+8). */
export function qrPath( qr ) {
  let d = '';
  for( let r = 0; r < qr.size; r++ ) {
    for( let c = 0; c < qr.size; c++ ) if( qr.dark[ r ][ c ]) d += `M${ c + 4 } ${ r + 4 }h1v1h-1z`;
  }
  return d;
}

// Words of `text` in lines no wider than `w` (the context's font).
function wrap( ctx, text, w ) {
  const lines = [];
  let line = '';
  for( const word of text.split( ' ' )) {
    const next = line ? `${ line } ${ word }` : word;
    if( line && ctx.measureText( next ).width > w ) { lines.push( line ); line = word; }
    else line = next;
  }
  if( line ) lines.push( line );
  return lines;
}

const HOST = APP_URL.replace( /^https?:\/\//, '' );          // difficult-tech.com/eo/
const FONT = 'system-ui, sans-serif';

/**
 * The about card at (left, top), device px, w CSS px wide (overlaylayout.js
 * cardSpot): the name, a line on the picture, and the deep link's QR code
 * with the address beside it. If it does not fit above `bottom`, the line
 * goes, then the code's modules shrink from 3 to 2 CSS px; if it still does
 * not fit, nothing is drawn. Returns where it drew (device px), or null.
 */
export function drawAboutCard( ctx, { left, top, bottom, w, dpr, mode, link }) {
  const qr = qrOf( link );
  if( !qr ) return null;
  const ink = INKS[ mode === 'white' ? 'light' : 'dark' ];
  const u = dpr;
  const W = Math.round( w * u ), pad = 10 * u;
  const x = Math.round( left );
  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = `${ 12 * u }px ${ FONT }`;
  const desc = wrap( ctx, APP_DESCRIPTION, W - 2 * pad );

  // Each try: with the line or without, and the module size.
  const layout = ({ withDesc, mCss }) => {
    const m = Math.max( 2, Math.round( mCss * u ));
    const qrPx = ( qr.size + 8 ) * m;
    const beside = W - 2 * pad - qrPx - 8 * u >= 104 * u;        // room for the address beside the code
    const head = 19 * u + 16 * u + ( withDesc ? 4 * u + desc.length * 16 * u : 0 ) + 8 * u;
    const h = pad + head + qrPx + ( beside ? 0 : 18 * u ) + pad;
    return { withDesc, m, qrPx, beside, head, h };
  };
  const fit = [{ withDesc: true, mCss: 3 }, { withDesc: false, mCss: 3 }, { withDesc: false, mCss: 2 }]
    .map( layout ).find( l => top + l.h <= bottom );
  if( !fit ) { ctx.restore(); return null; }

  ctx.fillStyle = ink.backing;
  ctx.beginPath();
  ctx.roundRect( x, Math.round( top ), W, Math.round( fit.h ), 8 * u );
  ctx.fill();
  let y = Math.round( top ) + pad;
  ctx.fillStyle = ink.text;
  ctx.font = `600 ${ 15 * u }px ${ FONT }`;
  ctx.fillText( APP_NAME, x + pad, y );
  y += 19 * u;
  ctx.fillStyle = ink.muted;
  ctx.font = `${ 12 * u }px ${ FONT }`;
  ctx.fillText( APP_SUBTITLE, x + pad, y );
  y += 16 * u;
  if( fit.withDesc ) {
    y += 4 * u;
    ctx.fillStyle = ink.text;
    for( const line of desc ) { ctx.fillText( line, x + pad, y ); y += 16 * u; }
  }
  y = Math.round( y + 8 * u );
  const qx = Math.round( x + pad );
  drawQr( ctx, qr, qx, y, fit.m );
  ctx.font = `${ 11 * u }px ${ FONT }`;
  const [ host, path ] = [ HOST.slice( 0, HOST.indexOf( '/' ) + 1 ), HOST.slice( HOST.indexOf( '/' ) + 1 ) ];
  if( fit.beside ) {
    // The address on one line if it fits beside the code, else host and path.
    const tx = qx + fit.qrPx + 8 * u, ty = y + 4 * fit.m;
    const lines = ctx.measureText( HOST ).width <= x + W - pad - tx ? [ HOST ] : [ host, path ];
    ctx.fillStyle = ink.text;
    lines.forEach(( line, i ) => ctx.fillText( line, tx, ty + i * 15 * u ));
    ctx.fillStyle = ink.muted;
    ctx.fillText( 'Scan for this view', tx, ty + ( lines.length * 15 + 6 ) * u );
  } else {
    ctx.fillStyle = ink.text;
    ctx.fillText( host + path, qx, y + fit.qrPx + 4 * u );
  }
  ctx.restore();
  return { x, y: Math.round( top ), w: W, h: Math.round( fit.h ), module: fit.m, line: fit.withDesc };
}
