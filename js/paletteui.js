// Palette picker on the view (#v-palette in the bar; STYLE.md): one button
// showing the current palette's icon; clicking it opens every palette in a
// row above it. Hovering one previews it on the view (state.schemePreview,
// never the palette itself); clicking picks it (app.setScheme). Phase and
// Momentum color points, so picking one turns off what stops it
// (schemeBlockers): Phase, X-ray and Expected; Momentum, X-ray without
// Expected.

import { COLOR_SCHEMES, POINT_SCHEMES, schemeBlockers } from './orbitals.js';
import { paletteIcon } from './paletteicons.js';
import { createPopover } from './popover.js';
import { hoverPreview } from './press.js';
import { $, h } from './dom.js';

const NAME = {
  shape: 'Shape', gray: 'Gray', subshell: 'Subshell', shell: 'Shell', valence: 'Valence',
  phase: 'Phase', momentum: 'Momentum',
};
const WHAT = {
  shape: 'hue shows each orbital\'s angular shape (p_x, p_y, p_z, …); inner shells paler.',
  gray: 'no hue: brightness only.',
  subshell: 'hue shows the subshell: s red, p blue, d green, f violet; inner shells paler.',
  shell: 'hue shows the shell n, in the radial chart\'s colors.',
  valence: 'inner (core) electrons blue, valence electrons amber.',
  phase: 'the sign of the wavefunction at each detection, red + and blue − (which lobe is + is a convention; the pattern is not).',
  momentum: 'the local RMS momentum at each detection, slow blue to fast amber; with X-ray and Expected on, ' +
    'the RMS momentum of the electrons along each line of sight.',
};
// What a point palette needs.
const NEEDS = {
  phase: 'It colors the nearest detection, so it needs X-ray and Expected off.',
  momentum: 'With X-ray on it needs Expected on too: a blended frame does not place its detections.',
};
// What is on that stops palette s ('' if nothing).
const blocking = ( s, state ) => schemeBlockers( s, state ).join( ' and ' );

let shownIcon = '';

export function buildPaletteControl( app ) {
  const btn = $( '#v-palette' ), pop = $( '#v-palpop' ), wrap = btn.parentElement;
  for( const s of COLOR_SCHEMES ) {
    pop.append( h( 'button', { class: 'vpal', 'data-scheme': s, 'aria-pressed': 'false' },
      paletteIcon( s, 30 ), h( 'span', {}, NAME[ s ])));
  }
  const preview = hoverPreview( pop, '.vpal', {
    show: b => app.previewScheme( b.dataset.scheme ),
    clear: () => app.previewScheme( null ),
  });
  const popover = createPopover({
    wrap, btn, pop,
    onClose() { preview.reset(); app.previewScheme( null ); },
  });
  pop.addEventListener( 'click', e => {
    const b = e.target.closest( '.vpal' );
    if( !b ) return;
    app.setScheme( b.dataset.scheme );
    popover.close();
  });
  if( new URLSearchParams( location.search ).get( 'palettes' ) === 'open' ) requestAnimationFrame(() => popover.open( true ));
}

export function syncPaletteControl( state ) {
  const btn = $( '#v-palette' );
  if( !btn ) return;
  // Where a point palette cannot be drawn it falls back to Shape: show what is drawn.
  const stop = blocking( state.scheme, state );
  const drawn = stop ? 'shape' : state.scheme;
  if( shownIcon !== drawn ) {
    btn.querySelector( '.v-pal' )?.remove();
    btn.append( paletteIcon( drawn, 22 ));
    shownIcon = drawn;
  }
  btn.title = `Palette: ${ NAME[ state.scheme ]}, ${ WHAT[ state.scheme ]}` +
    ( stop ? ` ${ NEEDS[ state.scheme ]} With ${ stop } on, Shape is drawn.` : '' ) +
    ' Click to choose another; hover one to preview it.';
  btn.setAttribute( 'aria-label', `Palette: ${ NAME[ state.scheme ]}` );
  for( const b of document.querySelectorAll( '#v-palpop .vpal' )) {
    const s = b.dataset.scheme;
    b.setAttribute( 'aria-pressed', String( s === state.scheme ));
    b.title = `${ NAME[ s ]}: ${ WHAT[ s ]}` +
      ( POINT_SCHEMES.has( s ) ? ` ${ NEEDS[ s ]}${ blocking( s, state ) ? ` Picking it turns ${ blocking( s, state )} off.` : '' }` : '' );
  }
}
