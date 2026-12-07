// Element facts and model notes as text, shared by the view (the eye's
// details, the notes in the periodic table's gap) and the print page.

import { SUBSHELLS, CAPACITY, HUND_ORDER } from './orbitals.js';
import { meanR2, BOHR_PM } from './math.js';

export const periodGroup = el => `${ el.period } / ${ el.group ?? 'f-block' }`;
export const en = el => ( el.electronegativity == null ? '—' : el.electronegativity.toFixed( 2 ));

// RMS radius of a subshell in pm ('' if the atom has no such electrons).
export function rmsPm( el, sh ) {
  const z = el.zeffBySubshell[ sh.id ];
  return el.subshells[ sh.id ] ? ( Math.sqrt( meanR2( sh.n, sh.l, z )) * BOHR_PM ).toFixed( 0 ) : '';
}

// Partly filled p/d/f subshells of an atom: which orbitals hold the
// electrons is one of several equivalent (degenerate) choices.
const partialSubshells = el => SUBSHELLS.filter( sh => {
  const c = el.subshells[ sh.id ] || 0;
  return sh.l > 0 && c > 0 && c < CAPACITY[ sh.l ];
});

// The footnotes that the view's short notes refer to (opened under a note), by name: the
// mark the note carries, the text, and an optional list of [ term, what ].
export const FOOTNOTES = {
  // Which of the equivalent fillings is shown, for every l.
  hund: {
    mark: '*',
    text: 'A partly filled subshell shows one of several equivalent fillings: ' +
      "Hund's rule, one electron in each orbital and then pairs, in the order",
    list: [ 1, 2, 3 ].map( l => [ 'spdf'[ l ], HUND_ORDER[ l ]]),
  },
  rel: {
    mark: '†',
    text: 'Non-relativistic hydrogen-like model: the relativistic contraction ' +
      'and expansion of heavy-atom orbitals (e.g. 6s, 5d) is not included. ' +
      'Noted for atomic numbers 55 and up.',
  },
};

const RELATIVISTIC = 'Non-relativistic heavy-atom orbitals for atomic numbers 55+';

// Model caveats for these atoms, as sentences (the print page, which has no
// footnotes: the Hund order is spelled out).
export function modelNotes( atoms ) {
  const notes = [];
  const partial = atoms.flatMap( el => partialSubshells( el ).map( sh => ({ el, sh })));
  if( partial.length ) {
    const names = partial.map(({ el, sh }) => ( atoms.length > 1 ? `${ el.symbol } ${ sh.id }` : sh.id ));
    const order = [ ...new Set( partial.map(({ sh }) => `${ 'spdf'[ sh.l ]}: ${ HUND_ORDER[ sh.l ]}` ))].join( '; ' );
    // TODO: consider showing other fillings per atom via a next/prev type
    //       interface
    notes.push( `Partly filled ${ names.join( ', ' )}: shown is one of several ` +
      `equivalent fillings (Hund's rule in the order ${ order }).` );
  }

  if( atoms.some( el => el.z >= 55 )) notes.push( RELATIVISTIC );
  return notes;
}

/**
 * The notes for one atom, for the view (beside its cell in the table), as
 * { text, foot }: foot names the footnote that explains it (FOOTNOTES).
 */
export function atomNotes( el ) {
  const partial = partialSubshells( el );
  const notes = partial.length ? [{ text: `Partly filled ${ partial.map( sh => sh.id ).join( ', ' )}`, foot: 'hund' }] : [];
  if( el.z >= 55 ) notes.push({ text: 'Non-relativistic', foot: 'rel' });
  return notes;
}
