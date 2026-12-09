// In-browser tests. Serve the repo root (python3 -m http.server 8000) and open
// http://localhost:8000/tests/test.html
// Results are written into the page; document.title becomes
// "PASS n/n" or "FAIL k/n" so headless runs can read it. ?only=text runs
// only the tests whose names contain text (case-insensitive).

import { ELEMENTS, ORBITALS, aufbau, hundFill, stepElement, nobleCore } from '../js/elements.js';
import { commonCore, configChips, chipRows, configModel, shownState } from '../js/orbitalpick.js';
import { paletteIcon } from '../js/paletteicons.js';
import { lobeLoops, DEFAULT_LEVEL } from '../js/orbicons.js';
import { traceLobes } from '../js/lobetrace.js';
import { SUBSHELLS, orbitalIndex, orbitalsOf, isValence, angularCoefs, orbitalChroma, orbitalColor, COLOR_SCHEMES, SHELL_COLORS, L_HUE, PALETTE_COLORS,
  schemeBlockers } from '../js/orbitals.js';
import {
  qAxisAngle, qMul, qNormalize, qToMat3, mat3MulVec, viewToAtom, mat3ToGL,
  meanR2, horizon, momentLookup, radialDensity, columnDensity, makeRng, poisson, pcg, hsvToRgb,
  columnRef, angularPoly, radialLookup, nearestDepthRef, NO_DEPTH, expectedNearestWeights, EXPECTED_STEPS,
  angularMax2, momentumDirection, momentumQ, streakHalf, localMomentumTensor, jacobiEigen, psiSign, localMomentum,
  localSpread, densitySpread, columnSpread,
} from '../js/math.js';
import { radialRefR, HUND_ORDER } from '../js/orbitals.js';
import { STREAK_R, expandIncludes } from '../js/shaders.js';
import { createProgram } from '../js/gl.js';
import { createRenderer, viewGeometry, orbitalPeak, orbitalGains, MAX_VIEW_RADIUS, shapePeak, splitViews, STREAK_LEN, momentumRange } from '../js/renderer.js';
import { loadTables } from '../js/tables.js';
import { atomsOf, paneViews, valenceUnion, collapsedRows, tableRow, tablePlace } from '../js/selection.js';
import { createScaleAnimator } from '../js/view.js';
import { pinchZoom, ZOOM_MIN, ZOOM_MAX, flingSpin, FLING_MIN_SPEED, SPIN_MAX_RATE } from '../js/controls.js';
import { navSpots } from '../js/atomnav.js';
import { topRightPane, chartTop, scaleBarY, steppersBottom, GESTURE_LINES } from '../js/overlaylayout.js';
import { radialMode } from '../js/radial.js';
import { readSettings, readSpin, settingsParams, DEFAULTS, DEFAULT_SPIN } from '../js/settings.js';
import { decodeLink, expandLink } from '../js/link.js';
import { COMMANDS, keycaps, gestureHints } from '../js/commands.js';
import { encodeQr, rsRemainder, formatBits, versionBits, capacity } from '../js/qr.js';
import { deepLink, APP_URL } from '../js/about.js';
import { encodePng, crc32 } from '../js/png.js';
import { readPng } from './pngread.js';

const TABLES = await loadTables();
const P = id => orbitalIndex( id );

const results = [];
const ONLY = ( new URLSearchParams( location.search ).get( 'only' ) || '' ).toLowerCase();
const skipped = name => ONLY && !name.toLowerCase().includes( ONLY );
function test( name, fn ) {
  if( skipped( name )) return;
  try {
    fn();
    results.push({ name, ok: true });
  } catch( e ) {
    results.push({ name, ok: false, msg: e.message });
  }
}
function assert( cond, msg = 'assertion failed' ) { if( !cond ) throw new Error( msg ); }
function near( a, b, tol, msg = '' ) {
  if( !( Math.abs( a - b ) <= tol )) throw new Error( `${ msg } expected ${ b } got ${ a } (tol ${ tol })` );
}

// ------------------------------------------------------------ math
test( 'quaternion rotates x to y about z by 90 deg', () => {
  const m = qToMat3( qAxisAngle([ 0, 0, 1 ], Math.PI / 2 ));
  const v = mat3MulVec( m, [ 1, 0, 0 ]);
  near( v[ 0 ], 0, 1e-12 ); near( v[ 1 ], 1, 1e-12 ); near( v[ 2 ], 0, 1e-12 );
});

test( 'quaternion composition matches matrix product', () => {
  const a = qAxisAngle([ 1, 2, 3 ], 0.7 ), b = qAxisAngle([ -1, 0, 2 ], 1.3 );
  const v = [ 0.3, -1.2, 0.8 ];
  const lhs = mat3MulVec( qToMat3( qMul( a, b )), v );
  const rhs = mat3MulVec( qToMat3( a ), mat3MulVec( qToMat3( b ), v ));
  for( let i = 0; i < 3; i++ ) near( lhs[ i ], rhs[ i ], 1e-12 );
});

test( 'viewToAtom is the inverse rotation', () => {
  const q = qAxisAngle([ 0.2, 1, -0.4 ], 2.1 );
  const v = [ 0.5, 0.25, -2 ];
  const back = mat3MulVec( viewToAtom( q ), mat3MulVec( qToMat3( q ), v ));
  for( let i = 0; i < 3; i++ ) near( back[ i ], v[ i ], 1e-12 );
});

test( 'mat3ToGL is column-major', () => {
  const m = [[ 1, 2, 3 ], [ 4, 5, 6 ], [ 7, 8, 9 ]];
  assert( mat3ToGL( m ).join() === '1,4,7,2,5,8,3,6,9' );
});

test( '<r^2> hydrogen 1s = 3 a0^2, 2s = 42, 2p = 30', () => {
  near( meanR2( 1, 0, 1 ), 3, 1e-12 );
  near( meanR2( 2, 0, 1 ), 42, 1e-12 );
  near( meanR2( 2, 1, 1 ), 30, 1e-12 );
  near( meanR2( 1, 0, 2 ), 0.75, 1e-12 );
});

test( 'horizon uses the most diffuse occupied orbital', () => {
  near( horizon( ELEMENTS[ 0 ], ORBITALS ), 2 * Math.sqrt( 3 ), 1e-12 );
  const li = ELEMENTS[ 2 ];
  near( horizon( li, ORBITALS ), 2 * Math.sqrt( 42 ) / li.zeff[ P( '2s' )], 1e-12 );
});

function integrate( f, a, b, n = 4000 ) {
  const h = ( b - a ) / n;
  let s = f( a ) + f( b );
  for( let i = 1; i < n; i++ ) s += ( i & 1 ? 4 : 2 ) * f( a + i * h );
  return ( s * h ) / 3;
}

test( 'radialDensity is normalised and matches <r^2>', () => {
  for( const [ n, l ] of [[ 1, 0 ], [ 2, 0 ], [ 2, 1 ]]) {
    for( const z of [ 1, 1.688, 5.758 ]) {
      near( integrate( r => radialDensity( n, l, z, r ), 0, 60 / z ), 1, 1e-6, `norm ${ n }${ l } z=${ z }` );
      near( integrate( r => r * r * radialDensity( n, l, z, r ), 0, 60 / z ), meanR2( n, l, z ),
        1e-6 * meanR2( n, l, z ), `<r2> ${ n }${ l } z=${ z }` );
    }
  }
});

test( 'view sized to the Rahm radius; fixed scale uses the largest one', () => {
  const [ H, He ] = ELEMENTS;
  const fH = viewGeometry( H, 400, 300, 1, true ), fHe = viewGeometry( He, 400, 300, 1, true );
  near( fH.halfExtent[ 1 ], fHe.halfExtent[ 1 ], 1e-12 );
  near( fH.halfExtent[ 1 ], MAX_VIEW_RADIUS / 0.9, 1e-12 );
  const largest = Math.max( ...ELEMENTS.filter( e => e.supported ).map( e => e.atomicRadius ));
  near( MAX_VIEW_RADIUS, largest / 52.9177, 1e-12 );
  // auto: the ring (Rahm radius) fills 90% of the shorter half-dimension
  const aH = viewGeometry( H, 400, 300, 1, false ), aHe = viewGeometry( He, 400, 300, 1, false );
  near( aH.radius, 154 / 52.9177, 1e-12 );
  near( aH.halfExtent[ 1 ], aH.radius / 0.9, 1e-12 );
  near( aHe.halfExtent[ 1 ] / aH.halfExtent[ 1 ], 134 / 154, 1e-12 );
});

// ------------------------------------------------------------ elements
test( 'element data: sequential Z, occupancy sums to Z', () => {
  assert( ELEMENTS.length >= 18, `only ${ ELEMENTS.length } elements` );
  ELEMENTS.forEach(( el, i ) => assert( el.z === i + 1, `${ el.symbol } out of order` ));
  for( const el of ELEMENTS ) {
    // occupancy covers the model's orbitals (to 6p): all electrons up to Rn
    const sum = el.occupancy.reduce(( a, b ) => a + b, 0 );
    assert( sum === Math.min( el.z, 86 ), `${ el.symbol }: ${ sum } != ${ el.z }` );
    assert( Object.values( el.subshells ).reduce(( a, b ) => a + b, 0 ) === el.z, `${ el.symbol } subshells` );
    if( el.supported ) el.occupancy.forEach(( o, i ) => assert( o === 0 || el.zeff[ i ] > 0, `${ el.symbol } missing Z_eff` ));
  }
});

test( "p orbitals fill by Hund's rule", () => {
  const p = z => orbitalsOf( '2p' ).map( i => ELEMENTS[ z - 1 ].occupancy[ i ]).join( '' );
  assert( p( 5 ) === '100' && p( 6 ) === '110' && p( 7 ) === '111' );
  assert( p( 8 ) === '211' && p( 9 ) === '221' && p( 10 ) === '222' );
});

test( "3p fills by Hund's rule (Al..Ar)", () => {
  const p = z => orbitalsOf( '3p' ).map( i => ELEMENTS[ z - 1 ].occupancy[ i ]).join( '' );
  assert([ '100', '110', '111', '211', '221', '222' ].every(( v, k ) => p( 13 + k ) === v ));
});

test( 'shorthand configurations', () => {
  assert( ELEMENTS[ 10 ].configShort === '[Ne] 3s¹', ELEMENTS[ 10 ].configShort );
  assert( ELEMENTS[ 17 ].configShort === '[Ne] 3s² 3p⁶', ELEMENTS[ 17 ].configShort );
  assert( ELEMENTS[ 5 ].configShort === '1s² 2s² 2p²', 'period 2 stays in full' );
});

test( 'valence orbitals: outer shell only', () => {
  const ids = z => ORBITALS.filter( o => isValence( o, ELEMENTS[ z - 1 ])).map( o => o.subshell );
  assert([ ...new Set( ids( 11 ))].join() === '3s', ids( 11 ).join());
  assert([ ...new Set( ids( 17 ))].join() === '3s,3p', ids( 17 ).join());
});

test( 'chroma by depth: valence vivid, inner shells paler; same axis hues', () => {
  const o = id => ORBITALS[ orbitalIndex( id )];
  const kr = ELEMENTS[ 35 ], ne = ELEMENTS[ 9 ];
  assert( orbitalChroma( o( '4px' ), kr ) === 1 && orbitalChroma( o( '3px' ), kr ) === 0.6 &&
    orbitalChroma( o( '2px' ), kr ) === 0.35, 'Kr p shells' );
  assert( orbitalChroma( o( '2px' ), ne ) === 1 && orbitalChroma( o( '1s' ), kr ) === 1, 's stays vivid; Ne 2p valence' );
  assert( o( '2px' ).hue === o( '3px' ).hue && o( '2pz' ).hue === o( '4pz' ).hue );
});

test( 'period 4: Cr and Cu exceptions, shorthand', () => {
  assert( ELEMENTS.length >= 36, `${ ELEMENTS.length } elements` );
  const cfg = z => ELEMENTS[ z - 1 ].configShort;
  assert( cfg( 19 ) === '[Ar] 4s¹', cfg( 19 ));
  assert( cfg( 24 ) === '[Ar] 3d⁵ 4s¹', cfg( 24 ));
  assert( cfg( 26 ) === '[Ar] 3d⁶ 4s²', cfg( 26 ));
  assert( cfg( 29 ) === '[Ar] 3d¹⁰ 4s¹', cfg( 29 ));
  assert( cfg( 36 ) === '[Ar] 3d¹⁰ 4s² 4p⁶', cfg( 36 ));
  const d = z => orbitalsOf( '3d' ).map( i => ELEMENTS[ z - 1 ].occupancy[ i ]).join( '' );
  assert( d( 21 ) === '10000' && d( 24 ) === '11111' && d( 26 ) === '21111' && d( 30 ) === '22222' );
  const ids = z => [ ...new Set( ORBITALS.filter( o => isValence( o, ELEMENTS[ z - 1 ])).map( o => o.subshell ))].sort().join();
  assert( ids( 26 ) === '3d,4s' && ids( 30 ) === '4s' && ids( 31 ) === '4p,4s', `${ ids( 26 )} | ${ ids( 30 )} | ${ ids( 31 )}` );
});

test( 'd peak search is not beaten by random rays', () => {
  const rand = makeRng( 77 );
  for( const id of [ '3dxy', '3dz2', '4fxyz', '4fz3' ]) {
    const i = orbitalIndex( id );
    let best = 0;
    for( let k = 0; k < 3000; k++ ) {
      // random direction, random closest point perpendicular to it
      const z = 2 * rand() - 1, ph = 2 * Math.PI * rand(), r = Math.sqrt( 1 - z * z );
      const d = [ r * Math.cos( ph ), r * Math.sin( ph ), z ];
      let q = [ rand() - 0.5, rand() - 0.5, rand() - 0.5 ];
      const t = q[ 0 ] * d[ 0 ] + q[ 1 ] * d[ 1 ] + q[ 2 ] * d[ 2 ];
      q = q.map(( c, j ) => c - t * d[ j ]);
      const n = Math.hypot( ...q ), u = 6 * rand();
      const P = q.map( c => ( c / n ) * u );
      best = Math.max( best, columnDensity( TABLES, ORBITALS[ i ], ORBITALS[ i ].n, P, d ));   // kappa = 1
    }
    const peak = shapePeak( TABLES, i );
    assert( peak >= 0.97 * best, `${ id }: search peak ${ peak } < random best ${ best }` );
    assert( peak <= 1.3 * best, `${ id }: search peak ${ peak } >> random best ${ best }` );
  }
});

test( 'period 5: 4d anomalies and [Kr] shorthand from the data', () => {
  const cfg = sym => ELEMENTS.find( e => e.symbol === sym ).configShort;
  assert( cfg( 'Rb' ) === '[Kr] 5s¹', cfg( 'Rb' ));
  assert( cfg( 'Nb' ) === '[Kr] 4d⁴ 5s¹', cfg( 'Nb' ));
  assert( cfg( 'Mo' ) === '[Kr] 4d⁵ 5s¹', cfg( 'Mo' ));
  assert( cfg( 'Pd' ) === '[Kr] 4d¹⁰', cfg( 'Pd' ));
  assert( cfg( 'Ag' ) === '[Kr] 4d¹⁰ 5s¹', cfg( 'Ag' ));
  assert( cfg( 'Xe' ) === '[Kr] 4d¹⁰ 5s² 5p⁶', cfg( 'Xe' ));
  const pd = ELEMENTS.find( e => e.symbol === 'Pd' );
  const ids = [ ...new Set( ORBITALS.filter( o => isValence( o, pd )).map( o => o.subshell ))].join();
  assert( ids === '4d', `Pd valence ${ ids }` );
});

test( 'data: Clementi Z_eff for every occupied subshell, Kr 4p corrected', () => {
  for( const el of ELEMENTS.filter( e => e.supported )) {
    for( const id of Object.keys( el.subshells )) assert( el.zeffBySubshell[ id ] > 0, `${ el.symbol } ${ id }` );
  }
  near( ELEMENTS[ 35 ].zeffBySubshell[ '4p' ], 9.769, 1e-9 );
});

test( 'stepping skips unsupported elements', () => {
  const firstUnsupported = ELEMENTS.find( e => !e.supported );
  if( firstUnsupported ) {
    const z = firstUnsupported.z;
    assert( stepElement( z - 1, +1 ) !== z, 'stepped onto an unsupported element' );
  }
  assert( stepElement( 1, -1 ) === null && stepElement( ELEMENTS.length, +1 ) === null );
});

test( 'element steppers go under each pane\'s tile, as the overlay draws it', () => {
  const near = ( u, v ) => Math.abs( u - v ) < 1e-9;
  // One pane, 1060 x 704 CSS px at 2x: the tile at 16 px, 84 x 96.
  const [ a ] = navSpots([{ x: 0, y: 0, w: 2120, h: 1408 }], { width: 2120, height: 1408, clientWidth: 1060 });
  assert( near( a.x * 1060, 16 ) && near( a.y * 704, 112 ) && near( a.w * 1060, 84 ), JSON.stringify( a ));
  // A phone pair side by side (compact panes, 0.7), and stacked (y up: B is the bottom pane).
  const c = { width: 390, height: 600, clientWidth: 390 };
  const [ l, r ] = navSpots([{ x: 0, y: 0, w: 195, h: 600 }, { x: 195, y: 0, w: 195, h: 600 }], c );
  assert( near( r.x * 390, 195 + 16 * 0.7 ) && near( r.y, l.y ) && near( l.w * 390, 84 * 0.7 ), JSON.stringify( r ));
  const [ t, b ] = navSpots([{ x: 0, y: 300, w: 390, h: 300 }, { x: 0, y: 0, w: 390, h: 300 }], c );
  assert( near( t.y * 600, 112 * 0.7 ) && near( b.y * 600, 300 + 112 * 0.7 ), `${ t.y } ${ b.y }` );
});

test( 'overlay layout: the top-right pane, and where the details chart goes', () => {
  assert( topRightPane([{ x: 0, y: 0, w: 500, h: 600 }, { x: 500, y: 0, w: 500, h: 600 }]) === 1, 'side by side: B' );
  assert( topRightPane([{ x: 0, y: 300, w: 390, h: 300 }, { x: 0, y: 0, w: 390, h: 300 }]) === 0, 'stacked (y up): A' );
  assert( chartTop( 1000, 1, true ) === scaleBarY( 1 ) + 14, 'wide pane: right under the scale bar' );
  assert( chartTop( 600, 1, true ) > steppersBottom( 1 ), 'narrower pane: below the labels and steppers' );
  assert( chartTop( 300, 0.7, true ) > scaleBarY( 0.7 ), 'compact pane: below its scale bar' );
});

test( 'stepping passes over the other atom of a pair', () => {
  assert( stepElement( 26, +1, 27 ) === 28 && stepElement( 28, -1, 27 ) === 26, 'skips it' );
  assert( stepElement( 2, -1, 1 ) === null, 'nothing left before it' );
});

test( 'period 6: lanthanides, Pt/Au, [Xe] shorthand, f-block valence', () => {
  const E = sym => ELEMENTS.find( e => e.symbol === sym );
  assert( ELEMENTS.length === 118, `${ ELEMENTS.length } elements` );
  assert( E( 'Cs' ).configShort === '[Xe] 6s¹', E( 'Cs' ).configShort );
  assert( E( 'Eu' ).configShort === '[Xe] 4f⁷ 6s²', E( 'Eu' ).configShort );
  assert( E( 'Pt' ).configShort === '[Xe] 4f¹⁴ 5d⁹ 6s¹', E( 'Pt' ).configShort );
  assert( E( 'Au' ).configShort === '[Xe] 4f¹⁴ 5d¹⁰ 6s¹', E( 'Au' ).configShort );
  assert( E( 'Rn' ).configShort === '[Xe] 4f¹⁴ 5d¹⁰ 6s² 6p⁶', E( 'Rn' ).configShort );
  assert([ 'La', 'Ce', 'Gd' ].every( s => !E( s ).supported ), 'La/Ce/Gd greyed' );
  assert( E( 'Nd' ).group === null && E( 'Nd' ).period === 6 );
  const val = sym => [ ...new Set( ORBITALS.filter( o => isValence( o, E( sym ))).map( o => o.subshell ))].sort().join();
  assert( val( 'Nd' ) === '4f,6s', `Nd ${ val( 'Nd' )}` );
  assert( val( 'Lu' ) === '5d,6s', `Lu ${ val( 'Lu' )}` );
  assert( val( 'Hg' ) === '6s', `Hg ${ val( 'Hg' )}` );
  // f Hund order: Nd 4f4 fills z3, xz2, yz2, xyz
  const f = orbitalsOf( '4f' ).map( i => E( 'Nd' ).occupancy[ i ]).join( '' );
  assert( f === '1111000', `Nd 4f ${ f }` );
});

test( 'past Rn: listed, greyed, configurations in full', () => {
  const E = sym => ELEMENTS.find( e => e.symbol === sym );
  assert( ELEMENTS.slice( 86 ).every( e => !e.supported ), 'Z > 86 greyed' );
  assert( E( 'Fr' ).config.endsWith( '6p⁶ 7s¹' ), E( 'Fr' ).config );
  assert( E( 'U' ).config.endsWith( '5f³ 6s² 6p⁶ 6d¹ 7s²' ), E( 'U' ).config );
  assert( E( 'Og' ).occupancy.reduce(( a, b ) => a + b ) === 86, 'only the orbitals the model has' );
  assert( stepElement( 85, +1 ) === 86 && stepElement( 86, +1 ) === null, 'stepping stops at Rn' );
});

test( 'electron configurations', () => {
  assert( ELEMENTS[ 0 ].config === '1s¹' );
  assert( ELEMENTS[ 5 ].config === '1s² 2s² 2p²' );
  assert( ELEMENTS[ 9 ].config === '1s² 2s² 2p⁶' );
});

test( 'aufbau and Hund helpers', () => {
  assert( JSON.stringify( aufbau( 7 )) === JSON.stringify({ '1s': 2, '2s': 2, '2p': 3 }));
  assert( JSON.stringify( aufbau( 21 )) === JSON.stringify({ '1s': 2, '2s': 2, '2p': 6, '3s': 2, '3p': 6, '4s': 2, '3d': 1 }));
  assert( hundFill( 7, 5 ).join( '' ) === '22111' );
});

// ------------------------------------------------------------ tables
test( 'table rows match orbitals.js subshell rows', () => {
  for( const sh of SUBSHELLS ) {
    const r = TABLES.rows[ sh.row ];
    assert( r.name === sh.id && r.n === sh.n && r.l === sh.l, `${ sh.id } -> row ${ sh.row } is ${ r.name }` );
  }
});

test( 'moment tables at u = 0 match closed forms', () => {
  // 1s: R^2 = 4 e^{-2r}; 2p (Z = 2): R^2 / r^2 = (4/3) e^{-2r}
  const r1s = TABLES.rows.findIndex( r => r.name === '1s' );
  const r2p = TABLES.rows.findIndex( r => r.name === '2p' );
  [ 4, 2, 6 ].forEach(( v, j ) => near( momentLookup( TABLES, r1s, 2 * j, 0 ), v, 1e-5 ));
  [ 4 / 3, 2 / 3, 2 ].forEach(( v, j ) => near( momentLookup( TABLES, r2p, 2 * j, 0 ), v, 1e-5 ));
  assert( momentLookup( TABLES, r1s, 0, 1e6 ) === 0, 'lookup past uMax must be 0' );
});

test( 'odd half-line moments at u = 0 match closed forms', () => {
  // J_k(0) = int_0^inf R^2 t^k / t^(2l) dt
  const r1s = TABLES.rows.findIndex( r => r.name === '1s' );
  const r2p = TABLES.rows.findIndex( r => r.name === '2p' );
  [ 1, 1.5, 7.5 ].forEach(( v, j ) => near( momentLookup( TABLES, r1s, 2 * j + 1, 0 ), v, 1e-5 ));
  [ 1 / 3, 0.5, 2.5 ].forEach(( v, j ) => near( momentLookup( TABLES, r2p, 2 * j + 1, 0 ), v, 1e-5 ));
});

