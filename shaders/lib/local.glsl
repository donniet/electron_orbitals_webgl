#ifndef __LOCAL_GLSL__
#define __LOCAL_GLSL__

// Physics at a detection's 3-D point: the sign of psi, the local momentum
// spread (phase and momentum palettes, local streaks). Mirrored in js/math.js.
//
// Host-provided define: NUM_ROWS, number of radial table rows.
#ifndef NUM_ROWS
#error NUM_ROWS must be defined by the host
#endif

#include "orbitals.glsl"

// Radial polynomial P of each row, R_ref = norm exp(-u) P(u) u^l: ascending
// coefficients c0..c7 in two vec4 per row.
uniform vec4 uRadialPoly[ 2 * NUM_ROWS ];

// Sign of psi_ref at scaled point X: psi_ref ~ exp(-u) P(u) u^l A(X/u), and
// u^l A(X/u) = A(X) (homogeneous of degree l), so sign = sign P(u) sign A(X).
// The overall sign of each orbital is a convention (P(0) > 0 and the
// angular forms of js/orbitals.js); only the pattern of + and - lobes, and
// the nodes between them, is physical.
float psiSign( Orbital o, vec3 X ) {
  int row = int( o.kind.y + 0.5 );
  float u = length( X );
  vec4 c0 = uRadialPoly[ 2 * row ], c1 = uRadialPoly[ 2 * row + 1 ];
  float P = c1.w;
  P = P * u + c1.z; P = P * u + c1.y; P = P * u + c1.x;
  P = P * u + c0.w; P = P * u + c0.z; P = P * u + c0.y; P = P * u + c0.x;
  float A = angularPoly( o, X, vec3( 0.0 )).x;
  return ( P < 0.0 ) != ( A < 0.0 ) ? -1.0 : 1.0;
}

// Local momentum spread at a detection. With x and p not commuting there is
// no joint distribution, but the Wigner function gives the second moment of
// momentum at a point x. For real psi it is
//     T(x) = <p p^T>_x = -(hbar^2 / 2) Hess ln|psi(x)|,
// and integrated over |psi|^2 it gives exactly the second moments of
// |phi(p)|^2. In the scaled frame of the orbital (X = kappa x) and in units
// of kappa (as q): T = -Hess_X ln|psi_ref(X)| / 2. It can be indefinite (the
// Wigner function is not a probability); negative eigenvalues are dropped.
//
// Hessian of ln|psi_ref| at scaled point X: psi_ref ~ exp(-u) P(u) A(X), so
// ln|psi| = -u + ln|P(u)| + ln|A(X)|, A homogeneous of degree l.
mat3 hessLogPsi( Orbital o, vec3 X ) {
  int l = int( o.kind.x + 0.5 );
  int row = int( o.kind.y + 0.5 );
  float u = max( length( X ), 1e-4 );
  vec3 r = X / u;
  // P, P', P'' by Horner (unrolled: constant indices only)
  vec4 c0 = uRadialPoly[ 2 * row ], c1 = uRadialPoly[ 2 * row + 1 ];
  float p0 = 0.0, p1 = 0.0, p2 = 0.0;
#define HORNER( c ) p2 = p2 * u + 2.0 * p1; p1 = p1 * u + p0; p0 = p0 * u + ( c );
  HORNER( c1.w ) HORNER( c1.z ) HORNER( c1.y ) HORNER( c1.x )
  HORNER( c0.w ) HORNER( c0.z ) HORNER( c0.y ) HORNER( c0.x )
#undef HORNER
  p0 = p0 < 0.0 ? min( p0, -1e-6 ) : max( p0, 1e-6 );       // away from radial nodes
  float lp = p1 / p0;
  float g1 = -1.0 + lp;                // d/du ln|q|
  float g2 = p2 / p0 - lp * lp;        // d2/du2 ln|q|
  mat3 rr = outerProduct( r, r );
  mat3 H = g2 * rr + ( g1 / u ) * ( mat3( 1.0 ) - rr );
  if( l == 0 ) return H;
  // ln|A|: Hess = Hess A / A - grad A grad A^T / A^2
  float A;
  vec3 g;
  mat3 HA;
  if( l == 1 ) {
    A = dot( o.c0.xyz, X ); g = o.c0.xyz; HA = mat3( 0.0 );
  } else if( l == 2 ) {
    mat3 Q = mat3( o.c0.x, o.c0.y, o.c0.z,  o.c0.y, o.c0.w, o.c1.x,  o.c0.z, o.c1.x, o.c1.y );
    A = dot( X, Q * X ); g = 2.0 * ( Q * X ); HA = 2.0 * Q;
  } else {
    mat3 Cx = mat3( o.c0.x, o.c0.y, o.c0.z,  o.c0.y, o.c0.w, o.c1.x,  o.c0.z, o.c1.x, o.c1.y );
    mat3 Cy = mat3( o.c0.y, o.c0.w, o.c1.x,  o.c0.w, o.c1.z, o.c1.w,  o.c1.x, o.c1.w, o.c2.x );
    mat3 Cz = mat3( o.c0.z, o.c1.x, o.c1.y,  o.c1.x, o.c1.w, o.c2.x,  o.c1.y, o.c2.x, o.c2.y );
    mat3 M = X.x * Cx + X.y * Cy + X.z * Cz;
    A = dot( X, M * X ); g = 3.0 * ( M * X ); HA = 6.0 * M;
  }
  float eps = 1e-6 * pow( u, float( l ));                   // away from angular nodes
  A = A < 0.0 ? min( A, -eps ) : max( A, eps );
  return H + HA / A - outerProduct( g, g ) / ( A * A );
}

