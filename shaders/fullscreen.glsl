#version 300 es
// Vertex shader: a full-screen triangle, for passes that only read
// textures (the streak path's draw pass).

#include "lib/triangle.glsl"

void main() {
  gl_Position = vec4( triangleCorner() * 2.0 - 1.0, 0.0, 1.0 );
}
