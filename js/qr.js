// QR codes (ISO/IEC 18004), for the deep link on the about card
// (js/about.js): byte mode, error correction level M, versions 1-10
// (21 to 57 modules a side, up to 213 bytes). No libraries; the structure
// follows the standard's steps:
//   data bits -> codewords (padded) -> Reed-Solomon blocks, interleaved
//   -> function patterns (finders, timing, alignment, format and version
//   information) -> codewords placed in the zigzag -> the mask (of eight)
//   with the lowest penalty.
// Tests: tests/tests.js (published codewords, format and version bits).

// Level M, versions 1-10: EC codewords per block, then [ blocks, data
// codewords per block ] for each of the (one or two) groups.
const M_BLOCKS = [
  null,
  [ 10, [ 1, 16 ]],
  [ 16, [ 1, 28 ]],
  [ 26, [ 1, 44 ]],
  [ 18, [ 2, 32 ]],
  [ 24, [ 2, 43 ]],
  [ 16, [ 4, 27 ]],
  [ 18, [ 4, 31 ]],
  [ 22, [ 2, 38 ], [ 2, 39 ]],
  [ 22, [ 3, 36 ], [ 2, 37 ]],
  [ 26, [ 4, 43 ], [ 1, 44 ]],
];
// Alignment pattern centres (rows and columns), versions 1-10.
const ALIGN = [ null, [], [ 6, 18 ], [ 6, 22 ], [ 6, 26 ], [ 6, 30 ], [ 6, 34 ],
  [ 6, 22, 38 ], [ 6, 24, 42 ], [ 6, 26, 46 ], [ 6, 28, 50 ]];
export const MAX_VERSION = 10;
const FORMAT_M = 0;                 // level M's two format bits (L 01, M 00, Q 11, H 10)

const dataCodewords = v => M_BLOCKS[ v ].slice( 1 ).reduce(( s, [ n, k ]) => s + n * k, 0 );
const countBits = v => ( v < 10 ? 8 : 16 );
/** Bytes a version holds in byte mode at level M. */
export const capacity = v => Math.floor(( dataCodewords( v ) * 8 - 4 - countBits( v )) / 8 );

// ------------------------------------------------------------ GF(256), Reed-Solomon
// The field of the standard: x^8 + x^4 + x^3 + x^2 + 1 (0x11D).
function gfMul( x, y ) {
  let z = 0;
  for( let i = 7; i >= 0; i-- ) {
    z = ( z << 1 ) ^ (( z >>> 7 ) * 0x11D );
    z ^= (( y >>> i ) & 1 ) * x;
  }
  return z;
}

// The generator polynomial (x - a^0)(x - a^1)...(x - a^(n-1)), its
// coefficients highest degree first, without the leading 1.
function rsGenerator( n ) {
  const g = new Array( n ).fill( 0 );
  g[ n - 1 ] = 1;
  let root = 1;
  for( let i = 0; i < n; i++ ) {
    for( let j = 0; j < n; j++ ) {
      g[ j ] = gfMul( g[ j ], root );
      if( j + 1 < n ) g[ j ] ^= g[ j + 1 ];
    }
    root = gfMul( root, 2 );
  }
  return g;
}

/** The n error-correction codewords of `data` (the remainder of data(x)·x^n by the generator). */
export function rsRemainder( data, n ) {
  const g = rsGenerator( n );
  const r = new Array( n ).fill( 0 );
  for( const b of data ) {
    const f = b ^ r.shift();
    r.push( 0 );
    g.forEach(( c, i ) => { r[ i ] ^= gfMul( c, f ); });
  }
  return r;
}

// ------------------------------------------------------------ codewords
/** The smallest version (1-10) whose level M holds `n` bytes, or 0 if none. */
export function versionFor( n ) {
  for( let v = 1; v <= MAX_VERSION; v++ ) if( capacity( v ) >= n ) return v;
  return 0;
}

// Data codewords: mode 0100 (byte), the count, the bytes, a terminator of
// up to four zeros, zeros to a whole byte, then the pad bytes EC 11.
function encodeData( bytes, v ) {
  const bits = [];
  const put = ( value, n ) => { for( let i = n - 1; i >= 0; i-- ) bits.push(( value >>> i ) & 1 ); };
  put( 0b0100, 4 );
  put( bytes.length, countBits( v ));
  for( const b of bytes ) put( b, 8 );
  const total = dataCodewords( v ) * 8;
  put( 0, Math.min( 4, total - bits.length ));
  put( 0, ( 8 - bits.length % 8 ) % 8 );
  const out = [];
  for( let i = 0; i < bits.length; i += 8 ) out.push( bits.slice( i, i + 8 ).reduce(( a, b ) => ( a << 1 ) | b, 0 ));
  for( let pad = 0xEC; out.length < dataCodewords( v ); pad ^= 0xEC ^ 0x11 ) out.push( pad );
  return out;
}

