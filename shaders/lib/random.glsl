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
//   slot (< 64), + i * PTRS_REHASH_STRIDE         Poisson count of each orbital
//     for PTRS's re-hashes
//   STREAM_NEAREST + slot                         its nearest detection's depth
//   STREAM_MOMENTUM_DIR + try                     streak momentum direction
//   STREAM_MOMENTUM_Q, STREAM_MOMENTUM_LOCAL      streak momentum size / local sample
#define STREAM_NEAREST        ( 1u << 20 )
#define STREAM_MOMENTUM_DIR   ( 2u << 20 )
#define STREAM_MOMENTUM_Q     ( 3u << 20 )
#define STREAM_MOMENTUM_LOCAL ( 4u << 20 )

// --- Uniform random numbers -----------------------------------------------
// pcg4d: an LCG step on each component (the Numerical Recipes multiplier and
// increment), then two rounds of mixing the components into each other
// around an xorshift.
const uint PCG_LCG_MUL = 1664525u;
const uint PCG_LCG_INC = 1013904223u;
const uint PCG_XORSHIFT = 16u;

uvec4 pcg4d( uvec4 v ) {
  v = v * PCG_LCG_MUL + PCG_LCG_INC;

  v.x += v.y * v.w; 
  v.y += v.z * v.x; 
  v.z += v.x * v.y; 
  v.w += v.y * v.z;

  v ^= v >> PCG_XORSHIFT;
  v.x += v.y * v.w; 
  v.y += v.z * v.x; 
  v.z += v.x * v.y; 
  v.w += v.y * v.z;

  return v;
}

// A uniform in [0, 1) from the top 24 bits of a hash: exact in float32 and
// never 1.0.
const uint U01_BITS = 24u;
const float U01_SCALE = 1.0 / 16777216.0;    // 2^-24

float u01( uint v ) { 
  return float( v >> ( 32u - U01_BITS )) * U01_SCALE; 
}   

// --- Poisson sampling -----------------------------------------------------
// log(k!) : exact table for k < LOG_FACTORIAL_TABLE, the Stirling series
// above (float32-safe):
//   log k! = (k + 1/2) log k - k + log(2 pi) / 2
//            + 1 / (12 k) - 1 / (360 k^3) + 1 / (1260 k^5) - ...
const int LOG_FACTORIAL_TABLE = 10;
const float HALF_LOG_TWO_PI = 0.91893853320467;

float logFactorial( float k ) {
  if( k < float( LOG_FACTORIAL_TABLE )) {
    const float LOG_FACTORIAL[ LOG_FACTORIAL_TABLE ] = float[ LOG_FACTORIAL_TABLE ]( 
      0.0,        0.0,        0.69314718, 1.79175947, 3.17805383,
      4.78749174, 6.57925121, 8.52516136, 10.6046029, 12.8018275 );

    return LOG_FACTORIAL[ int( k )];
  }

  float ik = 1.0 / k, ik2 = ik * ik;
  return ( k + 0.5 ) * log( k ) - k + HALF_LOG_TWO_PI
       + ik * ( 1.0 / 12.0 - ik2 * ( 1.0 / 360.0 - ik2 / 1260.0 ));
}

uvec4 incKey( uvec4 key, uint by ) {
  return uvec4( key.xyz, key.w + by );
}

uvec4 incKey( uvec4 key, int by ) {
  return uvec4( key.xyz, key.w + uint( by ));
}

// Exact Poisson sampler with bounded cost.
//  lambda < PTRS_MIN_LAMBDA : inversion with one uniform (pmf by recurrence).
//  lambda >= PTRS_MIN_LAMBDA: PTRS, transformed rejection with squeeze
//                             (Hormann 1993); ~1.1-1.3 iterations of 2
//                             uniforms on average.
const float PTRS_MIN_LAMBDA = 10.0;
// Inversion: the most terms of the cumulative sum (k = 0 .. 63); below
// PTRS_MIN_LAMBDA, P(k >= 64) is far under float32 resolution.
const int INVERSION_MAX_TERMS = 64;