test( 'cut-away columns: back(p) = front(-p), back + front = 2 whole, s unchanged', () => {
  const R = viewToAtom( qMul( qAxisAngle([ 1, 0, 0 ], 0.7 ), qAxisAngle([ 0, 1, 0 ], -0.9 )));
  const d = mat3MulVec( R, [ 0, 0, 1 ]);
  let asym = 0;
  [ '1s', '2px', '3dxz', '3dz2', '4fxyz', '4fz3', '5py' ].forEach( id => {
    const o = ORBITALS[ P( id )];
    for( const [ x, y ] of [[ 0.4, 0.1 ], [ -0.3, 0.8 ], [ 1.1, -0.6 ]]) {
      const p = mat3MulVec( R, [ x, y, 0 ]), mp = p.map( c => -c );
      const whole = columnDensity( TABLES, o, o.n, p, d );
      const back = columnDensity( TABLES, o, o.n, p, d, -1 );
      const front = columnDensity( TABLES, o, o.n, p, d, 1 );
      const tol = 1e-5 * Math.max( 1, whole );
      near( back, columnDensity( TABLES, o, o.n, mp, d, 1 ), tol, `${ id } back(p) vs front(-p)` );
      near( back + front, 2 * whole, tol, `${ id } back + front` );
      if( o.l === 0 ) near( back, whole, tol, `${ id } s orbital unchanged by the cut` );
      asym = Math.max( asym, Math.abs( back - front ) / whole );
    }
  });
  assert( asym > 0.1, `cut should change tilted p/d/f columns (max rel. change ${ asym })` );
});

test( 'radialDensity (general n, l) normalised with correct <r^2>', () => {
  for( const sh of SUBSHELLS ) {
    for( const z of [ 1, 3.3 ]) {
      const hi = 60 * sh.n / z;
      near( integrate( r => radialDensity( sh.n, sh.l, z, r ), 0, hi ), 1, 1e-6, `norm ${ sh.id }` );
      near( integrate( r => r * r * radialDensity( sh.n, sh.l, z, r ), 0, hi ), meanR2( sh.n, sh.l, z ),
        1e-5 * meanR2( sh.n, sh.l, z ), `<r2> ${ sh.id }` );
    }
  }
});

test( 'column density integrates to 1 electron over the image plane', () => {
  // integrate over a grid in the view plane for a tilted ray direction
  const q = qAxisAngle([ 0.3, 1, 0.2 ], 0.9 );
  const R = viewToAtom( q );
  const d = mat3MulVec( R, [ 0, 0, 1 ]);
  ORBITALS.forEach(( o, i ) => {
    const z = 1.3 + 0.4 * i;
    const ext = 30 * o.n / z, n = 260, hstep = 2 * ext / n;
    let acc = 0;
    for( let a = 0; a < n; a++ ) for( let b = 0; b < n; b++ ) {
      const x = -ext + ( a + 0.5 ) * hstep, y = -ext + ( b + 0.5 ) * hstep;
      acc += columnDensity( TABLES, ORBITALS[ i ], z, mat3MulVec( R, [ x, y, 0 ]), d );
    }
    near( acc * hstep * hstep, 1, 0.01, o.id );
  });
});

test( 'f shapes: 7 orbitals, packed coefficients rebuild the cubic tensor', () => {
  const fs = ORBITALS.filter( o => o.l === 3 );
  assert( fs.length === 7, `${ fs.length } f orbitals` );
  for( const o of fs ) {
    const c = angularCoefs( o );
    // unique entries in the shader's packing order
    const at = ( i, j, k ) => {
      const key = [ i, j, k ].sort().join( '' );
      return c[[ '000', '001', '002', '011', '012', '022', '111', '112', '122', '222' ].indexOf( key )];
    };
    for( let i = 0; i < 3; i++ ) for( let j = 0; j < 3; j++ ) for( let k = 0; k < 3; k++ ) {
      near( at( i, j, k ), o.C[ i ][ j ][ k ], 1e-12, `${ o.id } C[${ i }${ j }${ k }]` );
    }
  }
});

test( 'full p, d and f subshells are isotropic (Unsold)', () => {
  for( const sh of SUBSHELLS.filter( s => s.l > 0 )) {
    const vals = [];
    for( const ang of [ 0, 0.4, 1.1, 2.0 ]) {
      const R = viewToAtom( qAxisAngle([ 1, 0.5, -0.3 ], ang ));
      const p = mat3MulVec( R, [ 0.8, 0.3, 0 ]), d = mat3MulVec( R, [ 0, 0, 1 ]);
      vals.push( orbitalsOf( sh.id ).reduce(( s, i ) => s + columnDensity( TABLES, ORBITALS[ i ], 2, p, d ), 0 ));
    }
    for( const v of vals ) near( v, vals[ 0 ], 1e-6 + 1e-5 * vals[ 0 ], sh.id );
  }
});

// ------------------------------------------------------------ random
test( 'pcg hash matches reference values', () => {
  // Reference: GLSL/C implementation of the same pcg_hash.
  assert( pcg( 0 ) === 129708002, `pcg(0) = ${ pcg( 0 )}` );
  assert( pcg( 1 ) !== pcg( 2 ));
});

test( 'Poisson sampler mean and variance ~ lambda', () => {
  const rand = makeRng( 12345 );
  for( const lam of [ 0.05, 0.7, 3, 12, 50 ]) {
    const n = 40000;
    let s = 0, s2 = 0;
    for( let i = 0; i < n; i++ ) { const k = poisson( lam, rand ); s += k; s2 += k * k; }
    const mean = s / n, v = s2 / n - mean * mean;
    near( mean, lam, 5 * Math.sqrt( lam / n ) + 0.01 * lam, `mean@${ lam }` );
    near( v, lam, 0.06 * lam + 0.01, `var@${ lam }` );
  }
});

test( 'hsvToRgb primaries', () => {
  assert( hsvToRgb( 0, 1, 1 ).map( Math.round ).join() === '1,0,0' );
  assert( hsvToRgb( 120, 1, 1 ).map( Math.round ).join() === '0,1,0' );
  assert( hsvToRgb( 240, 0, 1 ).map( Math.round ).join() === '1,1,1' );
});

// ------------------------------------------------------------ equalize
test( 'orbital peaks: 1s/2s at b=0, 2p end-on (closed forms)', () => {
  const [ H, , Li, , B ] = ELEMENTS;
  near( orbitalPeak( TABLES, H, P( '1s' )), 1 / Math.PI, 1e-6 );
  const z2s = Li.zeff[ P( '2s' )];
  near( orbitalPeak( TABLES, Li, P( '2s' )), z2s * z2s / ( 8 * Math.PI ), 1e-6 );
  const z2p = B.zeff[ P( '2px' )];
  near( orbitalPeak( TABLES, B, P( '2px' )), z2p * z2p / ( 8 * Math.PI ), 1e-6 );
});

test( 'equalized gains give every occupied orbital the same peak lambda', () => {
  const n = ELEMENTS[ 6 ];
  const g = orbitalGains( TABLES, n, 0.15, 50, true );
  n.occupancy.forEach(( o, i ) => {
    if( o > 0 ) near( orbitalPeak( TABLES, n, i ) * g[ i ], 0.15 * 20, 1e-9, ORBITALS[ i ].id );
  });
  const phys = orbitalGains( TABLES, n, 0.15, 50, false );
  assert( phys.every( v => v === phys[ 0 ]), 'physical gains must be shared' );
});

// ------------------------------------------------------------ nearest detection
test( 'radial table: q2 at u = 0 matches closed forms; extents positive', () => {
  const r1s = TABLES.rows.findIndex( r => r.name === '1s' );
  const r2p = TABLES.rows.findIndex( r => r.name === '2p' );
  near( radialLookup( TABLES, r1s, 0 ), 4, 1e-5 );
  near( radialLookup( TABLES, r2p, 0 ), 4 / 3, 1e-5 );
  assert( TABLES.rows.every( r => r.extent > 0 && r.extent <= TABLES.uMax ), 'extents' );
});

// Rays (scaled, reference units) for the march tests.
function marchCases() {
  const R = viewToAtom( qMul( qAxisAngle([ 1, 0, 0 ], 0.7 ), qAxisAngle([ 0, 1, 0 ], -0.9 )));
  const d = mat3MulVec( R, [ 0, 0, 1 ]);
  const out = [];
  [ '1s', '4s', '2px', '5py', '3dxz', '3dz2', '5dxy', '4fxyz', '4fz3' ].forEach( id => {
    const o = ORBITALS[ P( id )];
    for( const [ x, y ] of [[ 0.05, 0.02 ], [ 0.9, -0.4 ], [ -2.5, 1.8 ]]) {
      out.push({ id, o, d, P: mat3MulVec( R, [ x * o.n, y * o.n, 0 ])});   // ~ shell-sized offsets
    }
  });
  return out;
}

test( 'march: density along the ray integrates to the table column (whole and cut)', () => {
  // Fine trapezoid of q2(r) A(t)^2 over the orbital's extent vs the moment tables.
  for( const { id, o, d, P } of marchCases()) {
    const ext = TABLES.rows[ o.row ].extent, u2 = P[ 0 ] ** 2 + P[ 1 ] ** 2 + P[ 2 ] ** 2;
    if( u2 >= ext * ext ) continue;
    const H = Math.sqrt( ext * ext - u2 ), A = angularPoly( o, P, d ), n = 4000;
    const f = t => { const a = A[ 0 ] + t * ( A[ 1 ] + t * ( A[ 2 ] + t * A[ 3 ]));
      return radialLookup( TABLES, o.row, Math.sqrt( u2 + t * t )) * a * a; };
    let whole = 0, back = 0;
    for( let j = 0; j < n; j++ ) {
      const t0 = -H + ( 2 * H * j ) / n, t1 = t0 + ( 2 * H ) / n, seg = 0.5 * ( f( t0 ) + f( t1 )) * ( t1 - t0 );
      whole += seg; if( t1 <= 1e-12 ) back += seg;
    }
    const col = columnRef( TABLES, o, P, d ), colCut = columnRef( TABLES, o, P, d, -1 ) / 2;
    near( whole, col, 2e-3 * col + 1e-7, `${ id } whole` );
    near( back, colCut, 2e-3 * col + 1e-7, `${ id } back half` );
  }
});

test( 'march: nearest depth with 48 steps matches a fine march', () => {
  let worst = 0;
  for( const { id, o, d, P } of marchCases()) {
    const ext = TABLES.rows[ o.row ].extent;
    for( const cut of [ false, true ]) {
      const mass = cut ? columnRef( TABLES, o, P, d, -1 ) / 2 : columnRef( TABLES, o, P, d );
      for( const k of [ 1, 4 ]) for( const v of [ 0.1, 0.5, 0.9 ]) {
        const coarse = nearestDepthRef( TABLES, o, P, d, k, mass, v, cut );
        const fine = nearestDepthRef( TABLES, o, P, d, k, mass, v, cut, NO_DEPTH, 20000 );
        worst = Math.max( worst, Math.abs( coarse - fine ) / ext );
        assert( !cut || coarse <= 1e-9, `${ id }: cut depth must be behind the plane` );
      }
    }
  }
  // Measured worst 0.0115 of the extent (front tail, where the t = H s^3 steps
  // are widest; ~0.2 reference units); the median is far smaller.
  assert( worst < 0.02, `worst depth error ${ worst.toFixed( 4 )} of the extent` );
});

test( 'march: nearest of k detections follows 1 - (1 - F)^k; stopping early is exact', () => {
  // v = 1 - q^k puts the nearest at front fraction q... check the order statistic
  // through the inverse: depth(k, v) == depth(1, v^(1/k)).
  const { o, d, P } = marchCases()[ 7 ];
  const mass = columnRef( TABLES, o, P, d );
  for( const v of [ 0.2, 0.7 ]) {
    near( nearestDepthRef( TABLES, o, P, d, 3, mass, v ), nearestDepthRef( TABLES, o, P, d, 1, mass, Math.pow( v, 1 / 3 )), 1e-9 );
    const t = nearestDepthRef( TABLES, o, P, d, 1, mass, v );
    assert( nearestDepthRef( TABLES, o, P, d, 1, mass, v, false, t - 1e-6 ) === t, 'stop behind: same depth' );
    assert( nearestDepthRef( TABLES, o, P, d, 1, mass, v, false, t + 0.5 ) === NO_DEPTH, 'stop in front: no depth' );
  }
});

test( 'Expected nearest (CPU): one orbital is 1 - e^-lambda; orbitals share by mass; weights and none sum to 1', () => {
  let worst = 0, worstFine = 0;
  for( const { id, o, d, P } of marchCases()) {
    const ext = TABLES.rows[ o.row ].extent;
    if( P[ 0 ] ** 2 + P[ 1 ] ** 2 + P[ 2 ] ** 2 >= ext * ext ) continue;
    for( const cut of [ false, true ]) {
      for( const lambda of [ 0.1, 1, 5 ]) {
        const { weights: [ w ], none } = expectedNearestWeights( TABLES, [{ orbital: o, kappa: 1, lambda }], P, d, cut );
        near( w + none, 1, 1e-9, `${ id }: weight and none sum to 1` );
        worst = Math.max( worst, Math.abs( w - ( 1 - Math.exp( -lambda ))));
        const fine = expectedNearestWeights( TABLES, [{ orbital: o, kappa: 1, lambda }], P, d, cut, 4000 ).weights[ 0 ];
        worstFine = Math.max( worstFine, Math.abs( w - fine ));
      }
      // The same density twice: the weights split 1 : 3 exactly, together 1 - e^-(sum).
      const two = expectedNearestWeights( TABLES, [{ orbital: o, kappa: 1, lambda: 0.3 }, { orbital: o, kappa: 1, lambda: 0.9 }], P, d, cut );
      near( two.weights[ 1 ], 3 * two.weights[ 0 ], 1e-9, `${ id }: split by mass` );
      near( two.weights[ 0 ] + two.weights[ 1 ], 1 - Math.exp( -1.2 ), 0.02, `${ id }: together` );
    }
  }
  assert( worst < 0.02, `single orbital: worst |w - (1 - e^-lambda)| ${ worst.toFixed( 4 )}` );
  assert( worstFine < 0.02, `${ EXPECTED_STEPS } steps vs a fine march: worst ${ worstFine.toFixed( 4 )}` );
  // Orbitals of different size (kappa) on one ray: the march spans both.
  const { o: s1, d, P: p0 } = marchCases()[ 1 ], p2 = ORBITALS[ P( '2px' )];
  const items = [{ orbital: s1, kappa: 3, lambda: 2 }, { orbital: p2, kappa: 0.8, lambda: 1 }];
  const mix = expectedNearestWeights( TABLES, items, p0, d );
  const mixFine = expectedNearestWeights( TABLES, items, p0, d, false, 4000 );
  mix.weights.forEach(( w, i ) => near( w, mixFine.weights[ i ], 0.02, `mixed kappa: orbital ${ i }` ));
  near( mix.weights[ 0 ] + mix.weights[ 1 ], 1 - Math.exp( -3 ), 0.02, 'mixed kappa: together' );
});

// ------------------------------------------------------------ GPU
// The renderer state for a 256 x 256 test frame of element z.
function frameState( z, opts = {}) {
  return {
    element: ELEMENTS[ z - 1 ], orientation: opts.q || [ 0, 0, 0, 1 ], zoom: opts.zoom ?? 1,
    seed: opts.seed ?? 1, density: opts.density ?? 0.3,
    equalize: opts.equalize ?? false, kMax: opts.kMax ?? 4, gamma: opts.gamma ?? 0.5,
    mode: opts.mode || 'dark', visible: opts.visible || ORBITALS.map(() => true ), fixedScale: opts.fixedScale ?? false,
    cut: opts.cut ?? false, color: opts.color || 'blend', streaks: opts.streaks ?? false, fog: opts.fog ?? 0,
    expected: opts.expected ?? false,
    scheme: opts.scheme,
  };
}

// One renderer for many frames of element z (renderFrame compiles anew each
// time): frame(opts) -> RGBA pixels, base options under opts; close().
function frameRenderer( z, base = {}) {
  const canvas = document.createElement( 'canvas' );
  canvas.width = 256; canvas.height = 256;
  const r = createRenderer( canvas, TABLES );
  return {
    frame( opts = {}) {
      r.render( frameState( z, { ...base, ...opts }), 1 );
      const px = new Uint8Array( 256 * 256 * 4 );
      r.gl.readPixels( 0, 0, 256, 256, r.gl.RGBA, r.gl.UNSIGNED_BYTE, px );
      return px;
    },
    close() { r.gl.getExtension( 'WEBGL_lose_context' )?.loseContext(); },
  };
}

function renderFrame( z, opts = {}) {
  const canvas = document.createElement( 'canvas' );
  canvas.width = 256; canvas.height = 256;
  const r = createRenderer( canvas, TABLES );
  const state = frameState( z, opts );
  r.render( state, opts.k ?? 1 );
  const px = new Uint8Array( 256 * 256 * 4 );
  r.gl.readPixels( 0, 0, 256, 256, r.gl.RGBA, r.gl.UNSIGNED_BYTE, px );
  const det = opts.streaks ? r.readStreakTargets() : null;
  r.gl.getExtension( 'WEBGL_lose_context' )?.loseContext();
  if( opts.withDetections ) return { px, det, state };
  return px;
}

function brightness( px, x, y ) { const i = 4 * ( y * 256 + x ); return px[ i ] + px[ i + 1 ] + px[ i + 2 ]; }

test( 'scale animator: snap, log-space ease, retarget without jumps', () => {
  const a = createScaleAnimator({ duration: 400 });
  near( a.value( 2, 0 ), 2, 0, 'first call snaps' );
  assert( !a.animating );
  let prev = a.value( 16, 1000 );                    // new target at t = 1000
  near( prev, 2, 1e-12, 'starts from the shown value' );
  assert( a.animating );
  for( let t = 1010; t < 1400; t += 10 ) {
    const v = a.value( 16, t );
    assert( v >= prev && v <= 16, `not monotonic at ${ t }: ${ v }` );
    prev = v;
  }
  near( a.value( 16, 1200 ), Math.sqrt( 2 * 16 ), 1e-9, 'log-space midpoint is the geometric mean' );
  near( a.value( 16, 1400 ), 16, 0, 'reaches the target' );
  assert( !a.animating );
  // retarget mid-tween: continues from the current value
  a.value( 4, 2000 );
  const mid = a.value( 4, 2200 );
  near( a.value( 32, 2200 ), mid, 1e-12, 'retarget does not jump' );
  near( a.value( 32, 2600 ), 32, 0 );
  const instant = createScaleAnimator({ duration: 0 });
  instant.value( 1, 0 );
  near( instant.value( 9, 1 ), 9, 0, 'duration 0 snaps' );
});

test( 'pinch zoom follows the finger-distance ratio and clamps', () => {
  near( pinchZoom( 2, 100, 150 ), 3, 1e-12 );
  near( pinchZoom( 2, 100, 50 ), 1, 1e-12 );
  near( pinchZoom( 50, 100, 1000 ), ZOOM_MAX, 0 );
  near( pinchZoom( 1, 100, 1 ), ZOOM_MIN, 0 );
  near( pinchZoom( 3, 0, 10 ), 3, 0, 'degenerate start distance keeps the zoom' );
});

test( 'fling: spin only above the speed threshold, axis like a drag, rate capped', () => {
  assert( flingSpin( 0.5 * FLING_MIN_SPEED, 0 ) === null, 'slow release keeps no spin' );
  assert( flingSpin( 0, 0 ) === null );
  const s = flingSpin( 0.5, 0 );                         // flick right
  near( s.axis[ 1 ], 1, 1e-12, 'horizontal flick spins about view +y' );
  near( s.rate, 0.5 * Math.PI / 400, 1e-12, 'rate = drag mapping' );
  const v = flingSpin( 0, -0.6 );                        // flick up
  near( v.axis[ 0 ], -1, 1e-12, 'vertical flick spins about view x' );
  near( flingSpin( 50, 0 ).rate, SPIN_MAX_RATE, 0, 'capped' );
});

test( 'viewGeometry baseOverride scales the view but keeps the atom\'s own radius', () => {
  const ne = ELEMENTS[ 9 ];
  const g = viewGeometry( ne, 300, 300, 2, false, 10 );
  near( g.halfExtent[ 1 ], 5, 1e-12 );
  near( g.radius, ne.atomicRadius / 52.9177, 1e-12 );
});

test( 'GPU: same seed reproduces, new seed differs', () => {
  const a = renderFrame( 1, { seed: 7 }), b = renderFrame( 1, { seed: 7 }), c = renderFrame( 1, { seed: 8 });
  let same = true, diff = 0;
  for( let i = 0; i < a.length; i++ ) { if( a[ i ] !== b[ i ]) same = false; if( a[ i ] !== c[ i ]) diff++; }
  assert( same, 'same seed differs' );
  assert( diff > 1000, 'different seed too similar' );
});

test( 'GPU: hydrogen image is centred and radially falling', () => {
  // Average over several seeds; compare an inner disc to an outer ring.
  let inner = 0, outer = 0, nIn = 0, nOut = 0, lit = 0;
  for( let s = 1; s <= 4; s++ ) {
    const px = renderFrame( 1, { seed: s });
    for( let y = 0; y < 256; y++ ) for( let x = 0; x < 256; x++ ) {
      const r = Math.hypot( x - 127.5, y - 127.5 );
      const v = brightness( px, x, y );
      if( v > 0 ) lit++;
      if( r < 20 ) { inner += v; nIn++; } else if( r > 100 && r < 120 ) { outer += v; nOut++; }
    }
  }
  assert( lit > 1000, `too few lit pixels: ${ lit }` );
  assert( inner / nIn > 3 * ( outer / nOut ), `inner ${ inner / nIn } outer ${ outer / nOut }` );
});

// A pixel's tone amount in the dark theme: hsv's value, its largest channel.
const amountAt = ( px, i ) => Math.max( px[ i ], px[ i + 1 ], px[ i + 2 ]) / 255;

test( 'GPU Expected (X-ray): no noise; the tone curve of the Poisson mean', () => {
  const fr = frameRenderer( 1, { color: 'blend', expected: true, density: 1 });
  try {
    const a = fr.frame({ seed: 1 }), b = fr.frame({ seed: 2 });
    assert( a.every(( v, i ) => v === b[ i ]), 'the seed changes nothing' );
    // amount = (lambda / kMax)^gamma: gamma 0.5 is the square root of gamma 1.
    const lin = fr.frame({ gamma: 1 }), sq = fr.frame({ gamma: 0.5 });
    let n = 0, bad = 0;
    for( let i = 0; i < lin.length; i += 4 ) {
      const l = amountAt( lin, i ), q = amountAt( sq, i );
      if( l < 0.02 || q > 0.99 ) continue;
      n++;
      if( Math.abs( q - Math.sqrt( l )) > 0.5 / 255 + 0.5 / 255 / ( 2 * Math.sqrt( l )) + 1e-3 ) bad++;
    }
    assert( n > 2000 && bad === 0, `${ bad } of ${ n } pixels off the square root` );
    // lambda is the Poisson mean: frames at gamma 1 and kMax 51 (a count is
    // exactly 5 levels) average to the expected image, where it is bright
    // enough to be exact (lambda >= 2).
    const opts = { expected: false, gamma: 1, kMax: 51 };
    const exp = fr.frame({ ...opts, expected: true });
    const sum = new Float64Array( 256 * 256 );
    const frames = 16;
    for( let s = 1; s <= frames; s++ ) {
      const px = fr.frame({ ...opts, seed: s });
      for( let j = 0; j < sum.length; j++ ) sum[ j ] += amountAt( px, 4 * j );
    }
    let e = 0, m = 0, pixels = 0;
    for( let j = 0; j < sum.length; j++ ) {
      if( amountAt( exp, 4 * j ) * 51 < 2 ) continue;
      pixels++; e += amountAt( exp, 4 * j ); m += sum[ j ] / frames;
    }
    assert( pixels > 300, `only ${ pixels } pixels with lambda >= 2` );
    near( m / e, 1, 0.02, `mean of ${ frames } frames / expected over ${ pixels } pixels` );
  } finally { fr.close(); }
});

