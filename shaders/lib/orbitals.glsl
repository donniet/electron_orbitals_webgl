#ifndef __ORBITALS_GLSL__
#define __ORBITALS_GLSL__

// Physics: the occupied orbitals and their column densities along a ray,
// from the 1-D moment tables, and the Poisson count of detections.
//
// Host-provided define: NUM_ORBITALS, size of the Orbitals uniform block
// (js/orbitals.js).
#ifndef NUM_ORBITALS
#error NUM_ORBITALS must be defined by the host
#endif

#include "common.glsl"
#include "random.glsl"

// Moment tables: row r, texel i = (I0, I2, I4, I6) of radial function r at
// scaled impact parameter u = i * uTableUMax / (uTableN - 1), u = Z b / n.
uniform sampler2D uTables;
uniform int   uTableN;
uniform float uTableUMax;
// Odd half-line moments for the cut-away view, same layout:
// texel = (J1, J3, J5, 0), J_k = integral over t >= 0 only.
uniform sampler2D uOddTables;

// Cut-away: 0 = whole ray; -1 = only the half behind the plane through the
// nucleus parallel to the screen (t <= 0; view z points at the viewer),
// at double gain so front/back-symmetric parts keep their brightness.
uniform float uCut;

// Whether the cut-away view is on (see uCut).
bool cutAway() {
  return uCut != 0.0;
}

// Occupied, visible orbitals, packed into the first uCount slots of a
// uniform block (std140) in canonical order.
struct Orbital {
  vec4 orb;    // (occupancy, kappa = Z/n, hue in [0,1), gain)
  vec4 kind;   // (l, table row, chroma, extent: radius (reference units)
               //  beyond which the radial density is negligible)
  vec4 c0;     // angular coefficients (see js/orbitals.js angularCoefs):
  vec4 c1;     //  p: e.xyz; d: q00 q01 q02 q11 | q12 q22;
  vec4 c2;     //  f: c000 c001 c002 c011 | c012 c022 c111 c112 | c122 c222
               // c2.w: max of A^2 over unit vectors (momentum direction bound)
};
layout( std140 ) uniform Orbitals {
  Orbital uOrbitals[ NUM_ORBITALS ];
};
uniform int uCount;

// Visiting order of the slots: largest physical extent first, so a
// detection near the front is found early and the marches of orbitals lying
// behind it stop at once (nearestDepthRef's tStop). The result does not
// depend on the order: a march stops early only once its orbital can no
// longer be the nearest.
uniform int uOrder[ NUM_ORBITALS ];

// The orbital in a slot, 0 <= slot < uCount (e.g. Nearest.slot).
Orbital orbitalAt( int slot ) {
  return uOrbitals[ slot ];
}

#define FOR_EACH_ORBITAL(o, i, body) \
  for( int i = 0; i < uCount && i < NUM_ORBITALS; i++ ) { \
    Orbital o = uOrbitals[ i ]; \
    body; \
  }

#define FOR_EACH_ORBITAL_IN_ORDER(o, i, body) \
  for( int _i = 0; _i < uCount && _i < NUM_ORBITALS; _i++ ) { \
    int i = uOrder[ _i ]; \
    Orbital o = uOrbitals[ i ]; \
    body; \
  }

// Manual linear interpolation (float textures need not be filterable).
vec4 momentAt( sampler2D tables, int row, float u ) {
  float x = u / uTableUMax * float( uTableN - 1 );
  if( x >= float( uTableN - 1 )) return vec4( 0.0 );
  int i = int( x );
  float f = x - float( i );
  return mix( texelFetch( tables, ivec2( i, row ), 0 ),
              texelFetch( tables, ivec2( i + 1, row ), 0 ), f );
}

