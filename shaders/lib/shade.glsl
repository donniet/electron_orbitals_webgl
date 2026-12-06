#ifndef __SHADE_GLSL__
#define __SHADE_GLSL__

// Rendering: detection counts to RGB. Tone curve per orbital, hue
// compositing, the dark and white themes; for color mode "nearest", the
// nearest detection's color with the per-detection palettes and depth fog.
// With Expected (uExpected), the noise-free images: each orbital's expected
// count instead of a Poisson draw, and for "nearest" the expected color of
// the nearest detection (expectedNearestRGB).
//
// Host-provided define (optional): PALETTES, per-detection palettes, phase
// and momentum (nearest color), see uPalette.

#include "nearest.glsl"
#include "local.glsl"

uniform float uKMax;         // detections giving full brightness
uniform float uGamma;        // tone curve: amount = (k / uKMax)^uGamma
uniform int   uMode;         // 0 = dark background, 1 = white background
uniform int   uExpected;     // 1: expected counts, no Poisson noise

// Depth fog (nearest color only): with d the distance behind the front of
// the atom (+uFogRadius, or the cut plane) as a fraction of the depth to
// its back (-uFogRadius), clamped to [0, 1], a detection's brightness is
// exp(-(FOG_SCALE uFog d)^2) (Gaussian, like GL's EXP2 fog): clear in
// front, falling off with distance squared, to exp(-(3 uFog)^2) at the back
// (0.04 at the default 0.6). A visual cue, not physics. uFog = 0: off.
uniform float uFog;
uniform float uFogRadius;    // Bohr: the element's atomic radius
const float FOG_SCALE = 3.0; // uFog = 1: e^-9 at the back

// Depth fog at depth t (Bohr, larger = nearer the viewer).
float fogAt( float t ) {
  float front = cutAway() ? 0.0 : uFogRadius;
  float dist = clamp(( front - t ) / ( front + uFogRadius ), 0.0, 1.0 );
  float k = FOG_SCALE * uFog * dist;
  return exp( -k * k );
}

#ifdef PALETTES
// Per-detection palettes (nearest color only; js/orbitals.js): 0 = the
// orbitals' own hue and chroma; 1 = phase: sign of psi at the nearest
// detection, hue uPaletteHues.x (+) or .y (-); 2 = momentum: its local RMS
// momentum p (atomic units), hue mixed from .x (slow) to .y (fast) by
// t = (ln p - uMomentumRange.x) / (uMomentumRange.y - uMomentumRange.x).
uniform int   uPalette;
uniform vec2  uPaletteHues;  // hues in [0, 1)
uniform vec2  uMomentumRange;
#endif

// Tone curve: n detections (a count, or an expected count) -> amount in [0, 1].
float toneAmount( float n ) {
  return n > 0.0 ? min( 1.0, pow( n / uKMax, uGamma )) : 0.0;
}
float toneAmount( int k ) {
  return toneAmount( float( k ));
}

// Orbital o's hue as a chroma vector of length amount * its chroma.
vec2 orbitalChroma( Orbital o, float amount ) {
  float h = o.orb.z * TWO_PI;
  return amount * o.kind.z * vec2( cos( h ), sin( h ));
}

vec3 hsv2rgb( vec3 c ) {
  vec3 p = abs( fract( c.xxx + vec3( 1.0, 2.0 / 3.0, 1.0 / 3.0 )) * 6.0 - 3.0 );
  return c.z * mix( vec3( 1.0 ), clamp( p - 1.0, 0.0, 1.0 ), c.y );
}

// The summed chroma vectors and amounts of a pixel's orbitals -> RGB.
vec3 shade( vec2 chroma, float total ) {
  float hue = fract( atan( chroma.y, chroma.x ) / TWO_PI + 1.0 );
  float purity = total > 0.0 ? length( chroma ) / total : 0.0;
  float amount = min( total, 1.0 );
  if( uMode == 0 ) {
    // Dark (light on black): detections emit in the orbital hue; overlaps
    // mix toward white.
    return hsv2rgb( vec3( hue, purity, amount ));
  }
  // White (ink on paper): the exact dual of the dark image -- the negative
  // of the dark image computed with every hue rotated 180 degrees. Rotating
  // all orbital hues rotates the summed hue vector, so that is just
  // hue + 1/2. A single detection becomes its orbital color as ink, empty
  // space is white, and overlaps mix toward black.
  return vec3( 1.0 ) - hsv2rgb( vec3( fract( hue + 0.5 ), purity, amount ));
}

// Color mode "nearest": only the nearest orbital's detections are shown, in
// its own color (or the detection's palette color), dimmed by depth fog.
vec3 nearestRGB( Nearest n ) {
  vec2 chroma = vec2( 0.0 );
  float total = 0.0;
  if( n.slot >= 0 ) {
    Orbital o = orbitalAt( n.slot );
    total = toneAmount( n.k );
    chroma = orbitalChroma( o, total );
#ifdef PALETTES
    if( uPalette != 0 ) {
      // Per-detection palettes color the nearest detection itself.
      vec2 h0 = vec2( cos( TWO_PI * uPaletteHues.x ), sin( TWO_PI * uPaletteHues.x ));
      vec2 h1 = vec2( cos( TWO_PI * uPaletteHues.y ), sin( TWO_PI * uPaletteHues.y ));
      if( uPalette == 1 ) {
        chroma = total * ( psiSign( o, n.X ) >= 0.0 ? h0 : h1 );
      } else {
        float t = ( log( localMomentum( o, n.X )) - uMomentumRange.x )
                / ( uMomentumRange.y - uMomentumRange.x );
        chroma = total * mix( h0, h1, clamp( t, 0.0, 1.0 ));
      }
    }
#endif
    if( uFog > 0.0 ) {
      // Scaling chroma and total together dims the detection, keeping its
      // hue and purity; applied before the theme, so white stays the dual.
      float fog = fogAt( n.t );
      chroma *= fog;
      total *= fog;
    }
  }
  return shade( chroma, total );
}