test( 'GPU Expected (nearest): one orbital is P(a detection) x the tone of the count it shows', () => {
  // Hydrogen: lambda from the X-ray Expected image, then
  // amount = (1 - e^-lambda) min(1, (lambda / (1 - e^-lambda) / kMax)^gamma).
  const fr = frameRenderer( 1, { expected: true, density: 1 });
  try {
    const blend = fr.frame({ color: 'blend' }), nearest = fr.frame({ color: 'nearest' });
    const other = fr.frame({ color: 'nearest', seed: 9 });
    assert( nearest.every(( v, i ) => v === other[ i ]), 'the seed changes nothing' );
    let n = 0, worst = 0;
    for( let i = 0; i < blend.length; i += 4 ) {
      const ab = amountAt( blend, i );
      if( ab < 0.05 || ab > 0.98 ) continue;
      const lambda = 4 * ab ** 2, hit = 1 - Math.exp( -lambda );
      const want = hit * Math.min( 1, Math.sqrt( lambda / hit / 4 ));
      worst = Math.max( worst, Math.abs( amountAt( nearest, i ) - want ));
      n++;
    }
    assert( n > 2000, `only ${ n } pixels` );
    assert( worst < 0.02 + 2 / 255, `worst ${ worst.toFixed( 4 )}` );
  } finally { fr.close(); }
});

test( 'GPU: boron 2px lobes lie along view x when unrotated', () => {
  // Only the p electron is visible far from the centre along x.
  let alongX = 0, alongY = 0;
  for( let s = 1; s <= 4; s++ ) {
    const px = renderFrame( 5, { seed: s, density: 1 });
    const g = viewGeometry( ELEMENTS[ 4 ], 256, 256, 1 );
    const r = Math.round( 2.0 / ELEMENTS[ 4 ].zeff[ P( '2px' )] / g.bohrPerPixel ); // ~ lobe peak
    for( let o = -6; o <= 6; o++ ) for( let t = -6; t <= 6; t++ ) {
      alongX += brightness( px, 128 + r + o, 128 + t ) + brightness( px, 128 - r + o, 128 + t );
      alongY += brightness( px, 128 + t, 128 + r + o ) + brightness( px, 128 + t, 128 - r + o );
    }
  }
  assert( alongX > 1.3 * alongY, `alongX ${ alongX } alongY ${ alongY }` );
});

test( 'GPU: equalize brightens nitrogen 2p relative to the core', () => {
  const ratio = eq => {
    let core = 0, lobe = 0;
    for( let s = 1; s <= 3; s++ ) {
      const px = renderFrame( 7, { seed: s, equalize: eq, density: 0.15 });
      for( let y = 0; y < 256; y++ ) for( let x = 0; x < 256; x++ ) {
        const r = Math.hypot( x - 127.5, y - 127.5 );
        const v = brightness( px, x, y );
        if( r < 6 ) core += v / 113; else if( r > 40 && r < 70 ) lobe += v / 9896;
      }
    }
    return lobe / core;
  };
  const phys = ratio( false ), eq = ratio( true );
  assert( eq > 1.5 * phys, `equalized ${ eq } vs physical ${ phys }` );
});

test( 'GPU: fixed scale shows He smaller than H', () => {
  // Mean brightness in a ring at ~2.5 a0 from the nucleus.
  const ring = z => {
    const g = viewGeometry( ELEMENTS[ z - 1 ], 256, 256, 1, true );
    const r0 = 2.1 / g.bohrPerPixel, r1 = 2.9 / g.bohrPerPixel;
    let sum = 0, n = 0;
    for( let s = 1; s <= 4; s++ ) {
      const px = renderFrame( z, { seed: s, fixedScale: true, density: 0.2, kMax: 1 });
      for( let y = 0; y < 256; y++ ) for( let x = 0; x < 256; x++ ) {
        const r = Math.hypot( x - 127.5, y - 127.5 );
        if( r >= r0 && r < r1 ) { sum += brightness( px, x, y ); n++; }
      }
    }
    return sum / n;
  };
  const h = ring( 1 ), he = ring( 2 );
  assert( h > 2 * he, `H ring ${ h } vs He ring ${ he }` );
});

test( 'GPU: Sc 3d_xy viewed down z is a four-leaf clover', () => {
  const i = orbitalIndex( '3dxy' );
  const visible = ORBITALS.map(( o, j ) => j === i );
  const sc = ELEMENTS[ 20 ];
  // Zoom so the lobes (~0.9 a0 out) land ~64 px from the centre, whatever
  // the view's base scale.
  const rr = 0.9;
  const zoom = ( 64 * viewGeometry( sc, 256, 256, 1 ).bohrPerPixel ) / rr;
  const g = viewGeometry( sc, 256, 256, zoom );
  const r = Math.round( rr / g.bohrPerPixel );
  let diag = 0, axes = 0;
  for( let s = 1; s <= 4; s++ ) {
    const px = renderFrame( 21, { seed: s, equalize: true, density: 0.3, visible, zoom });
    const c = 128, k = Math.round( r / Math.SQRT2 );
    for( let o = -4; o <= 4; o++ ) for( let t = -4; t <= 4; t++ ) {
      for( const [ sx, sy ] of [[ 1, 1 ], [ 1, -1 ], [ -1, 1 ], [ -1, -1 ]]) diag += brightness( px, c + sx * k + o, c + sy * k + t );
      for( const [ ax, ay ] of [[ r, 0 ], [ -r, 0 ], [ 0, r ], [ 0, -r ]]) axes += brightness( px, c + ax + o, c + ay + t );
    }
  }
  assert( diag > 3 * axes, `diagonals ${ diag } vs axes ${ axes }` );
});

test( 'GPU: white mode is the exact dual of dark mode', () => {
  // white = 1 - dark(hue + 180deg). For an HSV color, rotating the hue by
  // 180deg maps each channel x -> max + min - x, so per pixel:
  //   white = 255 - (max + min - dark)
  const opts = { seed: 3, equalize: true, density: 0.3 };
  const dark = renderFrame( 8, { ...opts, mode: 'dark' });
  const white = renderFrame( 8, { ...opts, mode: 'white' });
  let lit = 0, worst = 0, overlapDarker = 0, overlaps = 0;
  for( let i = 0; i < dark.length; i += 4 ) {
    const d = [ dark[ i ], dark[ i + 1 ], dark[ i + 2 ]];
    const M = Math.max( ...d ), m = Math.min( ...d );
    if( M > 0 ) lit++;
    for( let c = 0; c < 3; c++ ) worst = Math.max( worst, Math.abs( white[ i + c ] - ( 255 - ( M + m - d[ c ]))));
    // low-saturation dark pixels (hue mixes) must be darker than paper in white
    if( M > 100 && M - m < 0.3 * M ) {
      overlaps++;
      if( white[ i ] + white[ i + 1 ] + white[ i + 2 ] < 3 * 255 - 100 ) overlapDarker++;
    }
  }
  assert( lit > 2000, `too few lit pixels ${ lit }` );
  assert( worst <= 3, `max channel deviation ${ worst }` );
  assert( overlaps === 0 || overlapDarker === overlaps, `${ overlapDarker }/${ overlaps } mixes darker` );
});

test( 'GPU: Nd 4f_xyz viewed down z is a four-leaf clover', () => {
  const i = orbitalIndex( '4fxyz' );
  const nd = ELEMENTS.find( e => e.symbol === 'Nd' );
  const visible = ORBITALS.map(( o, j ) => j === i );
  const rr = 0.8 * Math.sqrt( meanR2( 4, 3, nd.zeff[ i ]));          // ~ lobe distance (a0)
  const zoom = ( 64 * viewGeometry( nd, 256, 256, 1 ).bohrPerPixel ) / rr;   // lobes ~64 px out
  const g = viewGeometry( nd, 256, 256, zoom );
  const r = Math.round( rr / g.bohrPerPixel );
  assert( r > 15 && r < 110, `lobe radius ${ r }px` );
  let diag = 0, axes = 0;
  for( let s = 1; s <= 4; s++ ) {
    const px = renderFrame( nd.z, { seed: s, equalize: true, density: 0.3, visible, zoom });
    const c = 128, k = Math.round( r / Math.SQRT2 );
    for( let o = -3; o <= 3; o++ ) for( let t = -3; t <= 3; t++ ) {
      for( const [ sx, sy ] of [[ 1, 1 ], [ 1, -1 ], [ -1, 1 ], [ -1, -1 ]]) diag += brightness( px, c + sx * k + o, c + sy * k + t );
      for( const [ ax, ay ] of [[ r, 0 ], [ -r, 0 ], [ 0, r ], [ 0, -r ]]) axes += brightness( px, c + ax + o, c + ay + t );
    }
  }
  assert( diag > 3 * axes, `diagonals ${ diag } vs axes ${ axes }` );
});

test( 'settings: URL round trip, defaults for missing or invalid values', () => {
  const read = q => readSettings( new URLSearchParams( q ));
  const d = read( '' );
  assert( d.element.z === 6 && !d.second && d.zoom === 1 && d.radialMode === 'auto' && d.overlay && !d.details, 'defaults' );
  for( const k of Object.keys( DEFAULTS )) assert( d[ k ] === DEFAULTS[ k ], `default ${ k }` );
  assert( d.visible.every( Boolean ), 'everything shown' );
  const bad = read( 'z=57&z2=999&density=-1&gamma=0&kmax=x&fog=-2&res=huge&radial=nope&q=1,2,3' );
  assert( bad.element.z === 6 && !bad.second, 'unsupported or out-of-range atoms fall back' );
  assert( bad.density === DEFAULTS.density && bad.gamma === DEFAULTS.gamma && bad.kMax === DEFAULTS.kMax, 'invalid numbers' );
  assert( !bad.fogOn && bad.fogStrength === DEFAULTS.fogStrength && bad.resMode === 'auto' && bad.radialMode === 'auto' );
  assert( read( 'z=26&z2=26' ).second === null, 'B must differ from A' );
  const q = 'z=26&z2=36&q=0.1,0.2,0.3,0.927&zoom=1.5&density=0.25&kmax=6&gamma=0.7&equalize=1&scale=fixed' +
    '&cut=1&scheme=phase&streaks=local&fog=0.4&overlay=0&radial=compare&hide=3,4&expected=1';
  const s = read( q );
  assert( s.element.symbol === 'Fe' && s.second.symbol === 'Kr' && s.zoom === 1.5 && s.density === 0.25 && s.kMax === 6 );
  assert( s.equalize && s.fixedScale && s.cut && s.scheme === 'phase' && s.streaks === 'local' && s.fogOn && s.fogStrength === 0.4 );
  assert( !s.overlay && s.radialMode === 'compare' && !s.visible[ 3 ] && !s.visible[ 4 ] && s.visible[ 5 ], 'eye, chart, hidden' );
  assert( s.expected && !read( 'expected=0' ).expected, 'expected' );
  const back = read( settingsParams( s ));
  for( const k of [ 'density', 'kMax', 'gamma', 'zoom', 'equalize', 'fixedScale', 'cut', 'color', 'expected', 'scheme', 'streaks',
    'fogOn', 'fogStrength', 'overlay', 'radialMode' ]) assert( back[ k ] === s[ k ], `round trip ${ k }: ${ back[ k ]} vs ${ s[ k ]}` );
  assert( back.element === s.element && back.second === s.second && back.visible.join() === s.visible.join(), 'atoms, hidden' );
  assert( back.orientation.every(( c, i ) => Math.abs( c - s.orientation[ i ]) < 1e-6 ), 'orientation' );
  const plain = settingsParams( read( 'z=26' ));
  assert( !/density|kmax|gamma|overlay|radial|hide/.test( plain ), `settings at their defaults are left out: ${ plain }` );
});

test( 'link: x= is the whole view (atoms, orbitals shown, settings, rotation), a small code, read back as itself', () => {
  // What a page given this query starts with: its settings, spin and background.
  const open = q => {
    const p = expandLink( new URLSearchParams( q ));
    return { ...readSettings( p ), spin: readSpin( p ), mode: p.get( 'mode' ) === 'white' ? 'white' : 'dark' };
  };
  const only3d = ORBITALS.flatMap(( o, i ) => ( o.subshell === '3d' ? [] : [ i ])).join( ',' );
  const views = {
    plain: open( 'z=26' ),
    busy: open( `z=26&z2=79&q=0.123456,-0.234567,0.345678,0.901234&zoom=1.37&hide=${ only3d }&mode=white&cut=1` +
      `&scheme=phase&fog=0.45&gamma=0.85&density=${ 2 ** ( -4 / 3 )}&res=half&radial=compare&equalize=1&scale=fixed` +
      '&expected=1&streaks=local&color=blend&overlay=0' ),
    flung: open( 'z=54&spin=0.6,0.8,0,90' ),
  };
  const fields = [ 'element', 'second', 'density', 'gamma', 'kMax', 'equalize', 'fixedScale', 'cut', 'color', 'expected',
    'scheme', 'streaks', 'fogOn', 'fogStrength', 'resMode', 'radialMode', 'mode' ];
  for( const [ name, v ] of Object.entries( views )) {
    for( const still of [ true, false ]) {
      const link = deepLink( v, { still });
      assert( link.startsWith( `${ APP_URL }?x=` ) && !link.includes( '&' ), `${ name }: ${ link }` );
      assert( encodeQr( link ).version <= 4, `${ name }: a code of 33 modules at most (${ link })` );
      const back = open( new URL( link ).search );
      assert( back.overlay && back.details, `${ name }: opens with the eye's details` );
      assert( deepLink( back, { still }) === link, `${ name }: the page it opens has the same link (${ deepLink( back, { still })} vs ${ link })` );
      for( const k of fields ) assert( back[ k ] === v[ k ], `${ name } ${ k }: ${ back[ k ]} vs ${ v[ k ]}` );
      const has = ORBITALS.map(( o, i ) => v.element.occupancy[ i ] > 0 || v.second?.occupancy[ i ] > 0 );
      assert( back.visible.every(( b, i ) => !has[ i ] || b === v.visible[ i ]), `${ name }: the orbitals shown` );
      assert( Math.abs( back.zoom / v.zoom - 1 ) < 1e-3, `${ name }: zoom ${ back.zoom } vs ${ v.zoom }` );
      if( still ) {
        const dot = back.orientation.reduce(( s, c, i ) => s + c * v.orientation[ i ], 0 );
        assert( Math.abs( dot ) > Math.cos( 0.2 * Math.PI / 180 / 2 ), `${ name }: orientation within 0.2° (${ back.orientation })` );
        assert( back.spin === null, `${ name }: still, no spin` );
      } else if( v.spin ) {
        const a = back.spin.axis, b = v.spin.axis;
        assert( a[ 0 ] * b[ 0 ] + a[ 1 ] * b[ 1 ] + a[ 2 ] * b[ 2 ] > Math.cos( Math.PI / 256 ) && Math.abs( back.spin.rate / v.spin.rate - 1 ) < 0.02,
          `${ name }: the spin (${ JSON.stringify( back.spin )})` );
      }
    }
  }
  assert( views.busy.second && !views.busy.visible[ ORBITALS.findIndex( o => o.subshell === '4s' )], 'the busy view hides 4s' );
  assert( deepLink( views.plain, { still: false }).length < deepLink( views.flung, { still: false }).length, 'the default spin is shorter' );
  // Off the sliders' grids: written beside x=, exactly.
  const odd = open( 'z=26&density=0.37&gamma=0.66&kmax=6&fog=0.33' );
  const oddLink = deepLink( odd, { still: true }), back = open( new URL( oddLink ).search );
  assert( back.density === 0.37 && back.gamma === 0.66 && back.kMax === 6 && back.fogStrength === 0.33, oddLink );
  // A readable parameter beside x= replaces x='s; an x= this version cannot read is ignored.
  const x = new URL( deepLink( views.busy, { still: true })).searchParams.get( 'x' );
  assert( open( `x=${ x }&z=8&cut=0` ).element.z === 8 && !open( `x=${ x }&cut=0` ).cut, 'readable values win' );
  for( const bad of [ '', '!!', 'AAAA', x.slice( 0, 5 ), `A${ x.slice( 1 )}` ]) {
    assert( decodeLink( bad ) === null, `not a link: ${ bad }` );
  }
  assert( open( 'x=AAAA&z=8' ).element.z === 8, 'unreadable x=: the rest as it is' );
  // theme: false leaves the background out.
  assert( open( new URL( deepLink( views.busy, { still: true, theme: false })).search ).mode === 'dark', 'theme left out' );
});

test( 'settings: spin=0, spin=x,y,z,deg/s, or the default', () => {
  const spin = q => readSpin( new URLSearchParams( q ));
  assert( spin( 'spin=0' ) === null && spin( '' ) === DEFAULT_SPIN && spin( 'spin=1,2' ) === DEFAULT_SPIN, 'none, default' );
  const s = spin( 'spin=0,2,0,180' );
  assert( s.axis.join() === '0,1,0' && Math.abs( s.rate - Math.PI / 1000 ) < 1e-15, JSON.stringify( s ));
});

test( 'qr: Reed-Solomon, format and version bits, capacities (published values)', () => {
  // The standard's worked example (thonky.com): "HELLO WORLD" at 1-M, its
  // 16 data codewords and their 10 error-correction codewords.
  const ec = rsRemainder([ 32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17 ], 10 );
  assert( ec.join( ' ' ) === '196 35 39 119 235 215 231 226 93 23', ec.join( ' ' ));
  // Format information, level M, masks 0-7 (the standard's table).
  [ '101010000010010', '101000100100101', '101111001111100', '101101101001011',
    '100010111111001', '100000011001110', '100111110010111', '100101010100000' ]
    .forEach(( bits, m ) => assert( formatBits( m ).toString( 2 ).padStart( 15, '0' ) === bits, `format bits, mask ${ m }` ));
  assert( [ 7, 8, 9, 10 ].map( versionBits ).join() === [ 0x07C94, 0x085BC, 0x09A99, 0x0A4D3 ].join(), 'version information' );
  assert( [ 1, 2, 3, 4, 5, 6, 7, 8, 9, 10 ].map( capacity ).join() === '14,26,42,62,84,106,122,152,180,213', 'byte capacities at M' );
});

test( 'qr: the smallest version, its size, finders, timing and dark module', () => {
  const finder = ( dark, x0, y0 ) => {
    for( let y = 0; y < 7; y++ ) {
      for( let x = 0; x < 7; x++ ) {
        const d = Math.max( Math.abs( x - 3 ), Math.abs( y - 3 ));
        if( dark[ y0 + y ][ x0 + x ] !== ( d !== 2 )) return false;
      }
    }
    return true;
  };
  for( const n of [ 1, 14, 15, 42, 43, 84, 122, 123, 180, 213 ]) {
    const q = encodeQr( 'x'.repeat( n ));
    const v = q.version, s = q.size;
    assert( capacity( v ) >= n && ( v === 1 || capacity( v - 1 ) < n ) && s === 17 + 4 * v, `${ n } bytes: version ${ v }, ${ s } modules` );
    assert( finder( q.dark, 0, 0 ) && finder( q.dark, s - 7, 0 ) && finder( q.dark, 0, s - 7 ), `finders (${ n } bytes)` );
    for( let i = 8; i < s - 8; i++ ) assert( q.dark[ 6 ][ i ] === ( i % 2 === 0 ) && q.dark[ i ][ 6 ] === ( i % 2 === 0 ), 'timing' );
    assert( q.dark[ s - 8 ][ 8 ], 'the dark module' );
    assert( q.mask >= 0 && q.mask < 8 && q.dark.every( row => row.length === s ), 'mask, square' );
  }
  assert( encodeQr( 'x'.repeat( 214 )) === null, 'longer than version 10 holds' );
  assert( encodeQr( 'é'.repeat( 7 )).version === 1, 'UTF-8 bytes: 14' );
});

test( 'selection: unions over A and B', () => {
  const E = sym => ELEMENTS.find( e => e.symbol === sym );
  const fe = E( 'Fe' ), kr = E( 'Kr' );
  assert( atomsOf({ element: fe, second: null }).length === 1 && atomsOf({ element: fe, second: kr }).length === 2 );
  const v = valenceUnion([ fe, kr ]);
  assert( v.has( orbitalIndex( '3dxy' )) && v.has( orbitalIndex( '4px' )) && v.has( orbitalIndex( '4s' )), 'Fe 3d + Kr 4p + 4s' );
  assert( !v.has( orbitalIndex( '2px' )), 'core 2p is not valence' );
});

// ------------------------------------------------------------ orbital picks (view controls)
const EL = sym => ELEMENTS.find( e => e.symbol === sym );
const onIdx = mask => mask.flatMap(( v, i ) => ( v ? [ i ] : []));
const ids = mask => onIdx( mask ).map( i => ORBITALS[ i ].id ).join( ' ' );

test( 'orbital pick: noble-gas cores shared by the atoms', () => {
  const core = atoms => commonCore( atoms.map( EL ))?.symbol ?? null;
  assert( core([ 'Fe' ]) === 'Ar' && core([ 'Fe', 'Kr' ]) === 'Ar' && core([ 'Fe', 'Rn' ]) === 'Ar', 'Fe pairs: [Ar]' );
  assert( core([ 'Ar', 'Kr' ]) === 'Ne', `Ar + Kr: ${ core([ 'Ar', 'Kr' ])}` );
  assert( core([ 'Pd' ]) === 'Kr' && core([ 'Rn' ]) === 'Xe', 'Pd [Kr], Rn [Xe]' );
  assert( core([ 'H', 'He' ]) === null && core([ 'Fe', 'O' ]) === null && core([ 'Ne' ]) === null, 'periods 1-2: none' );
  // the core chip is the shorthand configuration's core, for every element
  for( const el of ELEMENTS ) {
    const c = el.z > 10 ? nobleCore( el.z, el.subshells ) : null;
    assert( c ? el.configShort.startsWith( `[${ c.symbol }] ` ) : !el.configShort.startsWith( '[' ), `${ el.symbol }: ${ el.configShort }` );
  }
});

test( 'orbital pick: configuration chips are the union, with counts per atom', () => {
  const { cores, subs } = configChips([ EL( 'Fe' ), EL( 'Kr' )]);
  // [Ar] is a menu of [Ne] 3s 3p; [Ne] of [He] 2s 2p; [He] of 1s.
  const menus = cores.map( c => `${ c.label }:${ c.inner ?? '' }:${ c.own.map( x => x.id ).join( ' ' )}` ).join( ' / ' );
  assert( menus === '[Ar]:Ne:3s 3p / [Ne]:He:2s 2p / [He]::1s', menus );
  assert( JSON.stringify( subs.map( c => [ c.id, ...c.counts ])) === '[["3d",6,10],["4s",2,2],["4p",0,6]]', JSON.stringify( subs ));
  const rn = configChips([ EL( 'Rn' )]);
  assert( rn.cores[ 0 ].own.map( x => x.id ).join() === '4d,5s,5p' && rn.cores[ 0 ].inner === 'Kr', 'Rn: [Xe] = [Kr] 4d 5s 5p' );
  const h = configChips([ EL( 'H' )]);
  assert( h.cores.length === 0 && h.subs.map( c => c.id ).join() === '1s', 'H: 1s only' );
});

test( 'chipRows: the chips, menus and fans the controls (DOM and video) show', () => {
  const { list, pop } = chipRows([ EL( 'Fe' ), EL( 'Kr' )]);
  assert( list.map( c => `${ c.key }:${ c.count ?? '' }` ).join( ' ' ) === 'core:Ar: 3d:6|10 4s:2|2 4p:–|6', JSON.stringify( list ));
  assert( list[ 0 ].core === 3 && list[ 0 ].shape === '0:' && list[ 1 ].shape === '2:xy' && list[ 1 ].unfold === '3d', 'shapes, rings, unfold' );
  const rows = pop.map( r => ( r.menu ? `menu ${ r.menu }: ` : `fan ${ r.fan }: ` ) + r.items.map( i => i.key ).join( ' ' ));
  assert( rows[ 0 ] === 'menu Ar: core:Ne 3s 3p' && rows[ 2 ] === 'menu He: 1s', rows.join( ' / ' ));
  const fan = pop.find( r => r.fan === '3d' );
  assert( fan.items.length === 5 && fan.items.every( i => i.pips.length === 2 && i.pips[ 1 ] === '↑↓' ), 'Kr: every 3d pair filled' );
  assert( pop.findIndex( r => r.fan ) === 3, 'menus first, then fans' );
});

