#ifndef __MOMENTUM_GLSL__
#define __MOMENTUM_GLSL__

// Physics: a momentum for each detection, drawn as its streak (prototype).
// Mirrored in js/math.js.
//
// A detected position has no definite momentum, and the probability current
// of these real orbitals is zero, so there is no local velocity to draw.
// What is defined is the orbital's momentum distribution |phi(p)|^2, phi the
// Fourier transform of psi: it keeps psi's angular part A^2 and has its own
// radial part (tools/orbitals.py). A streak is one sample of a momentum:
// of that whole distribution ("what a momentum measurement of this electron
// would give instead", independent of where the detection lies), or of the
// local spread at the detection (local.glsl). |phi(p)|^2 = |phi(-p)|^2, so
// streaks are undirected segments centred on the detection.
//
// Host-provided define: STREAK_R, longest streak half-length in
// render-buffer pixels (js/shaders.js).
#ifndef STREAK_R
#error STREAK_R must be defined by the host
#endif

#include "orbitals.glsl"
#include "local.glsl"

// Rejection-sampling attempts for a momentum direction (acceptance >= 1/7
// for f: P(no accept) = (6/7)^48 < 1e-3; then the last proposal is used).
#define MOMENTUM_TRIES 48

// Inverse CDF of each row's radial momentum density (scaled momentum
// q = p n / Z at F = (i + 0.5) / N, N x rows, R32F), the view -> atom
// rotation (as in the vertex shader) and the streak half-length per unit of
// projected q (render-buffer pixels).
uniform sampler2D uMomentumTables;
uniform mat3  uRot;
uniform float uStreakLen;
// 0: global -- a sample of the orbital's whole momentum distribution;
// 1: local  -- a sample of the local momentum spread at the detection.
uniform int   uStreakMode;

// Unit momentum direction with density A(p)^2: rejection from the uniform
// sphere against the bound c2.w (s: uniform).
vec3 momentumDirection( Orbital o, uvec4 key ) {
  bool isS = o.kind.x < 0.5;
  vec3 dir = vec3( 0.0, 0.0, 1.0 );
  for( int j = 0; j < MOMENTUM_TRIES; j++ ) {
    uvec4 r = pcg4d( incKey( key, STREAM_MOMENTUM_DIR + uint( j )));
    float z = 2.0 * u01( r.x ) - 1.0;
    float s = sqrt( max( 0.0, 1.0 - z * z ));
    float ph = TWO_PI * u01( r.y );
    dir = vec3( s * cos( ph ), s * sin( ph ), z );
    if( isS ) return dir;
    float a = angularPoly( o, dir, vec3( 0.0 )).x;       // A at the unit vector
    if( u01( r.z ) * o.c2.w <= a * a ) return dir;
  }
  return dir;
}

// Scaled momentum q for uniform F from the inverse-CDF table (lerp,
// clamped at the ends).
float momentumQ( int row, float F ) {
  int N = textureSize( uMomentumTables, 0 ).x;
  float x = clamp( F * float( N ) - 0.5, 0.0, float( N - 1 ));
  int i = min( int( x ), N - 2 );
  float f = x - float( i );
  return mix( texelFetch( uMomentumTables, ivec2( i, row ), 0 ).r,
              texelFetch( uMomentumTables, ivec2( i + 1, row ), 0 ).r, f );
}

// Streak half-vector on screen (render-buffer pixels) for the detection at
// scaled point X: a momentum in units of kappa (so every shell shows its own
// pattern), rotated to view space, projected onto the screen, scaled by
// uStreakLen and clamped to STREAK_R.
//  global: q * direction from the whole momentum distribution;
//  local:  a Gaussian sample with covariance T (negative part dropped).
vec2 streakHalf( Orbital o, uvec4 key, vec3 X ) {
  vec3 p;
  if( uStreakMode == 0 ) {
    vec3 dir = momentumDirection( o, key );
    p = momentumQ( int( o.kind.y + 0.5 ), 
      u01( pcg4d( incKey( key, STREAM_MOMENTUM_Q )).x )) * dir;
  } else {
    mat3 V;
    vec3 lam = max( jacobiEigen( -0.5 * hessLogPsi( o, X ), V ), 0.0 );
    vec4 r = vec4( pcg4d( incKey( key, STREAM_MOMENTUM_LOCAL )) >> 8u ) * ( 1.0 / 16777216.0 );
    vec2 m = sqrt( -2.0 * log( 1.0 - r.xz ));                 // Box-Muller, 1 - u in (0, 1]
    vec3 z = vec3( m.x * cos( TWO_PI * r.y ), m.x * sin( TWO_PI * r.y ), m.y * cos( TWO_PI * r.w ));
    vec3 zV = transpose( V ) * z;                            // z in the eigenbasis
    // symmetric square root V sqrt(L) V^T: unique even where eigenvalues
    // coincide, so the sample does not depend on the eigenbasis Jacobi
    // happens to pick
    p = V * ( sqrt( lam ) * zV );
  }
  vec2 h = uStreakLen * ( transpose( uRot ) * p ).xy;         // atom -> view
  float len = length( h );
  if( !( len < 1e30 )) return vec2( 0.0 );                    // non-finite at a node
  return len > float( STREAK_R ) ? h * ( float( STREAK_R ) / len ) : h;
}

#endif // __MOMENTUM_GLSL__