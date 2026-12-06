// Frame comparison harness: what the app draws for a list of URL states,
// read from its canvases (not a screenshot) and hashed. tests/frames.py runs
// it in headless Chrome, for this tree and optionally for another revision,
// and compares the hashes.
//
// Why not screenshots: while the page lays out, the view changes size a few
// times and the app redraws at each size. Its last frame is deterministic,
// but a headless screenshot sometimes captures an earlier frame scaled to
// the final size (vertically stretched noise), so screenshots of unchanged
// code can differ. Here each case loads the app in an iframe, waits until
// the WebGL canvas reads back the same SETTLE_READS times in a row (through
// the app's own context: it keeps its drawing buffer), and hashes it and,
// once, the overlay (its 2-D context; see snapshot).
//
// URL: ?case=name:query (repeatable; default CASES), &w=, &h= (iframe CSS
// size, default 1200 x 900), &png=1 (also print each canvas as a data URL).
// Output: one line per case in #out,
//   FRAME name status glW glH glHash overlayHash
// status OK, UNSETTLED (still changing at the end: its last hashes) or
// ERROR (the app's error message instead of the hashes); then the title
// becomes "frames: done n".

// Reproducible frames: seed = frame number, paused, no spin, full resolution.
// A case's own options replace these (the app reads the first of a repeated
// option, so appending a case's res=half would leave it at full).
const BASE = 'debug=1&paused=1&spin=0&res=full';

export const CASES = [
  [ 'blend', 'z=26&color=blend' ],
  [ 'blend-cut', 'z=26&color=blend&cut=1' ],
  [ 'blend-dense', 'z=86&color=blend&density=6' ],      // lambda >= 10: PTRS re-hashes
  [ 'nearest', 'z=26' ],
  [ 'nearest-cut-fog', 'z=26&cut=1&fog=1' ],
  [ 'nearest-dense', 'z=86&density=6&cut=1' ],
  [ 'white', 'z=54&mode=white&scheme=subshell' ],
  [ 'phase', 'z=26&scheme=phase' ],
  [ 'momentum', 'z=26&scheme=momentum&cut=1' ],
  [ 'pair', 'z=36&z2=54&fog=0.8' ],
  [ 'pair-blend-eq', 'z=8&z2=36&color=blend&cut=1&equalize=1' ],
  [ 'hidden-zoom', 'z=26&hide=0,1&zoom=2&q=0.3,0.1,0.2,0.9' ],
  [ 'streaks-global', 'z=26&streaks=global' ],
  [ 'streaks-global-cut', 'z=26&streaks=global&cut=1&fog=0.5' ],
  [ 'streaks-local', 'z=26&streaks=local&cut=1' ],
  [ 'streaks-white', 'z=54&streaks=local&mode=white' ],
  [ 'streaks-phase', 'z=54&streaks=global&scheme=phase' ],
  [ 'half', 'z=86&res=half&streaks=local&scheme=momentum' ],
  [ 'quarter', 'z=36&res=quarter&cut=1' ],
  [ 'expected-blend', 'z=26&color=blend&expected=1' ],
  [ 'expected', 'z=26&expected=1' ],
  [ 'expected-pair-cut-fog', 'z=10&z2=54&expected=1&cut=1&fog=0.6&mode=white' ],
  [ 'no-overlay', 'z=26&overlay=0' ],
];

const POLL_MS = 250;
const SETTLE_READS = 4;       // the same hashes this many polls in a row
const MAX_POLLS = 160;        // 40 s (virtual time under --virtual-time-budget)

const params = new URLSearchParams( location.search );
const W = Number( params.get( 'w' )) || 1200, H = Number( params.get( 'h' )) || 900;
const PNG = params.get( 'png' ) === '1';
const cases = params.getAll( 'case' ).map( c => {
  const i = c.indexOf( ':' );
  return [ c.slice( 0, i ), c.slice( i + 1 )];
});
const out = document.getElementById( 'out' );

const sleep = ms => new Promise( r => setTimeout( r, ms ));
const print = line => { out.textContent += line + '\n'; };

async function hash( bytes ) {
  const d = new Uint8Array( await crypto.subtle.digest( 'SHA-256', bytes ));
  return [ ...d.slice( 0, 8 )].map( b => b.toString( 16 ).padStart( 2, '0' )).join( '' );
}

// The WebGL canvas's pixels, through the app's own context (getContext
// returns it); the default framebuffer is read and the app's binding kept.
function glPixels( canvas ) {
  const gl = canvas?.getContext( 'webgl2' );
  if( !gl || !canvas.width || !canvas.height ) return null;
  const prev = gl.getParameter( gl.READ_FRAMEBUFFER_BINDING );
  gl.bindFramebuffer( gl.READ_FRAMEBUFFER, null );
  const px = new Uint8Array( canvas.width * canvas.height * 4 );
  gl.readPixels( 0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, px );
  gl.bindFramebuffer( gl.READ_FRAMEBUFFER, prev );
  return px;
}

