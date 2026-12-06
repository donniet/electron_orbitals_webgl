#version 300 es
// Image path: per-pixel Poisson detections from orbital column densities,
// shown as colors. Color mode "blend" mixes every orbital's detections;
// "nearest" shows only the orbital with the detection nearest the viewer.
// With Expected (uExpected), the same without the noise: expected counts,
// and the expected color of the nearest detection.
//
// The physics and shading live in lib/ (orbitals: column densities and
// counts; nearest: the nearest detection; local: psi's sign and the local
// momentum there; shade: counts to RGB; random: pcg4d and Poisson).
//
// Host-provided defines (js/gl.js createProgram, after #version):
//   NUM_ORBITALS  size of the Orbitals uniform block (js/orbitals.js)
//   NUM_ROWS      number of radial table rows
//   PALETTES      (optional) per-detection palettes, phase and momentum
//                 (nearest color), see lib/shade.glsl
//
// Momentum streaks have a render path of their own (shaders/streaks/).

precision highp float;
precision highp int;
precision highp sampler2D;

#include "lib/shade.glsl"

#ifndef COLOR_MODE_BLEND
#define COLOR_MODE_BLEND 0
#endif

#ifndef COLOR_MODE_NEAREST
#define COLOR_MODE_NEAREST 1
#endif

uniform uint uSeed;          // per-frame random seed
uniform int  uColorMode;     // 0 = blend every orbital's detections;
                             // 1 = only the orbital with the nearest detection

// This pixel's ray, from the vertex shader (atom frame, Bohr):
in vec3 vP;                  // closest point of the ray to the nucleus
flat in vec3 vD;             // unit direction

out vec4 outColor;

void main() {
  uvec4 key = uvec4( uvec2( gl_FragCoord.xy ), uSeed, 0 );
  vec3 rgb;
  switch( uColorMode ) {
  case COLOR_MODE_NEAREST:
    rgb = uExpected != 0 ? expectedNearestRGB( vP, vD ) : nearestRGB( nearestDetection( vP, vD, key ));
    break;
  case COLOR_MODE_BLEND:
  default:
    rgb = shadeOrbitals( vP, vD, key );
    break;
  }
  outColor = vec4( rgb, 1.0 );
}