// Color mode "nearest" with Expected: the expected color of the nearest
// detection, without the noise. Along the ray the detections are Poisson
// with density rho(t) = sum_i rho_i(t), so the nearest is orbital i's at
// depth t with probability density rho_i(t) exp(-M(t)), M(t) the expected
// number of detections in front of t: emission-absorption volume rendering
// with the detection density as the extinction (the plain nearest color is
// one Monte Carlo sample of it). Each orbital counts in its hue with the
// tone of the count it shows when it is the nearest: at least one, so the
// expected count given one or more, lambda / (1 - e^-lambda) (-> 1 for a
// faint orbital, -> lambda for a dense one), weighted by that probability
// and by depth fog; the chance of no detection at all is background.
//
// All orbitals are marched together in physical depth t = H s^3 (Bohr) from
// the front (s = 1, or the cut plane s = 0) to the back (s = -1), H the
// largest half-chord of the orbitals' extents on this ray; the trapezoid
// rule in s, as in nearestDepthRef. Each orbital's density is normalized so
// that its mass over the drawn part of the ray is lambda_i. Within a step
// the orbitals share the step's chance of a first detection,
// T (1 - exp(-m)), in proportion to their masses m_i (m = sum m_i).
// Mirrored in js/math.js (expectedNearestWeights).
#define EXPECTED_STEPS 20

vec3 expectedNearestRGB( vec3 p, vec3 d ) {
  vec4 A[ NUM_ORBITALS ];      // angular cubic on the scaled ray
  vec4 aux[ NUM_ORBITALS ];    // (density weight, tone, density at the last step, u2 = |kappa p|^2)
  float pp = dot( p, p );
  float sHi = cutAway() ? 0.0 : 1.0;
  float hs = ( sHi + 1.0 ) / float( EXPECTED_STEPS );
  float H = 0.0;
  FOR_EACH_ORBITAL( o, i, {                                                    \
    float kappa = o.orb.y;                                                     \
    vec3 P = kappa * p;                                                        \
    float colRef = columnRef( o, P, d );                                       \
    float lambda = expectedDetections( o, colRef );                            \
    float massRef = cutAway() ? 0.5 * colRef : colRef;                         \
    float ext = o.kind.w;                                                      \
    float u2 = kappa * kappa * pp;                                             \
    bool on = lambda > 0.0 && massRef > 0.0 && u2 < ext * ext;                 \
    A[ i ] = angularPoly( o, P, d );                                           \
    float shown = lambda > 1e-4 ? lambda / ( 1.0 - exp( -lambda )) : 1.0 + 0.5 * lambda; \
    /* lambda / mass, with the march's constant factors kappa (dt) and hs / 2 (trapezoids) */ \
    aux[ i ] = vec4( on ? lambda / massRef * kappa * 0.5 * hs : 0.0, toneAmount( shown ), 0.0, u2 ); \
    if( on ) H = max( H, sqrt( ext * ext - u2 ) / kappa );                     \
  });
  vec2 chroma = vec2( 0.0 );
  float total = 0.0;
  if( H > 0.0 ) {
    float T = 1.0;             // chance of no detection in front so far
    for( int j = 0; j <= EXPECTED_STEPS; j++ ) {
      float s = sHi - float( j ) * hs;
      float t = H * s * s * s, dtds = 3.0 * H * s * s;
      float m = 0.0, tone = 0.0;
      vec2 hue = vec2( 0.0 );
      FOR_EACH_ORBITAL( o, i, {                                                \
        if( aux[ i ].x == 0.0 ) continue;                                      \
        float f = aux[ i ].x * rayDensityT( int( o.kind.y + 0.5 ), A[ i ],     \
          aux[ i ].w, o.orb.y * t ) * dtds;                                    \
        float mi = aux[ i ].z + f;                                             \
        aux[ i ].z = f;                                                        \
        m += mi;                                                               \
        tone += mi * aux[ i ].y;                                               \
        hue += mi * orbitalChroma( o, aux[ i ].y );                            \
      });
      if( j == 0 ) continue;   // the first point only starts the trapezoids
      // T (1 - e^-m) / m, the share per unit mass (-> T as m -> 0)
      float share = T * ( m > 1e-4 ? ( 1.0 - exp( -m )) / m : 1.0 - 0.5 * m );
      if( uFog > 0.0 ) {
        float sm = s + 0.5 * hs;
        share *= fogAt( H * sm * sm * sm );
      }
      chroma += share * hue;
      total += share * tone;
      T *= exp( -m );
      if( T < 1e-4 ) break;
    }
  }
  return shade( chroma, total );
}

vec3 shadeOrbitals( vec3 P, vec3 D, uvec4 key ) {
  // Blend: every orbital's tone-mapped count (with Expected, its expected
  // count) in its own hue, summed.
  vec2 chroma = vec2( 0.0 );
  float total = 0.0;
  float sat;

  FOR_EACH_ORBITAL( o, i, {                                                  \
    float colRef = columnRef( o, o.orb.y * P, D );                           \
    sat = uExpected != 0 ? toneAmount( expectedDetections( o, colRef ))      \
      : toneAmount( detections( o, colRef, incKey( key, i )));               \
    chroma += orbitalChroma( o, sat );                                       \
    total += sat;                                                            \
  });

  return shade( chroma, total );
}

#endif // __SHADE_GLSL__