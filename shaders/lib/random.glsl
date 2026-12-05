#ifndef __RANDOM_GLSL__
#define __RANDOM_GLSL__

// Numerical methods: uniform random numbers and Poisson sampling.
// Mirrored in js/math.js.
//
// Counter-based randomness: each sample in each pixel hashes a unique
// (x, y, frame seed, stream) with pcg4d (Jarzynski & Olano 2020), a
// bijection on 128 bits, so no two pixels or samples can share or merge a
// stream. One hash gives four uniforms (top 24 bits: exact in float32,
// in [0, 1)); PTRS re-hashes with an offset stream if it needs more.

// Random streams, disjoint:
//   slot (< 64), + i * 1024 for PTRS re-hashes   Poisson count of each orbital
//   STREAM_NEAREST + slot                         its nearest detection's depth
//   STREAM_MOMENTUM_DIR + try                     streak momentum direction
//   STREAM_MOMENTUM_Q, STREAM_MOMENTUM_LOCAL      streak momentum size / local sample
#define STREAM_NEAREST        ( 1u << 20 )
#define STREAM_MOMENTUM_DIR   ( 2u << 20 )
#define STREAM_MOMENTUM_Q     ( 3u << 20 )
#define STREAM_MOMENTUM_LOCAL ( 4u << 20 )

// --- Uniform random numbers -----------------------------------------------
uvec4 pcg4d( uvec4 v ) {
  v = v * 1664525u + 1013904223u;

  v.x += v.y * v.w; 
  v.y += v.z * v.x; 
  v.z += v.x * v.y; 
  v.w += v.y * v.z;

  v ^= v >> 16u;
  v.x += v.y * v.w; 
  v.y += v.z * v.x; 
  v.z += v.x * v.y; 
  v.w += v.y * v.z;

  return v;
}

// top 24 bits, [0, 1)
float u01( uint v ) { 
  return float( v >> 8u ) * ( 1.0 / 16777216.0 ); 
}   

// --- Poisson sampling -----------------------------------------------------
// log(k!) : exact table for small k, Stirling series above (float32-safe).
float logFactorial( float k ) {
  if( k < 10.0 ) {
    const float LF[ 10 ] = float[ 10 ]( 
      0.0,        0.0,        0.69314718, 1.79175947, 3.17805383,
      4.78749174, 6.57925121, 8.52516136, 10.6046029, 12.8018275 );

    return LF[ int( k )];
  }

  float ik = 1.0 / k, ik2 = ik * ik;
  return ( k + 0.5 ) * log( k ) - k + 0.91893853320467        // 0.5 log(2 pi)
       + ik * ( 1.0 / 12.0 - ik2 * ( 1.0 / 360.0 - ik2 / 1260.0 ));
}

uvec4 incKey( uvec4 key, uint by ) {
  return uvec4( key.xyz, key.w + by );
}

uvec4 incKey( uvec4 key, int by ) {
  return uvec4( key.xyz, key.w + uint( by ));
}

// Exact Poisson sampler with bounded cost.
//  lambda < 10 : inversion with one uniform (pmf by recurrence).
//  lambda >= 10: PTRS, transformed rejection with squeeze (Hormann 1993);
//                ~1.1-1.3 iterations of 2 uniforms on average.
int poisson( float lambda, uvec4 key ) {
  uvec4 h = pcg4d( key );
  if( lambda <= 0.0 ) return 0;
  if( lambda < 10.0 ) {
    float u = u01( h.x );
    float p = exp( -lambda ), F = p;
    int k = 0;
    for( int i = 0; i < 64; i++ ) {
      if( u <= F ) return k;
      k++;
      p *= lambda / float( k );
      F += p;
    }
    // u fell beyond the float32 limit of the cumulative sum (~1e-7 below 1);
    // return the mode rather than the loop cap, so there are no hot pixels.
    return int( lambda );
  }
  float slam = sqrt( lambda );
  float loglam = log( lambda );
  float b = 0.931 + 2.53 * slam;
  float a = -0.059 + 0.02483 * b;
  float invalpha = 1.1239 + 1.1328 / ( b - 3.4 );
  float vr = 0.9277 - 3.6224 / ( b - 2.0 );
  for( int i = 0; i < 16; i++ ) {
    // two uniforms per iteration: (x, y) then (z, w) of each hash; re-hash
    // with stream + i * 1024 (see the stream registry above)
    if( i > 0 && ( i & 1 ) == 0 )
      h = pcg4d( incKey( key, uint( i ) * 1024u ));

    bool first = ( i & 1 ) == 0;
    float U = u01( first ? h.x : h.z ) - 0.5;
    float V = u01( first ? h.y : h.w );
    float us = 0.5 - abs( U );
    float k = floor(( 2.0 * a / us + b ) * U + lambda + 0.43 );
    if( us >= 0.07 && V <= vr ) return int( k );
    if( k < 0.0 || ( us < 0.013 && V > us )) continue;
    if( log( V ) + log( invalpha ) - log( a / ( us * us ) + b ) <= -lambda + k * loglam - logFactorial( k )) {
      return int( k );
    }
  }
  return int( floor( lambda + 0.5 ));     // practically unreachable (p < 1e-15)
}

#endif // __RANDOM_GLSL__