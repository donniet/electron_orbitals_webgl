// Orbital icons for the view's orbital controls: a vector drawing of each
// angular shape's lobes with its name set inside. The outline is where the
// orbital's projected density (|ψ|² summed along the line of sight, as the
// view shows it) falls to a third of its peak, seen from the app's start
// orientation (tilted so x, y and z lobes all show), so an icon looks like
// the cloud does when the page opens. The axes gizmo shows the frame the
// view is in as it turns. The outlines are traced ahead of time
// (js/lobetrace.js, tools/gen_icons.py) and loaded from icons/lobes.svg.

import { ORBITALS } from './orbitals.js';

const NS = 'http://www.w3.org/2000/svg';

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

/** The outline level the icons use; the phase palette icon asks for 0.45. */
export const DEFAULT_LEVEL = 0.33;

// The outlines are traced ahead of time (tools/gen_icons.py, mirroring
// js/lobetrace.js) into icons/lobes.svg: one <g data-shape data-level> per
// shape and level, one <path data-sign d> per closed outline.
async function loadLobes() {
  const url = new URL( '../icons/lobes.svg', import.meta.url );
  const res = await fetch( url );
  if( !res.ok ) throw new Error( `Could not load icons/lobes.svg (${ res.status })` );
  const doc = new DOMParser().parseFromString( await res.text(), 'image/svg+xml' );
  const lobes = new Map();
  for( const g of doc.querySelectorAll( 'g[data-shape]' )) {
    lobes.set( `${ g.dataset.shape }|${ g.dataset.level }`, [ ...g.querySelectorAll( 'path' )].map( p => ({
      d: p.getAttribute( 'd' ), sign: Number( p.dataset.sign ),
    })));
  }
  return lobes;
}
const LOBES = await loadLobes();

/**
 * A shape's lobe outlines in the 18-unit box, fitted to it: [{ d, sign }],
 * one per closed outline, with d its SVG path and sign the sign of ψ in it
 * (+1 / -1; at the outline's centre, on the plane through the nucleus).
 */
export function lobeLoops( key, level = DEFAULT_LEVEL ) {
  const loops = LOBES.get( `${ key }|${ level }` );
  if( !loops ) throw new Error( `icons/lobes.svg has no outline for ${ key } at level ${ level } (run tools/gen_icons.py)` );
  return loops;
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
