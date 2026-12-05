// ⓘ in the tools dock (#v-info; STYLE.md): a sheet below it with what the
// picture is and the keys. (The model notes are in the periodic table's gap,
// js/notesui.js; the About and Source links in the dock's corner. The keys
// are to move next to their controls, in a help state of the eye.)

import { createPopover } from './popover.js';
import { keyHelp } from './commands.js';
import { $, h } from './dom.js';

export function buildInfo() {
  const pop = $( '#v-info-pop' );
  pop.append(
    h( 'p', {}, 'Each frame samples electron detections along every line of ' +
      'sight from the wavefunction (|ψ|²) of hydrogen-like orbitals. ' +
      'The noise represents the quantum randomness of where an electron ' +
      'may be found.' ),
    h( 'dl', { class: 'vinfo-keys' }, ...keyHelp().flatMap(([ k, what ]) => [ h( 'dt', {}, k ), h( 'dd', {}, what )])));

  const popover = createPopover({ wrap: $( '#v-info-wrap' ), btn: $( '#v-info' ), pop });
  if( new URLSearchParams( location.search ).get( 'open' ) === 'info' ) requestAnimationFrame(() => popover.open( true ));
}
