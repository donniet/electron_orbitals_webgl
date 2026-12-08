// The view in one URL parameter, x=: the deep link of the about card
// (js/about.js) and its QR code. Every setting the viewer sees is packed
// into bits and written in base64url, so the link stays short (and the
// code small) whatever is shown: two atoms, a few orbitals of forty, the
// orientation or the spin. expandLink turns x= back into the readable
// parameters (js/settings.js), which go on being read as they were; one
// written beside x= replaces what x= says.
//
// The fields, in order (bits):
//   version 3 · z 7 · z2 7 (0: none) · eye 2 (EYES) · white 1
//   equalize 1 · scale=fixed 1 · cut 1 · color=blend 1 · expected 1
//   scheme 3 (COLOR_SCHEMES) · streaks 2 (STREAKS) · res 2 (RES) · radial 2 (RADIAL)
//   exposure 5 (slider value + 20) · tone 5 (slider step) · fog 5 (slider value; 0 off)
//   zoom: 1, then 12 (log scale, ZOOM_MIN..ZOOM_MAX) if not 1
//   orientation: 1, then 32 if given: the largest component's index (2)
//     and the other three (10 each, the sign making the largest positive)
//   spin 2 (0 none, 1 DEFAULT_SPIN, 2 given): then the axis's angle in the
//     view's xy plane (8; a fling's axis lies there) and the rate (8, up to
//     SPIN_MAX_RATE)
//   hidden: 1, then one bit per orbital either atom has (ORBITALS order,
//     1 = hidden) if any of those is hidden
//
// A still single atom takes 86 bits (15 characters), a pair with hidden
// orbitals about 125. The sliders' values are exact; a value off their grid
// (a URL's density=0.37, kmax=6) is written beside x= as well. Orders are
// append-only (COLOR_SCHEMES, ORBITALS, the elements' occupancy); a change
// that would read old links differently needs a new version.

import { ELEMENTS, ORBITALS, elementByZ } from './elements.js';
import { COLOR_SCHEMES } from './orbitals.js';
import { ZOOM_MIN, ZOOM_MAX, SPIN_MAX_RATE } from './controls.js';
import {
  DEFAULTS, DEFAULT_SPIN, EXPOSURE_RANGE, GAMMA_RANGE,
  exposureToDensity, densityToExposure, fogToStrength, strengthToFog,
} from './settings.js';

const VERSION = 1;
const EYES = [ 'hidden', 'labels', 'details' ];
const STREAKS = [ false, 'local', 'global' ];
const RES = [ 'auto', 'full', 'half', 'quarter' ];
const RADIAL = [ 'auto', 'shell', 'subshell', 'compare' ];
const ZOOM_BITS = 12, Q_BITS = 10, ANGLE_BITS = 8, RATE_BITS = 8;
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

// Value v in [lo, hi] as an n-bit integer, and back.
const quantize = ( v, lo, hi, n ) => Math.max( 0, Math.min( 2 ** n - 1, Math.round(( v - lo ) / ( hi - lo ) * ( 2 ** n - 1 ))));
const dequantize = ( i, lo, hi, n ) => lo + i / ( 2 ** n - 1 ) * ( hi - lo );

// An angle as an n-bit fraction of the turn (wrapping), and back.
const turn = ( a, n ) => (( Math.round( a / ( 2 * Math.PI ) * 2 ** n ) % 2 ** n ) + 2 ** n ) % 2 ** n;
const unturn = ( i, n ) => i / 2 ** n * 2 * Math.PI;

const close = ( a, b ) => Math.abs( a - b ) < 1e-9;
const [ G_MIN, G_MAX, G_STEP ] = GAMMA_RANGE, G_LAST = Math.round(( G_MAX - G_MIN ) / G_STEP );   // 26
const gammaStep = g => Math.max( 0, Math.min( G_LAST, Math.round(( g - G_MIN ) / G_STEP )));
const stepGamma = i => +( G_MIN + Math.min( G_LAST, i ) * G_STEP ).toFixed( 2 );
const exposureStep = d => Math.max( EXPOSURE_RANGE[ 0 ], Math.min( EXPOSURE_RANGE[ 1 ], densityToExposure( d )));

/** The orbitals either atom has (ORBITALS indices): the ones the link records shown or hidden. */
function occupied( a, b ) {
  return ORBITALS.flatMap(( o, i ) => ( a.occupancy[ i ] > 0 || b?.occupancy[ i ] > 0 ? [ i ] : []));
}

