// ⓘ in the tools dock (#v-info; STYLE.md): a sheet below it with the model
// notes for the atoms shown (which AGENTS.md asks the UI to surface), what
// the picture is, the keys, and the About and Source code (AGPL) links.
// The button carries a dot while a note applies. (These were the old
// side panel's notes and footer.)

import { createPopover } from './popover.js';
import { keyHelp } from './commands.js';
import { $, h } from './dom.js';

// from Claude: "with Clementi–Raimondi effective nuclear charges"
export function buildInfo() {
  const pop = $( '#v-info-pop' );
  pop.append(
    h( 'div', { id: 'v-info-notes' }),
    h( 'p', {}, 'Each frame samples electron detections along every line ' +
      'sight from the wavefunction (|ψ|²) of hydrogen-like orbitals. ' + 
      'The noise represents the quantum randomness of where an electron ' +
      'may be found.' ),
    h( 'dl', { class: 'vinfo-keys' }, ...keyHelp().flatMap(([ k, what ]) => [ h( 'dt', {}, k ), h( 'dd', {}, what )])),
    h( 'p', { class: 'vinfo-links' },
      h( 'a', {
        href: 'https://github.com/donniet/electron_orbitals_webgl#readme',
        target: '_blank', rel: 'noopener' },
        'About, data sources and limits' ),
      ' · ',
      h( 'a', { href: 'https://github.com/donniet/electron_orbitals_webgl', target: '_blank', rel: 'noopener' },
        'Source code' ), ' (AGPL-3.0)' ));

  const popover = createPopover({ wrap: $( '#v-info-wrap' ), btn: $( '#v-info' ), pop });
  if( new URLSearchParams( location.search ).get( 'open' ) === 'info' ) requestAnimationFrame(() => popover.open( true ));
}

/** The notes for the atoms shown (sentences from modelNotes); a dot on ⓘ while there are any. */
export function syncInfo( notes ) {
  const box = $( '#v-info-notes' );
  if( !box ) return;
  box.replaceChildren( ...( notes.length
    ? [ h( 'h3', {}, 'Model notes' ), ...notes.map( n => h( 'p', { class: 'vinfo-note' }, n ))]
    : []));
  const btn = $( '#v-info' );
  btn.classList.toggle( 'noted', notes.length > 0 );
  const title = notes.length
    ? `About, keys and model notes (${ notes.length } for the atoms shown)`
    : 'About and keys';
  btn.title = title;
  btn.setAttribute( 'aria-label', title );
}