test( 'orbital pick (config): solo, one level up, add, valence, core', () => {
  const m = configModel, fe = [ EL( 'Fe' )];
  let p = m.tap( null, '3d', fe );
  assert( ids( m.mask( p, fe )) === '3dxy 3dyz 3dxz 3dx2-y2 3dz2', ids( m.mask( p, fe )));
  assert( m.opens( p, fe ).fans.has( '3d' ) && m.opens( p, fe ).menus.size === 0, '3d fans out, no menu' );
  p = m.tap( p, '3dz2', fe );
  assert( ids( m.mask( p, fe )) === '3dz2', 'one orbital' );
  p = m.tap( p, '3dz2', fe );
  assert( ids( m.mask( p, fe )) === '3dxy 3dyz 3dxz 3dx2-y2 3dz2', 'again: up to 3d' );
  assert( m.tap( p, '3d', fe ) === null, 'again: everything' );
  p = m.toggle( m.tap( null, '3d', fe ), '4s' );
  assert( ids( m.mask( p, fe )) === '4s 3dxy 3dyz 3dxz 3dx2-y2 3dz2', `add 4s: ${ ids( m.mask( p, fe ))}` );
  assert( m.toggle( m.toggle( null, '4s' ), '4s' ) === null, 'remove the last: everything' );
  const v = valenceUnion( fe );
  assert( onIdx( m.mask( m.valence(), fe )).join() === [ ...v ].sort(( a, b ) => a - b ).join(), 'valence = valenceUnion' );
  p = m.tap( null, 'core:Ar', fe );
  assert( ids( m.mask( p, fe )) === '1s 2s 2px 2py 2pz 3s 3px 3py 3pz', 'core: [Ar]' );
  assert([ ...m.opens( p, fe ).menus ].join() === 'Ar', '[Ar] opens its menu only' );
  p = m.tap( p, '2p', fe );
  assert([ ...m.opens( p, fe ).menus ].join() === 'Ar,Ne' && m.opens( p, fe ).fans.has( '2p' ), '2p: menus [Ar] and [Ne], its fan' );
  p = m.tap( p, '2p', fe );
  assert([ ...p.keys ].join() === 'core:Ne', 'up from 2p: the core whose menu holds it' );
  p = m.tap( p, 'core:Ne', fe );
  assert([ ...p.keys ].join() === 'core:Ar', 'up from [Ne]: [Ar]' );
  assert( m.tap( p, 'core:Ar', fe ) === null, 'up from the outer core: everything' );
  assert( m.tap( m.tap( null, '4s', fe ), '4s', fe ) === null, 's subshell: up to everything' );
});

