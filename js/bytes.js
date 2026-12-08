// Byte helpers shared by the MP4 and WebM muxers and the PNG encoder.

/** Concatenate byte arrays into one Uint8Array. */
export function concat( parts ) {
  const n = 
    parts.reduce(( s, p ) => s + p.length, 0 );
    
  const out = new Uint8Array( n );
  let o = 0;
  for( const p of parts ) {
    out.set( p, o ); 
    o += p.length; 
  }
  return out;
}
