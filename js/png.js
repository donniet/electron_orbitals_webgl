// PNG encoder for rendered images (js/record.js): RGB at 8 or 16 bits per
// sample, each row with the filter that suits it best, compressed by the
// browser's own zlib (CompressionStream 'deflate'), with text chunks for
// what the image shows (the view's deep link). No libraries.
//
// Canvas toBlob also writes PNG, but only 8-bit, without text, and (in
// Chrome) compressed for speed: 2-3x larger on the app's frames (measured
// on 1200 x 529 frames: 85 kB here against 232 kB, 168 against 351).
//
// PNG specification: https://www.w3.org/TR/png/ (chunks 5, filters 7.3/9).

import { concat } from './bytes.js';

const SIGNATURE = [ 137, 80, 78, 71, 13, 10, 26, 10 ];

// CRC-32 (ISO 3309, as PNG uses it) over the chunk type and data.
const CRC_TABLE = ( () => {
  const t = new Uint32Array( 256 );
  for( let n = 0; n < 256; n++ ) {
    let c = n;
    for( let k = 0; k < 8; k++ ) c = c & 1 ? 0xedb88320 ^ ( c >>> 1 ) : c >>> 1;
    t[ n ] = c >>> 0;
  }
  return t;
})();

export function crc32( bytes, crc = 0 ) {
  let c = ~crc >>> 0;
  for( let i = 0; i < bytes.length; i++ ) c = CRC_TABLE[( c ^ bytes[ i ]) & 0xff ] ^ ( c >>> 8 );
  return ~c >>> 0;
}

// Latin-1 bytes (tEXt holds Latin-1 only).
function latin1( s, what ) {
  const out = new Uint8Array( s.length );
  for( let i = 0; i < s.length; i++ ) {
    const c = s.charCodeAt( i );
    if( c > 255 ) throw new Error( `PNG text ${ what } is not Latin-1: ${ s }` );
    out[ i ] = c;
  }
  return out;
}

function chunk( type, data ) {
  const out = new Uint8Array( 12 + data.length );
  const view = new DataView( out.buffer );
  view.setUint32( 0, data.length );
  out.set( latin1( type, 'type' ), 4 );
  out.set( data, 8 );
  view.setUint32( 8 + data.length, crc32( out.subarray( 4, 8 + data.length )));
  return out;
}

// The predictors (filter types 1-4) for byte x of a row: a left, b up, c up-left.
function paeth( a, b, c ) {
  const p = a + b - c, pa = Math.abs( p - a ), pb = Math.abs( p - b ), pc = Math.abs( p - c );
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

// Filter the rows (bytes, n per row, bpp bytes per pixel): each row gets the
// filter whose output has the smallest sum of absolute values (as signed
// bytes), the usual heuristic (specification 12.8).
function filterRows( raw, rows, n, bpp ) {
  const out = new Uint8Array( rows * ( n + 1 ));
  const zero = new Uint8Array( n );
  const trial = Array.from({ length: 5 }, () => new Uint8Array( n ));
  for( let y = 0; y < rows; y++ ) {
    const cur = raw.subarray( y * n, ( y + 1 ) * n );
    const up = y ? raw.subarray(( y - 1 ) * n, y * n ) : zero;
    let best = 0, bestSum = Infinity;
    for( let f = 0; f < 5; f++ ) {
      const t = trial[ f ];
      let sum = 0;
      for( let x = 0; x < n; x++ ) {
        const a = x >= bpp ? cur[ x - bpp ] : 0, b = up[ x ], c = x >= bpp ? up[ x - bpp ] : 0;
        const pred = f === 0 ? 0 : f === 1 ? a : f === 2 ? b : f === 3 ? ( a + b ) >> 1 : paeth( a, b, c );
        const v = ( cur[ x ] - pred ) & 0xff;
        t[ x ] = v;
        sum += v < 128 ? v : 256 - v;
      }
      if( sum < bestSum ) { bestSum = sum; best = f; }
    }
    out[ y * ( n + 1 )] = best;
    out.set( trial[ best ], y * ( n + 1 ) + 1 );
  }
  return out;
}

async function deflate( bytes ) {
  const stream = new Blob([ bytes ]).stream().pipeThrough( new CompressionStream( 'deflate' ));   // zlib format
  return new Uint8Array( await new Response( stream ).arrayBuffer());
}

/**
 * Encode an image as PNG (RGB, colour type 2; alpha is dropped).
 *   width, height
 *   pixels  RGBA, rows top-down: Uint8Array / Uint8ClampedArray (depth 8)
 *           or Uint16Array (depth 16), 4 values per pixel
 *   depth   8 or 16 bits per sample
 *   text    { keyword: value } tEXt chunks (Latin-1; keywords 1-79 chars)
 * The samples are sRGB (an sRGB chunk says so). Resolves to a Uint8Array.
 */
export async function encodePng({ width, height, pixels, depth = 8, text = {} }) {
  if( depth !== 8 && depth !== 16 ) throw new Error( `PNG depth must be 8 or 16, not ${ depth }` );
  if( pixels.length !== width * height * 4 ) throw new Error( 'PNG pixels must be RGBA, width x height' );
  const bpp = depth === 8 ? 3 : 6, n = width * bpp;
  const raw = new Uint8Array( height * n );
  for( let i = 0, j = 0; i < pixels.length; i += 4 ) {
    for( let c = 0; c < 3; c++ ) {
      const v = pixels[ i + c ];
      if( depth === 8 ) raw[ j++ ] = v;
      else { raw[ j++ ] = v >> 8; raw[ j++ ] = v & 0xff; }   // big-endian
    }
  }
  const ihdr = new Uint8Array( 13 );
  const h = new DataView( ihdr.buffer );
  h.setUint32( 0, width );
  h.setUint32( 4, height );
  ihdr.set([ depth, 2, 0, 0, 0 ], 8 );   // depth, RGB, deflate, adaptive filters, no interlace
  const texts = Object.entries( text ).map(([ k, v ]) => {
    if( !k.length || k.length > 79 ) throw new Error( `PNG text keyword must be 1-79 characters: ${ k }` );
    const key = latin1( k, 'keyword' ), val = latin1( String( v ), 'value' );
    const data = new Uint8Array( key.length + 1 + val.length );
    data.set( key );
    data.set( val, key.length + 1 );
    return chunk( 'tEXt', data );
  });
  const parts = [
    Uint8Array.from( SIGNATURE ),
    chunk( 'IHDR', ihdr ),
    chunk( 'sRGB', Uint8Array.of( 0 )),        // perceptual rendering intent
    ...texts,
    chunk( 'IDAT', await deflate( filterRows( raw, height, n, bpp ))),
    chunk( 'IEND', new Uint8Array( 0 )),
  ];
  return concat( parts );
}