// Eigen-decomposition of symmetric A by cyclic Jacobi rotations: returns
// the eigenvalues, V the eigenvectors (columns).
// One rotation zeroing A[p][q] (constant p < q; J[col][row]).
#define JACOBI_ROT( p, q ) { \
    float apq = A[ q ][ p ]; \
    if( abs( apq ) > 1e-12 * ( abs( A[ p ][ p ]) + abs( A[ q ][ q ]))) { \
      float theta = ( A[ q ][ q ] - A[ p ][ p ]) / ( 2.0 * apq ); \
      float t = ( theta >= 0.0 ? 1.0 : -1.0 ) / ( abs( theta ) + sqrt( theta * theta + 1.0 )); \
      float c = inversesqrt( t * t + 1.0 ), s = t * c; \
      mat3 J = mat3( 1.0 ); \
      J[ p ][ p ] = c; J[ q ][ q ] = c; J[ q ][ p ] = s; J[ p ][ q ] = -s; \
      A = transpose( J ) * A * J; \
      V = V * J; \
    }}

vec3 jacobiEigen( mat3 A, out mat3 V ) {
  V = mat3( 1.0 );
  for( int sweep = 0; sweep < 6; sweep++ ) {
    JACOBI_ROT( 0, 1 ) JACOBI_ROT( 0, 2 ) JACOBI_ROT( 1, 2 )
  }
  return vec3( A[ 0 ][ 0 ], A[ 1 ][ 1 ], A[ 2 ][ 2 ]);
}
#undef JACOBI_ROT

// Local RMS momentum at scaled point X, in atomic units: kappa times the
// square root of the trace of the local momentum spread T (above), its
// negative part dropped as for the streaks. Large near the nucleus and
// near nodes.
float localMomentum( Orbital o, vec3 X ) {
  mat3 V;
  vec3 lam = max( jacobiEigen( -0.5 * hessLogPsi( o, X ), V ), 0.0 );
  float p = o.orb.y * sqrt( lam.x + lam.y + lam.z );
  return p < 1e30 ? max( p, 1e-30 ) : 1e30;               // finite, also at nodes
}

#endif // __LOCAL_GLSL__
