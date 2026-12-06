// The view's control bar (#vbar: Exposure, Tone and Depth fog, the
// toggles, the palette) in video frames. The live view shows it as DOM over
// its canvas, which a video frame cannot capture, so when a video starts
// captureBar() takes a picture of it as the view shows it, and drawBar()
// draws that into the frames at their scale. The picture is made of what
// the bar's buttons are made of: boxes (background, rounded corners,
// box-shadow, opacity), SVG icons (serialized with their computed styles,
// so pressed colors, hidden alternates, curves and palette inks come
// along; their drop-shadow halos drawn as canvas shadows) and short texts
// (value captions, badges) with their text-shadows. Popovers (.vpop) are
// left out.

// The SVG presentation properties copied from the live icons.
const SVG_PROPS = [
  'display', 'visibility', 'color', 'fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-opacity',
  'stroke-dasharray', 'stroke-dashoffset', 'stroke-linecap', 'stroke-linejoin', 'opacity', 'mix-blend-mode',
  'isolation', 'stop-color', 'stop-opacity', 'paint-order', 'font-family', 'font-size', 'font-weight',
];
const NS = 'http://www.w3.org/2000/svg';
const OFF = 1e5;                      // CSS px: where shadow-only shapes are drawn (off the canvas)

const shown = el => el.getClientRects().length > 0 && getComputedStyle( el ).visibility !== 'hidden';

// "rgba(0, 0, 0, 0.9) 0px 0px 0px 2px inset, ..." -> [{ color, x, y, blur, spread, inset }]
function parseShadows( s ) {
  if( !s || s === 'none' ) return [];
  return s.split( /,(?![^(]*\))/ ).map( part => {
    const color = part.match( /rgba?\([^)]*\)|#[0-9a-f]+/i )?.[ 0 ] ?? 'black';
    const [ x = 0, y = 0, blur = 0, spread = 0 ] = ( part.replace( color, '' ).match( /-?[\d.]+(?=px)/g ) ?? []).map( Number );
    return { color, x, y, blur, spread, inset: /inset/.test( part ) };
  });
}

// A CSS filter made of drop-shadows only -> [{ color, x, y, blur }] (in
// order: each shadows the result of the ones before it); [] for none; null
// for any other filter.
const DROP_SHADOW = /drop-shadow\(((?:[^()]|\([^()]*\))*)\)/g;
function dropShadows( filter ) {
  if( !filter || filter === 'none' ) return [];
  if( filter.replace( DROP_SHADOW, '' ).trim()) return null;
  return [ ...filter.matchAll( DROP_SHADOW )].map( m => parseShadows( m[ 1 ])[ 0 ]);
}

// An element's box, relative to `origin` (CSS px), with its look.
function box( el, origin, alpha ) {
  const r = el.getBoundingClientRect(), cs = getComputedStyle( el );
  const rad = cs.borderTopLeftRadius;
  const radius = rad.endsWith( '%' ) ? ( Math.min( r.width, r.height ) * parseFloat( rad )) / 100 : parseFloat( rad ) || 0;
  return {
    x: r.left - origin.left, y: r.top - origin.top, w: r.width, h: r.height, radius, alpha,
    bg: cs.backgroundColor, shadows: parseShadows( cs.boxShadow ),
  };
}

