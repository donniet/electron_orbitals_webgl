// The lobe outlines' tracer: the reference that tools/gen_icons.py mirrors
// step for step to write icons/lobes.svg, which the app loads instead of
// tracing at startup (js/orbicons.js). The tests compare the two.
//
// The outline is where the orbital's projected density (|ψ|² summed along
// the line of sight, a stand-in radial falloff times the real angular part)
// falls to `level` of its peak, seen from the app's start orientation
// (tilted so x, y and z lobes all show), so an icon looks like the cloud
// does when the page opens.

import { angularPoly, qToMat3 } from './math.js';
import { defaultOrientation } from './view.js';
import { shapeOrbital, DEFAULT_LEVEL } from './orbicons.js';

const ZERO = [ 0, 0, 0 ];
// Lobes peak at r = reach (unit box).
const ICON_REACH = 0.68;

const LOBE_STYLE = { grid: 48, ext: 1.7 };

// Projected density on a (grid+1)² lattice over [-ext, ext]² (view x right,
// y up; row 0 is the top), normalised to a peak of 1.
function projected( o ) {
  const { grid: N, ext } = LOBE_STYLE;
  const R = qToMat3( defaultOrientation());     // atom -> view
  const g = new Float64Array(( N + 1 ) * ( N + 1 ));
  let max = 0;
  for( let j = 0; j <= N; j++ ) {
    for( let i = 0; i <= N; i++ ) {
      const u = -ext + ( 2 * ext * i ) / N, v = ext - ( 2 * ext * j ) / N;
      let sum = 0;
      for( let k = 0; k < 40; k++ ) {
        const w = -ext + ( 2 * ext * ( k + 0.5 )) / 40;
        // view -> atom is the transpose of atom -> view
        const x = [ R[ 0 ][ 0 ] * u + R[ 1 ][ 0 ] * v + R[ 2 ][ 0 ] * w,
          R[ 0 ][ 1 ] * u + R[ 1 ][ 1 ] * v + R[ 2 ][ 1 ] * w,
          R[ 0 ][ 2 ] * u + R[ 1 ][ 2 ] * v + R[ 2 ][ 2 ] * w ];
        const r = Math.hypot( ...x );
        const c = o.l === 0 ? 1.6 : o.l / ICON_REACH;
        const a = o.l === 0 ? 1 : angularPoly( o, x, ZERO )[ 0 ];
        sum += ( a * Math.exp( -c * r )) ** 2;
      }
      g[ j * ( N + 1 ) + i ] = sum;
      max = Math.max( max, sum );
    }
  }
  for( let n = 0; n < g.length; n++ ) g[ n ] /= max;
  // Zero the border so every outline closes inside the box.
  for( let k = 0; k <= N; k++ ) { g[ k ] = g[ N * ( N + 1 ) + k ] = g[ k * ( N + 1 )] = g[ k * ( N + 1 ) + N ] = 0; }
  return g;
}

