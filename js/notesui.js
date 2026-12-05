// Model notes in the periodic table (STYLE.md, "Model notes"): the caveats
// for each atom shown (js/facts.js atomNotes; AGENTS.md asks the UI to
// surface them) in the empty block above the transition metals, groups 3-12
// of periods 1-3 (columns 3-26 in the wide layout), with a leader line from
// each atom's notes to its cell. While comparing, each atom has its own
// notes, ordered by where their lines go so they don't cross. The collapsed
// table has no gap: the ▾ carries a dot instead (js/ui.js).

import { atomNotes } from './facts.js';
import { $, h } from './dom.js';

const SVG = 'http://www.w3.org/2000/svg';
const INSET = 8;               // a line leaves its block at least this far from a corner

const svgEl = ( tag, attrs ) => {
  const el = document.createElementNS( SVG, tag );
  for( const [ k, v ] of Object.entries( attrs )) el.setAttribute( k, v );
  return el;
};

export function buildNotes() {
  // The grid item takes the gap; the box inside is positioned over it, so
  // long notes scroll rather than grow the table's rows.
  $( '#ptable' ).append(
    h( 'div', { id: 'pt-notes', class: 'pt-notes', hidden: '' },
      h( 'div', { class: 'pt-notes-box', role: 'note', 'aria-label': 'Model notes' })),
    svgEl( 'svg', { id: 'pt-leaders', class: 'pt-leaders', 'aria-hidden': 'true' }));
}

/**
 * Show the notes for these atoms ([A] or [A, B]) in a table of `columns`
 * columns. Call after the cells are placed (updateTable) and when the table
 * changes size.
 */
export function syncNotes({ atoms, collapsed, columns }) {
  const pt = $( '#ptable' ), wrap = $( '#pt-notes' ), box = wrap.firstChild, svg = $( '#pt-leaders' );
  const cellOf = el => pt.querySelector( `.pt-cell[data-z="${ el.z }"]` );
  const noted = atoms.map(( el, i ) => ({ el, badge: atoms.length > 1 ? 'AB'[ i ] : '', notes: atomNotes( el ), cell: cellOf( el )}))
    .filter( a => a.notes.length && a.cell && !a.cell.hidden );
  svg.replaceChildren();
  wrap.hidden = collapsed || pt.hidden || noted.length === 0;
  if( wrap.hidden ) { box.replaceChildren(); return; }
  wrap.style.gridRow = '1 / 4';
  wrap.style.gridColumn = `3 / ${ columns - 5 }`;        // up to the p-block's six columns
  const rect = el => el.getBoundingClientRect();
  const o = rect( pt );
  const at = r => ({ l: r.left - o.left, t: r.top - o.top, r: r.right - o.left, b: r.bottom - o.top });
  const gap = at( rect( box ));
  for( const a of noted ) a.rect = at( rect( a.cell ));
  // Left to right by where the lines go (the gap's left side, below it, its
  // right side), then by the cells, so the lines don't cross.
  noted.sort(( a, b ) => sideRank( a.rect, gap ) - sideRank( b.rect, gap ) || a.rect.l - b.rect.l );
  const blocks = noted.map(({ el, badge, notes }) => h( 'div', { class: 'pt-note' },
    h( 'div', { class: 'pt-note-head' },
      badge ? h( 'span', { class: 'pt-note-badge' }, badge ) : null,
      h( 'b', {}, el.symbol ), ` ${ el.name }` ),
    ...notes.map( n => h( 'p', {}, n ))));
  box.replaceChildren( ...blocks );

  // Each block's visible part, should its text overflow the gap and scroll.
  const shown = blocks.map( el => {
    const b = at( rect( el ));
    return { l: b.l, r: b.r, t: Math.max( b.t, gap.t ), b: Math.min( b.b, gap.b ) };
  });
  noted.forEach(( a, i ) => {
    const pts = leaderPath( shown[ i ], a.rect, shown.filter(( _, j ) => j !== i ), gap );
    const line = cls => svgEl( 'polyline', { points: pts.map( p => p.join( ',' )).join( ' ' ), class: cls });
    const g = svgEl( 'g', { 'data-z': a.el.z });
    g.append( line( 'pt-leader-halo' ), line( 'pt-leader' ),
      svgEl( 'circle', { cx: pts[ 0 ][ 0 ], cy: pts[ 0 ][ 1 ], r: 2.2, class: 'pt-leader-dot' }));
    svg.append( g );
  });
}

// Where a cell is from the gap: beside it on the left, below it, or beside
// it on the right. Rects are { l, t, r, b }.
function side( c, gap ) {
  if(( c.t + c.b ) / 2 > gap.b ) return 'below';
  return ( c.l + c.r ) / 2 < gap.l ? 'left' : 'right';
}
const sideRank = ( c, gap ) => ({ left: 0, below: 1, right: 2 })[ side( c, gap )];

/**
 * The leader line from a note block b to its cell c, as points (all
 * { l, t, r, b } in the table's coordinates; others: the other blocks; gap:
 * the notes' box). It leaves b on the edge facing the cell; a line going
 * down drops below every block first, so lines never cross a block's text.
 */
function leaderPath( b, c, others, gap ) {
  const cx = ( c.l + c.r ) / 2, cy = ( c.t + c.b ) / 2;
  const clamp = ( v, lo, hi ) => Math.min( Math.max( v, lo ), hi );
  const floor = Math.min( Math.max( b.b, ...others.map( o => o.b )) + 3, gap.b );
  const where = side( c, gap );
  const pts = [];
  if( where === 'below' ) {
    const x = clamp( cx, b.l + INSET, b.r - INSET );
    pts.push([ x, b.b ]);
    if( floor > b.b && cy > floor ) pts.push([ x, floor ]);
  } else {
    const right = where === 'right';
    const blocked = others.some( o => ( right ? o.l >= b.r : o.r <= b.l ));
    // Cells beside the gap are reached along the gutters between rows (from
    // the free channel at the gap's edge), onto the corner nearest the gap:
    // the gutter above the cell's row, or, when another block takes this
    // side, below the blocks and along the gutter under the row, so the two
    // lines keep apart. A cell in the top row is reached from the side.
    const channel = right ? gap.r + 4 : gap.l - 4, corner = right ? c.l + INSET : c.r - INSET;
    if( blocked ) {
      const x = right ? b.r - INSET : b.l + INSET, gutter = c.b + 1.5;
      return [[ x, b.b ], [ x, floor ], [ channel, floor ], [ channel, gutter ], [ corner, gutter ], [ corner, c.b ]];
    }
    const gutter = c.t - 1.5, y = clamp( gutter, b.t + INSET, b.b - INSET );
    pts.push([ right ? b.r : b.l, y ]);
    if( y < gutter ) return [ ...pts, [ channel, y ], [ channel, gutter ], [ corner, gutter ], [ corner, c.t ] ];
    if( y === gutter ) return [ ...pts, [ corner, gutter ], [ corner, c.t ] ];
  }
  pts.push( leaderEnd( c, ...pts.at( -1 )));
  return pts;
}

// Where the line from (x, y) towards the cell's centre meets its border.
function leaderEnd( c, x, y ) {
  const cx = ( c.l + c.r ) / 2, cy = ( c.t + c.b ) / 2;
  const dx = x - cx, dy = y - cy;
  const t = Math.min( dx ? ( c.r - c.l ) / 2 / Math.abs( dx ) : Infinity, dy ? ( c.b - c.t ) / 2 / Math.abs( dy ) : Infinity );
  return t < 1 ? [ cx + dx * t, cy + dy * t ] : [ cx, cy ];
}