// A live SVG as an image, its computed styles inlined (its own CSS
// filter is left to the drawing).
async function svgImage( svg, w, h ) {
  const clone = svg.cloneNode( true );
  const src = [ svg, ...svg.querySelectorAll( '*' )], dst = [ clone, ...clone.querySelectorAll( '*' )];
  src.forEach(( el, i ) => {
    const cs = getComputedStyle( el );
    dst[ i ].setAttribute( 'style', SVG_PROPS.map( p => `${ p }:${ cs.getPropertyValue( p )}` ).join( ';' ));
  });
  clone.setAttribute( 'xmlns', NS );
  clone.setAttribute( 'width', w );
  clone.setAttribute( 'height', h );
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${ encodeURIComponent( new XMLSerializer().serializeToString( clone ))}`;
  await img.decode();
  return img;
}

/**
 * A picture of the bar as shown: [{ w, h, ops }], one per group (the
 * value buttons, the toggles), in CSS px; null if the bar is not shown.
 * Each op is a box ({ kind: 'box', ... }), an icon ({ kind: 'img', img,
 * x, y, w, h, filter, alpha }) or a text ({ kind: 'text', text, x, y,
 * font, color, letterSpacing, shadows, alpha }), relative to its group.
 */
export async function captureBar( root ) {
  if( !root || !shown( root )) return null;
  const groups = [];
  for( const group of root.children ) {
    if( !shown( group )) continue;
    const origin = group.getBoundingClientRect();
    const ops = [];
    for( const btn of group.querySelectorAll( 'button' )) {
      if( btn.closest( '.vpop' ) || !shown( btn )) continue;
      const alpha = Number( getComputedStyle( btn ).opacity );
      ops.push({ kind: 'box', ...box( btn, origin, alpha ) });
      for( const el of btn.querySelectorAll( 'svg, span' )) {
        if( el.closest( 'svg' ) !== el && el.tagName.toLowerCase() !== 'span' ) continue;   // nested svg parts
        if( !shown( el )) continue;
        const cs = getComputedStyle( el ), r = el.getBoundingClientRect();
        const a = alpha * Number( cs.opacity );
        if( el.tagName.toLowerCase() === 'svg' ) {
          ops.push({ kind: 'img', img: await svgImage( el, r.width, r.height ), x: r.left - origin.left, y: r.top - origin.top,
            w: r.width, h: r.height, filter: cs.filter, alpha: a });
        } else if( el.textContent.trim()) {
          ops.push({ kind: 'box', ...box( el, origin, a ) });
          ops.push({ kind: 'text', text: el.textContent, x: r.left - origin.left + r.width / 2, y: r.top - origin.top + r.height / 2,
            font: `${ cs.fontStyle } ${ cs.fontWeight } ${ cs.fontSize } ${ cs.fontFamily }`, color: cs.color,
            letterSpacing: cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing, shadows: parseShadows( cs.textShadow ), alpha: a });
        }
      }
    }
    groups.push({ w: origin.width, h: origin.height, ops });
  }
  return groups.length ? groups : null;
}

/**
 * Draw the bar into `canvas` (not cleared) at `scale` canvas px per CSS
 * px, laid out as .vbar lays it out: from 100px right of the left edge
 * (after the axes gizmo) to the orbital controls (32% + 8px from the right),
 * 12px above the bottom; the groups 24px apart, wrapping upward (4px).
 */
export function drawBar( canvas, groups, scale ) {
  const ctx = canvas.getContext( '2d' );
  const W = canvas.width / scale, H = canvas.height / scale;
  const left = 100, maxW = Math.max( 0, W - left - ( 0.32 * W + 8 ));
  const lines = [];
  for( const g of groups ) {
    const line = lines.at( -1 );
    if( line && line.w + 24 + g.w <= maxW ) { line.items.push( g ); line.w += 24 + g.w; line.h = Math.max( line.h, g.h ); }
    else lines.push({ items: [ g ], w: g.w, h: g.h });
  }
  ctx.save();
  ctx.scale( scale, scale );
  let bottom = H - 12;
  for( const line of lines ) {                 // wrap-reverse: the first line at the bottom
    let x = left;
    for( const g of line.items ) {             // align-items: flex-end
      drawGroup( ctx, g, x, bottom - g.h, scale );
      x += g.w + 24;
    }
    bottom -= line.h + 4;
  }
  ctx.restore();
}

function drawGroup( ctx, { ops }, gx, gy, s ) {
  for( const op of ops ) {
    ctx.save();
    ctx.globalAlpha = op.alpha;
    const x = gx + op.x, y = gy + op.y;
    if( op.kind === 'box' ) drawBox( ctx, op, x, y, s );
    else if( op.kind === 'img' ) {
      // The icons' halos (drop-shadow filters) as canvas shadows: ctx.filter
      // under the frame's scale drew stray, clipped copies of the icons in
      // Chrome on a GPU (not in headless SwiftShader).
      const shadows = dropShadows( op.filter );
      if( shadows?.length ) {
        // The layer on whole canvas px, the icon at its fraction inside it,
        // so it is rasterized where a plain drawImage would put it.
        const fx = x * s - Math.floor( x * s ), fy = y * s - Math.floor( y * s );
        const { canvas, pad } = shadowed( op, shadows, s, fx, fy );
        ctx.drawImage( canvas, ( Math.floor( x * s ) - pad ) / s, ( Math.floor( y * s ) - pad ) / s,
          canvas.width / s, canvas.height / s );
      } else {
        // Another filter (none in the bar today): its lengths in canvas px.
        if( shadows === null ) ctx.filter = op.filter.replace( /(-?[\d.]+)px/g, ( m, n ) => `${ n * s }px` );
        ctx.drawImage( op.img, x, y, op.w, op.h );
      }
    } else {
      ctx.font = op.font;
      ctx.letterSpacing = op.letterSpacing;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = op.color;
      // text-shadow: each shadow alone (the text drawn off the canvas, its
      // shadow offset back), the last one first, then the text.
      for( const sh of [ ...op.shadows ].reverse()) {
        ctx.shadowColor = sh.color;
        ctx.shadowBlur = sh.blur * s;
        ctx.shadowOffsetX = ( OFF + sh.x ) * s;
        ctx.shadowOffsetY = sh.y * s;
        ctx.fillText( op.text, x - OFF, y );
      }
      ctx.shadowColor = 'transparent';
      ctx.fillText( op.text, x, y );
    }
    ctx.restore();
  }
}

// An icon with its drop-shadows, at s canvas px per CSS px and without a
// transform: a canvas with `pad` canvas px of room for the shadows on each
// side, the icon (fx, fy) canvas px further in. Each shadow is one pass
// over the result so far, as CSS chains them.
function shadowed({ img, w, h }, shadows, s, fx, fy ) {
  const reach = shadows.reduce(( r, sh ) => r + 1.5 * sh.blur + Math.max( Math.abs( sh.x ), Math.abs( sh.y )), 0 );
  const pad = Math.ceil( reach * s ) + 1;              // 1.5 blur = 3 sigma
  const layer = () => {
    const c = document.createElement( 'canvas' );
    c.width = Math.ceil( w * s + fx ) + 2 * pad;
    c.height = Math.ceil( h * s + fy ) + 2 * pad;
    return c;
  };
  let canvas = layer();
  canvas.getContext( '2d' ).drawImage( img, pad + fx, pad + fy, w * s, h * s );
  for( const sh of shadows ) {
    const next = layer(), ctx = next.getContext( '2d' );
    ctx.shadowColor = sh.color;
    ctx.shadowBlur = sh.blur * s;                      // canvas and CSS blur: both 2 sigma
    ctx.shadowOffsetX = sh.x * s;
    ctx.shadowOffsetY = sh.y * s;
    ctx.drawImage( canvas, 0, 0 );
    canvas = next;
  }
  return { canvas, pad };
}

// A box: its outer shadows (spread, blur; drawn alone, like the text's),
// its background, then inset rings.
function drawBox( ctx, { w, h, radius, bg, shadows }, x, y, s ) {
  const rrect = ( d, ox = 0 ) => {
    ctx.beginPath();
    ctx.roundRect( x - d + ox, y - d, w + 2 * d, h + 2 * d, Math.max( 0, radius + d ));
  };
  for( const sh of [ ...shadows ].reverse()) {
    if( sh.inset ) continue;
    ctx.save();
    ctx.shadowColor = sh.color;
    ctx.shadowBlur = sh.blur * s;
    ctx.shadowOffsetX = ( OFF + sh.x ) * s;
    ctx.shadowOffsetY = sh.y * s;
    ctx.fillStyle = '#000';
    rrect( sh.spread, -OFF );
    ctx.fill();
    ctx.restore();
  }
  if( bg && !/^rgba\(.*,\s*0\)$/.test( bg ) && bg !== 'transparent' ) {
    ctx.fillStyle = bg;
    rrect( 0 );
    ctx.fill();
  }
  for( const sh of shadows ) {
    if( !sh.inset || !sh.spread ) continue;
    ctx.strokeStyle = sh.color;
    ctx.lineWidth = sh.spread;
    rrect( -sh.spread / 2 );
    ctx.stroke();
  }
}
