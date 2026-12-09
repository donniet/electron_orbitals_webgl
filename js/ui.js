// The page's UI: the periodic table, the controls on the view and in the dock
// (built here or in their own modules) and the keys. The 2D overlay drawn
// over the WebGL canvas is js/overlay.js.

import { ELEMENTS } from './elements.js';
import { atomsOf, collapsedRows, tablePlace, tableRow, TABLE_COLUMNS } 
  from './selection.js';
import { categoryClass } from './tile.js';
import { onLongPress } from './press.js';
import { atomNotes } from './facts.js';
import { buildAtomNav, syncAtomNav } from './atomnav.js';
import { buildNotes, syncNotes } from './notesui.js';
import { buildDetails, syncPerf } from './details.js';
import { buildOrbitalControls, syncOrbitalControls } from './orbitalui.js';
import { buildPaletteControl, syncPaletteControl } from './paletteui.js';
import { buildValueControls, syncValueControls } from './valueui.js';
import { $, h } from './dom.js';
import { bindCommands, syncCommands } from './commands.js';

export function buildUI( app ) {
  // ---------------------------------------------------- periodic table
  // Two layouts (tablePlace): standard, 18 columns, with the f-block (La-Lu,
  // Ac-Lr) in two rows below, behind "57–71" and "89–103" markers in group 3;
  // and wide, 32 columns, with the f-block in its periods, used while it fits
  // (fitTable). Every cell records its place in both, so the strip can
  // collapse to the current element's row in either.
  const pt = $( '#ptable' );
  for( const el of ELEMENTS ) {
    const fBlock = el.group == null;
    const { row, col } = tablePlace( el );
    const wide = tablePlace( el, true );
    const cell = h( 'button', {
      class: `pt-cell ${ categoryClass( el.category )}` + ( el.supported ? '' : ' unsupported' ) +
        ( fBlock ? ' f-row' : '' ),
      title: el.supported ? el.name : `${ el.name } — not available: ${ el.unsupportedReason }`,
      'data-z': el.z, 'data-row': row, 'data-col': col, 'data-wide-row': wide.row, 'data-wide-col': wide.col,

      // A collapsed table shows the neighbouring rows as thin "peek" slivers;
      // clicking one expands the table rather than picking a tiny target.
      // Shift-click, long-press, or a tap while "Compare" is armed shows a
      // second atom side by side; a plain click goes back to a single atom.
      onclick: e => {
        const c = e.currentTarget;
        if( c.dataset.longpressed ) { 
          // handled on press
          delete c.dataset.longpressed; 
          return; 
        }   
        if( c.classList.contains( 'peek' )) 
          app.setTableCollapsed( false );
        else if( e.shiftKey || app.pickingSecond ) 
          app.toggleSecond( el.z );
        else { 
          app.clearSecond(); 
          app.setElement( el.z ); 
        }
      },
    },
    h( 'span', { class: 'pt-z' }, String( el.z )),
    h( 'span', { class: 'pt-sym' }, el.symbol ));
    cell.dataset.title = cell.title;
    onLongPress( cell, () => { 
      if( !cell.classList.contains( 'peek' )) 
        app.toggleSecond( el.z ); 
    });
    pt.append( cell );
  }

  for( const [ period, cat, label, title ] of [
    [ 6, 'cat-lanthanide', '57-71', 'Lanthanides (57-71), shown below the table' ],
    [ 7, 'cat-actinide', '89-103', 'Actinides (89-103), shown below the table' ],
  ]) {
    if( !ELEMENTS.some( el => el.group == null && el.period === period ))
      continue;

    pt.append( h( 'div', { class: `pt-cell pt-marker ${ cat }`, 'data-row': period, 'data-col': 3, title },
      h( 'span', { class: 'pt-sym' }, label )));
  }
  $( '#ptable-toggle' ).addEventListener( 'click', 
    () => app.setTableCollapsed( !app.tableCollapsed ));

  // The table's width doesn't depend on its layout (it takes the dock's
  // free width), so switching can't feed back into the measurement. The
  // leader lines are measured too, and the size of the table's place (table,
  // collapsed strip or render bar) decides where the dock's links fit.
  const placed = new ResizeObserver(
    () => { fitTable( app ); syncTableNotes( app ); fitLinks(); });

  placed.observe( pt );
  placed.observe( $( '#recbar' ));
  pt.append( h( 'div', { 
    id: 'pick-hint', 
    class: 'pick-hint', 
    hidden: '' 
  }, 'Tap an element to compare' ));
  
  buildNotes();

  buildValueControls( app );
  buildOrbitalControls( app );
  buildPaletteControl( app );
  buildAtomNav( app );
  buildDetails( app );
  bindCommands( app );
}

// ------------------------------------------------------------ syncing
// The controls on the view (#vbar) and in the tools dock (#vtools; see
// STYLE.md) show the state: syncControls() after a setting changes.

export function syncControls( state ) {
  document.body.classList.toggle( 'mode-white', state.mode === 'white' );
  syncCommands( state );
  syncValueControls( state );
  syncPaletteControl( state );
}

// The wide layout is used when its 32 columns fit at WIDE_MIN of the
// standard layout's cell size (--pt-cell, which the compact strips shrink).
const WIDE_MIN = 0.8;