// Marching squares: closed loops of the level set, as [x, y] lattice points.
function contourLoops( g, N, level ) {
  const at = ( i, j ) => g[ j * ( N + 1 ) + i ];
  // A crossing on an edge: key and interpolated point.
  const hEdge = ( i, j ) => {      // (i, j) - (i+1, j)
    const a = at( i, j ), b = at( i + 1, j );
    return [ `h${ i },${ j }`, [ i + ( level - a ) / ( b - a ), j ]];
  };
  const vEdge = ( i, j ) => {      // (i, j) - (i, j+1)
    const a = at( i, j ), b = at( i, j + 1 );
    return [ `v${ i },${ j }`, [ i, j + ( level - a ) / ( b - a )]];
  };
  const segs = [];
  for( let j = 0; j < N; j++ ) {
    for( let i = 0; i < N; i++ ) {
      const tl = at( i, j ) > level, tr = at( i + 1, j ) > level;
      const br = at( i + 1, j + 1 ) > level, bl = at( i, j + 1 ) > level;
      const T = () => hEdge( i, j ), B = () => hEdge( i, j + 1 ), L = () => vEdge( i, j ), Rt = () => vEdge( i + 1, j );
      const idx = ( tl ? 8 : 0 ) | ( tr ? 4 : 0 ) | ( br ? 2 : 0 ) | ( bl ? 1 : 0 );
      const centre = ( at( i, j ) + at( i + 1, j ) + at( i + 1, j + 1 ) + at( i, j + 1 )) / 4 > level;
      switch( idx ) {
        case 1: case 14: segs.push([ L(), B()]); break;
        case 2: case 13: segs.push([ B(), Rt()]); break;
        case 3: case 12: segs.push([ L(), Rt()]); break;
        case 4: case 11: segs.push([ T(), Rt()]); break;
        case 6: case 9: segs.push([ T(), B()]); break;
        case 7: case 8: segs.push([ L(), T()]); break;
        case 5: if( centre ) segs.push([ L(), T()], [ B(), Rt()]); else segs.push([ L(), B()], [ T(), Rt()]); break;
        case 10: if( centre ) segs.push([ T(), Rt()], [ L(), B()]); else segs.push([ L(), T()], [ B(), Rt()]); break;
        default: break;
      }
    }
  }
  // Join segments that share an edge crossing into loops.
  const byKey = new Map();
  segs.forEach(( s, n ) => { for( const [ key ] of s ) ( byKey.get( key ) || byKey.set( key, []).get( key )).push( n ); });
  const used = new Set(), loops = [];
  for( let n = 0; n < segs.length; n++ ) {
    if( used.has( n )) continue;
    used.add( n );
    const loop = [ segs[ n ][ 0 ][ 1 ], segs[ n ][ 1 ][ 1 ]];
    let key = segs[ n ][ 1 ][ 0 ];
    for( ;; ) {
      const next = ( byKey.get( key ) || []).find( m => !used.has( m ));
      if( next == null ) break;
      used.add( next );
      const [ a, b ] = segs[ next ];
      const far = a[ 0 ] === key ? b : a;
      loop.push( far[ 1 ]);
      key = far[ 0 ];
    }
    if( loop.length > 3 ) loops.push( loop );
  }
  return loops;
}

/**
 * A shape's lobe outlines in the 18-unit box, fitted to it: [{ d, sign }],
 * one per closed outline, with d its SVG path and sign the sign of ψ in it
 * (+1 / -1; at the outline's centre, on the plane through the nucleus).
 * What lobeLoops() in js/orbicons.js reads from icons/lobes.svg.
 */
export function traceLobes( key, level = DEFAULT_LEVEL ) {
  const { grid: N, ext } = LOBE_STYLE;
  const o = shapeOrbital( key );
  const loops = contourLoops( projected( o ), N, level );
  // Each shape fills the box (they are symbols; sizes are not compared here).
  let reach = 1;
  for( const l of loops ) for( const [ i, j ] of l ) reach = Math.max( reach, Math.abs( i - N / 2 ), Math.abs( j - N / 2 ));
  const k = 8.3 / reach;
  const toBox = ([ i, j ]) => `${( 9 + k * ( i - N / 2 )).toFixed( 2 )} ${( 9 + k * ( j - N / 2 )).toFixed( 2 )}`;
  const R = qToMat3( defaultOrientation());
  return loops.map( l => {
    const ci = l.reduce(( a, p ) => a + p[ 0 ], 0 ) / l.length, cj = l.reduce(( a, p ) => a + p[ 1 ], 0 ) / l.length;
    const u = -ext + ( 2 * ext * ci ) / N, v = ext - ( 2 * ext * cj ) / N;
    const x = [ R[ 0 ][ 0 ] * u + R[ 1 ][ 0 ] * v, R[ 0 ][ 1 ] * u + R[ 1 ][ 1 ] * v, R[ 0 ][ 2 ] * u + R[ 1 ][ 2 ] * v ];
    const a = o.l === 0 ? 1 : angularPoly( o, x, ZERO )[ 0 ];
    return { d: `M${ l.map( toBox ).join( 'L' )}Z`, sign: a < 0 ? -1 : 1 };
  });
}
