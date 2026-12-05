// The set of selected atoms: A (the primary) and an optional B shown side by
// side. Everything that should cover "both atoms" (the Valence pick, which
// periodic-table rows the collapsed strip shows) is derived here from the
// union of the selection, so the single-atom case is just a selection of one.
//
// Orbital visibility stays one array per orbital (state.visible): an orbital
// slot such as 2px is the same for every element, so hiding it hides it in
// both panes.

import { ORBITALS, isValence } from './orbitals.js';

/** [A] or [A, B]. */
export function atomsOf( state ) {
  return state.second ? [ state.element, state.second ] : [ state.element ];
}

/**
 * The panes to draw, [{ element, visible }] for A (and B). Visibility is
 * shared: every pane gets state.visible, so hiding an orbital slot hides it
 * in both atoms (used by the live view, video recording and the print page).
 * While the pointer rests on an orbital control, state.preview stands in
 * for it (the visibility itself is unchanged).
 */
export function paneViews( state ) {
  const visible = state.preview ?? state.visible;
  return atomsOf( state ).map( element => ({ element, visible }));
}

/** Orbital indices that are valence in any of the atoms. */
export function valenceUnion( atoms ) {
  const out = new Set();
  ORBITALS.forEach(( o, i ) => { if( atoms.some( el => isValence( o, el ))) out.add( i ); });
  return out;
}

/**
 * Rows shown by the collapsed periodic table: each row in `fullRows` in
 * full, plus thin "peek" rows for the neighbours of a full row (in table
 * order). Returns [{ row, peek, gridRow }] in display order.
 */
export function collapsedRows( allRows, fullRows ) {
  const rows = [ ...new Set( allRows )].sort(( a, b ) => a - b );
  const full = new Set( fullRows );
  const shown = new Map();                         // row -> peek?
  rows.forEach(( r, i ) => {
    if( !full.has( r )) return;
    shown.set( r, false );
    for( const j of [ i - 1, i + 1 ]) {
      if( j >= 0 && j < rows.length && !full.has( rows[ j ]) && !shown.has( rows[ j ])) shown.set( rows[ j ], true );
    }
  });
  return [ ...shown.entries()].sort(( a, b ) => a[ 0 ] - b[ 0 ])
    .map(([ row, peek ], i ) => ({ row, peek, gridRow: i + 1 }));
}

/**
 * An element's place in the periodic table: { row, col }, 1-based.
 * Standard (18 columns): the row is the period, the column the group; the
 * f-block (La-Lu, Ac-Lr) has rows of its own below the table (8, 9).
 * Wide (32 columns): the f-block sits in its period. Group 3 is Sc, Y, Lu,
 * Lr (IUPAC), so La-Yb and Ac-No fill the 14 columns after group 2.
 */
export function tablePlace( el, wide = false ) {
  if( el.group != null ) return { row: el.period, col: wide && el.group > 2 ? el.group + 14 : el.group };
  const k = el.z - ( el.period === 6 ? 57 : 89 );              // 0 (La / Ac) .. 14 (Lu / Lr)
  if( !wide ) return { row: el.period + 2, col: 3 + k };
  return { row: el.period, col: k < 14 ? 3 + k : 17 };
}

/** Periodic-table row of an element (see tablePlace). */
export function tableRow( el, wide = false ) {
  return tablePlace( el, wide ).row;
}

/** Columns of the table's layouts (see tablePlace). */
export const TABLE_COLUMNS = { standard: 18, wide: 32 };

