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

// Model caveats for these atoms, as sentences. Partly filled p/d/f
// subshells: which orbitals hold the electrons is one of several equivalent
// (degenerate) choices; say which convention is shown.
export function modelNotes( atoms ) {
  const notes = [];
  const partial = [];
  for( const el of atoms ) {
    for( const sh of SUBSHELLS ) {
      const c = el.subshells[ sh.id ] || 0;
      if( sh.l > 0 && c > 0 && c < CAPACITY[ sh.l ]) partial.push({ el, sh });
    }
  }
  if( partial.length ) {
    const names = partial.map(({ el, sh }) => ( atoms.length > 1 ? `${ el.symbol } ${ sh.id }` : sh.id ));
    const order = [ ...new Set( partial.map(({ sh }) => `${ 'spdf'[ sh.l ]}: ${ HUND_ORDER[ sh.l ]}` ))].join( '; ' );
    // TODO: consider showing other fillings per atom via a next/prev type
    //       interface
    notes.push( `Partly filled ${ names.join( ', ' )}: shown is one of several ` +
      `equivalent fillings (Hund's rule in the order ${ order }).` );
  }

  // Claude:
  //  Non-relativistic hydrogen-like model: relativistic contraction /
  //  expansion of heavy-atom orbitals (e.g. 6s, 5d) is not included.

  if( atoms.some( el => el.z >= 55 )) {
    notes.push( 'Non-relativistic heavy-atom orbitals for atomic numbers 55+' );
  }
  return notes;
}

/** The notes for one atom (the view shows them per atom, beside its cell). */
export const atomNotes = el => modelNotes([ el ]);