// PTRS (Hormann 1993, algorithm PTRS), in the paper's notation, with
// s = sqrt(lambda), U uniform in (-1/2, 1/2), V uniform in [0, 1),
// us = 1/2 - |U|, and the constants below named PTRS_<name>:
//   b    = B0 + B1 s                    hat parameters
//   a    = A0 + A1 b
//   1/alpha = INV_ALPHA0 + INV_ALPHA1 / (b - INV_ALPHA_B)
//   v_r  = VR0 - VR1 / (b - VR_B)       squeeze: accept at once below it
//   k    = floor((2 a / us + b) U + lambda + K_SHIFT)
// Accept at once if us >= SQUEEZE_US and V <= v_r; reject if k < 0 or
// (us < REJECT_US and V > us); otherwise accept if
//   log(V) + log(1/alpha) - log(a / us^2 + b) <= -lambda + k log(lambda) - log(k!).
const float PTRS_B0 = 0.931;
const float PTRS_B1 = 2.53;
const float PTRS_A0 = -0.059;
const float PTRS_A1 = 0.02483;
const float PTRS_INV_ALPHA0 = 1.1239;
const float PTRS_INV_ALPHA1 = 1.1328;
const float PTRS_INV_ALPHA_B = 3.4;
const float PTRS_VR0 = 0.9277;
const float PTRS_VR1 = 3.6224;
const float PTRS_VR_B = 2.0;
const float PTRS_K_SHIFT = 0.43;
const float PTRS_SQUEEZE_US = 0.07;
const float PTRS_REJECT_US = 0.013;
// The most PTRS iterations; then lambda rounded (the last line of poisson).
const int PTRS_MAX_TRIES = 16;
// Stream offset of each PTRS re-hash (iteration i re-hashes on
// stream + i * PTRS_REHASH_STRIDE; see the stream registry above).
const uint PTRS_REHASH_STRIDE = 1024u;

int poisson( float lambda, uvec4 key ) {
  uvec4 h = pcg4d( key );
  if( lambda <= 0.0 ) return 0;
  if( lambda < PTRS_MIN_LAMBDA ) {
    float u = u01( h.x );
    float p = exp( -lambda ), F = p;
    int k = 0;
    for( int i = 0; i < INVERSION_MAX_TERMS; i++ ) {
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
  float b = PTRS_B0 + PTRS_B1 * slam;
  float a = PTRS_A0 + PTRS_A1 * b;
  float invalpha = PTRS_INV_ALPHA0 + PTRS_INV_ALPHA1 / ( b - PTRS_INV_ALPHA_B );
  float vr = PTRS_VR0 - PTRS_VR1 / ( b - PTRS_VR_B );
  for( int i = 0; i < PTRS_MAX_TRIES; i++ ) {
    // two uniforms per iteration: (x, y) then (z, w) of each hash; re-hash
    // every other iteration
    if( i > 0 && ( i & 1 ) == 0 )
      h = pcg4d( incKey( key, uint( i ) * PTRS_REHASH_STRIDE ));

    bool first = ( i & 1 ) == 0;
    float U = u01( first ? h.x : h.z ) - 0.5;
    float V = u01( first ? h.y : h.w );
    float us = 0.5 - abs( U );
    float k = floor(( 2.0 * a / us + b ) * U + lambda + PTRS_K_SHIFT );
    if( us >= PTRS_SQUEEZE_US && V <= vr ) return int( k );
    if( k < 0.0 || ( us < PTRS_REJECT_US && V > us )) continue;
    if( log( V ) + log( invalpha ) - log( a / ( us * us ) + b ) <= -lambda + k * loglam - logFactorial( k )) {
      return int( k );
    }
  }
  return int( floor( lambda + 0.5 ));     // practically unreachable (p < 1e-15)
}

#endif // __RANDOM_GLSL__