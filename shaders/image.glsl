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
//   STREAKS       (optional, prototype) nearest-color detections also get a
//                 momentum streak: instead of a color this pass writes a
//                 packed texel (color, streak half-vector, depth) that
//                 shaders/streak.glsl draws as short lines.

precision highp float;
precision highp int;
precision highp sampler2D;

#include "lib/shade.glsl"
#ifdef STREAKS
#include "lib/momentum.glsl"
#endif

uniform uint uSeed;          // per-frame random seed
uniform int  uColorMode;     // 0 = blend every orbital's detections;
                             // 1 = only the orbital with the nearest detection

// This pixel's ray, from the vertex shader (atom frame, Bohr):
in vec3 vP;                  // closest point of the ray to the nucleus
flat in vec3 vD;             // unit direction

#ifdef STREAKS
// Packed detection (see main): x = RGB8 + has-detection bit 24, y = streak
// half-vector (pixels, half floats), z = depth bits, w = the nearest
// orbital's slot (for tests).
out uvec4 outData;
#else
out vec4 outColor;
#endif

void main() {
  uvec3 key = uvec3(uvec2(gl_FragCoord.xy), uSeed);
  vec3 rgb;
  Nearest n = Nearest(-1, 0, NO_DETECTION, vec3(0.0));
  if (uColorMode == 0) {
    // Blend: every orbital's tone-mapped count in its own hue, summed.
    vec2 chroma = vec2(0.0);
    float total = 0.0;
    for (int i = 0; i < uCount && i < NUM_ORBITALS; i++) {
      Orbital o = uOrbitals[i];
      float sat = toneAmount(detections(o, columnRef(o, o.orb.y * vP, vD), key, i));
      chroma += orbitalChroma(o, sat);
      total += sat;
    }
    rgb = shade(chroma, total);
  } else {
    n = nearestDetection(vP, vD, key);
    rgb = nearestRGB(n);
  }
#ifdef STREAKS
  // The nearest detection's orbital also gives a momentum streak, drawn by
  // shaders/streak.glsl. Empty pixels keep their color, without a streak.
  vec2 h = vec2(0.0);
  uint has = 0u;
  if (uColorMode == 1 && n.slot >= 0) {
    h = streakHalf(uOrbitals[n.slot], key, n.X);
    has = 1u;
  }
  uvec3 c8 = uvec3(round(clamp(rgb, 0.0, 1.0) * 255.0));
  outData = uvec4(c8.r | (c8.g << 8) | (c8.b << 16) | (has << 24),
                  packHalf2x16(h), floatBitsToUint(n.t), uint(max(n.slot, 0)));
#else
  outColor = vec4(rgb, 1.0);
#endif
}
