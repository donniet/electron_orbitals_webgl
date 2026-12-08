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
export const APP_DESCRIPTION = 
  'Each pixel of each frame simulates the detection of an electron, drawn from the mod-squared orbital wavefunctions |ψ|²';
export const APP_NAMESAKE = "Named after Heisenberg's 1927 thought-experiment microscope for locating an electron.";

const HOST = APP_URL.replace( /^https?:\/\//, '' );

const FONT = 'system-ui, sans-serif';
const PAD = 10;                            
const CORNER = 8;                          
const NAME_PX = 15, NAME_LINE = 19;        
const TEXT_PX = 12, TEXT_LINE = 16;        
const ADDRESS_PX = 11, ADDRESS_LINE = 15;  
const TEXT_GAP = 4;                        
const CODE_GAP = 8;                        
const SCAN_GAP = 6;                        
const ADDRESS_MIN = 104;                   
const ADDRESS_UNDER = 18;                  
const MODULE = 3, MODULE_SMALL = 2;        
const MODULE_MIN = 2;                      


// The view as a URL on the app's site, packed into x= (js/link.js): the
// atoms, the orbitals shown, every setting on the view, and the rotation.
// still: the view is not turning, so the link has its orientation and no
// spin; a turning view links its spin instead (the orientation changes
// every frame, and the code would with it). It always opens with the eye's
// details, so the page it opens shows this card and the same code. theme:
// keep a white background.
// 
export function deepLink( state, { still, theme = true }) {
  return `${ APP_URL }?${ linkQuery({
    ...state, overlay: true, details: true, mode: theme ? state.mode : 'dark',
    orientation: still ? state.orientation : null, spin: still ? null : state.spin,
  })}`;
}

let cached = { text: null, qr: null };

// The QR code of a link (the last one is kept: the card redraws often).
export function qrOf( text ) {
  if( cached.text !== text ) cached = { text, qr: encodeQr( text ) };
  return cached.qr;
}

// The light modules around a QR code on each side (its quiet zone).
export const QUIET = 4;

// Draw a QR code with its quiet zone at (x, y), device px, m px a module:
// dark on white, whatever the theme, since not every scanner reads
// light-on-dark codes.
//
export function drawQr( ctx, qr, x, y, m ) {
  const n = qr.size + 2 * QUIET;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect( x, y, n * m, n * m );
  ctx.fillStyle = '#000000';
  for( let r = 0; r < qr.size; r++ ) {
    for( let c = 0; c < qr.size; c++ ) if( qr.dark[ r ][ c ]) ctx.fillRect( x + ( c + QUIET ) * m, y + ( r + QUIET ) * m, m, m );
  }
}

// SVG path data of a code's dark modules, one unit a module, the quiet zone
// included (viewBox 0 0 size+2·QUIET size+2·QUIET).
export function qrPath( qr ) {
  let d = '';
  for( let r = 0; r < qr.size; r++ ) {
    for( let c = 0; c < qr.size; c++ ) if( qr.dark[ r ][ c ]) d += `M${ c + QUIET } ${ r + QUIET }h1v1h-1z`;
  }
  return d;
}

// Words of `text` in lines no wider than `w` (the context's font).
function wrap( ctx, text, w ) {
  const lines = [];
  let line = '';
  for( const word of text.split( ' ' )) {
    const next = line ? `${ line } ${ word }` : word;
    if( line && ctx.measureText( next ).width > w ) { 
      lines.push( line ); 
      line = word; 
    }
    else line = next;
  }
  if( line ) 
    lines.push( line );
  return lines;
}

// The about card at (left, top), device px, w CSS px wide (overlaylayout.js
// cardSpot): the name, a line on the picture, and the deep link's QR code
// with the address. If it does not fit above `bottom`, the line
// goes, then the code's modules shrink from MODULE to MODULE_SMALL CSS px; if
// it still does not fit, nothing is drawn. Returns where it drew (device px),
// or null.
//
export function drawAboutCard( ctx, { left, top, bottom, w, dpr, mode, link }) {
  const qr = qrOf( link );
  if( !qr ) return null;
  const ink = INKS[ mode === 'white' ? 'light' : 'dark' ];
  const u = dpr;
  const W = Math.round( w * u ), pad = PAD * u;
  const x = Math.round( left );
  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = `${ TEXT_PX * u }px ${ FONT }`;
  const desc = wrap( ctx, APP_DESCRIPTION, W - 2 * pad );

  // Each try: with the line or without, and the module size.
  const layout = ({ withDesc, mCss }) => {
    const m = Math.max( MODULE_MIN, Math.round( mCss * u ));
    const qrPx = ( qr.size + 2 * QUIET ) * m;

    // room for the address beside the code
    const head =
      ( NAME_LINE + TEXT_LINE + ( withDesc ? TEXT_GAP + desc.length * TEXT_LINE : 0 ) + CODE_GAP ) * u;

    const h = pad + head + qrPx + ADDRESS_UNDER * u + pad;
    return { withDesc, m, qrPx, head, h };
  };

  const fit = [
    { withDesc: true,  mCss: MODULE },
    { withDesc: false, mCss: MODULE },
    { withDesc: false, mCss: MODULE_SMALL }]
      .map( layout )
      .find( l => top + l.h <= bottom );

  if( !fit ) { 
    ctx.restore(); 
    return null; 
  }

  ctx.fillStyle = ink.backing;
  ctx.beginPath();
  ctx.roundRect( x, Math.round( top ), W, Math.round( fit.h ), CORNER * u );
  ctx.fill();
  let y = Math.round( top ) + pad;
  ctx.fillStyle = ink.text;
  ctx.font = `600 ${ NAME_PX * u }px ${ FONT }`;
  ctx.fillText( APP_NAME, x + pad, y );
  y += NAME_LINE * u;
  ctx.fillStyle = ink.muted;
  ctx.font = `${ TEXT_PX * u }px ${ FONT }`;
  ctx.fillText( APP_SUBTITLE, x + pad, y );
  y += TEXT_LINE * u;

  if( fit.withDesc ) {
    y += TEXT_GAP * u;
    ctx.fillStyle = ink.text;
    for( const line of desc ) {
      ctx.fillText( line, x + pad, y );
      y += TEXT_LINE * u;
    }
  }

  y = Math.round( y + CODE_GAP * u );
  const qx = Math.round( x + pad );
  drawQr( ctx, qr, qx, y, fit.m );
  ctx.font = `${ ADDRESS_PX * u }px ${ FONT }`;
  const host = HOST.slice( 0, HOST.indexOf( '/' ) + 1 );
  const path = HOST.slice( HOST.indexOf( '/' ) + 1 );

  // host and path go below QR code
  ctx.fillStyle = ink.text;
  ctx.fillText( host + path, qx, y + fit.qrPx + TEXT_GAP * u );
  
  ctx.restore();

  return { 
    x, y: Math.round( top ), 
    w: W, h: Math.round( fit.h ), 
    module: fit.m, line: fit.withDesc 
  };
}