function overlayPixels( canvas ) {
  if( !canvas?.width || !canvas.height ) return new Uint8Array( 0 );
  return canvas.getContext( '2d' ).getImageData( 0, 0, canvas.width, canvas.height ).data;
}

// The WebGL frame, or null until the app has drawn: its frame callback
// sizes both canvases to the view and renders in the same task. Before that
// no context may be touched: getContext on a fresh canvas would create one,
// with other attributes than the app's (and the app would get that one).
// Only the WebGL canvas is polled: repeated getImageData makes Chrome move
// a 2-D canvas to software rendering, which anti-aliases differently, so
// the overlay is read once, at the end (overlayHash).
async function snapshot( doc ) {
  const gl = doc.getElementById( 'gl' ), ov = doc.getElementById( 'overlay' );
  if( !gl || !ov || gl.width !== ov.width || gl.height !== ov.height ||
      ( gl.width === 300 && gl.height === 150 )) return null;   // HTML default size
  const px = glPixels( gl );
  if( !px ) return null;
  const s = { w: gl.width, h: gl.height, gl: await hash( px ) };
  s.key = `${ s.w } ${ s.h } ${ s.gl }`;
  return s;
}

async function overlayHash( doc ) {
  return hash( overlayPixels( doc.getElementById( 'overlay' )));
}

async function runCase( name, query ) {
  const frame = document.createElement( 'iframe' );
  frame.style.width = `${ W }px`;
  frame.style.height = `${ H }px`;
  const loaded = new Promise( r => frame.addEventListener( 'load', r, { once: true }));
  const url = new URLSearchParams( BASE );
  for( const [ k, v ] of new URLSearchParams( query )) url.set( k, v );
  frame.src = `/?${ url }`;
  document.body.append( frame );
  await loaded;
  let last = null, same = 0, result = null;
  for( let i = 0; i < MAX_POLLS && !result; i++ ) {
    await sleep( POLL_MS );
    const doc = frame.contentDocument;
    const err = doc.getElementById( 'error' );
    if( err && !err.hidden ) result = { status: 'ERROR', detail: err.textContent.replace( /\s+/g, ' ' ) };
    const s = result ? null : await snapshot( doc );
    if( !s ) continue;
    same = last && s.key === last.key ? same + 1 : 1;
    last = s;
    if( same >= SETTLE_READS ) result = { status: 'OK', ...s };
  }
  if( !result && !last ) {
    const size = c => c ? `${ c.width }x${ c.height }` : 'none';
    const doc = frame.contentDocument;
    result = { status: 'ERROR', detail: `no frame drawn (canvases gl ${ size( doc.getElementById( 'gl' )) }, ` +
      `overlay ${ size( doc.getElementById( 'overlay' )) })` };
  }
  result ??= { status: 'UNSETTLED', ...last };
  if( result.status !== 'ERROR' ) result.key += ` ${ await overlayHash( frame.contentDocument )}`;
  if( result.status === 'ERROR' ) print( `FRAME ${ name } ERROR ${ result.detail }` );
  else print( `FRAME ${ name } ${ result.status } ${ result.key }` );
  if( PNG && result.status !== 'ERROR' ) {
    const doc = frame.contentDocument;
    print( `PNG ${ name } gl ${ doc.getElementById( 'gl' ).toDataURL( 'image/png' )}` );
    print( `PNG ${ name } overlay ${ doc.getElementById( 'overlay' ).toDataURL( 'image/png' )}` );
  }
  // Free the context now (SwiftShader allows few at once), then the frame.
  frame.contentDocument.getElementById( 'gl' )?.getContext( 'webgl2' )
    ?.getExtension( 'WEBGL_lose_context' )?.loseContext();
  frame.remove();
  // Let the browser settle before the next iframe: under
  // --virtual-time-budget, headless Chrome otherwise often never runs the
  // next app's requestAnimationFrame callbacks (it stays undrawn). Virtual
  // time, so this costs almost nothing.
  await sleep( 2000 );
}

// Keep this page asking for frames. Under --virtual-time-budget, headless
// Chrome sometimes never runs a new iframe's requestAnimationFrame
// callbacks: the app arms its loop and the frame stays undrawn (canvases
// 300x150). The pause after each case made that rare, until the app
// started faster (lobe icons pre-traced, ~250 ms less work before its
// first frame) and about half the cases then stayed undrawn. A same-origin
// iframe shares this page's compositor, so a page that is always animating
// keeps its frames coming. The hashes are canvas readbacks: unaffected.
const keepAnimating = () => requestAnimationFrame( keepAnimating );
keepAnimating();

const list = cases.length ? cases : CASES;
for( const [ name, query ] of list ) await runCase( name, query );
document.title = `frames: done ${ list.length }`;
