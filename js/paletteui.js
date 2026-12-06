// Palette picker on the view (#v-palette in the bar; STYLE.md): one button
// showing the current palette's icon; clicking it opens every palette in a
// row above it. Hovering one previews it on the view (state.schemePreview,
// never the palette itself); clicking picks it (app.setScheme). Phase and
// Momentum color the nearest detection, so picking them turns X-ray and
// Expected off.

import { COLOR_SCHEMES, NEAREST_ONLY_SCHEMES } from './orbitals.js';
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
  momentum: 'the local RMS momentum at each detection, slow blue to fast amber.',
};
const NEAREST_NOTE = 'It colors the nearest detection, so it needs X-ray and Expected off.';
// What is on that stops a per-detection palette ('' if nothing).
const blocking = state => [ state.color !== 'nearest' && 'X-ray', state.expected && 'Expected' ].filter( Boolean ).join( ' and ' );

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
  // Under X-ray or Expected a nearest-only palette falls back to Shape: show what is drawn.
  const fallback = !!blocking( state ) && NEAREST_ONLY_SCHEMES.has( state.scheme );
  const drawn = fallback ? 'shape' : state.scheme;
  if( shownIcon !== drawn ) {
    btn.querySelector( '.v-pal' )?.remove();
    btn.append( paletteIcon( drawn, 22 ));
    shownIcon = drawn;
  }
  btn.title = `Palette: ${ NAME[ state.scheme ]}, ${ WHAT[ state.scheme ]}` +
    ( fallback ? ` ${ NEAREST_NOTE } With ${ blocking( state )} on, Shape is drawn.` : '' ) +
    ' Click to choose another; hover one to preview it.';
  btn.setAttribute( 'aria-label', `Palette: ${ NAME[ state.scheme ]}` );
  for( const b of document.querySelectorAll( '#v-palpop .vpal' )) {
    const s = b.dataset.scheme;
    b.setAttribute( 'aria-pressed', String( s === state.scheme ));
    b.title = `${ NAME[ s ]}: ${ WHAT[ s ]}` +
      ( NEAREST_ONLY_SCHEMES.has( s ) ? ` ${ NEAREST_NOTE }${ blocking( state ) ? ` Picking it turns ${ blocking( state )} off.` : '' }` : '' );
  }
}
