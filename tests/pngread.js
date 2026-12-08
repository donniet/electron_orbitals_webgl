// A PNG reader for the tests: what js/png.js writes (RGB, 8 or 16 bits,
// not interlaced), read independently of the browser's decoder, which
// gives only 8 bits. Every CRC is checked.
//   readPng( bytes ) -> { width, height, depth, chunks (types in order),
//                         text { keyword: value }, samples (RGB, rows top-down;
//                         Uint8Array or Uint16Array) }

import { crc32 } from '../js/png.js';
import { concat } from '../js/bytes.js';

const ascii = b => String.fromCharCode( ...b );

export async function readPng( bytes ) {
  const view = new DataView( bytes.buffer, bytes.byteOffset, bytes.byteLength );
  if( bytes.slice( 0, 8 ).join() !== '137,80,78,71,13,10,26,10' ) throw new Error( 'not a PNG signature' );
  const chunks = [], text = {}, idat = [];
  let ihdr = null;
  for( let at = 8; at < bytes.length; ) {
    const len = view.getUint32( at ), type = ascii( bytes.subarray( at + 4, at + 8 ));
    const data = bytes.subarray( at + 8, at + 8 + len );
    if( crc32( bytes.subarray( at + 4, at + 8 + len )) !== view.getUint32( at + 8 + len )) throw new Error( `bad CRC in ${ type }` );
    chunks.push( type );
    if( type === 'IHDR' ) ihdr = new DataView( data.buffer, data.byteOffset, data.byteLength );
    else if( type === 'tEXt' ) {
      const z = data.indexOf( 0 );
      text[ ascii( data.subarray( 0, z ))] = ascii( data.subarray( z + 1 ));
    } else if( type === 'IDAT' ) idat.push( data );
    at += 12 + len;
  }
  const width = ihdr.getUint32( 0 ), height = ihdr.getUint32( 4 ), depth = ihdr.getUint8( 8 );
  if( ihdr.getUint8( 9 ) !== 2 || ihdr.getUint8( 12 ) !== 0 ) throw new Error( 'only RGB, not interlaced' );
  const stream = new Blob([ concat( idat ) ]).stream().pipeThrough( new DecompressionStream( 'deflate' ));
  const filtered = new Uint8Array( await new Response( stream ).arrayBuffer());
  const bpp = 3 * depth / 8, n = width * bpp;
  if( filtered.length !== height * ( n + 1 )) throw new Error( `IDAT holds ${ filtered.length } bytes, not ${ height * ( n + 1 )}` );
  const raw = new Uint8Array( height * n );
  for( let y = 0; y < height; y++ ) {
    const f = filtered[ y * ( n + 1 )];
    for( let x = 0; x < n; x++ ) {
      const a = x >= bpp ? raw[ y * n + x - bpp ] : 0, b = y ? raw[( y - 1 ) * n + x ] : 0;
      const c = x >= bpp && y ? raw[( y - 1 ) * n + x - bpp ] : 0;
      const p = a + b - c, pa = Math.abs( p - a ), pb = Math.abs( p - b ), pc = Math.abs( p - c );
      const pred = [ 0, a, b, ( a + b ) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c ][ f ];
      if( pred === undefined ) throw new Error( `bad filter ${ f } in row ${ y }` );
      raw[ y * n + x ] = ( filtered[ y * ( n + 1 ) + 1 + x ] + pred ) & 0xff;
    }
  }
  let samples = raw;
  if( depth === 16 ) {
    samples = new Uint16Array( raw.length / 2 );
    for( let i = 0; i < samples.length; i++ ) samples[ i ] = ( raw[ 2 * i ] << 8 ) | raw[ 2 * i + 1 ];
  }
  return { width, height, depth, chunks, text, samples };
}