/**
 * The query of a deep link to view `v`: x=… and any value off the sliders'
 * grids. v has the settings readSettings gives (element, second, zoom,
 * density, …, overlay, details, radialMode, visible), mode ('white' or
 * not), orientation (or null: none) and spin (null, or { axis, rate }).
 */
export function linkQuery( v ) {
  const bits = [];
  const put = ( value, n ) => { for( let k = n - 1; k >= 0; k-- ) bits.push(( value >> k ) & 1 ); };
  const extra = new URLSearchParams();
  put( VERSION, 3 );
  put( v.element.z, 7 );
  put( v.second ? v.second.z : 0, 7 );
  put( EYES.indexOf( v.details ? 'details' : v.overlay ? 'labels' : 'hidden' ), 2 );
  put( v.mode === 'white' ? 1 : 0, 1 );
  for( const f of [ v.equalize, v.fixedScale, v.cut, v.color === 'blend', v.expected ]) put( f ? 1 : 0, 1 );
  put( Math.max( 0, COLOR_SCHEMES.indexOf( v.scheme )), 3 );
  put( Math.max( 0, STREAKS.indexOf( v.streaks )), 2 );
  put( Math.max( 0, RES.indexOf( v.resMode )), 2 );
  put( Math.max( 0, RADIAL.indexOf( v.radialMode )), 2 );
  const e = exposureStep( v.density );
  put( e - EXPOSURE_RANGE[ 0 ], 5 );
  if( !close( exposureToDensity( e ), v.density )) extra.set( 'density', v.density );
  const g = gammaStep( v.gamma );
  put( g, 5 );
  if( !close( stepGamma( g ), v.gamma )) extra.set( 'gamma', v.gamma );
  const f = v.fogOn ? strengthToFog( v.fogStrength ) : 0;
  put( f, 5 );
  if( f && !close( fogToStrength( f ), v.fogStrength )) extra.set( 'fog', v.fogStrength );
  if( v.kMax !== DEFAULTS.kMax ) extra.set( 'kmax', v.kMax );

  put( v.zoom !== 1 ? 1 : 0, 1 );
  if( v.zoom !== 1 ) put( quantize( Math.log( v.zoom ), Math.log( ZOOM_MIN ), Math.log( ZOOM_MAX ), ZOOM_BITS ), ZOOM_BITS );

  put( v.orientation ? 1 : 0, 1 );
  if( v.orientation ) {
    const q = v.orientation;
    let big = 0;
    for( let i = 1; i < 4; i++ ) if( Math.abs( q[ i ]) > Math.abs( q[ big ])) big = i;
    const sign = q[ big ] < 0 ? -1 : 1;
    put( big, 2 );
    for( let i = 0; i < 4; i++ ) if( i !== big ) put( quantize( sign * q[ i ], -Math.SQRT1_2, Math.SQRT1_2, Q_BITS ), Q_BITS );
  }

  const s = v.spin;
  const isDefault = s && s.rate === DEFAULT_SPIN.rate && s.axis.every(( c, i ) => c === DEFAULT_SPIN.axis[ i ]);
  put( !s ? 0 : isDefault ? 1 : 2, 2 );
  if( s && !isDefault ) {
    put( turn( Math.atan2( s.axis[ 1 ], s.axis[ 0 ]), ANGLE_BITS ), ANGLE_BITS );
    put( Math.max( 1, quantize( s.rate, 0, SPIN_MAX_RATE, RATE_BITS )), RATE_BITS );
  }

  const shown = occupied( v.element, v.second );
  const anyHidden = shown.some( i => !v.visible[ i ]);
  put( anyHidden ? 1 : 0, 1 );
  if( anyHidden ) for( const i of shown ) put( v.visible[ i ] ? 0 : 1, 1 );

  let x = '';
  for( let k = 0; k < bits.length; k += 6 ) {
    let c = 0;
    for( let j = 0; j < 6; j++ ) c = ( c << 1 ) | ( bits[ k + j ] ?? 0 );
    x += B64[ c ];
  }
  const rest = extra.toString();
  return `x=${ x }${ rest ? `&${ rest }` : '' }`;
}

/**
 * The readable parameters (js/settings.js, and the app's spin, mode and
 * overlay) x says, or null when it is not a link this version reads.
 */
