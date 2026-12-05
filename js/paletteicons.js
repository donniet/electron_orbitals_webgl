// Palette icons: a small picture of what each color palette does to real
// orbitals, colored as the renderer would color them. Dark theme: the
// orbital's hue at its chroma and full value, overlaps adding toward white
// (screen); white theme: the exact dual, 1 − (hue + 180°), overlaps mixing
// toward black (multiply). Shapes are the lobe outlines of js/orbicons.js.

import { ORBITALS, L_HUE, SHELL_HUE, PALETTE_COLORS } from './orbitals.js';
import { hsvToRgb } from './math.js';
import { lobeLoops } from './orbicons.js';

const NS = 'http://www.w3.org/2000/svg';
const rgbCss = c => `rgb(${ c.map( x => Math.round( 255 * x )).join( ' ' )})`;

// Ink for (hue, chroma) in both themes, as CSS custom properties.
function ink( hue, chroma ) {
  const dark = hsvToRgb( hue, chroma, 1 );
  const white = hsvToRgb(( hue + 180 ) % 360, chroma, 1 ).map( x => 1 - x );
  return `--cd:${ rgbCss( dark )};--cw:${ rgbCss( white )}`;
}

function el( tag, attrs = {}) {
  const e = document.createElementNS( NS, tag );
  for( const [ k, v ] of Object.entries( attrs )) e.setAttribute( k, v );
  return e;
}
// A shape's lobes (key 'l:m') in one ink, optionally scaled about the centre.
function lobes( key, style, scale = 1 ) {
  const g = el( 'g', scale === 1 ? {} : { transform: `translate(9 9) scale(${ scale }) translate(-9 -9)` });
  for( const { d } of lobeLoops( key )) g.append( el( 'path', { class: 'pc', d, style }));
  return g;
}
const disc = ( r, style ) => el( 'circle', { class: 'pc', cx: 9, cy: 9, r, style });
const hueOf = id => ORBITALS.find( o => o.id === id ).hue;

// One per palette (orbitals.js COLOR_SCHEMES).
const DRAW = {
  // Hue = angular shape: p_x, p_y, p_z each in its own hue.
  shape: svg => [ 'x', 'y', 'z' ].forEach( a => svg.append( lobes( `1:${ a }`, ink( hueOf( `2p${ a }` ), 1 )))),
  // No hue: the same three, brightness only.
  gray: svg => [ 'x', 'y', 'z' ].forEach( a => svg.append( lobes( `1:${ a }`, ink( 0, 0 )))),
  // Hue = l: d outside, p inside it, s at the centre.
  subshell: svg => {
    svg.append( lobes( '2:xy', ink( L_HUE[ 2 ], 1 )), lobes( '1:x', ink( L_HUE[ 1 ], 1 ), 0.62 ), disc( 2.1, ink( L_HUE[ 0 ], 1 )));
  },
  // Hue = n: one ring per shell.
  shell: svg => {
    for( const n of [ 4, 3, 2, 1 ]) {
      svg.append( el( 'circle', { class: 'pc ring', cx: 9, cy: 9, r: 2 * n, style: ink( SHELL_HUE[ n ], 1 )}));
    }
  },
  // Core (blue) inside valence lobes (amber).
  valence: svg => {
    const [ vh, vc ] = PALETTE_COLORS.valence.valence, [ ch, cc ] = PALETTE_COLORS.valence.core;
    svg.append( lobes( '2:xy', ink( vh, vc )), disc( 3.3, ink( ch, cc )));
  },
  // Sign of ψ: the four lobes of d_xy, + red and − blue (a higher outline
  // than the orbital icons', where the tilted lobes separate).
  phase: svg => {
    const ink2 = { 1: ink( ...PALETTE_COLORS.phase.plus ), [ -1 ]: ink( ...PALETTE_COLORS.phase.minus )};
    for( const { d, sign } of lobeLoops( '2:xy', 0.45 )) svg.append( el( 'path', { class: 'pc', d, style: ink2[ sign ]}));
  },
  // Local momentum: fast (amber) near the nucleus, slow (blue) far out.
  momentum: svg => {
    const id = `vpal-mom-${ Math.random().toString( 36 ).slice( 2 )}`;
    const grad = el( 'radialGradient', { id });
    const [ sh, sc ] = PALETTE_COLORS.momentum.slow, [ fh, fc ] = PALETTE_COLORS.momentum.fast;
    for( const [ offset, style ] of [[ 0, ink( fh, fc )], [ 0.5, ink( 0, 0 )], [ 1, ink( sh, sc )]]) {
      grad.append( el( 'stop', { class: 'ps', offset, style }));
    }
    const defs = el( 'defs' );
    defs.append( grad );
    svg.append( defs, el( 'circle', { cx: 9, cy: 9, r: 8.2, fill: `url(#${ id })`, class: 'pg' }));
  },
};

/** The icon for a palette (an 18-unit SVG, `size` px). Styled by .v-pal (CSS). */
export function paletteIcon( scheme, size = 22 ) {
  const svg = el( 'svg', { class: 'v-pal', 'aria-hidden': 'true', width: size, height: size, viewBox: '0 0 18 18' });
  DRAW[ scheme ]( svg );
  return svg;
}