function fitTable( app ) {
  const pt = $( '#ptable' );
  if( pt.hidden ) 
    return;           // the render bar has its place: keep the layout

  const cs = getComputedStyle( pt );
  const width = pt.clientWidth - parseFloat( cs.paddingLeft ) - parseFloat( cs.paddingRight );
  const cell = parseFloat( cs.getPropertyValue( '--pt-cell' ));
  const gap = parseFloat( cs.columnGap ) || 0;
  const n = TABLE_COLUMNS.wide;
  const wide = width >= n * WIDE_MIN * cell + ( n - 1 ) * gap;
  if( wide === !!app.tableWide ) 
    return;

  app.tableWide = wide;
  updateTable( app );  // the view's own observer sees the new height
}

// The About / Source links stay in the dock's bottom-right corner, under the
// tools: stacked where the table's place is tall enough, else (.row: a
// collapsed strip, the render bar) in one line. Where even that does not fit,
// and on a narrow stage (the tools' own row), .short puts them left of the
// tools, so they never make the dock taller.
export function fitLinks() {
  const dock = $( '#dock' ), pt = $( '#ptable' );
  const place = pt.hidden ? $( '#recbar' ) : pt;
  const fits = () => $( '#vtools' ).offsetHeight + $( '#dock-links' ).offsetHeight <= place.offsetHeight;
  dock.classList.remove( 'short', 'row' );
  
  if( getComputedStyle( dock ).flexDirection === 'column' ) { 
    dock.classList.add( 'short' ); 
    return; 
  }
  if( fits()) 
    return;

  dock.classList.add( 'row' );
  if( !fits()) 
    dock.classList.replace( 'row', 'short' );
}

export function updateTable( app ) {
  const atoms = atomsOf( app.state );
  const [ A, B ] = atoms;
  const wide = !!app.tableWide;
  const all = [ ...document.querySelectorAll( '#ptable .pt-cell' )];
  // The wide layout has no f-block markers.
  for( const m of all ) {
    if( m.classList.contains( 'pt-marker' )) {
      m.hidden = wide;
    }
  }
  const cells = wide ? 
    all.filter( c => !c.classList.contains( 'pt-marker' )) : 
    all;

  const rowOf = c => ( wide ? c.dataset.wideRow : c.dataset.row ) | 0;

  // Collapsed: the rows of the selected atoms in full, plus thin "peek"
  // slivers of their neighbouring rows (in table order: periods, then the
  // f-block rows), hinting that there is a whole table to expand.
  const layout = app.tableCollapsed
    ? new Map( collapsedRows( cells.map( rowOf ), atoms.map( el => tableRow( el, wide ))).map( r => [ r.row, r ]))
    : null;

  for( const c of cells ) {
    const z = +c.dataset.z;
    c.classList.toggle( 'active', z === A.z );
    c.classList.toggle( 'second', !!B && z === B.z );

    if( B && ( z === A.z || z === B.z )) {
      c.dataset.badge = z === A.z ? 'A' : 'B';
    } else { 
      delete c.dataset.badge;
    }

    const row = rowOf( c );
    const info = layout?.get( row );
    const peek = !!info?.peek;
    c.classList.toggle( 'peek', peek );
    c.hidden = !!layout && !info;

    if( c.tagName === 'BUTTON' ) 
      c.tabIndex = peek ? -1 : 0;

    if( peek ) {
      c.title = 'Show the whole periodic table';
    }
    else if( c.dataset.title ) {
      c.title = c.dataset.title;
    }

    c.style.gridColumn = wide ? c.dataset.wideCol : c.dataset.col;
    c.style.gridRow = layout ? ( info ? info.gridRow : 1 ) : row;
  }
  // The model notes sit in the expanded table's gap; collapsed, a dot on
  // the ▾ says there are some (model limits stay visible: AGENTS.md).
  const noted = atoms.reduce(( n, el ) => n + atomNotes( el ).length, 0 );
  const t = $( '#ptable-toggle' );

  t.textContent = app.tableCollapsed ? '▾' : '▴';     // the table sits above the view: it opens downward
  t.title = app.tableCollapsed ? 
    'Show entire periodic table' :
    'Collapse to a single period';
  t.setAttribute( 'aria-expanded', String( !app.tableCollapsed ));
  t.classList.toggle( 'noted', app.tableCollapsed && noted > 0 );
  $( '#ptable' ).classList.toggle( 'collapsed', app.tableCollapsed );
  $( '#ptable' ).classList.toggle( 'wide', wide );
  $( '#ptable' ).classList.toggle( 'picking', !!app.pickingSecond );
  $( '#pick-hint' ).hidden = !app.pickingSecond;
  syncTableNotes( app );
  fitLinks();
}

function syncTableNotes( app ) {
  syncNotes({ atoms: atomsOf( app.state ), collapsed: app.tableCollapsed,
    columns: app.tableWide ? TABLE_COLUMNS.wide : TABLE_COLUMNS.standard });
}

export function updateElement( app ) {
  updateTable( app );
  syncOrbitalControls( app );
  syncAtomNav( app );
}

// Frame rate and render resolution: the eye's details (js/details.js).
export function updatePerf( fps, renderK = 1, paused = false ) {
  const res = renderK > 1 ? `1/${ renderK } resolution` : 'full resolution';
  fps = paused ? 'paused' : `${ fps.toFixed( 0 ) } fps`;
  const perf = `${ fps } · ${ res }`;

  syncPerf( perf );
  // The resolution icon shows what is drawn (Auto may have dropped to half
  // or quarter): the nearest of the icons for k = 1, 2 and 4.
  const v = $( '#v-res' ), 
        k = String( renderK >= 4 ? 4 : renderK > 1 ? 2 : 1 );

  if( v.dataset.k !== k ) 
    v.dataset.k = k;
}