export function decodeLink( x ) {
  const bits = [];
  for( const ch of x ) {
    const c = B64.indexOf( ch );
    if( c < 0 ) return null;
    for( let j = 5; j >= 0; j-- ) bits.push(( c >> j ) & 1 );
  }
  let at = 0;
  const get = n => {
    if( at + n > bits.length ) throw new RangeError( 'short' );
    let v = 0;
    for( let k = 0; k < n; k++ ) v = ( v << 1 ) | bits[ at++ ];
    return v;
  };
  try {
    if( get( 3 ) !== VERSION ) return null;
    const p = new URLSearchParams();
    const z = get( 7 ), z2 = get( 7 );
    const known = n => n >= 1 && n <= ELEMENTS.length && elementByZ( n ).supported;
    if( !known( z ) || ( z2 && !known( z2 ))) return null;
    p.set( 'z', z );
    if( z2 ) p.set( 'z2', z2 );
    const eye = EYES[ get( 2 )];
    if( eye === 'hidden' ) p.set( 'overlay', '0' );
    if( eye === 'details' ) p.set( 'overlay', 'details' );
    if( get( 1 )) p.set( 'mode', 'white' );
    if( get( 1 )) p.set( 'equalize', '1' );
    if( get( 1 )) p.set( 'scale', 'fixed' );
    if( get( 1 )) p.set( 'cut', '1' );
    if( get( 1 )) p.set( 'color', 'blend' );
    if( get( 1 )) p.set( 'expected', '1' );
    const scheme = COLOR_SCHEMES[ get( 3 )];
    if( scheme && scheme !== 'shape' ) p.set( 'scheme', scheme );
    const streaks = STREAKS[ get( 2 )];
    if( streaks ) p.set( 'streaks', streaks );
    const res = RES[ get( 2 )];
    if( res && res !== 'auto' ) p.set( 'res', res );
    const radial = RADIAL[ get( 2 )];
    if( radial && radial !== 'auto' ) p.set( 'radial', radial );
    p.set( 'density', exposureToDensity( get( 5 ) + EXPOSURE_RANGE[ 0 ]));
    p.set( 'gamma', stepGamma( get( 5 )));
    const fog = get( 5 );
    if( fog ) p.set( 'fog', +fogToStrength( Math.min( 19, fog )).toFixed( 2 ));
    if( get( 1 )) p.set( 'zoom', Math.exp( dequantize( get( ZOOM_BITS ), Math.log( ZOOM_MIN ), Math.log( ZOOM_MAX ), ZOOM_BITS )));
    if( get( 1 )) {
      const big = get( 2 ), q = [ 0, 0, 0, 0 ];
      for( let i = 0; i < 4; i++ ) if( i !== big ) q[ i ] = dequantize( get( Q_BITS ), -Math.SQRT1_2, Math.SQRT1_2, Q_BITS );
      q[ big ] = Math.sqrt( Math.max( 0, 1 - q.reduce(( s, c ) => s + c * c, 0 )));
      p.set( 'q', q.join( ',' ));
    }
    const spin = get( 2 );
    if( spin === 0 ) p.set( 'spin', '0' );
    if( spin >= 2 ) {
      const angle = unturn( get( ANGLE_BITS ), ANGLE_BITS );
      const rate = dequantize( get( RATE_BITS ), 0, SPIN_MAX_RATE, RATE_BITS );
      p.set( 'spin', [ Math.cos( angle ), Math.sin( angle ), 0, rate * 180 / Math.PI * 1000 ].join( ',' ));
    }
    if( get( 1 )) {
      const a = elementByZ( z ), b = z2 ? elementByZ( z2 ) : null;
      const hidden = occupied( a, b ).filter(() => get( 1 ));
      if( hidden.length ) p.set( 'hide', hidden.join( ',' ));
    }
    return p;
  } catch( e ) {
    if( e instanceof RangeError ) return null;
    throw e;
  }
}

/**
 * `params` (URLSearchParams) with x= replaced by what it says; the other
 * parameters are kept and replace x='s values of the same name. Without a
 * readable x=, `params` as they are.
 */
export function expandLink( params ) {
  const x = params.get( 'x' );
  const p = x ? decodeLink( x ) : null;
  if( !p ) return params;
  for( const k of new Set( params.keys())) if( k !== 'x' ) p.set( k, params.get( k ));
  return p;
}
