// The view's settings in a URL: the app reads them at start (?z=26&cut=1…),
// its Print button writes them for print.html (settingsParams), and the
// print page reads them back. One reader and one writer, so a setting added
// here travels everywhere. The about card's deep link packs the same
// settings into one parameter, x= (js/link.js), which expandLink turns back
// into these before they are read. Options only the app has (paused, debug,
// mode, record, pick, …) stay in main.js; the print page's own (paper,
// grain, seed) in print.js; spin is read here (readSpin) for the link.
//
//   z, z2               atom A and optional atom B (supported elements)
//   q=x,y,z,w, zoom     orientation quaternion and zoom
//   density, kmax, gamma, equalize=1, scale=fixed, cut=1, color=blend, expected=1,
//   streaks=local|global, fog=strength, scheme=gray|subshell|…, res=full|half|quarter,
//   overlay=0|details, radial=shell|subshell|compare
//   hide=i,j,...        orbital indices hidden (in both panes)
//   spin=0 | x,y,z,deg/s   (the app's) no spin, or spin about an axis

import { elementByZ, ELEMENTS, ORBITALS } from './elements.js';
import { schemeParam } from './orbitals.js';
import { streakParam } from './renderer.js';
import { defaultOrientation } from './view.js';
import { qNormalize } from './math.js';

/** The rendering settings Reset (↻, r) returns to, and URL options start from. */
export const DEFAULTS = {
  density: 1, gamma: 0.5, kMax: 4, equalize: false, fixedScale: false,
  cut: false, color: 'nearest', expected: false, streaks: false, scheme: 'shape',
  fogOn: false, fogStrength: 0.6, resMode: 'auto',
};

/** The render scale k of each fixed resolution (1/k of the device pixels per side); Auto picks its own. */
export const RES_K = { full: 1, half: 2, quarter: 4 };

// The sliders' grids (js/valueui.js), also what the link stores (js/link.js).
// Exposure moves in third-stops: value n -> density 2^(n/3), within the
// model's range [0.01, 3]; 0 is the default (1).
export const EXPOSURE_RANGE = [ -20, 5, 1 ];
const EXPOSURE_MIN = 0.01, EXPOSURE_MAX = 3;
export const exposureToDensity = n => Math.min( EXPOSURE_MAX, Math.max( EXPOSURE_MIN, 2 ** ( n / 3 )));
export const densityToExposure = d => Math.round( 3 * Math.log2( d ));
// Tone: gamma from 0.2 to 1.5 in steps of 0.05.
export const GAMMA_RANGE = [ 0.2, 1.5, 0.05 ];
// Depth fog's slider: 0 is off, n = 1..19 is strength 0.05 (n + 1), so
// 0.10 to 1.00 in steps of 0.05 (the shader's uFog; 0.6 by default).
export const FOG_RANGE = [ 0, 19, 1 ];
export const fogToStrength = n => 0.05 * ( n + 1 );
export const strengthToFog = s => Math.min( 19, Math.max( 1, Math.round( s / 0.05 ) - 1 ));

/** The gentle spin at start (about view +y), in view space; rate in rad/ms (~14 deg/s). */
export const DEFAULT_SPIN = { axis: [ 0, 1, 0 ], rate: 0.0025 };

/**
 * The spin in `params`: spin=0 none (null); spin=x,y,z,d about the axis
 * (x, y, z) in view space at d degrees a second; otherwise DEFAULT_SPIN.
 */
export function readSpin( params ) {
  const v = params.get( 'spin' );
  if( v === '0' ) return null;
  const n = ( v || '' ).split( ',' ).map( Number );
  const len = n.length === 4 && n.every( Number.isFinite ) ? Math.hypot( n[ 0 ], n[ 1 ], n[ 2 ]) : 0;
  if( len > 0 && n[ 3 ] > 0 ) return { axis: n.slice( 0, 3 ).map( c => c / len ), rate: n[ 3 ] * Math.PI / 180 / 1000 };
  return DEFAULT_SPIN;
}

const RADIAL_MODES = [ 'shell', 'subshell', 'compare' ];

/**
 * The settings in `params` (URLSearchParams): { element, second, orientation,
 * zoom, visible, overlay, details, radialMode, ...DEFAULTS' keys }. Missing or
 * invalid values give the defaults; A defaults to carbon.
 */
