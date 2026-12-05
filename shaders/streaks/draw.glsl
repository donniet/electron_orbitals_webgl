#version 300 es
// Streak path, pass 2: draws every detection of pass 1 (detect.glsl) as a
// short line through its pixel, along its sampled momentum.
//
// Gather, not scatter: each output pixel looks at the (2R + 1)^2 detections
// around it and keeps the nearest (largest depth) of those whose segment
// covers it -- the same "nearest wins" rule as the color mode, with no
// blending, depth buffer or draw order. Pixels covered by no segment keep
// their own color (the background where there is no detection).
//
// Host-provided define (js/gl.js createProgram):
//   STREAK_R  longest streak half-length in render-buffer pixels
#ifndef STREAK_R
#error STREAK_R must be defined by the host
#endif

precision highp float;
precision highp int;
precision highp sampler2D;

#include "../lib/common.glsl"

uniform sampler2D uColors;    // pass 1, target 0: each pixel's color
uniform sampler2D uStreaks;   // pass 1, target 1: (half-vector, depth, slot)
uniform ivec4 uPane;          // pane rect in render-buffer pixels (x, y, w, h)

out vec4 outColor;

void main() {
  ivec2 c = ivec2( gl_FragCoord.xy );
  ivec2 shown = c;              // the pixel whose detection is shown here
  float best = -3.0e38;
  // Detections from other panes never reach into this one.
  ivec2 lo = max( c - STREAK_R, uPane.xy );
  ivec2 hi = min( c + STREAK_R, uPane.xy + uPane.zw - 1 );

  for( int dy = -STREAK_R; dy <= STREAK_R; dy++ ) {
    for( int dx = -STREAK_R; dx <= STREAK_R; dx++ ) {
      ivec2 n = c + ivec2( dx, dy );
      if( any( lessThan( n, lo )) || any( greaterThan( n, hi ))) continue;
      vec4 s = texelFetch( uStreaks, n, 0 );
      float depth = s.z;
      if( depth == NO_DETECTION || depth <= best ) continue;
      // Distance from this pixel's centre to the segment n - h .. n + h:
      // under half a pixel draws a connected one-pixel-wide line.
      vec2 h = s.xy;
      vec2 o = vec2( -dx, -dy );
      float hh = dot( h, h );
      float t = hh > 0.0 ? clamp( dot( o, h ) / hh, -1.0, 1.0 ) : 0.0;
      vec2 e = o - t * h;
      if( dot( e, e ) >= 0.25 ) continue;
      best = depth;
      shown = n;
    }
  }
  outColor = texelFetch( uColors, shown, 0 );
}
