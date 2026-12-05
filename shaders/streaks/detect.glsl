#version 300 es
// Streak path, pass 1 (color mode "nearest" with momentum streaks): the
// detection nearest the viewer on each pixel's ray, as the image path's
// nearest color shows it, and a momentum streak for it. Two render
// targets carry them to the draw pass (draw.glsl):
//   0  RGBA8    the pixel's color (the background where there is no detection)
//   1  RGBA32F  (streak half-vector x, y in render-buffer pixels,
//               depth t (Bohr; larger is nearer the viewer) or NO_DETECTION,
//               the orbital's slot (-1: none; for the tests))
//
// Host-provided defines (js/gl.js createProgram, after #version):
//   NUM_ORBITALS, NUM_ROWS, STREAK_R, and PALETTES (optional), as for
//   image.glsl and lib/momentum.glsl

precision highp float;
precision highp int;
precision highp sampler2D;

#include "../lib/shade.glsl"
#include "../lib/momentum.glsl"

uniform uint uSeed;          // per-frame random seed

// This pixel's ray, from the vertex shader (atom frame, Bohr):
in vec3 vP;                  // closest point of the ray to the nucleus
flat in vec3 vD;             // unit direction

layout( location = 0 ) out vec4 outColor;
layout( location = 1 ) out vec4 outStreak;

void main() {
  uvec4 key = uvec4( uvec2( gl_FragCoord.xy ), uSeed, 0 );
  Nearest n = nearestDetection( vP, vD, key );
  vec2 h = n.slot >= 0 ? streakHalf( uOrbitals[ n.slot ], key, n.X ) : vec2( 0.0 );
  outColor = vec4( nearestRGB( n ), 1.0 );
  outStreak = vec4( h, n.t, float( n.slot ));
}