// Split into blocks, add each block's EC codewords, and interleave: the
// data column by column (the longer blocks' last codeword after the
// rest), then the EC codewords the same way.
function interleave( data, v ) {
  const [ ec, ...groups ] = M_BLOCKS[ v ];
  const blocks = [];
  let at = 0;
  for( const [ n, k ] of groups ) {
    for( let i = 0; i < n; i++ ) { blocks.push( data.slice( at, at + k )); at += k; }
  }
  const ecc = blocks.map( b => rsRemainder( b, ec ));
  const out = [];
  const longest = Math.max( ...blocks.map( b => b.length ));
  for( let i = 0; i < longest; i++ ) for( const b of blocks ) if( i < b.length ) out.push( b[ i ]);
  for( let i = 0; i < ec; i++ ) for( const e of ecc ) out.push( e[ i ]);
  return out;
}

// ------------------------------------------------------------ BCH codes
/** The 15 format bits for level M and this mask (error-corrected, masked with 101010000010010). */
export function formatBits( mask ) {
  const data = ( FORMAT_M << 3 ) | mask;
  let r = data;
  for( let i = 0; i < 10; i++ ) r = ( r << 1 ) ^ (( r >>> 9 ) * 0x537 );
  return (( data << 10 ) | r ) ^ 0x5412;
}

/** The 18 version-information bits (versions 7 and up). */
export function versionBits( v ) {
  let r = v;
  for( let i = 0; i < 12; i++ ) r = ( r << 1 ) ^ (( r >>> 11 ) * 0x1F25 );
  return ( v << 12 ) | r;
}

// ------------------------------------------------------------ the matrix
const MASKS = [
  ( x, y ) => ( x + y ) % 2 === 0,
  ( x, y ) => y % 2 === 0,
  ( x ) => x % 3 === 0,
  ( x, y ) => ( x + y ) % 3 === 0,
  ( x, y ) => ( Math.floor( x / 3 ) + Math.floor( y / 2 )) % 2 === 0,
  ( x, y ) => (( x * y ) % 2 ) + (( x * y ) % 3 ) === 0,
  ( x, y ) => ((( x * y ) % 2 ) + (( x * y ) % 3 )) % 2 === 0,
  ( x, y ) => ((( x + y ) % 2 ) + (( x * y ) % 3 )) % 2 === 0,
];

// The function patterns of version v: { size, dark, fn }, both size x size
// (rows of columns, [ y ][ x ]); fn marks the modules data may not use. The
// format areas are reserved here and written per mask.
function functionPatterns( v ) {
  const size = 17 + 4 * v;
  const dark = Array.from({ length: size }, () => new Array( size ).fill( false ));
  const fn = Array.from({ length: size }, () => new Array( size ).fill( false ));
  const set = ( x, y, d ) => { dark[ y ][ x ] = d; fn[ y ][ x ] = true; };
  for( let i = 0; i < size; i++ ) { set( 6, i, i % 2 === 0 ); set( i, 6, i % 2 === 0 ); }   // timing
  for( const [ cx, cy ] of [[ 3, 3 ], [ size - 4, 3 ], [ 3, size - 4 ]]) {                 // finders and separators
    for( let dy = -4; dy <= 4; dy++ ) {
      for( let dx = -4; dx <= 4; dx++ ) {
        const x = cx + dx, y = cy + dy, d = Math.max( Math.abs( dx ), Math.abs( dy ));
        if( x >= 0 && x < size && y >= 0 && y < size ) set( x, y, d !== 2 && d !== 4 );
      }
    }
  }
  const al = ALIGN[ v ], last = al.length - 1;
  al.forEach(( cy, i ) => al.forEach(( cx, j ) => {                                       // alignment, not on a finder
    if(( i === 0 && j === 0 ) || ( i === 0 && j === last ) || ( i === last && j === 0 )) return;
    for( let dy = -2; dy <= 2; dy++ ) {
      for( let dx = -2; dx <= 2; dx++ ) set( cx + dx, cy + dy, Math.max( Math.abs( dx ), Math.abs( dy )) !== 1 );
    }
  }));
  writeFormat( dark, fn, 0 );                                                              // reserve
  if( v >= 7 ) {
    const bits = versionBits( v );
    for( let i = 0; i < 18; i++ ) {
      const d = (( bits >>> i ) & 1 ) === 1, a = size - 11 + ( i % 3 ), b = Math.floor( i / 3 );
      set( a, b, d );
      set( b, a, d );
    }
  }
  return { size, dark, fn };
}

