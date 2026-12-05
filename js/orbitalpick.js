// Which orbitals to show, picked on the view (STYLE.md). Pure logic, no
// DOM: the controls in js/orbitalui.js call it, and the result is written to
// state.visible, which stays the one source of truth (the print page and
// the URL read it).
//
// A pick is what the viewer chose, kept only to know what "tap again" steps
// out to and which axis fans are open; null means everything is shown.
// Tapping an item shows only it ("solo"); tapping the current selection
// steps out one level; shift-click / long-press adds or removes it.
//
// The controls are configuration chips: [Ar] 3d⁶ 4s². A core is a menu of
// the next core and its own subshells ([Ar] -> [Ne] 3s 3p); a p/d/f
// subshell fans out its orbitals. Keys: 'valence', 'core:Ar', a subshell id
// ('3d') or an orbital id ('3dz2'). (A second layout, shape × shell, was
// tried and removed; see the git tag orbs-shape-layout.)

import { ORBITALS, SUBSHELLS, SUBSHELL, orbitalsOf } from './orbitals.js';
import { nobleCore, NOBLE_CORES } from './elements.js';
import { valenceUnion } from './selection.js';

const ALL = () => ORBITALS.map(() => true );

// ------------------------------------------------------------ configuration

/**
 * The noble-gas core shared by all the atoms (the smallest of their own
 * cores, since cores nest), or null. Periods 1-2 have none: their full
 * configuration is short enough, as in shortConfig.
 */
export function commonCore( atoms ) {
  let best = null;
  for( const el of atoms ) {
    const c = el.z > 10 ? nobleCore( el.z, el.subshells ) : null;
    if( !c ) return null;
    if( !best || c.z < best.z ) best = c;
  }
  return best;
}

/**
 * The shared core and the cores nested in it, outermost first:
 * [{ symbol, z, ids: [subshell ids] }]. Each is a menu on the view: [Xe]
 * opens [Kr] 4d 5s 5p, [Kr] opens [Ar] 3d 4s 4p, and so on.
 */
export function coreChain( atoms ) {
  const outer = commonCore( atoms );
  if( !outer ) return [];
  return NOBLE_CORES.filter(([ , z ]) => z <= outer.z )
    .map(([ symbol, z, sub ]) => ({ symbol, z, ids: Object.keys( sub )}));
}

/**
 * The chips for these atoms: { cores, subs }. cores follows coreChain, each
 * with label '[Ar]', inner (the next core's symbol or null) and own: the
 * subshell chips its menu adds to the inner core. subs are the union of the
 * atoms' subshells outside the shared core. A chip is { id, l, counts } with
 * one electron count per atom (0 where an atom has none), in written order.
 */
export function configChips( atoms ) {
  const chain = coreChain( atoms );
  const chip = sh => ({ id: sh.id, l: sh.l, counts: atoms.map( el => el.subshells[ sh.id ] || 0 )});
  const occupied = SUBSHELLS.filter( sh => atoms.some( el => el.subshells[ sh.id ]));
  const cores = chain.map(( c, k ) => {
    const inner = chain[ k + 1 ] || null;
    return {
      symbol: c.symbol, label: `[${ c.symbol }]`, inner: inner && inner.symbol,
      own: occupied.filter( sh => c.ids.includes( sh.id ) && !( inner && inner.ids.includes( sh.id ))).map( chip ),
    };
  });
  const outer = chain[ 0 ];
  return { cores, subs: occupied.filter( sh => !( outer && outer.ids.includes( sh.id ))).map( chip )};
}

const orbitalByKey = new Map( ORBITALS.map(( o, i ) => [ o.id, i ]));
const coreOf = key => ( key.startsWith( 'core:' ) ? NOBLE_CORES.find(([ symbol ]) => `core:${ symbol }` === key ) : null );
// The subshell a subshell or orbital key belongs to (null for other keys).
const subshellOfKey = key => ( SUBSHELL[ key ] ? key
  : orbitalByKey.has( key ) ? ORBITALS[ orbitalByKey.get( key )].subshell : null );

// Orbital indices for one config key.
function configKeyOrbitals( key, atoms ) {
  if( key === 'valence' ) return [ ...valenceUnion( atoms )];
  const core = coreOf( key );
  if( core ) return Object.keys( core[ 2 ]).flatMap( orbitalsOf );
  if( SUBSHELL[ key ]) return orbitalsOf( key );
  return orbitalByKey.has( key ) ? [ orbitalByKey.get( key )] : [];
}

// One level up from a config key: an orbital -> its subshell; a subshell
// -> the core whose menu holds it; a core -> the core around it; the
// outermost core or anything else -> everything (null).
function configParent( key, atoms ) {
  const chain = coreChain( atoms );
  const sub = subshellOfKey( key );
  if( sub && sub !== key ) return sub;            // s orbitals share their subshell's id
  if( sub ) {
    const holder = chain.filter( c => c.ids.includes( sub )).pop();     // the innermost holding it
    return holder ? `core:${ holder.symbol }` : null;
  }
  const k = chain.findIndex( c => `core:${ c.symbol }` === key );
  return k > 0 ? `core:${ chain[ k - 1 ].symbol }` : null;
}

// Menus (core symbols) and axis fans (subshell ids) a set of keys opens: a
// core opens its own menu and those around it; a subshell or orbital opens
// the menus that hold it, and a p/d/f subshell its fan.
function configOpens( keys, atoms ) {
  const chain = coreChain( atoms );
  const menus = new Set(), fans = new Set();
  for( const key of keys ) {
    const core = coreOf( key );
    const sub = subshellOfKey( key );
    for( const c of chain ) {
      if( core ? c.z >= core[ 1 ] : sub && c.ids.includes( sub )) menus.add( c.symbol );
    }
    if( sub && SUBSHELL[ sub ].l > 0 ) fans.add( sub );
  }
  return { menus, fans };
}

const sameSet = ( a, keys ) => a.size === keys.length && keys.every( k => a.has( k ));

export const configModel = {
  mask( pick, atoms ) {
    if( !pick ) return ALL();
    const on = new Set([ ...pick.keys ].flatMap( k => configKeyOrbitals( k, atoms )));
    return ORBITALS.map(( o, i ) => on.has( i ));
  },
  tap( pick, key, atoms ) {
    if( pick && sameSet( pick.keys, [ key ])) {
      const up = configParent( key, atoms );
      return up ? { keys: new Set([ up ])} : null;
    }
    return { keys: new Set([ key ])};
  },
  toggle( pick, key ) {
    const keys = new Set( pick ? pick.keys : []);
    if( keys.has( key )) keys.delete( key ); else keys.add( key );
    return keys.size ? { keys } : null;
  },
  valence: () => ({ keys: new Set([ 'valence' ])}),
  pressed: ( pick, key ) => !!pick && pick.keys.has( key ),
  /** { menus, fans } open because of the pick (or, given a key, of hovering it). */
  opens: ( pick, atoms ) => configOpens( pick ? pick.keys : [], atoms ),
  keyOrbitals: configKeyOrbitals,
};

/**
 * How much of a set of orbitals is shown: 'all' | 'some' | 'none', counting
 * only orbitals occupied in at least one atom ('empty' if there are none).
 */
export function shownState( idx, visible, atoms ) {
  const occ = idx.filter( i => atoms.some( el => el.occupancy[ i ] > 0 ));
  if( !occ.length ) return 'empty';
  const n = occ.filter( i => visible[ i ]).length;
  return n === occ.length ? 'all' : n ? 'some' : 'none';
}
