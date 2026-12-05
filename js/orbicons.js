// Orbital icons for the view's orbital controls: a vector drawing of each
// angular shape's lobes with its name set inside. The outline is where the
// orbital's projected density (|ψ|² summed along the line of sight, as the
// view shows it) falls to a third of its peak, seen from the app's start
// orientation (tilted so x, y and z lobes all show), so an icon looks like
// the cloud does when the page opens. The axes gizmo shows the frame the
// view is in as it turns.

import { ORBITALS } from './orbitals.js';
import { angularPoly, qToMat3 } from './math.js';
import { defaultOrientation } from './view.js';

const NS = 'http://www.w3.org/2000/svg';
const ZERO = [ 0, 0, 0 ];
// Lobes peak at r = reach (unit box).
const ICON_REACH = 0.68;

// One orbital of each angular shape (l, m), from the first subshell that has it.
const SHAPES = new Map();
for( const o of ORBITALS ) {
  const key = `${ o.l }:${ o.m }`;
  if( !SHAPES.has( key )) SHAPES.set( key, o );
}

/** The orbital (any shell) standing for shape key 'l:m' ('1:x', '2:z2', '0:'). */
export const shapeOrbital = key => SHAPES.get( key );

/** Family icons (s, p, d, f) use one member each; f's (six lobes in the xy plane) differs from d's clover. */
export const FAMILY_SHAPE = [ '0:', '1:x', '2:xy', '3:y(3x2-y2)' ];

/** Short axis label for shape key 'l:m' (HTML with superscripts). */
export function axisLabel( key ) {
  const o = shapeOrbital( key );
  return o.l === 0 ? 's' : o.label.replace( /^\d[spdf]<sub>(.*)<\/sub>$/, '$1' );
}

// ------------------------------------------------------------ outlines

const LOBE_STYLE = { level: 0.33, grid: 48, ext: 1.7 };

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

const LOBES = new Map();
/**
 * A shape's lobe outlines in the 18-unit box, fitted to it: [{ d, sign }],
 * one per closed outline, with d its SVG path and sign the sign of ψ in it
 * (+1 / -1; at the outline's centre, on the plane through the nucleus).
 */
export function lobeLoops( key, level = LOBE_STYLE.level ) {
  const cacheKey = `${ key }|${ level }`;
  if( LOBES.has( cacheKey )) return LOBES.get( cacheKey );
  const { grid: N, ext } = LOBE_STYLE;
  const o = shapeOrbital( key );
  const loops = contourLoops( projected( o ), N, level );
  // Each shape fills the box (they are symbols; sizes are not compared here).
  let reach = 1;
  for( const l of loops ) for( const [ i, j ] of l ) reach = Math.max( reach, Math.abs( i - N / 2 ), Math.abs( j - N / 2 ));
  const k = 8.3 / reach;
  const toBox = ([ i, j ]) => `${( 9 + k * ( i - N / 2 )).toFixed( 2 )} ${( 9 + k * ( j - N / 2 )).toFixed( 2 )}`;
  const R = qToMat3( defaultOrientation());
  const out = loops.map( l => {
    const ci = l.reduce(( a, p ) => a + p[ 0 ], 0 ) / l.length, cj = l.reduce(( a, p ) => a + p[ 1 ], 0 ) / l.length;
    const u = -ext + ( 2 * ext * ci ) / N, v = ext - ( 2 * ext * cj ) / N;
    const x = [ R[ 0 ][ 0 ] * u + R[ 1 ][ 0 ] * v, R[ 0 ][ 1 ] * u + R[ 1 ][ 1 ] * v, R[ 0 ][ 2 ] * u + R[ 1 ][ 2 ] * v ];
    const a = o.l === 0 ? 1 : angularPoly( o, x, ZERO )[ 0 ];
    return { d: `M${ l.map( toBox ).join( 'L' )}Z`, sign: a < 0 ? -1 : 1 };
  });
  LOBES.set( cacheKey, out );
  return out;
}
const lobePath = key => lobeLoops( key ).map( l => l.d ).join( '' );

// ------------------------------------------------------------ icons

/**
 * Icon of an angular shape (key 'l:m'), or for a noble-gas core (`core` =
 * its number of closed shells) nested rings, with `label` (plain text, e.g.
 * '3d', 'x²−y²', '[Ar]') set inside on a halo. Styled by .v-lobe (CSS).
 */
export function lobeIcon( key, label, size = 34, { core = 0 } = {}) {
  const svg = document.createElementNS( NS, 'svg' );
  svg.setAttribute( 'class', 'v-lobe' );
  svg.setAttribute( 'aria-hidden', 'true' );
  svg.setAttribute( 'width', size );
  svg.setAttribute( 'height', size );
  svg.setAttribute( 'viewBox', '0 0 18 18' );
  const shape = document.createElementNS( NS, 'path' );
  shape.setAttribute( 'class', 'v-lobe-shape' );
  if( core ) {
    let d = '';
    for( let s = 1; s <= core; s++ ) {
      const r = ( 8.4 * s ) / core;
      d += `M${ 9 - r } 9a${ r } ${ r } 0 1 0 ${ 2 * r } 0a${ r } ${ r } 0 1 0 ${ -2 * r } 0`;
    }
    shape.setAttribute( 'd', d );
    shape.setAttribute( 'fill', 'none' );
  } else {
    shape.setAttribute( 'd', lobePath( key ));
    shape.setAttribute( 'fill-rule', 'evenodd' );
  }
  svg.append( shape );
  if( label ) {
    const t = document.createElementNS( NS, 'text' );
    t.setAttribute( 'class', 'v-lobe-label' );
    t.setAttribute( 'x', '9' );
    t.setAttribute( 'y', '9' );
    t.setAttribute( 'text-anchor', 'middle' );
    t.setAttribute( 'dominant-baseline', 'central' );
    const len = [ ...label ].length;
    t.setAttribute( 'font-size', String( len <= 2 ? 7 : len <= 4 ? 5.6 : 4.4 ));
    t.textContent = label;
    svg.append( t );
  }
  return svg;
}
