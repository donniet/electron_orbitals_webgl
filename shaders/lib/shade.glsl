#ifndef __SHADE_GLSL__
#define __SHADE_GLSL__

// Rendering: detection counts to RGB. Tone curve per orbital, hue
// compositing, the dark and white themes; for color mode "nearest", the
// nearest detection's color with the per-detection palettes and depth fog.
//
// Host-provided define (optional): PALETTES, per-detection palettes, phase
// and momentum (nearest color), see uPalette.

#include "nearest.glsl"
#include "local.glsl"

uniform float uKMax;         // detections giving full brightness
uniform float uGamma;        // tone curve: amount = (k / uKMax)^uGamma
uniform int   uMode;         // 0 = dark background, 1 = white background

// Depth fog (nearest color only): with d the distance behind the front of
// the atom (+uFogRadius, or the cut plane) as a fraction of the depth to
// its back (-uFogRadius), clamped to [0, 1], a detection's brightness is
// exp(-(FOG_SCALE uFog d)^2) (Gaussian, like GL's EXP2 fog): clear in
// front, falling off with distance squared, to exp(-(3 uFog)^2) at the back
// (0.04 at the default 0.6). A visual cue, not physics. uFog = 0: off.
uniform float uFog;
uniform float uFogRadius;    // Bohr: the element's atomic radius
const float FOG_SCALE = 3.0; // uFog = 1: e^-9 at the back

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

// Tone curve: k detections -> amount in [0, 1].
float toneAmount( int k ) {
  return k > 0 ? min( 1.0, pow( float( k ) / uKMax, uGamma )) : 0.0;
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
    Orbital o = uOrbitals[ n.slot ];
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
      float front = uCut != 0.0 ? 0.0 : uFogRadius;
      float dist = clamp(( front - n.t ) / ( front + uFogRadius ), 0.0, 1.0 );
      float k = FOG_SCALE * uFog * dist;
      float fog = exp( -k * k );
      chroma *= fog;
      total *= fog;
    }
  }
  return shade( chroma, total );
}

vec3 shadeOrbitals( vec3 P, vec3 D, uvec4 key ) {
  // Blend: every orbital's tone-mapped count in its own hue, summed.
  vec2 chroma = vec2( 0.0 );
  float total = 0.0;
  int dets;
  float sat;

  FOR_EACH_ORBITAL( o, i, {                                                  \
    dets = detections( o, columnRef( o, o.orb.y * P, D ), incKey( key, i )); \
    sat = toneAmount( dets );                                                \
    chroma += orbitalChroma( o, sat );                                       \
    total += sat;                                                            \
  });

  return shade( chroma, total );
}

#endif // __SHADE_GLSL__