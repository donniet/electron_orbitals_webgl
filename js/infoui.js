// ⓘ in the tools dock (#v-info; STYLE.md): a sheet below it with what the
// picture is, the keys, and the footnotes the model notes refer to (the
// Hund order of partly filled subshells, the non-relativistic model). (The model notes are in the periodic
// table's gap, js/notesui.js; the About and Source links in the dock's
// corner. The keys are to move next to their controls, in a help state of
// the eye.)

import { createPopover } from './popover.js';
import { keyHelp } from './commands.js';
import { FOOTNOTES } from './facts.js';
import { $, h } from './dom.js';

let popover = null;

export function buildInfo() {
  const pop = $( '#v-info-pop' );
  pop.append(
    h( 'p', {}, 'Each frame samples electron detections along every line of ' +
      'sight from the wavefunction (|ψ|²) of hydrogen-like orbitals. ' +
      'The noise represents the quantum randomness of where an electron ' +
      'may be found. Expected (e) shows the mean number of detections ' +
      'instead: the probability density itself, without the noise.' ),
    h( 'dl', { class: 'vinfo-keys' }, ...keyHelp().flatMap(([ k, what ]) => [ h( 'dt', {}, k ), h( 'dd', {}, what )])),
    h( 'div', { class: 'vinfo-foot' }, ...Object.entries( FOOTNOTES ).map(([ name, { mark, text, list }]) =>
      h( 'div', { id: `vinfo-${ name }` },
        h( 'p', {}, h( 'sup', {}, mark ), ` ${ text }${ list ? ':' : '' }` ),
        list ? h( 'dl', { class: 'vinfo-keys' }, ...list.flatMap(([ k, what ]) => [ h( 'dt', {}, k ), h( 'dd', {}, what )])) : null ))));

  popover = createPopover({ wrap: $( '#v-info-wrap' ), btn: $( '#v-info' ), pop });
  if( new URLSearchParams( location.search ).get( 'open' ) === 'info' ) requestAnimationFrame(() => popover.open( true ));
}

/** Open ⓘ at a footnote (a name in FOOTNOTES), from a note's mark. */
export function openFootnote( name ) {
  popover.open( true );
  $( `#vinfo-${ name }` ).scrollIntoView({ block: 'nearest' });
}