export function readSettings( params ) {
  const positive = ( name, dflt ) => {
    const v = parseFloat( params.get( name ));
    return Number.isFinite( v ) && v > 0 ? v : dflt;
  };
  const atom = name => {
    const z = parseInt( params.get( name ), 10 );
    const el = Number.isFinite( z ) && z >= 1 && z <= ELEMENTS.length ? elementByZ( z ) : null;
    return el && el.supported ? el : null;
  };
  const element = atom( 'z' ) || elementByZ( 6 );
  const second = atom( 'z2' );
  const q = ( params.get( 'q' ) || '' ).split( ',' ).map( Number );
  const fog = parseFloat( params.get( 'fog' ));
  const hidden = new Set(( params.get( 'hide' ) || '' ).split( ',' ).filter( Boolean ).map( Number ));
  return {
    element,
    second: second && second !== element ? second : null,
    orientation: q.length === 4 && q.every( Number.isFinite ) && Math.hypot( ...q ) > 0
      ? qNormalize( q ) : defaultOrientation(),
    zoom: positive( 'zoom', 1 ),
    density: positive( 'density', DEFAULTS.density ),
    kMax: positive( 'kmax', DEFAULTS.kMax ),
    gamma: positive( 'gamma', DEFAULTS.gamma ),
    equalize: params.get( 'equalize' ) === '1',
    fixedScale: params.get( 'scale' ) === 'fixed',
    cut: params.get( 'cut' ) === '1',                 // cut-away: only the cloud behind the nucleus
    color: params.get( 'color' ) === 'blend' ? 'blend' : 'nearest',
    expected: params.get( 'expected' ) === '1',        // expected counts, no Poisson noise
    streaks: streakParam( params.get( 'streaks' )),    // momentum streaks: false | 'local' | 'global'
    scheme: schemeParam( params.get( 'scheme' )),      // color scheme: what hue encodes
    fogOn: fog > 0,                                 // depth fog (nearest color)
    fogStrength: fog > 0 ? Math.min( 1, fog ) : DEFAULTS.fogStrength,
    resMode: params.get( 'res' ) in RES_K ? params.get( 'res' ) : DEFAULTS.resMode,
    overlay: params.get( 'overlay' ) !== '0',         // labels on the view (the eye)
    details: params.get( 'overlay' ) === 'details',   // ...with the details
    radialMode: RADIAL_MODES.includes( params.get( 'radial' )) ? params.get( 'radial' ) : 'auto',
    visible: ORBITALS.map(( o, i ) => !hidden.has( i )),
  };
}

/**
 * URL parameters for print.html: the view (atoms, orientation, zoom), the
 * exposure and tone settings and which orbitals are hidden; settings at
 * their defaults are left out (readSettings gives them back). The
 * background is always white there; the seed is not passed (the page draws
 * a fresh sample, re-rollable; ?seed= fixes it).
 */
export function settingsParams( s ) {
  const p = new URLSearchParams({ z: s.element.z });
  if( s.second ) p.set( 'z2', s.second.z );
  p.set( 'q', s.orientation.map( c => +c.toFixed( 6 )).join( ',' ));
  if( s.zoom !== 1 ) p.set( 'zoom', +s.zoom.toFixed( 4 ));
  if( s.density !== DEFAULTS.density ) p.set( 'density', +s.density.toFixed( 4 ));
  if( s.kMax !== DEFAULTS.kMax ) p.set( 'kmax', s.kMax );
  if( s.gamma !== DEFAULTS.gamma ) p.set( 'gamma', s.gamma );
  if( s.equalize ) p.set( 'equalize', '1' );
  if( s.fixedScale ) p.set( 'scale', 'fixed' );
  if( s.cut ) p.set( 'cut', '1' );
  if( s.color !== 'nearest' ) p.set( 'color', s.color );
  if( s.expected ) p.set( 'expected', '1' );
  if( s.scheme !== 'shape' ) p.set( 'scheme', s.scheme );
  if( s.streaks ) p.set( 'streaks', s.streaks );
  if( s.fogOn ) p.set( 'fog', s.fogStrength );
  if( !s.overlay ) p.set( 'overlay', '0' );
  if( s.radialMode !== 'auto' ) p.set( 'radial', s.radialMode );
  const hidden = s.visible.flatMap(( v, i ) => ( v ? [] : [ i ]));
  if( hidden.length ) p.set( 'hide', hidden.join( ',' ));
  return p.toString();
}

/** Exposure (mean detections per pixel) as written in the UI and captions. */
export const exposureText = d => d.toFixed( d < 0.1 ? 3 : 2 );