// Angular amplitude along the scaled ray P + t d as a polynomial in t:
// A(t) = c.x + c.y t + c.z t^2 + c.w t^3, with |psi|^2 = q2(r) A(t)^2.
//  s: 1 / sqrt(4 pi)
//  p: (e.P, e.d)
//  d: (a, 2 beta, c),  a = PQP, beta = PQd, c = dQd
//  f: (a0, a1, a2, a3), a0 = C(P,P,P), a1 = 3C(P,P,d), a2 = 3C(P,d,d), a3 = C(d,d,d)
vec4 angularPoly( Orbital o, vec3 P, vec3 d ) {
  int l = int( o.kind.x + 0.5 );
  if( l == 0 ) return vec4( 0.28209479177, 0.0, 0.0, 0.0 );
  if( l == 1 ) return vec4( dot( o.c0.xyz, P ), dot( o.c0.xyz, d ), 0.0, 0.0 );
  if( l == 2 ) {
    mat3 Q = mat3( o.c0.x, o.c0.y, o.c0.z,
                   o.c0.y, o.c0.w, o.c1.x,
                   o.c0.z, o.c1.x, o.c1.y );
    vec3 Qd = Q * d;
    return vec4( dot( P, Q * P ), 2.0 * dot( P, Qd ), dot( d, Qd ), 0.0 );
  }
  // f: contract the cubic tensor once with P and once with d
  //   C(a, b, c) = b . M(a) c,  M(a) = a.x Cx + a.y Cy + a.z Cz
  mat3 Cx = mat3( o.c0.x, o.c0.y, o.c0.z,  o.c0.y, o.c0.w, o.c1.x,  o.c0.z, o.c1.x, o.c1.y );
  mat3 Cy = mat3( o.c0.y, o.c0.w, o.c1.x,  o.c0.w, o.c1.z, o.c1.w,  o.c1.x, o.c1.w, o.c2.x );
  mat3 Cz = mat3( o.c0.z, o.c1.x, o.c1.y,  o.c1.x, o.c1.w, o.c2.x,  o.c1.y, o.c2.x, o.c2.y );
  mat3 MP = P.x * Cx + P.y * Cy + P.z * Cz;
  mat3 Md = d.x * Cx + d.y * Cy + d.z * Cz;
  vec3 MPd = MP * d;
  return vec4( dot( P, MP * P ), 3.0 * dot( P, MPd ), 3.0 * dot( d, MPd ), dot( d, Md * d ));
}

// Column density in reference units (Z0 = n) for scaled closest point P.
// Whole ray (even moments I, odd powers of t cancel), with angularPoly's terms:
//  s: I0 / 4pi
//  p: (e.P)^2 I0 + (e.d)^2 I2
//  d: a^2 I0 + (4 beta^2 + 2 a c) I2 + c^2 I4
//  f: a0^2 I0 + (a1^2 + 2 a0 a2) I2 + (a2^2 + 2 a1 a3) I4 + a3^2 I6
// Cut-away adds 2 uCut times the odd terms (half-line moments J):
//  s: 0
//  p: 2 (e.P)(e.d) J1
//  d: 4 a beta J1 + 4 beta c J3
//  f: 2 a0 a1 J1 + 2 (a0 a3 + a1 a2) J3 + 2 a2 a3 J5
// (whole = E; half behind = E/2 - O; shown at double gain: E - 2 O).
float columnRef( Orbital o, vec3 P, vec3 d ) {
  int l = int( o.kind.x + 0.5 );
  int row = int( o.kind.y + 0.5 );
  float u = length( P );
  vec4 m = momentAt( uTables, row, u );
  if( l == 0 ) return m.x * 0.0795774715459;   // 1 / (4 pi)
  vec4 A = angularPoly( o, P, d );
  if( l == 1 ) {
    float ep = A.x, ed = A.y;
    float col = ep * ep * m.x + ed * ed * m.y;
    if( uCut != 0.0 ) col += 2.0 * uCut * ( 2.0 * ep * ed * momentAt( uOddTables, row, u ).x );
    return col;
  }
  if( l == 2 ) {
    float a = A.x, beta = 0.5 * A.y, c = A.z;
    float col = a * a * m.x + ( 4.0 * beta * beta + 2.0 * a * c ) * m.y + c * c * m.z;
    if( uCut != 0.0 ) {
      vec4 j = momentAt( uOddTables, row, u );
      col += 2.0 * uCut * ( 4.0 * a * beta * j.x + 4.0 * beta * c * j.y );
    }
    return col;
  }
  float a0 = A.x, a1 = A.y, a2 = A.z, a3 = A.w;
  float col = a0 * a0 * m.x + ( a1 * a1 + 2.0 * a0 * a2 ) * m.y +
              ( a2 * a2 + 2.0 * a1 * a3 ) * m.z + a3 * a3 * m.w;
  if( uCut != 0.0 ) {
    vec4 j = momentAt( uOddTables, row, u );
    col += 2.0 * uCut * ( 2.0 * a0 * a1 * j.x + 2.0 * ( a0 * a3 + a1 * a2 ) * j.y + 2.0 * a2 * a3 * j.z );
  }
  return col;
}

// Expected number of detections of orbital o on this pixel's ray, given its
// column colRef (reference units, columnRef): lambda = occupancy * column
// (electrons / Bohr^2) * gain.
float expectedDetections( Orbital o, float colRef ) {
  float kappa = o.orb.y;
  float col = kappa * kappa * colRef;
  return o.orb.x * col * o.orb.w;
}

// Number of detections of orbital o (in `slot`) on this pixel's ray: Poisson
// with mean expectedDetections. Stream = the slot.
int detections( Orbital o, float colRef, uvec4 key ) {
  return poisson( expectedDetections( o, colRef ), key );
}

#endif // __ORBITALS_GLSL__