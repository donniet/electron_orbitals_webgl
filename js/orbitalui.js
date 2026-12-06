// Orbital controls on the view (#vorbs; STYLE.md): the bottom-right corner
// on wide stages, a strip below the view on narrow ones. The logic is in
// js/orbitalpick.js.
//
// Interaction:
//   tap / click          show only this; tap the selection again: one level up
//   shift-click / long-press   add it to, or remove it from, what is shown
//   hover (mouse)        preview what a click would show, on the view
//   hold the hover       open a core's menu or a subshell's axes
// A tap opens them too, so touch reaches everything without hover.
//
// Menus and axis fans open in a stack above the chips (.vo-pop), each new
// one above the last, so nothing under the pointer ever moves. Opened by
// hovering, they stay while the pointer is over the controls.
//
// The controls keep no state: what is shown is state.visible, what was
// picked is app.orbPick. Only what the hover opened lives here.

import { ORBITALS, SUBSHELL, HUND_ORDER } from './orbitals.js';
import { atomsOf } from './selection.js';
import { chipRows, configModel, shownState } from './orbitalpick.js';
import { NOBLE_CORES } from './elements.js';
import { lobeIcon, axisLabel, labelUnder } from './orbicons.js';
import { onLongPress, hoverPreview } from './press.js';
import { $, h } from './dom.js';

const UNFOLD_MS = 600, FOLD_MS = 400;

const plain = html => html.replace( /<sup>(.*?)<\/sup>/g, '$1' ).replace( /<sub>(.*?)<\/sub>/g, '_$1' );

let built = '';             // what the DOM was built for (the atoms)
let hoverOpen = null;       // the key whose menu or fan the hover opened (not a pick)

export function buildOrbitalControls( app ) {
  const root = $( '#vorbs' );
  hoverOpen = new URLSearchParams( location.search ).get( 'unfold' );

  let holdTimer = null, foldTimer = null;
  const atoms = () => atomsOf( app.state );
  // What a click on this button would show.
  const previewMask = btn => {
    const m = configModel;
    if( btn.dataset.act === 'all' ) return m.mask( null, atoms());
    return m.mask( m.tap( app.orbPick, btn.dataset.key, atoms()), atoms());
  };

  // Hovering a button previews what a click would show; holding the hover
  // on a core or subshell opens its menu or axes.
  root.addEventListener( 'pointerover', e => {
    if( e.pointerType === 'mouse' && foldTimer ) { clearTimeout( foldTimer ); foldTimer = null; }   // back over the controls
  });
  const preview = hoverPreview( root, 'button', {
    show: btn => app.previewOrbitals( previewMask( btn )),
    clear: () => app.previewOrbitals( null ),
    onEnter: btn => {
      clearTimeout( holdTimer );
      const unfold = btn.dataset.unfold;
      if( unfold && unfold !== hoverOpen ) {
        holdTimer = setTimeout(() => {
          if( preview.hovered !== btn ) return;
          hoverOpen = unfold;
          syncOrbitalControls( app );
        }, UNFOLD_MS );
      }
    },
    onLeave: () => clearTimeout( holdTimer ),
  });
  root.addEventListener( 'pointerout', e => {
    if( e.pointerType !== 'mouse' ) return;
    const to = e.relatedTarget;
    // Leaving the controls (gaps between buttons count as leaving, but the
    // next button cancels this in time): what the hover opened closes.
    if( hoverOpen && !( to && to.closest?.( 'button' ) && root.contains( to )) && !foldTimer ) {
      foldTimer = setTimeout(() => { foldTimer = null; hoverOpen = null; syncOrbitalControls( app ); }, FOLD_MS );
    }
  });
  root.addEventListener( 'click', e => {
    const btn = e.target.closest( 'button' );
    if( !btn || btn.disabled ) return;
    if( btn.dataset.longpressed ) { delete btn.dataset.longpressed; return; }   // handled on press
    preview.cancel();
    if( btn.dataset.act === 'all' ) app.setOrbPick( null );
    else app.tapOrb( btn.dataset.key, e.shiftKey );
  });
}

/** Rebuild for new atoms, then show the current state. */
export function syncOrbitalControls( app ) {
  const root = $( '#vorbs' );
  if( !root ) return;
  const atoms = atomsOf( app.state );
  const key = atoms.map( el => el.z ).join( ',' );
  if( key !== built ) {
    built = key;
    root.replaceChildren( ...buildChips( atoms ));
    if( hoverOpen && !root.querySelector( `[data-unfold="${ hoverOpen }"]` )) hoverOpen = null;
    for( const btn of root.querySelectorAll( 'button[data-key]' )) {
      onLongPress( btn, () => { if( !btn.disabled ) app.tapOrb( btn.dataset.key, true ); });
    }
  }
  syncState( app, root, atoms );
}

// ------------------------------------------------------------ building

// A chip (chipRows): the shape's lobes with the name inside, and the
// electron count (one per atom) as a superscript, as in the written
// configuration.
const chip = ({ key, label, shape, unfold, count, core }) =>
  h( 'button', { class: 'vchip', 'data-key': key, 'data-unfold': unfold, 'aria-pressed': 'false' },
    lobeIcon( shape, label, 34, { core }),
    ...( count != null ? [ h( 'sup', { class: 'vo-cnt' }, count )] : []));

