#version 300 es
// Image path: per-pixel Poisson detections from orbital column densities,
// shown as colors. Color mode "blend" mixes every orbital's detections;
// "nearest" shows only the orbital with the detection nearest the viewer.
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

uniform uint uSeed;          // per-frame random seed
uniform int  uColorMode;     // 0 = blend every orbital's detections;
                             // 1 = only the orbital with the nearest detection

// This pixel's ray, from the vertex shader (atom frame, Bohr):
in vec3 vP;                  // closest point of the ray to the nucleus
flat in vec3 vD;             // unit direction

out vec4 outColor;

void main() {
  uvec3 key = uvec3( uvec2( gl_FragCoord.xy ), uSeed );
  vec3 rgb;
  if( uColorMode == 0 ) {
    // Blend: every orbital's tone-mapped count in its own hue, summed.
    vec2 chroma = vec2( 0.0 );
    float total = 0.0;
    for( int i = 0; i < uCount && i < NUM_ORBITALS; i++ ) {
      Orbital o = uOrbitals[ i ];
      float sat = toneAmount( detections( o, columnRef( o, o.orb.y * vP, vD ), key, i ));
      chroma += orbitalChroma( o, sat );
      total += sat;
    }
    rgb = shade( chroma, total );
  } else {
    rgb = nearestRGB( nearestDetection( vP, vD, key ));
  }
  outColor = vec4( rgb, 1.0 );
}