test( 'palette icons: one per palette, in the renderer\'s inks for both themes', () => {
  const inks = svg => [ ...svg.querySelectorAll( '[style]' )].map( e => e.getAttribute( 'style' ));
  for( const s of COLOR_SCHEMES ) {
    const svg = paletteIcon( s, 30 );
    assert( svg.getAttribute( 'viewBox' ) === '0 0 18 18' && inks( svg ).length > 0, `${ s }: drawn` );
    assert( inks( svg ).every( st => /--cd:rgb\(/.test( st ) && /--cw:rgb\(/.test( st )), `${ s }: dark and white ink` );
  }
  // White ink is the dual of dark: a full-chroma hue keeps its color.
  const red = inks( paletteIcon( 'shell' ))[ 3 ];        // rings outer to inner: n = 1 last
  assert( red.includes( '--cd:rgb(255 0 0)' ) || /--cd:rgb\(255 \d+ \d+\)/.test( red ), red );
  // Phase: d_xy's four lobes, two of each sign, alternating around.
  const signs = lobeLoops( '2:xy', 0.45 ).map( l => l.sign );
  assert( signs.length === 4 && signs.filter( x => x > 0 ).length === 2, `phase lobes ${ signs }` );
  const phase = inks( paletteIcon( 'phase' ));
  assert( new Set( phase ).size === 2 && phase.length === 4, 'phase: two inks on four lobes' );
});

test( 'lobe icons: icons/lobes.svg matches the JS tracer (else run tools/gen_icons.py)', () => {
  // Same loops, signs and points; coordinates within 0.01 (a one-ulp
  // Math.exp / math.exp difference may flip the last rounded digit).
  const nums = d => d.match( /-?\d+\.\d+/g ).map( Number );
  const shapes = [ ...new Set( ORBITALS.map( o => `${ o.l }:${ o.m }` )) ];
  assert( shapes.length === 16, `16 shapes, got ${ shapes.length }` );
  for( const level of [ DEFAULT_LEVEL, 0.45 ]) {
    for( const key of shapes ) {
      const file = lobeLoops( key, level ), traced = traceLobes( key, level );
      const what = `${ key } at ${ level }`;
      assert( file.length === traced.length && file.length > 0, `${ what }: ${ file.length } loops in the file, ${ traced.length } traced` );
      traced.forEach(( l, n ) => {
        assert( file[ n ].sign === l.sign, `${ what }, loop ${ n }: sign` );
        const a = nums( file[ n ].d ), b = nums( l.d );
        assert( a.length === b.length, `${ what }, loop ${ n }: ${ a.length } vs ${ b.length } numbers` );
        const worst = Math.max( ...a.map(( x, i ) => Math.abs( x - b[ i ])));
        assert( worst <= 0.0100001, `${ what }, loop ${ n }: off by ${ worst }` );
      });
    }
  }
});

test( 'collapsedRows: full rows for A and B, peeks next to them', () => {
  const rows = [ 1, 2, 3, 4, 5, 6, 8 ];
  const show = full => collapsedRows( rows, full ).map( r => ( r.peek ? `(${ r.row })` : String( r.row ))).join( ' ' );
  assert( show([ 4 ]) === '(3) 4 (5)', show([ 4 ]));
  assert( show([ 4, 4 ]) === '(3) 4 (5)', 'same period: one row' );
  assert( show([ 2, 5 ]) === '(1) 2 (3) (4) 5 (6)', show([ 2, 5 ]));
  assert( show([ 1, 8 ]) === '1 (2) (6) 8', show([ 1, 8 ]));
  assert( collapsedRows( rows, [ 3, 4 ]).map( r => r.gridRow ).join() === '1,2,3,4', 'consecutive grid rows' );
  assert( tableRow( ELEMENTS.find( e => e.symbol === 'Nd' )) === 8 && tableRow( ELEMENTS[ 25 ]) === 4 );
  assert( tableRow( ELEMENTS.find( e => e.symbol === 'U' )) === 9 && tableRow( ELEMENTS[ 86 ]) === 7, 'actinides 9, Fr 7' );
  // wide (32 columns): the f-block in its period, group 3 = Sc Y Lu Lr
  const at = ( sym, wide ) => { const p = tablePlace( ELEMENTS.find( e => e.symbol === sym ), wide ); return `${ p.row },${ p.col }`; };
  assert( at( 'La', true ) === '6,3' && at( 'Yb', true ) === '6,16' && at( 'Lu', true ) === '6,17', 'lanthanides inline' );
  assert( at( 'Ac', true ) === '7,3' && at( 'No', true ) === '7,16' && at( 'Lr', true ) === '7,17', 'actinides inline' );
  assert( at( 'Y', true ) === '5,17' && at( 'Hf', true ) === '6,18' && at( 'Og', true ) === '7,32' && at( 'Ba', true ) === '6,2' );
  assert( at( 'La', false ) === '8,3' && at( 'Lu', false ) === '8,17' && at( 'Lr', false ) === '9,17', 'standard unchanged' );
  const places = new Set( ELEMENTS.map( e => at( e.symbol, true )));
  assert( places.size === ELEMENTS.length, 'wide: one element per cell' );
});

test( 'splitViews: panes tile the canvas on multiples of k, orientation by aspect', () => {
  for( const [ W, H, k ] of [[ 1000, 600, 1 ], [ 1001, 601, 2 ], [ 997, 400, 3 ], [ 390, 844, 1 ], [ 391, 845, 3 ]]) {
    const v = splitViews( W, H, k, 2 );
    const area = v.reduce(( a, r ) => a + r.w * r.h, 0 );
    assert( area === W * H, `area ${ W }x${ H }` );
    for( const r of v ) assert( r.x % k === 0 && r.y % k === 0, `origin not on k grid ${ JSON.stringify( r )}` );
    if( W >= H ) assert( v[ 0 ].x === 0 && v[ 1 ].x === v[ 0 ].w && v[ 0 ].h === H && v[ 1 ].h === H, 'left|right' );
    else assert( v[ 1 ].y === 0 && v[ 0 ].y === v[ 1 ].h && v[ 0 ].w === W, 'top over bottom (primary on top)' );
  }
  const one = splitViews( 800, 600, 2, 1 );
  assert( one.length === 1 && one[ 0 ].w === 800 && one[ 0 ].h === 600 );
});

test( 'GPU: two atoms side by side are each centred in their own pane', () => {
  const W = 320, H = 160;
  for( const k of [ 1, 2 ]) {
    const canvas = document.createElement( 'canvas' );
    canvas.width = W; canvas.height = H;
    const r = createRenderer( canvas, TABLES );
    const rects = splitViews( W, H, k, 2 );
    const state = { element: ELEMENTS[ 0 ], orientation: [ 0, 0, 0, 1 ], zoom: 1, seed: 3, density: 0.6,
      equalize: false, kMax: 1, gamma: 1, mode: 'dark', fixedScale: false,
      baseHalf: Math.max( ...[ ELEMENTS[ 0 ], ELEMENTS[ 1 ]].map( e => e.atomicRadius / 52.9177 / 0.9 ))};
    r.renderViews( state, k, [{ element: ELEMENTS[ 0 ], rect: rects[ 0 ]}, { element: ELEMENTS[ 1 ], rect: rects[ 1 ]}]);
    const px = new Uint8Array( W * H * 4 );
    r.gl.readPixels( 0, 0, W, H, r.gl.RGBA, r.gl.UNSIGNED_BYTE, px );
    r.gl.getExtension( 'WEBGL_lose_context' )?.loseContext();
    rects.forEach(( rc, j ) => {
      let sx = 0, sy = 0, sw = 0;
      for( let y = rc.y; y < rc.y + rc.h; y++ ) for( let x = rc.x; x < rc.x + rc.w; x++ ) {
        const i = 4 * ( y * W + x ), v = px[ i ] + px[ i + 1 ] + px[ i + 2 ];
        sx += v * ( x + 0.5 ); sy += v * ( y + 0.5 ); sw += v;
      }
      assert( sw > 0, `pane ${ j } is dark (k=${ k })` );
      near( sx / sw, rc.x + rc.w / 2, 3, `pane ${ j } centroid x (k=${ k })` );
      near( sy / sw, rc.y + rc.h / 2, 3, `pane ${ j } centroid y (k=${ k })` );
    });
  }
});

test( 'pane views: both atoms share the orbital visibility', () => {
  const visible = ORBITALS.map(( o, i ) => i !== P( '2px' ));
  const views = paneViews({ element: ELEMENTS[ 5 ], second: ELEMENTS[ 7 ], visible });
  assert( views.length === 2 && views[ 0 ].element.z === 6 && views[ 1 ].element.z === 8, 'A, B' );
  assert( views.every( v => v.visible === visible ), 'both panes get state.visible' );
  assert( paneViews({ element: ELEMENTS[ 5 ], second: null, visible }).length === 1, 'single atom' );
});

test( 'GPU: hiding orbitals hides them in both panes (C | O)', () => {
  const W = 320, H = 160;
  const canvas = document.createElement( 'canvas' );
  canvas.width = W; canvas.height = H;
  const r = createRenderer( canvas, TABLES );
  const rects = splitViews( W, H, 1, 2 );
  // Lit pixels per pane with the given orbitals shown.
  const lit = shown => {
    const state = { element: ELEMENTS[ 5 ], second: ELEMENTS[ 7 ], orientation: [ 0, 0, 0, 1 ], zoom: 1, seed: 3,
      density: 2, equalize: false, kMax: 1, gamma: 1, mode: 'dark', fixedScale: false,
      visible: ORBITALS.map(( o, i ) => shown.includes( i ))};
    r.renderViews( state, 1, paneViews( state ).map(( v, j ) => ({ ...v, rect: rects[ j ]})));
    const px = new Uint8Array( W * H * 4 );
    r.gl.readPixels( 0, 0, W, H, r.gl.RGBA, r.gl.UNSIGNED_BYTE, px );
    return rects.map( rc => {
      let n = 0;
      for( let y = rc.y; y < rc.y + rc.h; y++ ) for( let x = rc.x; x < rc.x + rc.w; x++ ) {
        const i = 4 * ( y * W + x );
        if( px[ i ] + px[ i + 1 ] + px[ i + 2 ] > 0 ) n++;
      }
      return n;
    });
  };
  const all = lit( ORBITALS.map(( o, i ) => i ));
  const none = lit([]);
  const only1s = lit([ P( '1s' )]);
  r.gl.getExtension( 'WEBGL_lose_context' )?.loseContext();
  assert( all[ 0 ] > 0 && all[ 1 ] > 0, `all shown: ${ all }` );
  assert( none[ 0 ] === 0 && none[ 1 ] === 0, `all hidden: A ${ none[ 0 ]}, B ${ none[ 1 ]} lit pixels` );
  assert( only1s[ 0 ] > 0 && only1s[ 1 ] > 0 && only1s[ 1 ] < all[ 1 ], `1s only: ${ only1s } (all ${ all })` );
});

test( 'GPU: a reused renderer (per-pane caches) draws what a fresh one does, through state changes', () => {
  const W = 320, H = 160;
  const make = () => {
    const canvas = document.createElement( 'canvas' );
    canvas.width = W; canvas.height = H;
    return createRenderer( canvas, TABLES );
  };
  const frame = ( r, state ) => {
    const rects = splitViews( W, H, 1, state.second ? 2 : 1 );
    r.renderViews( state, 1, paneViews( state ).map(( v, j ) => ({ ...v, rect: rects[ j ]})));
    const px = new Uint8Array( W * H * 4 );
    r.gl.readPixels( 0, 0, W, H, r.gl.RGBA, r.gl.UNSIGNED_BYTE, px );
    return px;
  };
  const C = ELEMENTS[ 5 ], O = ELEMENTS[ 7 ];
  const state = { element: C, second: O, orientation: [ 0, 0, 0, 1 ], zoom: 1, seed: 5, density: 2,
    equalize: false, kMax: 2, gamma: 0.5, mode: 'dark', fixedScale: false, color: 'nearest', scheme: 'shape',
    visible: ORBITALS.map(() => true )};
  const steps = [
    [ 'start', () => {}],
    [ 'hide 2p (new array)', () => { state.visible = ORBITALS.map(( o, i ) => o.subshell !== '2p' ); }],
    [ 'hide 1s in place', () => { state.visible[ P( '1s' )] = false; }],
    [ 'subshell palette', () => { state.scheme = 'subshell'; }],
    [ 'exposure', () => { state.density = 0.7; }],
    [ 'equalize', () => { state.equalize = true; }],
    [ 'rotate', () => { state.orientation = qNormalize([ 0.3, 0.2, 0.1, 1 ]); }],
    [ 'one atom', () => { state.second = null; }],
    [ 'swapped pair', () => { state.element = O; state.second = C; }],
    [ 'blend', () => { state.color = 'blend'; }],
    [ 'momentum palette', () => { state.color = 'nearest'; state.scheme = 'momentum'; }],
    [ 'all shown again', () => { state.visible = ORBITALS.map(() => true ); state.scheme = 'shape'; }],
  ];
  const reused = make();
  for( const [ name, change ] of steps ) {
    change();
    const a = frame( reused, state );
    const fresh = make();
    const b = frame( fresh, state );
    fresh.gl.getExtension( 'WEBGL_lose_context' )?.loseContext();
    let diff = 0;
    for( let i = 0; i < a.length; i++ ) if( a[ i ] !== b[ i ]) diff++;
    assert( diff === 0, `${ name }: ${ diff } bytes differ from a fresh renderer` );
    assert( a.some(( v, i ) => i % 4 !== 3 && v > 0 ), `${ name }: something is drawn` );
  }
  reused.gl.getExtension( 'WEBGL_lose_context' )?.loseContext();
});

test( 'GPU: cut-away keeps the lobe behind the nucleus (boron 2px tilted away on the right)', () => {
  // Rotating +0.8 rad about view y takes atom +x to view (cos, 0, -sin):
  // right of centre and behind the plane (view z points at the viewer).
  const q = qAxisAngle([ 0, 1, 0 ], 0.8 );
  const visible = ORBITALS.map(( o, i ) => i === P( '2px' ));
  const g = viewGeometry( ELEMENTS[ 4 ], 256, 256, 1 );
  const r = Math.round( Math.cos( 0.8 ) * 2.0 / ELEMENTS[ 4 ].zeff[ P( '2px' )] / g.bohrPerPixel );
  const sides = cut => {
    let right = 0, left = 0;
    for( let s = 1; s <= 4; s++ ) {
      const px = renderFrame( 5, { seed: s, density: 1, q, visible, cut });
      for( let o = -8; o <= 8; o++ ) for( let t = -8; t <= 8; t++ ) {
        right += brightness( px, 128 + r + o, 128 + t );
        left += brightness( px, 128 - r + o, 128 + t );
      }
    }
    return [ right, left ];
  };
  const [ r0, l0 ] = sides( false ), [ r1, l1 ] = sides( true );
  assert( r0 < 1.3 * l0 && l0 < 1.3 * r0, `uncut lobes should match: right ${ r0 } left ${ l0 }` );
  assert( r1 > 3 * l1, `cut: right (behind) ${ r1 } should dominate left (in front) ${ l1 }` );
});

test( 'GPU: cut-away applies to both panes', () => {
  // Boron tilted as above: with the cut each pane's brightness centroid moves
  // right of its centre (the 2px lobe behind the nucleus); 1s/2s stay centred.
  const W = 320, H = 160;
  const canvas = document.createElement( 'canvas' );
  canvas.width = W; canvas.height = H;
  const rend = createRenderer( canvas, TABLES );
  const rects = splitViews( W, H, 1, 2 );
  const state = { element: ELEMENTS[ 4 ], orientation: qAxisAngle([ 0, 1, 0 ], 0.8 ), zoom: 1, seed: 5,
    density: 3, equalize: true, kMax: 1, gamma: 1, mode: 'dark', fixedScale: false, cut: true };
  const shift = [ 0, 0 ];
  for( let seed = 1; seed <= 3; seed++ ) {
    state.seed = seed;
    rend.renderViews( state, 1, rects.map( rect => ({ element: ELEMENTS[ 4 ], rect })));
    const px = new Uint8Array( W * H * 4 );
    rend.gl.readPixels( 0, 0, W, H, rend.gl.RGBA, rend.gl.UNSIGNED_BYTE, px );
    rects.forEach(( rc, j ) => {
      let sx = 0, sw = 0;
      for( let y = rc.y; y < rc.y + rc.h; y++ ) for( let x = rc.x; x < rc.x + rc.w; x++ ) {
        const i = 4 * ( y * W + x ), v = px[ i ] + px[ i + 1 ] + px[ i + 2 ];
        sx += v * ( x + 0.5 ); sw += v;
      }
      shift[ j ] += ( sx / sw - ( rc.x + rc.w / 2 )) / 3;
    });
  }
  rend.gl.getExtension( 'WEBGL_lose_context' )?.loseContext();
  shift.forEach(( s, j ) => assert( s > 2, `pane ${ j } centroid shift ${ s.toFixed( 2 )} px should be > 2` ));
});

test( 'GPU: nearest color shows the front lobe (neon 2px vs 2pz, tilted)', () => {
  // Rotating +0.8 rad about view y: atom +x goes right and behind, atom +z
  // right and in front, so on the right 2pz is nearer and on the left 2px.
  // Their projections overlap, so blend mode mixes both on each side.
  const q = qAxisAngle([ 0, 1, 0 ], 0.8 );
  const ix = P( '2px' ), iz = P( '2pz' );
  const visible = ORBITALS.map(( o, i ) => i === ix || i === iz );
  const hx = ORBITALS[ ix ].hue / 360, hz = ORBITALS[ iz ].hue / 360;
  const hueOf = ( r, g, b ) => {
    const mx = Math.max( r, g, b ), mn = Math.min( r, g, b );
    if( mx - mn < 40 ) return null;                       // grey / mixed
    let h = mx === r ? ( g - b ) / ( mx - mn ) : mx === g ? 2 + ( b - r ) / ( mx - mn ) : 4 + ( r - g ) / ( mx - mn );
    return (( h / 6 ) % 1 + 1 ) % 1;
  };
  const hd = ( a, b ) => Math.min( Math.abs( a - b ), 1 - Math.abs( a - b ));
  const share = color => {     // fraction of 2pz-colored pixels among classified ones, [left, right]
    const n = [[ 0, 0 ], [ 0, 0 ]];
    for( let s = 1; s <= 3; s++ ) {
      const px = renderFrame( 10, { seed: s, density: 2, q, visible, color, kMax: 1, gamma: 1, equalize: true });
      for( let y = 64; y < 192; y++ ) for( let x = 0; x < 256; x++ ) {
        if( Math.abs( x - 128 ) < 12 ) continue;
        const i = 4 * ( y * 256 + x ), h = hueOf( px[ i ], px[ i + 1 ], px[ i + 2 ]);
        if( h === null ) continue;
        const side = x < 128 ? 0 : 1;
        if( hd( h, hz ) < 0.06 ) n[ side ][ 1 ]++; else if( hd( h, hx ) < 0.06 ) n[ side ][ 0 ]++;
      }
    }
    return n.map(([ a, b ]) => b / Math.max( 1, a + b ));
  };
  // Not 0 / 1: only orbitals detected in a pixel compete, and in the faint
  // edges often just one is, whichever side it is on. Measured at this
  // exposure: left 0.27, right 0.74 (0.21 / 0.80 at density 30).
  const [ l1, r1 ] = share( 'nearest' );
  assert( r1 > 0.65 && l1 < 0.35 && r1 - l1 > 0.35,
    `nearest: 2pz share left ${ l1.toFixed( 2 )} right ${ r1.toFixed( 2 )}` );
  const [ l0, r0 ] = share( 'blend' );
  assert( Math.abs( l0 - r0 ) < 0.2, `blend should be symmetric: left ${ l0.toFixed( 2 )} right ${ r0.toFixed( 2 )}` );
});

test( 'GPU: white mode background is white', () => {
  const px = renderFrame( 1, { mode: 'white' });
  assert( brightness( px, 2, 2 ) === 765, 'corner not white' );
});

// ------------------------------------------------------------ print page
async function testAsync( name, fn ) {
  if( skipped( name )) return;
  try {
    await fn();
    results.push({ name, ok: true });
  } catch( e ) {
    results.push({ name, ok: false, msg: e.message });
  }
}

// ------------------------------------------------------------ PNG
// A test image: smooth ramps (the filters' cases) with speckle (what the
// app draws), RGBA, rows top-down.
function pngTestImage( w, h, deep ) {
  const px = deep ? new Uint16Array( w * h * 4 ) : new Uint8ClampedArray( w * h * 4 );
  const max = deep ? 65535 : 255;
  let seed = 7;
  const rand = () => ( seed = ( seed * 1103515245 + 12345 ) >>> 0 ) / 4294967296;
  for( let y = 0; y < h; y++ ) for( let x = 0; x < w; x++ ) {
    const i = 4 * ( y * w + x ), dot = rand() < 0.1;
    px[ i ] = dot ? Math.floor( rand() * max ) : Math.round(( x / ( w - 1 )) * max );
    px[ i + 1 ] = Math.round(( y / ( h - 1 )) * max );
    px[ i + 2 ] = dot ? max : ( x * 7 + y * 13 ) % ( max + 1 );
    px[ i + 3 ] = max;
  }
  return px;
}

test( 'png: CRC-32 of "123456789" is CBF43926', () => {
  const got = crc32( new TextEncoder().encode( '123456789' ));
  assert( got === 0xcbf43926, got.toString( 16 ));
});

await testAsync( 'png: 8-bit RGB round trip (our reader and the browser\'s), text, sRGB', async () => {
  const w = 67, h = 41, px = pngTestImage( w, h, false );
  const bytes = await encodePng({ width: w, height: h, pixels: px, text: { Title: 'Fe', Comment: 'http://x/?x=AB' }});
  const png = await readPng( bytes );
  assert( png.width === w && png.height === h && png.depth === 8, `${ png.width }x${ png.height }/${ png.depth }` );
  assert( png.chunks.join() === 'IHDR,sRGB,tEXt,tEXt,IDAT,IEND', png.chunks.join());
  assert( png.text.Title === 'Fe' && png.text.Comment === 'http://x/?x=AB', JSON.stringify( png.text ));
  let bad = 0;
  for( let i = 0, j = 0; i < px.length; i += 4, j += 3 ) for( let c = 0; c < 3; c++ ) if( png.samples[ j + c ] !== px[ i + c ]) bad++;
  assert( bad === 0, `${ bad } samples differ (our reader)` );
  const bmp = await createImageBitmap( new Blob([ bytes ], { type: 'image/png' }), { colorSpaceConversion: 'none' });
  const c = document.createElement( 'canvas' );
  c.width = w; c.height = h;
  const g = c.getContext( '2d', { willReadFrequently: true });
  g.drawImage( bmp, 0, 0 );
  const back = g.getImageData( 0, 0, w, h ).data;
  for( let i = 0; i < px.length; i++ ) if( back[ i ] !== px[ i ]) bad++;
  assert( bad === 0, `${ bad } values differ (browser)` );
});

await testAsync( 'png: 16-bit samples exact; the browser reads them as 8-bit', async () => {
  const w = 33, h = 20, px = pngTestImage( w, h, true );
  const bytes = await encodePng({ width: w, height: h, pixels: px, depth: 16 });
  const png = await readPng( bytes );
  assert( png.depth === 16 && png.samples instanceof Uint16Array, `depth ${ png.depth }` );
  let bad = 0;
  for( let i = 0, j = 0; i < px.length; i += 4, j += 3 ) for( let c = 0; c < 3; c++ ) if( png.samples[ j + c ] !== px[ i + c ]) bad++;
  assert( bad === 0, `${ bad } samples differ` );
  const bmp = await createImageBitmap( new Blob([ bytes ], { type: 'image/png' }), { colorSpaceConversion: 'none' });
  const c = document.createElement( 'canvas' );
  c.width = w; c.height = h;
  const g = c.getContext( '2d', { willReadFrequently: true });
  g.drawImage( bmp, 0, 0 );
  const back = g.getImageData( 0, 0, w, h ).data;
  let worst = 0;
  for( let i = 0; i < px.length; i += 4 ) for( let ch = 0; ch < 3; ch++ ) worst = Math.max( worst, Math.abs( back[ i + ch ] - px[ i + ch ] / 257 ));
  assert( worst <= 1, `browser's 8-bit reading off by ${ worst }` );
});

await testAsync( 'png: refuses text that is not Latin-1, and pixels of the wrong size', async () => {
  const fails = async opts => { try { await encodePng( opts ); return false; } catch { return true; } };
  const one = new Uint8Array( 4 );
  assert( await fails({ width: 1, height: 1, pixels: one, text: { Title: 'Ψ' }}), 'non-Latin-1 text accepted' );
  assert( await fails({ width: 1, height: 1, pixels: one, text: { '': 'x' }}), 'empty keyword accepted' );
  assert( await fails({ width: 2, height: 1, pixels: one }), 'short pixels accepted' );
  assert( await fails({ width: 1, height: 1, pixels: one, depth: 4 }), 'depth 4 accepted' );
  assert( !await fails({ width: 1, height: 1, pixels: one, text: { Title: 'Fe é' }}), 'Latin-1 refused' );
});

// Load a page in a hidden iframe (letter-sized so its layout is the real
// one) and wait until it says it is ready.
async function loadFrame( url, timeout = 60000 ) {
  const f = document.createElement( 'iframe' );
  f.style.cssText = 'position:absolute;left:-10000px;width:900px;height:1200px';
  f.src = url;
  document.body.append( f );
  const t0 = performance.now();
  while( f.contentDocument?.body?.dataset.ready !== '1' ) {
    if( performance.now() - t0 > timeout ) throw new Error( `${ url } did not finish loading` );
    await new Promise( r => setTimeout( r, 50 ));
  }
  return f;
}

await testAsync( 'print page: boxed 300 dpi image on white, details for both atoms, hidden orbitals listed', async () => {
  // C (A) with 2px (orbital index P('2px')) hidden, next to O (B).
  const f = await loadFrame( `../print.html?z=6&z2=8&hide=${ P( '2px' )}&seed=7&paper=letter&grain=2` );
  const doc = f.contentDocument;
  const img = doc.getElementById( 'sim-img' );
  // Letter: 7.5 in content width at 300 px/in, 4:3, multiples of 4.
  assert( img.naturalWidth === 2248 && img.naturalHeight === 1684,
    `image ${ img.naturalWidth }x${ img.naturalHeight }` );
  const box = doc.getElementById( 'sim-box' ).getBoundingClientRect();
  const ir = img.getBoundingClientRect();
  near( ir.left, box.left, 0.5, 'box left' ); near( ir.right, box.right, 0.5, 'box right' );
  near( ir.top, box.top, 0.5, 'box top' ); near( ir.bottom, box.bottom, 0.5, 'box bottom' );
  assert( f.contentWindow.getComputedStyle( doc.getElementById( 'sim-box' )).outlineStyle === 'solid', 'box outline' );
  // White background: the image's corner pixel.
  const c = document.createElement( 'canvas' );
  c.width = c.height = 1;
  c.getContext( '2d' ).drawImage( img, 0, img.naturalHeight - 1, 1, 1, 0, 0, 1, 1 );
  const px = c.getContext( '2d' ).getImageData( 0, 0, 1, 1 ).data;
  assert( px[ 0 ] === 255 && px[ 1 ] === 255 && px[ 2 ] === 255, `corner ${[ ...px ]}` );
  // Notes above and below the image on page 1.
  const notes = [ ...doc.querySelectorAll( '.page1 .notes' )].map( n => n.getBoundingClientRect());
  assert( notes.length === 2 && notes[ 0 ].bottom <= box.top && notes[ 1 ].top >= box.bottom, 'notes above and below' );
  assert( notes.every( n => n.height >= 0.9 * 96 ), 'notes at least 0.9 in tall' );
  // Details: both atoms, the occupied subshells, and the hidden 2px.
  assert( doc.querySelector( '.title' ).textContent.includes( 'Carbon' ) &&
    doc.querySelector( '.title' ).textContent.includes( 'Oxygen' ), 'title' );
  const subs = [ ...doc.querySelectorAll( '#legend tr.sub .orb-label' )].map( td => td.firstChild.textContent );
  assert( subs.join() === '1s,2s,2p', `subshells ${ subs }` );
  // Z_eff for each atom, as the table has for one atom.
  const head = [ ...doc.querySelectorAll( '#legend thead th' )].map( th => th.textContent );
  assert( head.join( '|' ) === '|Subshell|e⁻ C|e⁻ O|Zeff C|Zeff O|rrms C|rrms O', `columns ${ head }` );
  const row2p = [ ...doc.querySelectorAll( '#legend tr.sub' )]
    .find( tr => tr.querySelector( '.orb-label' ).firstChild.textContent === '2p' );
  const nums = [ ...row2p.querySelectorAll( 'td.num' )].map( td => td.textContent );
  const zeff2p = el => el.zeffBySubshell[ '2p' ].toFixed( 3 );
  assert( nums[ 2 ] === zeff2p( ELEMENTS[ 5 ]) && nums[ 3 ] === zeff2p( ELEMENTS[ 7 ]), `2p row ${ nums }` );
  const hiddenNote = doc.getElementById( 'hidden-note' );
  assert( !hiddenNote.hidden && hiddenNote.textContent.includes( '2px' ), `hidden note: ${ hiddenNote.textContent }` );
  // The chart compares the totals (its legend, A and B, is drawn in the canvas).
  assert( doc.getElementById( 'radial' ).width > 0 &&
    /Carbon and Oxygen/.test( doc.getElementById( 'radial' ).getAttribute( 'aria-label' )), 'radial A vs B' );
  f.remove();
});

await testAsync( 'print page: page 2 ends with the about card and a QR code of the view', async () => {
  const f = await loadFrame( '../print.html?z=26&z2=79&q=0.1,0.2,0.3,0.927&cut=1&seed=7&paper=letter&grain=4' );
  const doc = f.contentDocument;
  const url = doc.getElementById( 'about-url' ).textContent, p = new URL( url ).searchParams;
  const view = readSettings( expandLink( p ));
  assert( url.startsWith( `${ APP_URL }?x=` ) && view.element.z === 26 && view.second.z === 79 && view.cut && view.details &&
    expandLink( p ).get( 'spin' ) === '0' && !expandLink( p ).has( 'mode' ) &&
    view.orientation.every(( c, i ) => Math.abs( c - [ 0.1, 0.2, 0.3, 0.927 ][ i ] / Math.hypot( 0.1, 0.2, 0.3, 0.927 )) < 2e-3 ), url );
  const qr = encodeQr( url ), svg = doc.getElementById( 'about-qr' );
  assert( svg.getAttribute( 'viewBox' ) === `0 0 ${ qr.size + 8 } ${ qr.size + 8 }` && svg.querySelector( 'path' ).getAttribute( 'd' ).length > 100, 'the code, with its quiet zone' );
  assert( doc.querySelector( '.page2 .about' ) && !doc.querySelector( '.page1 .about' ) && doc.getElementById( 'about-name' ).textContent === 'Heisenberg Scope', 'on page 2' );
  f.remove();
});

await testAsync( 'print page: a single atom gets a centred box the size of one pane of a pair', async () => {
  const f = await loadFrame( '../print.html?z=26&seed=7&paper=letter&grain=2' );
  const doc = f.contentDocument;
  const img = doc.getElementById( 'sim-img' );
  // Letter pair 2248 x 1684 -> one pane 1124 x 1684.
  assert( img.naturalWidth === 1124 && img.naturalHeight === 1684, `image ${ img.naturalWidth }x${ img.naturalHeight }` );
  const box = doc.getElementById( 'sim-box' ).getBoundingClientRect();
  const page = doc.querySelector( '.page1 .head' ).getBoundingClientRect();
  near( box.width, page.width / 2, 1, 'half the content width' );
  near( box.left + box.width / 2, page.left + page.width / 2, 1, 'centred' );
  const ir = img.getBoundingClientRect();
  near( ir.left, box.left, 0.5, 'box left' ); near( ir.right, box.right, 0.5, 'box right' );
  near( ir.top, box.top, 0.5, 'box top' ); near( ir.bottom, box.bottom, 0.5, 'box bottom' );
  f.remove();
});

// ------------------------------------------------------------ shader includes
// In-memory shader files for expandIncludes (keys are URLs).
const GLSL_BASE = 'https://shaders.test/';
const glslFiles = files => url => {
  const name = url.slice( GLSL_BASE.length );
  if( !( name in files )) throw new Error( `no file ${ name }` );
  return Promise.resolve( files[ name ]);
};

await testAsync( 'shader includes: nested, relative, once per shader, each file keeps its line numbers', async () => {
  const files = {
    'main.glsl': '#version 300 es\n#include "lib/a.glsl"\nvoid main() {}\n#include "lib/b.glsl"',
    'lib/a.glsl': '// a\n#include "b.glsl"\nfloat a() { return b(); }',
    'lib/b.glsl': 'float b() { return 1.0; }',
  };
  const { source, files: names } = await expandIncludes( GLSL_BASE + 'main.glsl', glslFiles( files ), GLSL_BASE );
  assert( names.join() === 'main.glsl,lib/a.glsl,lib/b.glsl', `files: ${ names }` );
  const want = [ '#version 300 es', '#line 1 1', '// a', '#line 1 2', 'float b() { return 1.0; }', '#line 3 1',
    'float a() { return b(); }', '#line 3 0', 'void main() {}', '// #include "lib/b.glsl" (already included)' ];
  assert( source === want.join( '\n' ), `source:\n${ source }` );
});

await testAsync( 'shader includes: a cycle or #version in an included file is an error', async () => {
  const fails = async files => {
    try { await expandIncludes( GLSL_BASE + 'main.glsl', glslFiles( files ), GLSL_BASE ); } catch( e ) { return e.message; }
    return null;
  };
  const cycle = await fails({ 'main.glsl': '#version 300 es\n#include "a.glsl"', 'a.glsl': '#include "main.glsl"' });
  assert( cycle && cycle.includes( 'cycle' ) && cycle.includes( 'main.glsl -> a.glsl -> main.glsl' ), `cycle: ${ cycle }` );
  const version = await fails({ 'main.glsl': '#version 300 es\n#include "a.glsl"', 'a.glsl': '#version 300 es' });
  assert( version && version.includes( 'a.glsl' ) && version.includes( '#version' ), `version: ${ version }` );
});

await testAsync( 'GPU shader includes: host defines reach included files; errors name the file and line', async () => {
  const vert = '#version 300 es\nvoid main() { gl_Position = vec4(0.0); }';
  const files = {
    'main.glsl': '#version 300 es\nprecision highp float;\n#include "lib/value.glsl"\nout vec4 c;\n' +
                 'void main() { c = vec4(value()); }',
    'lib/value.glsl': '// value\nfloat value() { return float(VALUE); }',
    'bad.glsl': '#version 300 es\nprecision highp float;\n#include "lib/bad.glsl"\nout vec4 c;\n' +
                'void main() { c = vec4(0.0); }\nvoid tail() { undeclaredInMain = 1.0; }',
    'lib/bad.glsl': '// one\n// two\nfloat bad() { return undeclaredInLib; }',
  };
  const load = name => expandIncludes( GLSL_BASE + name, glslFiles( files ), GLSL_BASE );
  const gl = document.createElement( 'canvas' ).getContext( 'webgl2' );
  createProgram( gl, vert, await load( 'main.glsl' ), { defines: { VALUE: 2 }});
  let msg = '';
  try { createProgram( gl, vert, await load( 'bad.glsl' ), { defines: { VALUE: 2 }}); } catch( e ) { msg = e.message; }
  assert( /lib\/bad\.glsl:3:.*undeclaredInLib/.test( msg ), `included file's line: ${ msg }` );
  assert( / bad\.glsl:6:.*undeclaredInMain/.test( msg ), `top file's line after the include: ${ msg }` );
  gl.getExtension( 'WEBGL_lose_context' )?.loseContext();
});

// ------------------------------------------------------------ momentum streaks
test( 'momentum: directions follow A^2 (2pz <cos^2> = 3/5, 3dz2 11/21, s 1/3)', () => {
  const cases = [[ '1s', 1 / 3 ], [ '2pz', 3 / 5 ], [ '3dz2', 11 / 21 ]];
  for( const [ id, want ] of cases ) {
    const o = ORBITALS[ P( id )];
    let c2 = 0;
    const n = 20000;
    for( let i = 0; i < n; i++ ) c2 += momentumDirection( o, [ i, 7, 3 ])[ 2 ] ** 2;
    near( c2 / n, want, 0.012, id );
  }
});

test( 'momentum: A^2 bound covers the maximum; q table gives <q> = 8/(3 pi) for 1s', () => {
  // exact maxima: p 3/4pi, 3dz2 5/4pi (at the pole); the bound is above, within ~2%
  for( const [ id, max ] of [[ '2px', 3 / ( 4 * Math.PI )], [ '3dz2', 5 / ( 4 * Math.PI )]]) {
    const b = angularMax2( ORBITALS[ P( id )]);
    assert( b >= max && b <= 1.021 * max, `${ id } bound ${ b } vs max ${ max }` );
  }
  for( const o of ORBITALS.filter( o => o.l > 0 )) {
    for( let i = 0; i < 500; i++ ) {
      const d = [ Math.sin( i ), Math.cos( 3 * i ), Math.sin( 7 * i + 1 )];
      const n = Math.hypot( ...d );
      const a = angularPoly( o, d.map( c => c / n ), [ 0, 0, 0 ])[ 0 ];
      assert( a * a <= angularMax2( o ), `${ o.id } bound` );
    }
  }
  let m = 0;
  const n = 100000;
  for( let i = 0; i < n; i++ ) m += momentumQ( TABLES, 0, ( i + 0.5 ) / n );
  near( m / n, 8 / ( 3 * Math.PI ), 0.003, '1s <q>' );
});

test( 'local momentum: Jacobi diagonalises; 1s spread is tangential, 1/(2u) per direction', () => {
  const { lam, V } = jacobiEigen([[ 2, 1, 0.5 ], [ 1, 3, -0.2 ], [ 0.5, -0.2, 1 ]]);
  for( let k = 0; k < 3; k++ ) {
    const v = [ V[ 0 ][ k ], V[ 1 ][ k ], V[ 2 ][ k ]];
    const Av = [ 2 * v[ 0 ] + v[ 1 ] + 0.5 * v[ 2 ], v[ 0 ] + 3 * v[ 1 ] - 0.2 * v[ 2 ], 0.5 * v[ 0 ] - 0.2 * v[ 1 ] + v[ 2 ]];
    for( let i = 0; i < 3; i++ ) near( Av[ i ], lam[ k ] * v[ i ], 1e-9, `eigenpair ${ k }` );
  }
  const X = [ 0.6, 0, 0.8 ].map( c => 2 * c );          // u = 2
  const T = localMomentumTensor( ORBITALS[ P( '1s' )], X );
  const n = [ 0.6, 0, 0.8 ];
  const radial = [ 0, 1, 2 ].reduce(( a, i ) => a + n[ i ] * [ 0, 1, 2 ].reduce(( b, j ) => b + T[ i ][ j ] * n[ j ], 0 ), 0 );
  near( radial, 0, 1e-9, 'radial' );
  near( T[ 1 ][ 1 ], 1 / 4, 1e-9, 'tangential (y)' );
});

test( 'local momentum: |psi|^2-weighted local spread = the momentum distribution (2px, 3dz2, 2s)', () => {
  // int rho T dV = <q q^T> = int A(n)^2 n n^T dOmega (<q^2> = 1), on a
  // Fibonacci-sphere x radial-midpoint grid.
  const nA = 400, nR = 500;
  const dirs = [];
  for( let i = 0; i < nA; i++ ) {
    const z = 1 - 2 * ( i + 0.5 ) / nA, r = Math.sqrt( 1 - z * z ), ph = i * 2.399963229728653;
    dirs.push([ r * Math.cos( ph ), r * Math.sin( ph ), z ]);
  }
  for( const id of [ '2px', '3dz2', '2s' ]) {
    const o = ORBITALS[ P( id )];
    const uMax = 20 + 8 * o.n, du = uMax / nR;
    const S = [ 0, 0, 0 ], E = [ 0, 0, 0 ];
    let mass = 0, am = 0;
    for( const n of dirs ) {
      const a2 = angularPoly( o, n, [ 0, 0, 0 ])[ 0 ] ** 2;
      am += a2;
      for( let i = 0; i < 3; i++ ) E[ i ] += a2 * n[ i ] * n[ i ];
      for( let k = 0; k < nR; k++ ) {
        const u = ( k + 0.5 ) * du, R = radialRefR( o.n, o.l, u ), w = R * R * a2 * u * u;
        if( w === 0 ) continue;
        const T = localMomentumTensor( o, n.map( c => c * u ));
        for( let i = 0; i < 3; i++ ) S[ i ] += w * T[ i ][ i ];
        mass += w;
      }
    }
    for( let i = 0; i < 3; i++ ) near( S[ i ] / mass, E[ i ] / am, 0.004, `${ id } <q_${ 'xyz'[ i ]}^2>` );
  }
});

test( 'column spread (CPU): rho T without clamps; over the plane it gives <q^2>; 20 steps vs a fine march', () => {
  // Away from nodes, densitySpread's ratio is localSpread.
  for( const [ id, X ] of [[ '2s', [ 0.3, 0.5, 1.4 ]], [ '3px', [ 1.2, -0.4, 0.7 ]], [ '3dz2', [ 0.4, 0.9, 1.6 ]],
    [ '4fxyz', [ 1.1, 0.8, -0.6 ]]]) {
    const o = ORBITALS[ P( id )], [ m, k ] = densitySpread( o, X );
    near( k / m, localSpread( o, X ), 1e-9 * localSpread( o, X ), `${ id }: spread / density` );
  }
  // Over the whole plane, the column-weighted spread is <q^2> = 1 (1s: T >= 0,
  // so nothing is dropped; 2s: dropping T's negative part adds about 5%).
  // s is symmetric: rings of radius b, columns along z.
  for( const [ id, lo, hi ] of [[ '1s', 0.995, 1.005 ], [ '2s', 0.995, 1.08 ]]) {
    const o = ORBITALS[ P( id )], ext = TABLES.rows[ o.row ].extent, nb = 200;
    let n = 0, k = 0;
    for( let i = 0; i < nb; i++ ) {
      const b = ( i + 0.5 ) * ext / nb, col = columnRef( TABLES, o, [ b, 0, 0 ], [ 0, 0, 1 ]);
      n += b * col;
      k += b * col * columnSpread( TABLES, o, [ b, 0, 0 ], [ 0, 0, 1 ], false, 200 );
    }
    assert( k / n > lo && k / n < hi, `${ id }: <q^2> over the plane ${ ( k / n ).toFixed( 4 )}` );
  }
  // The shader's 20 steps against 4000. Measured worst 0.010 in ln p (4s, the
  // ray past the nucleus, where the s cusp is narrow); 0.02 is a hundredth of
  // a typical palette range.
  let worst = 0;
  for( const { id, o, d, P: Pr } of marchCases()) {
    for( const cut of [ false, true ]) {
      const fine = columnSpread( TABLES, o, Pr, d, cut, 4000 );
      if( !( fine > 0 )) continue;
      worst = Math.max( worst, Math.abs( 0.5 * Math.log( columnSpread( TABLES, o, Pr, d, cut ) / fine )));
    }
  }
  assert( worst < 0.02, `worst |ln p - fine| ${ worst.toFixed( 4 )}` );
  // expectedNearestWeights' values: a constant value gives the weights times it.
  const { o, d, P: Pr } = marchCases()[ 4 ];
  const { weights, values } = expectedNearestWeights( TABLES, [{ orbital: o, kappa: 1, lambda: 2 }], Pr, d, false,
    EXPECTED_STEPS, () => 0.7 );
  near( values[ 0 ], 0.7 * weights[ 0 ], 1e-12, 'constant value' );
});

// The detection pass of a streak frame for oxygen, rotated, nearest color.
const STREAK_Q = qAxisAngle([ 0.3, 1, 0.2 ], 0.9 );
function streakFrame( k = 1, streaks = true ) {
  return renderFrame( 8, { color: 'nearest', streaks, seed: 5, q: STREAK_Q, density: 0.5, k, withDetections: true });
}

// Texel i (4 * pixel) of a streak frame's pass-1 targets (readStreakTargets):
// its color bytes and its nearest detection (shaders/streaks/detect.glsl).
const NO_DETECTION = Math.fround( -1e30 );
function detAt( det, i ) {
  const s = det.streak, depth = s[ i + 2 ];
  return { rgb: [ det.color[ i ], det.color[ i + 1 ], det.color[ i + 2 ]], h: [ s[ i ], s[ i + 1 ]], depth, slot: s[ i + 3 ],
    has: depth !== NO_DETECTION };
}

test( 'GPU streaks (local): half-vectors match the CPU mirror at the detection\'s 3-D point', () => {
  for( const mode of [ 'local' ]) {
    const { det, state } = streakFrame( 1, mode );
    const el = state.element;
    const slotIdx = ORBITALS.map(( o, i ) => i ).filter( i => el.occupancy[ i ] > 0 );
    const atomToView = qToMat3( STREAK_Q ), viewToAtomM = viewToAtom( STREAK_Q );
    const geo = viewGeometry( el, 256, 256, 1 );
    const d = mat3MulVec( viewToAtomM, [ 0, 0, 1 ]);
    let n = 0, bad = 0, nonzero = 0;
    for( let y = 0; y < 256; y++ ) for( let x = 0; x < 256; x++ ) {
      const { has, h, depth, slot } = detAt( det, 4 * ( y * 256 + x ));
      if( !has ) continue;
      n++;
      const oi = slotIdx[ slot ], o = ORBITALS[ oi ], kappa = el.zeff[ oi ] / o.n;
      const xy = [(( x + 0.5 ) / 128 - 1 ) * geo.halfExtent[ 0 ], (( y + 0.5 ) / 128 - 1 ) * geo.halfExtent[ 1 ]];
      const p = mat3MulVec( viewToAtomM, [ xy[ 0 ], xy[ 1 ], 0 ]);
      const X = [ 0, 1, 2 ].map( c => kappa * ( p[ c ] + depth * d[ c ]));
      const want = streakHalf( TABLES, o, [ x, y, state.seed ], atomToView, STREAK_LEN, STREAK_R, mode, X );
      if( Math.hypot( ...h ) > 0.5 ) nonzero++;
      if( Math.hypot( h[ 0 ] - want[ 0 ], h[ 1 ] - want[ 1 ]) > 0.02 + 5e-3 * Math.hypot( ...want )) bad++;
    }
    assert( n > 2000, `${ mode }: only ${ n } detections` );
    assert( nonzero > n / 3, `${ mode }: only ${ nonzero }/${ n } visible streaks` );
    assert( bad <= n * 0.005, `${ mode }: ${ bad }/${ n } streaks differ from the CPU mirror` );
  }
});

test( 'GPU streaks: detections match the plain nearest render and the CPU momentum mirror', () => {
  const { det, state } = streakFrame();
  const plain = streakFrame( 1, false ).px;
  const el = state.element;
  const slots = ORBITALS.filter(( o, i ) => el.occupancy[ i ] > 0 );
  const atomToView = qToMat3( STREAK_Q );
  assert( det && det.w === 256 && det.h === 256, 'detection textures' );
  let n = 0, colorBad = 0, hasBad = 0, hBad = 0, worst = 0;
  for( let y = 0; y < 256; y++ ) for( let x = 0; x < 256; x++ ) {
    const i = 4 * ( y * 256 + x ), { rgb, has, h, slot } = detAt( det, i );
    if( rgb.some(( v, c ) => v !== plain[ i + c ])) colorBad++;
    if( has !== ( plain[ i ] + plain[ i + 1 ] + plain[ i + 2 ] > 0 )) hasBad++;
    if( has !== slot >= 0 ) hasBad++;
    if( !has ) continue;
    n++;
    const want = streakHalf( TABLES, slots[ slot ], [ x, y, state.seed ], atomToView, STREAK_LEN, STREAK_R );
    const err = Math.hypot( h[ 0 ] - want[ 0 ], h[ 1 ] - want[ 1 ]);
    worst = Math.max( worst, err );
    if( err > 0.01 + 2e-3 * Math.hypot( ...want )) hBad++;
  }
  assert( n > 2000, `only ${ n } detections` );
  assert( colorBad === 0, `${ colorBad } pixels differ in color from the plain render` );
  assert( hasBad === 0, `${ hasBad } pixels disagree on having a detection` );
  assert( hBad <= n * 0.002, `${ hBad }/${ n } streaks differ from the CPU mirror (worst ${ worst.toFixed( 3 )} px)` );
});

test( 'GPU streaks: the streak pass is the nearest covering segment (CPU gather), k = 1 and 2', () => {
  for( const k of [ 1, 2 ]) {
    const { px, det } = streakFrame( k );
    const W = det.w, H = det.h, R = STREAK_R;
    let bad = 0, streakPx = 0;
    for( let y = 0; y < H; y++ ) for( let x = 0; x < W; x++ ) {
      let best = -3e38, shown = 4 * ( y * W + x );
      for( let dy = -R; dy <= R; dy++ ) for( let dx = -R; dx <= R; dx++ ) {
        const nx = x + dx, ny = y + dy;
        if( nx < 0 || ny < 0 || nx >= W || ny >= H ) continue;
        const j = 4 * ( ny * W + nx ), { has, h: [ hx, hy ], depth } = detAt( det, j );
        if( !has ) continue;
        const ox = -dx, oy = -dy, hh = hx * hx + hy * hy;
        const s = hh > 0 ? Math.min( 1, Math.max( -1, ( ox * hx + oy * hy ) / hh )) : 0;
        const ex = ox - s * hx, ey = oy - s * hy;
        if( ex * ex + ey * ey >= 0.25 ) continue;
        if( depth > best ) { best = depth; shown = j; }
      }
      if( shown !== 4 * ( y * W + x )) streakPx++;
      // canvas pixel (blit by k): bottom-left device pixel of the block
      const i = 4 * (( y * k ) * 256 + x * k );
      if( y * k >= 256 || x * k >= 256 ) continue;
      if( detAt( det, shown ).rgb.some(( v, ch ) => v !== px[ i + ch ])) bad++;
    }
    assert( streakPx > 500, `k=${ k }: streaks changed only ${ streakPx } pixels` );
    assert( bad <= W * H * 0.001, `k=${ k }: ${ bad } pixels differ from the CPU gather` );
  }
});

test( 'GPU streaks without float render targets: canStreak is false and the frame is the plain nearest one', () => {
  const canvas = document.createElement( 'canvas' );
  canvas.width = 256; canvas.height = 256;
  const getContext = canvas.getContext.bind( canvas );
  canvas.getContext = ( ...args ) => {                 // a WebGL2 without EXT_color_buffer_float
    const gl = getContext( ...args ), getExtension = gl.getExtension.bind( gl );
    gl.getExtension = name => ( name === 'EXT_color_buffer_float' ? null : getExtension( name ));
    return gl;
  };
  const r = createRenderer( canvas, TABLES );
  assert( r.canStreak === false, 'canStreak' );
  const state = {
    element: ELEMENTS[ 7 ], orientation: STREAK_Q, zoom: 1, seed: 5, density: 0.5, equalize: false, kMax: 4,
    gamma: 0.5, mode: 'dark', visible: ORBITALS.map(() => true ), fixedScale: false, cut: false,
    color: 'nearest', streaks: 'local', fog: 0,
  };
  r.render( state );
  const px = new Uint8Array( 256 * 256 * 4 );
  r.gl.readPixels( 0, 0, 256, 256, r.gl.RGBA, r.gl.UNSIGNED_BYTE, px );
  assert( r.readStreakTargets() === null, 'no streak targets' );
  r.gl.getExtension( 'WEBGL_lose_context' )?.loseContext();
  const plain = streakFrame( 1, false ).px;
  assert( px.every(( v, i ) => v === plain[ i ]), 'differs from the plain nearest render' );
});

test( 'momentum button: disabled, and its tooltip says why, without float render targets or under X-ray', () => {
  const m = COMMANDS.find( c => c.button === 'v-momentum' );
  const no = { canStreak: false, color: 'nearest', streaks: false };
  const xray = { canStreak: true, color: 'blend', streaks: false };
  const on = { canStreak: true, color: 'nearest', streaks: 'local' };
  assert( m.disabled( no ) && /EXT_color_buffer_float/.test( m.tip( no )), m.tip( no ));
  assert( m.disabled( xray ) && /X-ray OFF/.test( m.tip( xray )), m.tip( xray ));
  assert( !m.disabled( on ) && /Momentum lines: on/.test( m.tip( on )), m.tip( on ));
});

await testAsync( 'app: Momentum follows the URL, needs nearest color, m toggles off/local', async () => {
  const f = await loadApp( 'z=5&paused=1&spin=0&streaks=local' );
  const app = f.contentWindow.orbitalsApp, q = sel => f.contentDocument.querySelector( sel ), st = app.state;
  assert( st.streaks === 'local' && q( '#v-momentum' ).getAttribute( 'aria-pressed' ) === 'true', 'on from the URL' );
  const key = k => f.contentWindow.dispatchEvent( new f.contentWindow.KeyboardEvent( 'keydown', { key: k }));
  q( '#v-xray' ).click();
  assert( q( '#v-momentum' ).disabled && q( '#v-momentum' ).getAttribute( 'aria-pressed' ) === 'false', 'X-ray disables it' );
  key( 'm' );
  assert( st.streaks === false, 'm: local -> off' );
  key( 'm' );
  assert( st.streaks === 'local' && st.color === 'nearest' && !q( '#v-momentum' ).disabled, 'm: off -> local, back to nearest color' );
  f.remove();
});

await testAsync( 'print page: momentum lines and depth fog carried in the URL and named in the caption', async () => {
  const f = await loadFrame( '../print.html?z=5&seed=7&paper=letter&grain=4&streaks=local&fog=0.5' );
  const cap = f.contentDocument.getElementById( 'caption' ).textContent;
  assert( cap.includes( 'momentum lines: local spread' ) && cap.includes( 'depth fog 0.5' ), `caption: ${ cap }` );
  f.remove();
});

test( 'GPU depth fog: each detection dims by its depth (whole and cut), hue kept, nothing else changes', () => {
  const el = ELEMENTS[ 9 ];                                        // Ne
  const r = viewGeometry( el, 256, 256, 1 ).radius;
  for( const cut of [ false, true ]) {
    const opts = { color: 'nearest', streaks: 'local', seed: 3, q: STREAK_Q, density: 0.5, cut, withDetections: true };
    const off = renderFrame( 10, opts ).det, on = renderFrame( 10, { ...opts, fog: 0.8 }).det;
    let n = 0, bad = 0, dimmed = 0;
    for( let i = 0; i < on.streak.length; i += 4 ) {
      const a = detAt( on, i ), b = detAt( off, i );
      assert([ 0, 1, 2, 3 ].every( c => on.streak[ i + c ] === off.streak[ i + c ]), 'detections, depths and streaks unchanged' );
      if( !a.has ) { assert( a.rgb.every(( v, c ) => v === b.rgb[ c ]), 'background unchanged' ); continue; }
      n++;
      const front = cut ? 0 : r;
      const dist = Math.min( 1, Math.max( 0, ( front - a.depth ) / ( front + r )));
      const fog = Math.exp( -(( 3 * 0.8 * dist ) ** 2 ));
      for( let c = 0; c < 3; c++ ) {
        if( Math.abs( a.rgb[ c ] - b.rgb[ c ] * fog ) > 1.01 ) bad++;
      }
      if( fog < 0.9 ) dimmed++;
    }
    assert( n > 2000, `cut=${ cut }: only ${ n } detections` );
    // Gaussian fog leaves the front nearly clear; with the cut-away most
    // detections lie just behind the plane, so fewer are dimmed > 10%.
    assert( dimmed > n / ( cut ? 50 : 4 ), `cut=${ cut }: only ${ dimmed }/${ n } detections noticeably fogged` );
    assert( bad <= n * 0.003, `cut=${ cut }: ${ bad } channels off the depth factor` );
  }
});

await testAsync( 'app: Depth fog follows the URL, needs nearest color, f toggles', async () => {
  const f = await loadApp( 'z=5&paused=1&spin=0&fog=0.5' );
  const app = f.contentWindow.orbitalsApp, q = sel => f.contentDocument.querySelector( sel ), st = app.state;
  assert( st.fogOn && st.fogStrength === 0.5 && q( '#v-fog-cap' ).textContent === '0.50', 'strength from the URL' );
  const key = k => f.contentWindow.dispatchEvent( new f.contentWindow.KeyboardEvent( 'keydown', { key: k }));
  key( 'f' );
  assert( !st.fogOn && q( '#v-fog-cap' ).textContent === 'off', 'f: off' );
  q( '#v-xray' ).click();
  assert( q( '#v-fog-btn' ).disabled, 'X-ray disables it' );
  key( 'f' );
  assert( st.fogOn && st.color === 'nearest' && !q( '#v-fog-btn' ).disabled, 'f: on, back to nearest' );
  f.remove();
});

await testAsync( 'app: Expected follows the URL, e toggles, Momentum lines and the phase palette need it off', async () => {
  const f = await loadApp( 'z=5&paused=1&spin=0&expected=1' );
  const app = f.contentWindow.orbitalsApp, q = sel => f.contentDocument.querySelector( sel ), st = app.state;
  const key = k => f.contentWindow.dispatchEvent( new f.contentWindow.KeyboardEvent( 'keydown', { key: k }));
  assert( st.expected && q( '#v-expected' ).getAttribute( 'aria-pressed' ) === 'true', 'on from the URL' );
  assert( q( '#v-momentum' ).disabled && /Expected OFF/.test( q( '#v-momentum' ).title ), 'Momentum disabled, says why' );
  if( st.canStreak !== false ) {
    key( 'm' );
    assert( !st.expected && st.streaks === 'local', 'm: Expected off, lines on' );
    key( 'e' );
    assert( st.expected && !st.streaks, 'e: Expected on, lines off' );
  }
  app.setScheme( 'momentum' );
  assert( st.expected && st.color === 'nearest', 'the momentum palette keeps Expected on' );
  app.setScheme( 'phase' );
  assert( !st.expected && st.color === 'nearest', 'the phase palette turns Expected off' );
  app.setScheme( 'shape' );
  key( 'e' );
  assert( st.expected, 'e: on' );
  q( '#v-expected' ).click();
  assert( !st.expected && q( '#v-expected' ).getAttribute( 'aria-pressed' ) === 'false', 'click: off' );
  f.remove();
});

await testAsync( 'app: Auto resolution renders Expected at half, an explicit Full at full', async () => {
  const f = await loadApp( 'z=26&paused=1&spin=0&expected=1' );
  const app = f.contentWindow.orbitalsApp, st = app.state;
  assert( st.resMode === 'auto' && app.renderScale() === 2, `Auto + Expected: half (${ app.renderScale()})` );
  app.setResMode( 'full' );
  assert( app.renderScale() === 1, 'Full: full' );
  app.setResMode( 'auto' );
  assert( app.renderScale() === 2, 'Auto again: half' );
  app.setExpected( false );
  assert( app.renderScale() === 1, 'Expected off: full' );
  f.remove();
});

await testAsync( 'app: the Resolution button cycles Auto, Full, Half, Quarter; res=quarter in the URL', async () => {
  let f = await loadApp( 'z=26&paused=1&spin=0' );
  let app = f.contentWindow.orbitalsApp;
  const res = f.contentDocument.querySelector( '#v-res' ), seen = [];
  for( let i = 0; i < 4; i++ ) {
    res.click();
    // (in Auto the frame loop sets the icon, from what it draws)
    seen.push( `${ app.state.resMode }:${ app.renderScale()}` + ( app.state.resMode === 'auto' ? '' : `:${ res.dataset.k }` ));
  }
  assert( seen.join( ' ' ) === 'full:1:1 half:2:2 quarter:4:4 auto:1', seen.join( ' ' ));
  f.remove();
  f = await loadApp( 'z=26&paused=1&spin=0&res=quarter' );
  app = f.contentWindow.orbitalsApp;
  assert( app.state.resMode === 'quarter' && app.renderScale() === 4, `res=quarter: ${ app.renderScale()}` );
  f.remove();
});

test( 'color schemes: per-orbital hue and chroma', () => {
  const fe = ELEMENTS[ 25 ];
  for( const o of ORBITALS ) {
    const shape = orbitalColor( o, fe );
    assert( shape.hue === o.hue && shape.chroma === orbitalChroma( o, fe ), `${ o.id }: shape is the default` );
    assert( orbitalColor( o, fe, 'gray' ).chroma === 0, `${ o.id }: gray has no chroma` );
    const sub = orbitalColor( o, fe, 'subshell' );
    assert( sub.hue === L_HUE[ o.l ], `${ o.id }: subshell hue by l` );
    const sh = orbitalColor( o, fe, 'shell' );
    const [ r, g, b ] = [ 1, 3, 5 ].map( i => parseInt( SHELL_COLORS[ o.n ].slice( i, i + 2 ), 16 ));
    assert( sh.chroma === 1, `${ o.id }: shell full chroma` );
    // The chart color's hue: its strongest channel stays strongest.
    const max = Math.max( r, g, b );
    const pure = hsv2rgbRef( sh.hue / 360, 1, 1 ).map( v => Math.round( v * 255 ));
    assert( pure[[ r, g, b ].indexOf( max )] === 255, `${ o.id }: shell hue of ${ SHELL_COLORS[ o.n ]}` );
  }
  // Subshell: inner shells paler (s included); valence vivid.
  assert( orbitalColor( ORBITALS[ orbitalIndex( '1s' )], fe, 'subshell' ).chroma < 1, '1s pale in Fe' );
  assert( orbitalColor( ORBITALS[ orbitalIndex( '4s' )], fe, 'subshell' ).chroma === 1, '4s vivid in Fe' );
});
function hsv2rgbRef( h, s, v ) {
  const f = n => { const k = ( n + h * 6 ) % 6; return v - v * s * Math.max( 0, Math.min( k, 4 - k, 1 )); };
  return [ f( 5 ), f( 3 ), f( 1 )];
}

test( 'GPU color schemes: same brightness per pixel, gray is neutral, white the dual', () => {
  for( const color of [ 'blend', 'nearest' ]) {
    for( const mode of [ 'dark', 'white' ]) {
      const opts = { color, mode, seed: 5, density: 0.5 };
      const frames = Object.fromEntries( COLOR_SCHEMES.map( sc => [ sc, renderFrame( 26, { ...opts, scheme: sc })]));
      const def = renderFrame( 26, opts );
      assert( def.every(( v, i ) => v === frames.shape[ i ]), `${ color }/${ mode }: default is shape` );
      let lit = 0, badV = 0, badGray = 0;
      // Dark: HSV value = max channel; white: 1 - value = min channel.
      const val = ( px, i ) => mode === 'dark' ? Math.max( px[ i ], px[ i + 1 ], px[ i + 2 ]) : Math.min( px[ i ], px[ i + 1 ], px[ i + 2 ]);
      for( let i = 0; i < def.length; i += 4 ) {
        const v = val( frames.shape, i );
        if( v !== ( mode === 'dark' ? 0 : 255 )) lit++;
        for( const sc of COLOR_SCHEMES ) if( Math.abs( val( frames[ sc ], i ) - v ) > 1 ) badV++;
        const g = frames.gray;
        if( Math.abs( g[ i ] - g[ i + 1 ]) > 1 || Math.abs( g[ i ] - g[ i + 2 ]) > 1 ) badGray++;
      }
      assert( lit > 3000, `${ color }/${ mode }: only ${ lit } lit pixels` );
      assert( badV === 0, `${ color }/${ mode }: ${ badV } pixels change brightness with the scheme` );
      assert( badGray === 0, `${ color }/${ mode }: ${ badGray } gray pixels with color` );
    }
  }
});

test( 'palettes: core/valence per orbital; sign of psi and local momentum (CPU)', () => {
  const fe = ELEMENTS[ 25 ];
  const P = id => ORBITALS[ orbitalIndex( id )];
  near( orbitalColor( P( '3d' + 'xy' ), fe, 'valence' ).hue, PALETTE_COLORS.valence.valence[ 0 ], 0, '3d valence in Fe' );
  near( orbitalColor( P( '2s' ), fe, 'valence' ).hue, PALETTE_COLORS.valence.core[ 0 ], 0, '2s core in Fe' );
  // 2s: + inside its radial node (u = 1 in scaled units), - outside.
  assert( psiSign( P( '2s' ), [ 0, 0, 0.5 ]) === 1 && psiSign( P( '2s' ), [ 0, 0, 2 ]) === -1, '2s radial node' );
  // 2p_x: sign of x; 3p_x: also flips across its radial node (u = 2).
  assert( psiSign( P( '2px' ), [ 1, 0.3, 0 ]) === 1 && psiSign( P( '2px' ), [ -1, 0.3, 0 ]) === -1, '2px sign of x' );
  assert( psiSign( P( '3px' ), [ 1, 0, 0 ]) === -psiSign( P( '3px' ), [ 3, 0, 0 ]), '3px radial node' );
  // 1s: T = (I - rr) / (2u), trace 1/u, so p = kappa / sqrt(u).
  for( const u of [ 0.25, 1, 4 ]) near( localMomentum( P( '1s' ), [ 0, u, 0 ], 3 ), 3 / Math.sqrt( u ), 1e-9, `1s p at u=${ u }` );
  const [ lo, hi ] = momentumRange([ fe ]);
  near( hi, Math.log( 2 * fe.zeff[ orbitalIndex( '1s' )]), 1e-12, 'fast end: twice the 1s kappa' );
  assert( lo < Math.log( fe.zeff[ orbitalIndex( '4s' )] / 4 ) + 1e-9, 'slow end below the 4s kappa' );
});

test( 'point palettes: phase needs nearest without Expected; momentum anything but X-ray without Expected', () => {
  const at = ( color, expected ) => ({ color, expected });
  assert( schemeBlockers( 'phase', at( 'nearest', false )).length === 0, 'phase: nearest' );
  assert( schemeBlockers( 'phase', at( 'blend', true )).join() === 'X-ray,Expected', 'phase: X-ray and Expected' );
  assert( schemeBlockers( 'phase', at( 'nearest', true )).join() === 'Expected', 'phase: Expected' );
  for( const [ color, expected ] of [[ 'nearest', false ], [ 'nearest', true ], [ 'blend', true ]]) {
    assert( schemeBlockers( 'momentum', at( color, expected )).length === 0, `momentum: ${ color } ${ expected }` );
  }
  assert( schemeBlockers( 'momentum', at( 'blend', false )).join() === 'X-ray', 'momentum: noisy X-ray' );
  assert( schemeBlockers( 'shell', at( 'blend', false )).length === 0, 'orbital palettes: anywhere' );
});

test( 'GPU phase and momentum palettes match the CPU mirror at each detection', () => {
  for( const [ z, scheme ] of [[ 10, 'phase' ], [ 18, 'phase' ], [ 18, 'momentum' ]]) {
    const { det, state } = renderFrame( z, { color: 'nearest', streaks: 'local', scheme, seed: 5, q: STREAK_Q,
      density: 0.5, withDetections: true });
    const el = state.element;
    const slotIdx = ORBITALS.map(( o, i ) => i ).filter( i => el.occupancy[ i ] > 0 );
    const viewToAtomM = viewToAtom( STREAK_Q );
    const geo = viewGeometry( el, 256, 256, 1 );
    const d = mat3MulVec( viewToAtomM, [ 0, 0, 1 ]);
    const [ lo, hi ] = momentumRange([ el ]);
    let n = 0, bad = 0, minus = 0, judged = 0;
    for( let y = 0; y < 256; y++ ) for( let x = 0; x < 256; x++ ) {
      const { has, rgb, depth, slot } = detAt( det, 4 * ( y * 256 + x ));
      if( !has ) continue;
      if( Math.max( ...rgb ) < 40 ) continue;                      // too dim to judge the hue
      n++;
      const oi = slotIdx[ slot ], o = ORBITALS[ oi ], kappa = el.zeff[ oi ] / o.n;
      const xy = [(( x + 0.5 ) / 128 - 1 ) * geo.halfExtent[ 0 ], (( y + 0.5 ) / 128 - 1 ) * geo.halfExtent[ 1 ]];
      const p = mat3MulVec( viewToAtomM, [ xy[ 0 ], xy[ 1 ], 0 ]);
      const X = [ 0, 1, 2 ].map( c => kappa * ( p[ c ] + depth * d[ c ]));
      const warm = rgb[ 0 ] > rgb[ 2 ];                             // red/amber vs blue
      if( scheme === 'phase' ) {
        const sgn = psiSign( o, X );
        if( sgn < 0 ) minus++;
        judged++;
        if( warm !== ( sgn > 0 )) bad++;
      } else {
        const t = ( Math.log( localMomentum( o, X, kappa )) - lo ) / ( hi - lo );
        if( Math.abs( t - 0.5 ) < 0.05 ) continue;                 // near neutral
        judged++;
        if( warm !== ( t > 0.5 )) bad++;
      }
    }
    assert( n > 2000, `${ scheme } Z=${ z }: only ${ n } detections` );
    if( scheme === 'phase' ) assert( minus > n / 10 && minus < 0.9 * n, `${ scheme } Z=${ z }: ${ minus }/${ n } negative` );
    assert( judged > n / 2, `${ scheme } Z=${ z }: only ${ judged }/${ n } judged` );
    assert( bad <= judged * 0.005, `${ scheme } Z=${ z }: ${ bad }/${ judged } colors differ from the CPU mirror` );
  }
});

// The momentum palette position (0 slow, 1 fast) of ln p in range
// [ lo, hi ] (momentumRange), as momentumT() in the shader.
const paletteT = ( lnp, [ lo, hi ]) => Math.min( 1, Math.max( 0, ( lnp - lo ) / ( hi - lo )));

// The momentum palette position a dark-theme pixel shows. The palette's two
// hues are opposite, so a pixel's chroma is its total times (1 - 2 t) toward
// slow: its purity is |1 - 2 t|, and its hue says which side of neutral.
function pixelMomentumT( px, i ) {
  const rgb = [ px[ i ], px[ i + 1 ], px[ i + 2 ]];
  const max = Math.max( ...rgb ), purity = ( max - Math.min( ...rgb )) / max;
  return rgb[ 2 ] > rgb[ 0 ] ? ( 1 - purity ) / 2 : ( 1 + purity ) / 2;
}

// Render one 256 x 256 frame of element z; the pixels and the geometry
// (halfExtent, gains).
function renderWithGeometry( z, opts ) {
  const canvas = document.createElement( 'canvas' );
  canvas.width = 256; canvas.height = 256;
  const r = createRenderer( canvas, TABLES );
  const state = frameState( z, opts );
  const geo = r.render( state, 1 );
  const px = new Uint8Array( 256 * 256 * 4 );
  r.gl.readPixels( 0, 0, 256, 256, r.gl.RGBA, r.gl.UNSIGNED_BYTE, px );
  r.gl.getExtension( 'WEBGL_lose_context' )?.loseContext();
  return { px, geo, state };
}

// Bright pixels on a coarse grid of a frame (the CPU mirrors are slow), each
// with its ray: p (atom frame, Bohr) and d.
function sampleRays( px, geo, q, step = 12 ) {
  const R = viewToAtom( q ), d = mat3MulVec( R, [ 0, 0, 1 ]), out = [];
  for( let y = 4; y < 256; y += step ) for( let x = 4; x < 256; x += step ) {
    const i = 4 * ( y * 256 + x );
    if( Math.max( px[ i ], px[ i + 1 ], px[ i + 2 ]) < 100 ) continue;     // too dim for the purity in 8 bits
    const xy = [(( x + 0.5 ) / 128 - 1 ) * geo.halfExtent[ 0 ], (( y + 0.5 ) / 128 - 1 ) * geo.halfExtent[ 1 ]];
    out.push({ i, p: mat3MulVec( R, [ xy[ 0 ], xy[ 1 ], 0 ]), d });
  }
  return out;
}

test( 'GPU momentum palette, X-ray + Expected: each pixel is the RMS momentum of its line of sight', () => {
  const { slow, fast } = PALETTE_COLORS.momentum;
  near(( fast[ 0 ] - slow[ 0 ] + 360 ) % 360, 180, 0, 'the palette\'s hues are opposite (pixelMomentumT)' );
  for( const [ z, cut ] of [[ 1, false ], [ 18, true ], [ 26, false ]]) {
    const { px, geo, state } = renderWithGeometry( z, { color: 'blend', expected: true, scheme: 'momentum',
      q: STREAK_Q, cut, density: 1 });
    const el = state.element, range = momentumRange([ el ]);
    let n = 0, worst = 0;
    for( const { i, p, d } of sampleRays( px, geo, STREAK_Q )) {
      // electrons on the line of sight, and the sum of their p^2
      let N = 0, K = 0;
      ORBITALS.forEach(( o, oi ) => {
        if( !( el.occupancy[ oi ] > 0 )) return;
        const kappa = el.zeff[ oi ] / o.n, Pk = p.map( c => kappa * c );
        const e = el.occupancy[ oi ] * kappa * kappa * Math.max( columnRef( TABLES, o, Pk, d, cut ? -1 : 0 ), 0 );
        N += e;
        K += e * kappa * kappa * columnSpread( TABLES, o, Pk, d, cut );
      });
      const want = N > 0 && K > 0 ? paletteT( 0.5 * Math.log( K / N ), range ) : 0;
      worst = Math.max( worst, Math.abs( pixelMomentumT( px, i ) - want ));
      n++;
    }
    assert( n > 50, `Z=${ z }: only ${ n } pixels` );
    assert( worst < 0.02, `Z=${ z }${ cut ? ' cut' : '' }: worst |t - CPU| ${ worst.toFixed( 4 )} over ${ n } pixels` );
  }
});

test( 'GPU momentum palette, nearest + Expected: the expected color of the nearest detection', () => {
  for( const z of [ 1, 10 ]) {
    const { px, geo, state } = renderWithGeometry( z, { color: 'nearest', expected: true, scheme: 'momentum',
      q: STREAK_Q, density: 1 });
    const el = state.element, range = momentumRange([ el ]);
    const tone = lambda => {
      const shown = lambda > 1e-4 ? lambda / ( 1 - Math.exp( -lambda )) : 1 + 0.5 * lambda;
      return Math.min( 1, Math.pow( shown / state.kMax, state.gamma ));
    };
    let n = 0, worst = 0;
    for( const { i, p, d } of sampleRays( px, geo, STREAK_Q )) {
      const items = [];
      ORBITALS.forEach(( o, oi ) => {
        if( !( el.occupancy[ oi ] > 0 )) return;
        const kappa = el.zeff[ oi ] / o.n;
        const colRef = columnRef( TABLES, o, p.map( c => kappa * c ), d );
        items.push({ orbital: o, kappa, lambda: el.occupancy[ oi ] * kappa * kappa * colRef * geo.gains[ oi ] });
      });
      const { weights, values } = expectedNearestWeights( TABLES, items, p, d, false, EXPECTED_STEPS,
        ( j, X ) => paletteT( Math.log( localMomentum( items[ j ].orbital, X, items[ j ].kappa )), range ));
      // each orbital counts with its tone: t is the tone-weighted mean
      let tw = 0, tv = 0;
      items.forEach(( it, j ) => {
        tw += tone( it.lambda ) * weights[ j ];
        tv += tone( it.lambda ) * values[ j ];
      });
      worst = Math.max( worst, Math.abs( pixelMomentumT( px, i ) - tv / tw ));
      n++;
    }
    assert( n > 50, `Z=${ z }: only ${ n } pixels` );
    assert( worst < 0.02, `Z=${ z }: worst |t - CPU| ${ worst.toFixed( 4 )} over ${ n } pixels` );
  }
});

await testAsync( 'app: Palette follows the URL; nearest-only palettes turn X-ray off; carried to print', async () => {
  const f = await loadApp( 'z=26&paused=1&spin=0&scheme=shell' );
  const app = f.contentWindow.orbitalsApp, q = sel => f.contentDocument.querySelector( sel ), st = app.state;
  assert( st.scheme === 'shell' && q( '#v-palette' ).getAttribute( 'aria-label' ) === 'Palette: Shell', 'from the URL' );
  q( '#v-xray' ).click();
  q( '#v-palette' ).click();
  q( '#v-palpop [data-scheme=phase]' ).click();
  assert( st.scheme === 'phase' && st.color === 'nearest', 'phase switches X-ray off' );
  q( '#v-xray' ).click();
  assert( /With X-ray on, Shape is drawn/.test( q( '#v-palette' ).title ), 'X-ray back on: the button says Shape is drawn' );
  // Momentum: under X-ray it needs Expected, and keeps both.
  app.setExpected( true );
  app.setScheme( 'momentum' );
  assert( st.color !== 'nearest' && st.expected, 'momentum under X-ray + Expected keeps both' );
  assert( !/Shape is drawn/.test( q( '#v-palette' ).title ), 'and is drawn' );
  app.setExpected( false );
  assert( /With X-ray on, Shape is drawn/.test( q( '#v-palette' ).title ), 'noisy X-ray: Shape is drawn' );
  app.setScheme( 'momentum' );
  assert( st.color === 'nearest' && !st.expected, 'picking it there turns X-ray off' );
  f.remove();
  const p = await loadFrame( '../print.html?z=26&seed=7&paper=letter&grain=4&scheme=subshell' );
  const cap = p.contentDocument.getElementById( 'caption' ).textContent;
  assert( cap.includes( 'palette: subshell (s p d f)' ), `caption: ${ cap }` );
  p.remove();
  const m = await loadFrame( '../print.html?z=26&seed=7&paper=letter&grain=4&scheme=momentum&color=blend&expected=1' );
  const mcap = m.contentDocument.getElementById( 'caption' ).textContent;
  assert( mcap.includes( 'RMS momentum along each line of sight' ), `caption: ${ mcap }` );
  m.remove();
});

// ------------------------------------------------------------ orbital controls on the view
async function loadApp( query, size = 'width:1400px;height:1000px' ) {
  const f = document.createElement( 'iframe' );
  f.style.cssText = `position:absolute;left:-10000px;${ size }`;
  f.src = `../index.html?${ query }`;
  document.body.append( f );
  const t0 = performance.now();
  while( !f.contentDocument?.querySelector( '#vorbs button[data-key]' )) {
    if( performance.now() - t0 > 60000 ) throw new Error( 'app did not load' );
    await new Promise( r => setTimeout( r, 50 ));
  }
  return f;
}
const sleep = ms => new Promise( r => setTimeout( r, ms ));

// Wait until cond() holds: for what the app draws. Under
// --virtual-time-budget the timers run in virtual time, which skips ahead
// whenever the page only waits, while frames come in real time, so this can
// time out with no frame drawn (AGENTS.md, Pitfalls; tests/frames.py runs
// in real time for that reason). Asking for frames meanwhile helps.
async function untilDrawn( cond, what, probe = () => '', ms = 30000 ) {
  const t0 = performance.now();
  let waiting = true;
  const animate = () => { if( waiting ) requestAnimationFrame( animate ); };
  animate();
  try {
    while( !cond()) {
      if( performance.now() - t0 > ms ) throw new Error( `timed out: ${ what } (${ probe()})` );
      await sleep( 50 );
    }
  } finally { waiting = false; }
}

await testAsync( 'app: orbital chips solo, step up, add (shift), keys', async () => {
  const f = await loadApp( 'z=26&paused=1&spin=0' );
  const app = f.contentWindow.orbitalsApp, q = sel => f.contentDocument.querySelector( sel );
  const shown = () => app.state.visible.flatMap(( v, i ) => ( v && EL( 'Fe' ).occupancy[ i ] ? [ ORBITALS[ i ].id ] : [])).join( ' ' );
  assert( q( '#vorbs .vo-list' ).textContent === '[Ar]3d64s2', `Fe: ${ q( '#vorbs .vo-list' ).textContent }` );
  assert( q( '#vorbs [data-act=all]' ).getAttribute( 'aria-pressed' ) === 'true', 'All pressed at start' );
  q( '#vorbs [data-key="3d"]' ).click();
  assert( shown() === '3dxy 3dyz 3dxz 3dx2-y2 3dz2', `3d: ${ shown()}` );
  assert( !q( '#vorbs [data-fan="3d"]' ).hidden && q( '#vorbs [data-key="3d"]' ).getAttribute( 'aria-pressed' ) === 'true', 'fan open, pressed' );
  // Valence and All sit under the chips; the stack opens right on the chip row.
  const rect = sel => q( sel ).getBoundingClientRect();
  assert( rect( '#vorbs .vo-presets' ).top >= rect( '#vorbs .vo-list' ).bottom, 'Valence and All under the chips' );
  assert( Math.abs( rect( '#vorbs [data-fan="3d"]' ).bottom + 4 - rect( '#vorbs .vo-list' ).top ) <= 6,
    `the 3d fan sits on the chips (${ rect( '#vorbs [data-fan="3d"]' ).bottom } vs ${ rect( '#vorbs .vo-list' ).top })` );
  assert( q( '#vorbs [data-key="4s"]' ).dataset.shown === 'none' && q( '#vorbs [data-key=valence]' ).dataset.shown === 'some', 'states' );
  assert( q( '#vorbs [data-key="3dz2"]' ).title.length > 0 && !q( '#vorbs [data-key="3dz2"]' ).disabled, 'z2 enabled' );
  q( '#vorbs [data-key="3d"]' ).click();
  assert( app.orbPick === null && q( '#vorbs [data-fan="3d"]' ).hidden, 'again: all, fan closed' );
  q( '#vorbs [data-key="3d"]' ).click();
  q( '#vorbs [data-key="4s"]' ).dispatchEvent( new f.contentWindow.MouseEvent( 'click', { bubbles: true, shiftKey: true }));
  assert( shown() === '4s 3dxy 3dyz 3dxz 3dx2-y2 3dz2', `shift adds 4s: ${ shown()}` );
  const key = k => f.contentWindow.dispatchEvent( new f.contentWindow.KeyboardEvent( 'keydown', { key: k }));
  key( 'a' );
  assert( app.orbPick === null && app.state.visible.every( Boolean ), 'a: all' );
  key( 'v' );
  assert( q( '#vorbs [data-key=valence]' ).getAttribute( 'aria-pressed' ) === 'true' && shown() === '4s 3dxy 3dyz 3dxz 3dx2-y2 3dz2', 'v: valence' );
  f.remove();
});

await testAsync( 'app: hovering previews without changing what is shown; holding unfolds', async () => {
  const f = await loadApp( 'z=26&paused=1&spin=0' );
  const app = f.contentWindow.orbitalsApp, q = sel => f.contentDocument.querySelector( sel );
  const W = f.contentWindow;
  const over = ( el, type ) => el.dispatchEvent( new W.PointerEvent( type, { bubbles: true, pointerType: 'mouse' }));
  over( q( '#vorbs [data-key="3d"]' ), 'pointerover' );
  await sleep( 300 );
  assert( app.state.preview && app.state.preview.filter( Boolean ).length === 5, 'preview: 3d' );
  assert( app.state.visible.every( Boolean ) && app.orbPick === null, 'nothing changed' );
  await sleep( 500 );
  assert( !q( '#vorbs [data-fan="3d"]' ).hidden, 'held: fan open' );
  over( q( '#vorbs [data-key="3d"]' ), 'pointerout' );
  await sleep( 500 );
  assert( app.state.preview === null && q( '#vorbs [data-fan="3d"]' ).hidden, 'left: no preview, fan folded' );
  // Holding on a core opens its menu above; the core's chip does not move.
  const ar = q( '#vorbs .vo-list [data-key="core:Ar"]' );
  const before = ar.getBoundingClientRect();
  over( ar, 'pointerover' );
  await sleep( 800 );
  const after = ar.getBoundingClientRect();
  assert( !q( '#vorbs [data-menu=Ar]' ).hidden && q( '#vorbs [data-menu=Ne]' ).hidden, '[Ar] menu open' );
  assert( before.x === after.x && before.y === after.y, `the chip stays: ${ before.x },${ before.y } -> ${ after.x },${ after.y }` );
  // ...and its [Ne] opens the next menu above, keeping [Ar]'s open.
  over( ar, 'pointerout' );
  over( q( '#vorbs [data-menu=Ar] [data-key="core:Ne"]' ), 'pointerover' );
  await sleep( 800 );
  assert( !q( '#vorbs [data-menu=Ar]' ).hidden && !q( '#vorbs [data-menu=Ne]' ).hidden, '[Ne] menu above [Ar]' );
  f.remove();
});

await testAsync( 'app: compare shows the union of chips with counts for both atoms', async () => {
  const f = await loadApp( 'z=26&z2=36&paused=1&spin=0' );
  const q = sel => f.contentDocument.querySelector( sel );
  assert( q( '#vorbs [data-key="4p"]' ).textContent.startsWith( '4p–|6' ) && q( '#vorbs [data-key="3d"]' ).textContent.startsWith( '3d6|10' ),
    `${ q( '#vorbs [data-key="4p"]' ).textContent } ${ q( '#vorbs [data-key="3d"]' ).textContent }` );
  q( '#vorbs [data-key="3d"]' ).click();
  const pips = q( '#vorbs [data-key="3dz2"] .vo-pips' ).innerHTML;
  assert( pips === '↑<br>↑↓', `z2 pips Fe / Kr: ${ pips }` );
  f.remove();
});

await testAsync( 'app: Exposure and Tone open their sliders above them (hover, click pins, one at a time)', async () => {
  const f = await loadApp( 'z=26&paused=1&spin=0' );
  const app = f.contentWindow.orbitalsApp, q = sel => f.contentDocument.querySelector( sel );
  const W = f.contentWindow;
  const pe = ( el, type ) => el.dispatchEvent( new W.PointerEvent( type, { pointerType: 'mouse' }));
  assert( q( '#v-exposure-pop' ).hidden && q( '#v-exposure-cap' ).textContent === '1.00', 'closed, value under the icon' );
  assert( q( '#v-gamma-cap' ).textContent === 'γ\u20090.50', `tone caption ${ q( '#v-gamma-cap' ).textContent }` );
  // Hover opens; leaving closes (not pinned).
  pe( q( '#v-exposure-wrap' ), 'pointerenter' );
  await sleep( 300 );
  assert( !q( '#v-exposure-pop' ).hidden && q( '#v-exposure-btn' ).getAttribute( 'aria-expanded' ) === 'true', 'hover opens' );
  pe( q( '#v-exposure-wrap' ), 'pointerleave' );
  await sleep( 600 );
  assert( q( '#v-exposure-pop' ).hidden, 'leaving closes' );
  // Click pins: leaving no longer closes; the slider sets the value.
  q( '#v-exposure-btn' ).click();
  pe( q( '#v-exposure-wrap' ), 'pointerleave' );
  await sleep( 600 );
  assert( !q( '#v-exposure-pop' ).hidden, 'pinned by a click' );
  const ex = q( '#v-exposure' );
  ex.value = '3';
  ex.dispatchEvent( new W.Event( 'input', { bubbles: true }));
  assert( app.state.density === 2 && q( '#v-exposure-cap' ).textContent === '2.00', `exposure ${ app.state.density }` );
  // Opening another closes it; a click elsewhere closes that.
  q( '#v-gamma-btn' ).click();
  assert( q( '#v-exposure-pop' ).hidden && !q( '#v-gamma-pop' ).hidden, 'one open at a time' );
  q( '#v-palette' ).click();
  assert( q( '#v-gamma-pop' ).hidden && !q( '#v-palpop' ).hidden, 'the palette row too' );
  q( '#v-palette' ).click();
  q( '#v-gamma-btn' ).click();
  q( '#v-gamma-btn' ).click();
  assert( q( '#v-gamma-pop' ).hidden, 'clicking the button again closes' );
  q( '#v-gamma-btn' ).click();
  q( '#view' ).dispatchEvent( new W.PointerEvent( 'pointerdown', { bubbles: true }));
  assert( q( '#v-gamma-pop' ).hidden, 'a click elsewhere closes' );
  // Double-click the name resets.
  q( '#v-exposure-btn' ).click();
  q( '#v-exposure-slider [data-reset]' ).dispatchEvent( new W.MouseEvent( 'dblclick', { bubbles: true }));
  assert( app.state.density === 1, 'double-click the name resets' );
  f.remove();
});

await testAsync( 'app: depth fog is a value button whose slider starts at Off; disabled under X-ray', async () => {
  const f = await loadApp( 'z=26&paused=1&spin=0' );
  const app = f.contentWindow.orbitalsApp, q = sel => f.contentDocument.querySelector( sel );
  const W = f.contentWindow, st = app.state;
  const slide = n => { q( '#v-fog' ).value = String( n ); q( '#v-fog' ).dispatchEvent( new W.Event( 'input', { bubbles: true })); };
  assert( !st.fogOn && q( '#v-fog-cap' ).textContent === 'off' && q( '#v-fog' ).value === '0', 'off by default' );
  q( '#v-fog-btn' ).click();
  slide( 11 );
  assert( st.fogOn && Math.abs( st.fogStrength - 0.6 ) < 1e-9 && q( '#v-fog-cap' ).textContent === '0.60', `fog ${ st.fogStrength }` );
  slide( 19 );
  assert( Math.abs( st.fogStrength - 1 ) < 1e-9, 'right end: 1.00' );
  slide( 0 );
  assert( !st.fogOn && Math.abs( st.fogStrength - 1 ) < 1e-9 && q( '#v-fog-cap' ).textContent === 'off', 'left end: off, strength kept' );
  app.setFog( true );
  assert( st.fogOn && q( '#v-fog' ).value === '19' && q( '#v-fog-cap' ).textContent === '1.00', 'f / back on: the last strength' );
  // The icon draws the curve: flat when off, falling when on.
  const yEnd = () => +q( '#v-fog-curve' ).getAttribute( 'd' ).split( ' ' ).pop();
  assert( yEnd() > 14, `strong fog falls to the bottom (${ yEnd()})` );
  app.setFog( false );
  assert( Math.abs( yEnd() - 3 ) < 1e-6, 'off is flat at full brightness' );
  // X-ray: disabled, closed, says why.
  app.setFog( true );
  assert( !q( '#v-fog-pop' ).hidden, 'still open' );
  app.setColor( 'blend' );
  assert( q( '#v-fog-btn' ).disabled && q( '#v-fog-pop' ).hidden && q( '#v-fog-btn' ).title.startsWith( 'Depth fog needs X-ray off' ), 'disabled under X-ray' );
  app.setColor( 'nearest' );
  assert( !q( '#v-fog-btn' ).disabled, 'enabled again' );
  // Double-click the name turns it off; reset too.
  q( '#v-fog-btn' ).click();
  q( '#v-fog-slider [data-reset]' ).dispatchEvent( new W.MouseEvent( 'dblclick', { bubbles: true }));
  assert( !st.fogOn, 'double-click the name: off' );
  app.setFog( true );
  q( '#v-reset' ).click();
  assert( !st.fogOn && st.fogStrength === 0.6, 'reset: off, default strength' );
  f.remove();
});

await testAsync( 'app: download and print in the tools dock, as s and p', async () => {
  const f = await loadApp( 'z=26&paused=1&spin=0' );
  const app = f.contentWindow.orbitalsApp, q = sel => f.contentDocument.querySelector( sel );
  let saved = 0, printed = 0;
  app.savePng = () => { saved++; };
  app.openPrintPage = () => { printed++; };
  q( '#v-save' ).click();
  q( '#v-print' ).click();
  for( const key of [ 's', 'p' ]) f.contentWindow.dispatchEvent( new f.contentWindow.KeyboardEvent( 'keydown', { key }));
  assert( saved === 2 && printed === 2, `saved ${ saved }, printed ${ printed }` );
  assert( q( '#v-print' ).title.includes( '(p)' ), 'print tooltip names p' );
  assert( q( '#v-save' ).title.includes( '(s)' ) && q( '#v-save' ).getAttribute( 'aria-label' ) === 'Save PNG', 'tooltip and label' );
  const row = [ ...q( '.vtransport' ).children ].map( b => b.id ).join( ' ' );
  assert( row === 'v-reset v-play v-step v-save v-print', row );
  assert( q( '#dock #vtools .vtransport' ) && q( '#vtools #rec-dot' ) && q( '#vtools #v-overlay' ) && q( '#vtools #ptable-toggle' ),
    'the tools live in the dock' );
  const dock = q( '#dock' ).getBoundingClientRect(), view = q( '#view' ).getBoundingClientRect();
  assert( dock.bottom <= view.top + 0.5, `the dock sits above the view (${ dock.bottom } vs ${ view.top })` );
  const toggle = q( '#ptable-toggle' );
  assert( toggle.textContent === ( app.tableCollapsed ? '▾' : '▴' ), `the table's toggle points the way it opens: ${ toggle.textContent }` );
  assert( !q( '#v-info' ), 'no ⓘ: the keys and the about card are in the eye\'s details' );
  f.remove();
});

await testAsync( 'app: the eye cycles shown, details, hidden (a clean picture); o does too', async () => {
  const f = await loadApp( 'z=26&paused=1&spin=0' );
  const app = f.contentWindow.orbitalsApp, q = sel => f.contentDocument.querySelector( sel );
  const shown = sel => getComputedStyle( q( sel )).display !== 'none';
  const labels = () => q( '#v-overlay' ).dataset.labels;
  assert( app.state.overlay && !app.state.details && labels() === 'shown', 'shown by default' );
  q( '#v-overlay' ).click();
  assert( app.state.overlay && app.state.details && labels() === 'details', 'then details' );
  q( '#v-overlay' ).click();
  assert( !app.state.overlay && !app.state.details && labels() === 'hidden', 'then hidden' );
  assert( !shown( '#vbar' ) && !shown( '#vorbs' ), 'the bar and orbital chips over the view hide' );
  assert( shown( '#vtools' ) && shown( '#v-overlay' ), 'the dock stays' );
  f.contentWindow.dispatchEvent( new f.contentWindow.KeyboardEvent( 'keydown', { key: 'o' }));
  assert( app.state.overlay && !app.state.details && shown( '#vbar' ) && shown( '#vorbs' ), 'o: back to shown' );
  f.remove();
  // Narrow: the strips below the view cover nothing and stay.
  const g = await loadApp( 'z=26&paused=1&spin=0&overlay=0', 'width:390px;height:844px' );
  const qg = sel => g.contentDocument.querySelector( sel );
  assert( !g.contentWindow.orbitalsApp.state.overlay && getComputedStyle( qg( '#vbar' )).display !== 'none' &&
    getComputedStyle( qg( '#vorbs' )).display !== 'none', 'narrow: strips stay with the eye off' );
  g.remove();
});

await testAsync( 'app: Equalize and Fixed scale toggles on the view', async () => {
  const f = await loadApp( 'z=26&paused=1&spin=0' );
  const app = f.contentWindow.orbitalsApp, q = sel => f.contentDocument.querySelector( sel );
  q( '#v-equalize' ).click();
  q( '#v-fixed' ).click();
  assert( app.state.equalize && app.state.fixedScale, 'both on' );
  assert( q( '#v-equalize' ).getAttribute( 'aria-pressed' ) === 'true' && q( '#v-fixed' ).getAttribute( 'aria-pressed' ) === 'true', 'pressed' );
  q( '#v-reset' ).click();
  assert( !app.state.equalize && !app.state.fixedScale && q( '#v-fixed' ).getAttribute( 'aria-pressed' ) === 'false', 'reset turns them off' );
  f.remove();
});

await testAsync( "app: the eye's details: key caps on their controls, the gestures, the about card", async () => {
  // Every key is on a control (its button, or cap), every other command a gesture; keys are unique.
  const all = COMMANDS.flatMap( c => c.keys ?? []);
  assert( new Set( all ).size === all.length, `duplicate keys: ${ all.join( ' ' )}` );
  for( const c of COMMANDS ) {
    assert( c.run || ( c.hint && !c.keys && !c.button ), `command without an action: ${ c.hint ?? c.button }` );
    assert( !c.keys || c.button || c.cap, `key ${ c.keys } shown on no control` );
  }
  assert( gestureHints().length === GESTURE_LINES, `the layout leaves room for ${ GESTURE_LINES } gesture lines` );

  // Let the browser settle after the last test's iframe (as frames.js used
  // to): a new iframe right after one was removed is often left undrawn.
  await sleep( 2000 );

  const f = await loadApp( 'z=26&paused=1&spin=0' );
  const app = f.contentWindow.orbitalsApp, q = sel => f.contentDocument.querySelector( sel );
  const frame0 = app.state.frame;
  const probe = () => `frames ${ app.state.frame - frame0 }, gl ${ q( '#gl' ).width }x${ q( '#gl' ).height }, error "${ q( '#error' ).hidden ? '' : q( '#error' ).textContent }"`;
  const cap = sel => f.contentWindow.getComputedStyle( q( sel ), '::before' ).content;
  const rect = sel => q( sel ).getBoundingClientRect();
  assert( cap( '#v-play' ) === 'none' && app.aboutCard == null, 'no caps or card with the labels only' );
  app.setLabels( 'details' );
  await untilDrawn(() => app.aboutCard, 'the about card', probe );
  for( const { sel, label } of keycaps()) {
    assert( q( sel ), `no control ${ sel }` );
    assert( cap( sel ) === JSON.stringify( label ), `${ sel }: cap ${ cap( sel )}, not ${ label }` );
  }
  assert( cap( '#v-play' ) === '"space"' && cap( '#v-overlay' ) === '"o"' && cap( '#vorbs [data-act=all]' ) === '"a"', 'e.g. space, o, a' );
  const hints = [ ...q( '#vhints' ).children ].map( s => s.textContent );
  assert( hints.join( '; ' ) === gestureHints().map(([ g, what ]) => `${ g } ${ what }` ).join( '; ' ), hints.join( '; ' ));
  // The card: under the tile and steppers, clear of the chart and the lines under it.
  const ov = rect( '#overlay' ), k = q( '#overlay' ).width / ov.width;
  const c = app.aboutCard, card = { left: ov.left + c.x / k, top: ov.top + c.y / k, right: ov.left + ( c.x + c.w ) / k, bottom: ov.top + ( c.y + c.h ) / k };
  const apart = ( a, b ) => a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
  assert( card.top >= rect( '#vnav-a' ).bottom && card.left >= ov.left && card.bottom <= ov.bottom, 'under the steppers, in the view' );
  assert( apart( card, rect( '#vdetails' )), 'clear of the chart' );
  assert( c.line && c.module === Math.round( 3 * k ), `the full card, 3 px modules (${ JSON.stringify( c )})` );
  app.setLabels( 'hidden' );
  await untilDrawn(() => !app.aboutCard, 'no card in the clean picture' );
  assert( cap( '#v-play' ) === 'none', 'no caps in the clean picture' );
  f.remove();
  // A phone: under the chart, which takes the pane's width; no caps.
  await sleep( 2000 );
  const g = await loadApp( 'z=26&paused=1&spin=0&overlay=details', 'width:390px;height:844px' );
  const ag = g.contentWindow.orbitalsApp, qg = sel => g.contentDocument.querySelector( sel );
  await untilDrawn(() => ag.aboutCard, 'phone: the about card' );
  const ovg = qg( '#overlay' ).getBoundingClientRect(), kg = qg( '#overlay' ).width / ovg.width;
  assert( ovg.top + ag.aboutCard.y / kg >= qg( '#vdetails' ).getBoundingClientRect().bottom, 'phone: under the chart and gestures' );
  assert( g.contentWindow.getComputedStyle( qg( '#v-play' ), '::before' ).display === 'none', 'phone: no key caps' );
  g.remove();
});

await testAsync( 'app: model notes in the table gap, a leader line to each atom; a dot on ▾ when collapsed', async () => {
  const f = await loadApp( 'z=26&paused=1&spin=0' );
  const app = f.contentWindow.orbitalsApp, q = sel => f.contentDocument.querySelector( sel );
  const qa = sel => [ ...f.contentDocument.querySelectorAll( sel )];
  const was = app.tableCollapsed;
  app.setTableCollapsed( false );
  const rect = el => el.getBoundingClientRect();
  const cell = z => q( `#ptable .pt-cell[data-z="${ z }"]` );
  // A line's last point lies on its cell's border (in the table's coordinates).
  const endsAt = z => {
    const g = q( `#pt-leaders g[data-z="${ z }"]` );
    if( !g ) return false;
    const pts = g.querySelector( '.pt-leader' ).getAttribute( 'points' ).trim().split( ' ' ).map( p => p.split( ',' ).map( Number ));
    const [ x, y ] = pts.at( -1 ), o = rect( q( '#ptable' )), c = rect( cell( z ));
    const l = c.left - o.left, t = c.top - o.top, r = c.right - o.left, b = c.bottom - o.top;
    const inside = x >= l - 2 && x <= r + 2 && y >= t - 2 && y <= b + 2;
    const onEdge = Math.min( Math.abs( x - l ), Math.abs( x - r ), Math.abs( y - t ), Math.abs( y - b )) <= 2;
    return inside && onEdge;
  };
  const notes = () => q( '#pt-notes' ).hidden ? '' : q( '#pt-notes' ).textContent;
  // Fe: the Hund note, in the gap above the transition metals, a line to Fe.
  assert( /Partly filled 3d\*/.test( notes()) && qa( '#pt-leaders g' ).length === 1 && endsAt( 26 ), `Fe: ${ notes()}` );
  // Short: the order is a footnote, which the * opens under the note.
  assert( !/Hund/.test( notes()) && !q( '#pt-notes .pt-foot' ), 'the order is not in the note' );
  q( '#pt-notes .pt-note-foot' ).click();
  const hund = q( '#pt-notes .pt-foot[data-foot=hund]' );
  const order = hund ? [ ...hund.querySelectorAll( 'dt' )].map( dt => `${ dt.textContent }: ${ dt.nextSibling.textContent }` ) : [];
  assert( order.join( '; ' ) === [ 1, 2, 3 ].map( l => `${ 'spdf'[ l ]}: ${ HUND_ORDER[ l ]}` ).join( '; ' ), `the * opens the Hund order: ${ order }` );
  assert( q( '#pt-notes .pt-note-foot' ).getAttribute( 'aria-expanded' ) === 'true' && endsAt( 26 ), 'the line still reaches Fe' );
  q( '#pt-notes .pt-note-foot' ).click();
  assert( !q( '#pt-notes .pt-foot' ), 'and closes again' );
  const gap = rect( q( '#pt-notes' )), sc = rect( cell( 21 )), be = rect( cell( 4 )), b = rect( cell( 5 ));
  assert( gap.left >= be.right && gap.right <= b.left && gap.bottom <= sc.top + 0.5, 'the notes sit in the gap' );
  // Ne: nothing to note.
  app.setElement( 10 );
  assert( notes() === '' && qa( '#pt-leaders g' ).length === 0, 'Ne: no notes, no line' );
  app.setElement( 86 );
  assert( /^Rn RadonNon-relativistic†$/.test( notes()) && endsAt( 86 ), `Rn: the relativistic note, short (${ notes()})` );
  q( '#pt-notes .pt-note-foot' ).click();
  assert( /^† Non-relativistic hydrogen-like model: .*6s, 5d/.test( q( '#pt-notes .pt-foot[data-foot=rel]' )?.textContent ),
    'the † opens its footnote' );
  q( '#pt-notes .pt-note-foot' ).click();
  // Two atoms: a block each, left to right as their lines go, each line to its own cell.
  app.setElement( 82 );
  app.toggleSecond( 26 );
  const heads = qa( '#pt-notes .pt-note-head b' ).map( b => b.textContent ).join( ' ' );
  assert( heads === 'Fe Pb' && endsAt( 26 ) && endsAt( 82 ), `Pb + Fe: ${ heads }` );
  assert( qa( '#pt-notes .pt-note-badge' ).map( b => b.textContent ).join( '' ) === 'BA', 'A/B badges' );
  app.clearSecond();
  // Collapsed: no gap, so a dot on the ▾ (model limits stay visible).
  app.setElement( 26 );
  app.setTableCollapsed( true );
  const t = q( '#ptable-toggle' );
  assert( notes() === '' && qa( '#pt-leaders g' ).length === 0, 'collapsed: no notes' );
  assert( t.classList.contains( 'noted' ) && /1 model note\b/.test( t.title ), `collapsed Fe: dot (${ t.title })` );
  app.setElement( 10 );
  assert( !t.classList.contains( 'noted' ), 'collapsed Ne: no dot' );
  app.setTableCollapsed( false );
  assert( !t.classList.contains( 'noted' ), 'expanded: no dot' );
  app.setTableCollapsed( was );
  f.remove();
});

await testAsync( 'app: About, Source code and license in the dock corner; the dock no taller for them', async () => {
  const check = async ( query, what, size ) => {
    const f = await loadApp( query, size );
    const app = f.contentWindow.orbitalsApp, q = sel => f.contentDocument.querySelector( sel );
    const links = [ ...q( '#dock #dock-links' ).querySelectorAll( 'a' )];
    assert( links.map( a => a.textContent ).join( ' | ' ) === 'About | Source code | AGPL-3.0', what );
    assert( links.every( a => a.getClientRects().length && /github\.com\/donniet\/electron_orbitals_webgl/.test( a.href )), `${ what }: shown, links` );
    const r = sel => q( sel ).getBoundingClientRect();
    const d = r( '#dock' ), box = r( '#dock-links' );
    assert( box.right <= d.right + 0.5 && box.bottom <= d.bottom + 0.5, `${ what }: in the dock` );
    const main = q( '#ptable' ).hidden ? '#recbar' : '#ptable';
    if( getComputedStyle( q( '#dock' )).flexDirection === 'row' ) {
      // The dock is as tall as what holds the table's place (table or render bar), plus its border.
      assert( Math.abs( d.height - r( main ).height - 1 ) <= 1, `${ what }: dock ${ d.height } vs ${ main } ${ r( main ).height }` );
      // In its bottom-right corner, under the tools (stacked, or one line).
      const t = r( '#vtools' );
      assert( box.top >= t.bottom - 0.5 && d.right - box.right <= 12 && d.bottom - box.bottom <= 10,
        `${ what }: links in the corner (${ [ box.left, box.top, box.right, box.bottom ].map( Math.round )} in ${ [ d.right, d.bottom ].map( Math.round )})` );
    } else {
      // Narrow: the tools' own row, which the links don't make taller.
      assert( box.bottom <= r( '#vtools' ).bottom + 0.5 && box.right <= r( '#vtools' ).left + 0.5, `${ what }: links left of the tools (${ JSON.stringify([ box, r( '#vtools' )].map(({ left, right, top, bottom }) => [ left, right, top, bottom ].map( Math.round )))})` );
    }
    return { f, app };
  };
  let { f, app } = await check( 'z=26&paused=1&spin=0', 'wide stage' );
  const was = app.tableCollapsed;
  app.setTableCollapsed( !was );
  f.remove();
  ({ f } = await check( 'z=26&paused=1&spin=0', `table ${ was ? 'expanded' : 'collapsed' }` ));
  f.contentWindow.orbitalsApp.setTableCollapsed( was );
  f.remove();
  ({ f } = await check( 'z=26&paused=1&spin=0&record=1', 'render bar' ));
  f.remove();
  ({ f } = await check( 'z=26&paused=1&spin=0', 'phone', 'width:390px;height:844px' ));
  f.remove();
});

await testAsync( 'app: the details chart: click cycles its modes; shown only with details', async () => {
  const f = await loadApp( 'z=26&paused=1&spin=0&overlay=details' );
  const app = f.contentWindow.orbitalsApp, q = sel => f.contentDocument.querySelector( sel );
  const st = app.state;
  assert( st.details && q( '#v-overlay' ).dataset.labels === 'details', 'overlay=details' );
  const mode = () => radialMode( st, st.element );
  const seen = [ mode()];
  for( let i = 0; i < 2; i++ ) { q( '#vradial' ).click(); seen.push( mode()); }
  assert( seen.join() === 'subshell,shell,subshell', `one atom: ${ seen }` );
  app.toggleSecond( 36 );
  const pair = [];
  for( let i = 0; i < 3; i++ ) { q( '#vradial' ).click(); pair.push( mode()); }
  assert( new Set( pair ).size === 3 && pair.includes( 'compare' ), `a pair adds A vs B: ${ pair }` );
  app.setLabels( 'shown' );
  f.remove();
});

await testAsync( 'app: palette picker opens, previews on hover, picks, closes', async () => {
  const f = await loadApp( 'z=26&paused=1&spin=0&color=blend' );
  const app = f.contentWindow.orbitalsApp, q = sel => f.contentDocument.querySelector( sel );
  const W = f.contentWindow;
  assert( q( '#v-palpop' ).hidden && q( '#v-palette .v-pal' ), 'closed, shows the palette icon' );
  q( '#v-palette' ).click();
  assert( !q( '#v-palpop' ).hidden && q( '#v-palpop' ).querySelectorAll( '.vpal' ).length === COLOR_SCHEMES.length, 'open: every palette' );
  assert( q( '#v-palpop [data-scheme=shape]' ).getAttribute( 'aria-pressed' ) === 'true', 'current one ringed' );
  q( '#v-palpop [data-scheme=shell]' ).dispatchEvent( new W.PointerEvent( 'pointerover', { bubbles: true, pointerType: 'mouse' }));
  await sleep( 300 );
  assert( app.state.schemePreview === 'shell' && app.state.scheme === 'shape', 'hover previews only' );
  q( '#v-palpop [data-scheme=shell]' ).click();
  assert( app.state.scheme === 'shell' && app.state.schemePreview === null && q( '#v-palpop' ).hidden, 'click picks and closes' );
  q( '#v-palette' ).click();
  q( '#v-palpop [data-scheme=phase]' ).click();
  assert( app.state.scheme === 'phase' && app.state.color === 'nearest', 'phase turns X-ray off' );
  q( '#v-palette' ).click();
  W.document.dispatchEvent( new W.KeyboardEvent( 'keydown', { key: 'Escape', bubbles: true }));
  assert( q( '#v-palpop' ).hidden, 'Esc closes' );
  f.remove();
});

await testAsync( 'app: reset restores the view, every setting and the orbitals, keeping atoms, background and pause', async () => {
  const f = await loadApp( 'z=26&z2=36&paused=1&mode=white&density=0.2&gamma=1&kmax=8&equalize=1&scale=fixed' +
    '&cut=1&color=blend&streaks=local&scheme=shell&fog=0.5&res=half&pick=3d' );
  const app = f.contentWindow.orbitalsApp, q = sel => f.contentDocument.querySelector( sel );
  const st = app.state;
  const start = { q: [ ...st.orientation ], spin: JSON.stringify( st.spin )};
  st.orientation = [ 0, 0, 0, 1 ];
  st.zoom = 2.5;
  st.spin = null;
  assert( st.visible.some( v => !v ) && app.orbPick, 'starts with a pick' );
  q( '#v-reset' ).click();
  assert( st.zoom === 1, `zoom ${ st.zoom }` );
  assert( st.orientation.every(( c, i ) => Math.abs( c - start.q[ i ]) < 1e-9 ), 'start orientation' );
  assert( JSON.stringify( st.spin ) === start.spin, 'start spin' );
  const want = { density: 1, gamma: 0.5, kMax: 4, equalize: false, fixedScale: false, cut: false, color: 'nearest',
    streaks: false, scheme: 'shape', fogOn: false, resMode: 'auto', schemePreview: null };
  for( const [ k, v ] of Object.entries( want )) assert( st[ k ] === v, `${ k }: ${ st[ k ]}` );
  assert( st.visible.every( Boolean ) && app.orbPick === null && st.preview === null, 'every orbital shown' );
  assert( st.element.symbol === 'Fe' && st.second?.symbol === 'Kr', 'atoms kept' );
  assert( st.mode === 'white' && st.paused, 'background and pause kept' );
  assert( q( '#v-exposure-cap' ).textContent === '1.00' && q( '#v-palette' ).getAttribute( 'aria-label' ) === 'Palette: Shape' &&
    q( '#v-cut' ).getAttribute( 'aria-pressed' ) === 'false', 'controls follow' );
  assert( q( '#v-reset' ).title.includes( '(r)' ), 'tooltip names the key' );
  // r does the same.
  app.setCut( true );
  f.contentWindow.dispatchEvent( new f.contentWindow.KeyboardEvent( 'keydown', { key: 'r' }));
  assert( !st.cut, 'r resets' );
  f.remove();
});

await testAsync( 'app: a deep link opens the view it was made from, whose link is the same', async () => {
  const only3d = ORBITALS.flatMap(( o, i ) => ( o.subshell === '3d' ? [] : [ i ])).join( ',' );
  const from = readSettings( new URLSearchParams( `z=26&z2=79&q=0.1,0.2,0.3,0.9&zoom=1.37&hide=${ only3d }&cut=1&scheme=phase` ));
  for( const [ still, spin ] of [[ true, null ], [ false, { axis: [ 0.6, 0.8, 0 ], rate: 0.004 }]]) {
    const link = deepLink({ ...from, spin, mode: 'white' }, { still });
    const f = await loadApp( new URL( link ).search.slice( 1 ));
    const st = f.contentWindow.orbitalsApp.state;
    assert( st.details && st.mode === 'white' && st.cut && st.scheme === 'phase' && st.second?.z === 79, `opened: ${ link }` );
    assert( still ? !st.spin : Math.abs( st.spin.rate / 0.004 - 1 ) < 0.02, `spin ${ JSON.stringify( st.spin )}` );
    const again = deepLink( st, { still: !st.spin || st.paused });
    assert( again === link, `${ again } vs ${ link }` );
    f.remove();
  }
});

await testAsync( 'GPU: picking 3d on the view draws the same frame as hiding everything else', async () => {
  const hide = ORBITALS.flatMap(( o, i ) => ( o.subshell === '3d' ? [] : [ i ])).join( ',' );
  const base = 'z=26&debug=1&paused=1&spin=0&res=full';
  const size = 'width:600px;height:500px';
  const a = await loadApp( `${ base }&pick=3d`, size ), b = await loadApp( `${ base }&hide=${ hide }`, size );
  const pixels = f => {
    const gl = f.contentDocument.getElementById( 'gl' );
    const c = document.createElement( 'canvas' );
    c.width = gl.width; c.height = gl.height;
    const g = c.getContext( '2d' );
    g.drawImage( gl, 0, 0 );
    return g.getImageData( 0, 0, c.width, c.height ).data;
  };
  const litCount = px => { let n = 0; for( let i = 0; i < px.length; i += 4 ) if( px[ i ] + px[ i + 1 ] + px[ i + 2 ] > 0 ) n++; return n; };
  // Wait until both have drawn their (paused, seed = frame) frame.
  let pa, pb;
  await untilDrawn(() => {
    pa = pixels( a ); pb = pixels( b );
    return litCount( pa ) > 1000 && litCount( pb ) > 1000;
  }, 'no frame drawn', () => `${ litCount( pa )}, ${ litCount( pb )} lit pixels` );
  assert( pa.length === pb.length, 'same size' );
  let diff = 0;
  for( let i = 0; i < pa.length; i += 4 ) {
    if( pa[ i ] !== pb[ i ] || pa[ i + 1 ] !== pb[ i + 1 ] || pa[ i + 2 ] !== pb[ i + 2 ]) diff++;
  }
  assert( diff === 0, `${ diff } pixels differ` );
  a.remove(); b.remove();
});

await testAsync( 'app: element steppers under each tile step A and B on their own; swap only when comparing', async () => {
  const f = await loadApp( 'z=26&paused=1&spin=0&pick=3d' );
  const app = f.contentWindow.orbitalsApp, q = sel => f.contentDocument.querySelector( sel );
  const st = app.state, W = f.contentWindow;
  const shown = () => st.visible.flatMap(( v, i ) => ( v ? [ ORBITALS[ i ].id ] : [])).join( ' ' );
  assert( !q( '#vnav-a' ).hidden && q( '#vnav-b' ).hidden && q( '#vnav-a .vnav-swap' ).hidden, 'one atom: A only, no swap' );
  assert( q( '#vnav-a .vnav-next' ).title === 'Next element: Cobalt (→)', q( '#vnav-a .vnav-next' ).title );
  q( '#vnav-a .vnav-next' ).click();
  assert( st.element.symbol === 'Co' && shown() === '3dxy 3dyz 3dxz 3dx2-y2 3dz2', `the pick carries over: ${ shown()}` );
  app.toggleSecond( 28 );                                   // Co + Ni
  assert( !q( '#vnav-b' ).hidden && !q( '#vnav-a .vnav-swap' ).hidden, 'comparing: B steppers and swap' );
  q( '#vnav-a .vnav-next' ).click();
  assert( st.element.symbol === 'Cu' && st.second.symbol === 'Ni', `A steps past B: ${ st.element.symbol }` );
  q( '#vnav-b .vnav-next' ).click();
  q( '#vnav-b .vnav-next' ).click();
  assert( st.second.symbol === 'Ga' && st.element.symbol === 'Cu', `B steps on its own, past A: ${ st.second.symbol }` );
  W.dispatchEvent( new W.KeyboardEvent( 'keydown', { key: 'ArrowLeft' }));
  assert( st.element.symbol === 'Ni' && st.second, 'the arrow keys step A and keep the pair' );
  q( '#vnav-a .vnav-swap' ).click();
  assert( st.element.symbol === 'Ga' && st.second.symbol === 'Ni', 'swap' );
  assert( q( '#vnav-a .vnav-compare' ).hidden && !q( '#vnav-a .vnav-close' ).hidden, 'comparing: × instead of Compare' );
  q( '#vnav-a .vnav-close' ).click();
  assert( !st.second && !q( '#vnav-a .vnav-compare' ).hidden && q( '#vnav-a .vnav-close' ).hidden, '× goes back to one atom' );
  q( '#vnav-a .vnav-compare' ).click();
  assert( app.pickingSecond && q( '#vnav-a .vnav-compare' ).getAttribute( 'aria-pressed' ) === 'true', 'Compare waits for a tap' );
  q( '#ptable .pt-cell[data-z="8"]' ).click();
  assert( st.second?.symbol === 'O' && !app.pickingSecond, `the tapped element is B: ${ st.second?.symbol }` );
  app.clearSecond();
  app.setElement( 1 );
  app.clearSecond();
  assert( q( '#vnav-a .vnav-prev' ).disabled && !q( '#vnav-a .vnav-next' ).disabled, 'H: nothing before it' );
  f.remove();
});


// ------------------------------------------------------------ report
const pass = results.filter( r => r.ok ).length;
const out = document.getElementById( 'results' );
for( const r of results ) {
  const li = document.createElement( 'li' );
  li.className = r.ok ? 'ok' : 'fail';
  li.textContent = ( r.ok ? '✔ ' : '✘ ' ) + r.name + ( r.ok ? '' : ' — ' + r.msg );
  out.append( li );
}
const summary = `${ pass === results.length ? 'PASS' : 'FAIL' } ${ pass }/${ results.length }`;
document.getElementById( 'summary' ).textContent = summary;
document.title = summary;
// Also on the console (headless: --enable-logging=stderr).
console.log( `TESTS ${ summary }` + results.filter( r => !r.ok ).map( r => ` | FAIL ${ r.name }: ${ r.msg }` ).join( '' ));
