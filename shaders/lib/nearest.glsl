// Physics: the detection nearest the viewer on a pixel's ray (color mode
// "nearest"). Mirrored in js/math.js (nearestDepthRef).

#include "orbitals.glsl"

// Steps of the march along a ray that places an orbital's nearest detection
// (see nearestDepthRef).
#define NEAREST_STEPS 48

// Radial factor q2(u) = R^2 / u^(2l) (reference units), same rows and u grid
// as the moment tables; single channel. Used to march along a ray.
uniform sampler2D uRadialTables;

// Visiting order of the slots: largest physical extent first, so a
// detection near the front is found early and the marches of orbitals lying
// behind it stop at once (nearestDepthRef's tStop). The result does not
// depend on the order: a march stops early only once its orbital can no
// longer be the nearest.
uniform int uOrder[ NUM_ORBITALS ];

// Radial factor q2 at u (manual lerp, 0 beyond the table).
float radialAt( int row, float u ) {
  float x = u / uTableUMax * float( uTableN - 1 );
  if( x >= float( uTableN - 1 )) return 0.0;
  int i = int( x );
  float f = x - float( i );
  return mix( texelFetch( uRadialTables, ivec2( i, row ), 0 ).r,
              texelFetch( uRadialTables, ivec2( i + 1, row ), 0 ).r, f );
}

// Density along the scaled ray per unit of the march variable s, where
// t = H s^3 (dt/ds = 3 H s^2): q2(r) A(t)^2 dt/ds.
float rayDensityS( int row, vec4 A, float u2, float H, float s ) {
  float t = H * s * s * s;
  float a = A.x + t * ( A.y + t * ( A.z + t * A.w ));
  return radialAt( row, sqrt( u2 + t * t )) * a * a * 3.0 * H * s * s;
}

// Depth t (reference units along d; larger = nearer the viewer) of the
// nearest of k detections of orbital o on the scaled ray P + t d. massRef is
// the column of the part of the ray that is drawn (half of it when cut);
// v is uniform in [0, 1).
// The density is marched from the front (s = 1, or the cut plane s = 0) to
// the back (s = -1) with the trapezoid rule in s, t = H s^3,
// H = sqrt(extent^2 - |P|^2): the cubic packs the steps near the closest
// point, where the narrow inner lobes of high-n orbitals lie. The march
// stops when the cumulative mass reaches (1 - v^(1/k)) massRef; the crossing
// is interpolated linearly in s. If the march gets behind tStop first, the
// result cannot be the nearest overall: returns -1e30. Rays outside the
// extent return 0 (the closest point).
float nearestDepthRef( Orbital o, vec3 P, vec3 d, int k, float massRef, float v, float tStop ) {
  float u2 = dot( P, P );
  float ext = o.kind.w;
  if( u2 >= ext * ext ) return 0.0;
  float H = sqrt( ext * ext - u2 );
  float sHi = uCut != 0.0 ? 0.0 : 1.0;
  float hs = ( sHi + 1.0 ) / float( NEAREST_STEPS );
  int row = int( o.kind.y + 0.5 );
  vec4 A = angularPoly( o, P, d );
  float target = ( 1.0 - pow( v, 1.0 / float( k ))) * massRef;

  float fPrev = rayDensityS( row, A, u2, H, sHi );
  float acc = 0.0;
  for( int j = 1; j <= NEAREST_STEPS; j++ ) {
    float s = sHi - float( j ) * hs;
    float f = rayDensityS( row, A, u2, H, s );
    float seg = 0.5 * ( fPrev + f ) * hs;
    if( acc + seg >= target ) {
      float sc = s + hs * ( 1.0 - ( target - acc ) / max( seg, 1e-30 ));
      return H * sc * sc * sc;
    }
    acc += seg;
    fPrev = f;
    if( H * s * s * s < tStop ) return -1e30;
  }
  return -H;    // short of the target by the quadrature error: the back end
}

// The detection nearest the viewer on a pixel's ray.
struct Nearest {
  int   slot;   // its orbital's slot; -1: no detection on the ray
  int   k;      // that orbital's number of detections on the ray
  float t;      // depth along the ray (Bohr; larger = nearer the viewer), or NO_DETECTION
  vec3  X;      // the detection, scaled by its orbital's kappa (atom frame)
};

// Sample every orbital's detections on the ray p + t d (atom frame, Bohr;
// p . d = 0) and find the nearest. Each orbital's k detections are
// independent draws from its density along the ray, so its nearest sits at
// cumulative fraction 1 - v^(1/k) from the front (v uniform); the march
// stops early once it is behind the nearest found so far.
Nearest nearestDetection( vec3 p, vec3 d, uvec3 key ) {
  Nearest n = Nearest( -1, 0, NO_DETECTION, vec3( 0.0 ));
  for( int j = 0; j < uCount && j < NUM_ORBITALS; j++ ) {
    int i = uOrder[ j ];                          // slot: random streams follow it
    Orbital o = uOrbitals[ i ];
    float kappa = o.orb.y;
    vec3 P = kappa * p;                         // scaled ray: P + (kappa t) d
    float colRef = columnRef( o, P, d );
    int k = detections( o, colRef, key, i );
    if( k == 0 ) continue;
    float v = u01( pcg4d( uvec4( key, STREAM_NEAREST + uint( i ))).x );
    float massRef = uCut != 0.0 ? 0.5 * colRef : colRef;       // the marched part
    float tRef = nearestDepthRef( o, P, d, k, massRef, v, n.t * kappa );
    if( tRef / kappa > n.t ) n = Nearest( i, k, tRef / kappa, P + tRef * d );
  }
  return n;
}