const textButton = ( attrs, label ) =>
  h( 'button', { class: 'vo-txt', 'aria-pressed': 'false', ...attrs }, label );

// An axis of a subshell's fan; a name too long for its icon goes under it.
const axisButton = ({ key, shape, pips }) => {
  const label = axisLabel( shape );
  return h( 'button', { class: 'vaxis', 'data-key': key, 'aria-pressed': 'false' },
    ...( labelUnder( label ) ? [ lobeIcon( shape, null, 34 ), h( 'span', { class: 'vo-ax' }, label )]
      : [ lobeIcon( shape, label, 34 )]),
    ...( pips.length ? [ h( 'span', { class: 'vo-pips', html: pips.join( '<br>' )})] : []));
};

function buildChips( atoms ) {
  const { list, pop } = chipRows( atoms );
  // The stack above the chips (bottom first), then the chips, then Valence
  // and All under them, so the stack of menus sits right on the chips: each
  // core's menu on the chip it unfolds.
  return [
    h( 'div', { class: 'vo-pop' }, ...pop.map( row => ( row.menu
      ? h( 'div', { class: 'vo-menu', 'data-menu': row.menu, hidden: '' }, ...row.items.map( chip ))
      : h( 'div', { class: 'vo-fan', 'data-fan': row.fan, hidden: '' }, ...row.items.map( axisButton ))))),
    h( 'div', { class: 'vo-list' }, ...list.map( chip )),
    h( 'div', { class: 'vo-presets' },
      textButton({ 'data-key': 'valence' }, 'Valence' ),
      textButton({ 'data-act': 'all' }, 'All' ))];
}

// ------------------------------------------------------------ state

function syncState( app, root, atoms ) {
  const { state } = app;
  const m = configModel, pick = app.orbPick;
  const names = atoms.map( el => el.symbol ).join( ' or ' );
  for( const btn of root.querySelectorAll( 'button[data-key]' )) {
    const key = btn.dataset.key;
    const st = shownState( m.keyOrbitals( key, atoms ), state.visible, atoms );
    btn.dataset.shown = st;
    btn.disabled = st === 'empty';
    const pressed = m.pressed( pick, key );
    btn.setAttribute( 'aria-pressed', String( pressed ));
    btn.title = tooltip( key, st, pressed, atoms, names );
    btn.setAttribute( 'aria-label', plain( btn.title.split( ':' )[ 0 ]));
  }
  const all = root.querySelector( '[data-act=all]' );
  const everything = shownState( ORBITALS.map(( o, i ) => i ), state.visible, atoms ) === 'all';
  all.setAttribute( 'aria-pressed', String( everything ));
  all.title = 'All: show every orbital. (a)';

  // Open: what the pick opens, plus what the hover opened.
  const open = m.opens( pick, atoms );
  if( hoverOpen ) {
    const more = m.opens({ keys: new Set([ hoverOpen ])}, atoms );
    for( const k of more.menus ) open.menus.add( k );
    for( const k of more.fans ) open.fans.add( k );
  }
  for( const f of root.querySelectorAll( '[data-fan]' )) f.hidden = !open.fans.has( f.dataset.fan );
  for( const mn of root.querySelectorAll( '[data-menu]' )) mn.hidden = !open.menus.has( mn.dataset.menu );
}

const SHOWN = { all: 'shown', some: 'partly shown', none: 'hidden' };
const HOW = 'Shift-click or long-press: add or remove. Hover to preview it on the view.';

function tooltip( key, st, pressed, atoms, names ) {
  const again = pressed ? ' Click again to go one level up.' : '';
  if( key === 'valence' ) {
    return `Valence: ${ SHOWN[ st ]}. The outer shell, plus an open d or f subshell: the electrons chemistry is about. ` +
      `Click to show only them.${ again } ${ HOW } (v)`;
  }
  if( key.startsWith( 'core:' )) {
    const [ symbol, z ] = NOBLE_CORES.find(([ sym ]) => `core:${ sym }` === key );
    return `[${ symbol }] core: ${ SHOWN[ st ]}. The ${ z } electrons of ${ symbol }'s closed shells; ` +
      `together they are spherical. Click to show only them and open the menu of what is inside.${ again } ${ HOW } ` +
      'Hold the hover to open the menu.';
  }
  // a subshell or one orbital
  const sub = SUBSHELL[ key ];
  const o = sub ? null : ORBITALS.find( x => x.id === key );
  const l = sub ? sub.l : o.l;
  const name = sub ? key : plain( o.label );
  if( st === 'empty' ) {
    return `${ name }: empty in ${ names }. A partly filled subshell fills one electron per orbital, ` +
      `in a fixed order (Hund's rule): ${ HUND_ORDER[ l ]}.`;
  }
  const unfolds = sub && l > 0;
  return `${ name }: ${ SHOWN[ st ]}. Click to show only ${ name }${ unfolds ? ' and unfold its orbitals' : '' }.` +
    `${ again } ${ HOW }${ unfolds ? ' Hold the hover to unfold.' : '' }`;
}
