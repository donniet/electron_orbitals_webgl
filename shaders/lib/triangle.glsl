#ifndef __TRIANGLE_GLSL__
#define __TRIANGLE_GLSL__

// A full-screen triangle with no vertex buffers (draw 3 vertices with an
// empty VAO): corner gl_VertexID of the triangle (0,0) (2,0) (0,2) in units
// of the viewport, which it covers.
vec2 triangleCorner() {
  return vec2( float(( gl_VertexID << 1 ) & 2 ), float( gl_VertexID & 2 ));
}

#endif // __TRIANGLE_GLSL__