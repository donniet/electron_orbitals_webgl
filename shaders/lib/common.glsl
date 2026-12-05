#ifndef __COMMON_GLSL__
#define __COMMON_GLSL__

// Constants shared by the shaders.

#define TWO_PI ( 6.28318530718 )

#define CONCAT_IMPL(a, b) a##b
#define CONCAT(a, b) CONCAT_IMPL(a, b)

// Depth of "no detection on this ray" (Bohr along the ray direction; larger
// is nearer the viewer): behind every real detection.
const float NO_DETECTION = -1e30;

#endif // __COMMON_GLSL__