// The format bits, in both copies, and the dark module beside the bottom-left finder.
function writeFormat( dark, fn, mask ) {
  const size = dark.length, bits = formatBits( mask );
  const set = ( x, y, i ) => { dark[ y ][ x ] = (( bits >>> i ) & 1 ) === 1; fn[ y ][ x ] = true; };
  for( let i = 0; i <= 5; i++ ) set( 8, i, i );
  set( 8, 7, 6 ); set( 8, 8, 7 ); set( 7, 8, 8 );
  for( let i = 9; i < 15; i++ ) set( 14 - i, 8, i );
  for( let i = 0; i < 8; i++ ) set( size - 1 - i, 8, i );
  for( let i = 8; i < 15; i++ ) set( 8, size - 15 + i, i );
  dark[ size - 8 ][ 8 ] = true;
  fn[ size - 8 ][ 8 ] = true;
}

// Place the codewords' bits in the zigzag: column pairs from the right,
// up then down, skipping the vertical timing column. Leftover modules
// (the remainder bits) stay light.
function placeCodewords( dark, fn, codewords ) {
  const size = dark.length, n = codewords.length * 8;
  let i = 0;
  for( let right = size - 1; right >= 1; right -= 2 ) {
    if( right === 6 ) right = 5;
    const upward = (( right + 1 ) & 2 ) === 0;
    for( let vert = 0; vert < size; vert++ ) {
      const y = upward ? size - 1 - vert : vert;
      for( let j = 0; j < 2; j++ ) {
        const x = right - j;
        if( fn[ y ][ x ]) continue;
        dark[ y ][ x ] = i < n && (( codewords[ i >>> 3 ] >>> ( 7 - ( i & 7 ))) & 1 ) === 1;
        i++;
      }
    }
  }
}

// The standard's penalty score (lower is better): runs of five or more in
// a row or column, 2x2 blocks, finder-like 1:1:3:1:1 patterns with four
// light modules beside them, and the dark share's distance from half.
function penalty( dark ) {
  const size = dark.length;
  let score = 0;
  const lines = [];
  for( let y = 0; y < size; y++ ) lines.push( dark[ y ]);
  for( let x = 0; x < size; x++ ) lines.push( dark.map( row => row[ x ]));
  const finder = [ 1, 0, 1, 1, 1, 0, 1 ];
  for( const line of lines ) {
    let run = 1;
    for( let i = 1; i <= size; i++ ) {
      if( i < size && line[ i ] === line[ i - 1 ]) { run++; continue; }
      if( run >= 5 ) score += 3 + run - 5;
      run = 1;
    }
    for( let i = 0; i + 7 <= size; i++ ) {
      if( !finder.every(( b, j ) => line[ i + j ] === !!b )) continue;
      const light = ( from, to ) => { for( let j = from; j < to; j++ ) if( j >= 0 && j < size && line[ j ]) return false; return true; };
      if( light( i - 4, i )) score += 40;
      if( light( i + 7, i + 11 )) score += 40;
    }
  }
  let darkCount = 0;
  for( let y = 0; y < size; y++ ) {
    for( let x = 0; x < size; x++ ) {
      if( dark[ y ][ x ]) darkCount++;
      if( x + 1 < size && y + 1 < size ) {
        const c = dark[ y ][ x ];
        if( dark[ y ][ x + 1 ] === c && dark[ y + 1 ][ x ] === c && dark[ y + 1 ][ x + 1 ] === c ) score += 3;
      }
    }
  }
  score += 10 * Math.floor( Math.abs(( 100 * darkCount ) / ( size * size ) - 50 ) / 5 );
  return score;
}

/**
 * The QR code of `text` (UTF-8, byte mode, level M): { size, version,
 * mask, dark } with dark[ y ][ x ] true for a dark module, no quiet zone
 * (leave four light modules round it). `opts.mask` forces a mask (tests).
 * Returns null if the text is longer than version 10 holds (213 bytes).
 */
export function encodeQr( text, opts = {}) {
  const bytes = [ ...new TextEncoder().encode( text ) ];
  const version = versionFor( bytes.length );
  if( !version ) return null;
  const codewords = interleave( encodeData( bytes, version ), version );
  const base = functionPatterns( version );
  const unmasked = base.dark.map( row => row.slice());
  placeCodewords( unmasked, base.fn, codewords );
  const masked = mask => {
    const dark = unmasked.map(( row, y ) => row.map(( d, x ) => ( base.fn[ y ][ x ] ? d : d !== MASKS[ mask ]( x, y ))));
    writeFormat( dark, base.fn.map( row => row.slice()), mask );
    return dark;
  };
  let best = null;
  for( const m of opts.mask != null ? [ opts.mask ] : [ 0, 1, 2, 3, 4, 5, 6, 7 ]) {
    const dark = masked( m ), p = penalty( dark );
    if( !best || p < best.p ) best = { mask: m, dark, p };
  }
  return { size: base.size, version, mask: best.mask, dark: best.dark };
}
