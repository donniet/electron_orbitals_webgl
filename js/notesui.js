// Model notes in the periodic table (STYLE.md, "Model notes"): the caveats
// for each atom shown (js/facts.js atomNotes; AGENTS.md asks the UI to
// surface them) in the empty block above the transition metals, groups 3-12
// of periods 1-3 (columns 3-26 in the wide layout), with a leader line from
// each atom's notes to its cell. While comparing, each atom has its own
// notes, ordered by where their lines go so they don't cross. The collapsed
// table has no gap: the ▾ carries a dot instead (js/ui.js).

import { atomNotes } from './facts.js';
import { openFootnote } from './infoui.js';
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
  // The grid the lines keep to: the gutters between cells, from Sc and Ti
  // (first in row 4 in both layouts).
  const sc = at( rect( cellOf({ z: 21 }))), ti = at( rect( cellOf({ z: 22 })));
  const half = ( ti.l - sc.r ) / 2, pitch = ti.l - sc.l;
  const grid = {
    half, rowTop: sc.t, gutter: sc.t - half,
    column: x => sc.l - half + Math.round(( x - sc.l + half ) / pitch ) * pitch,   // the column gutter nearest x
  };

  // Lay the blocks out in this order and route their lines: each line has a
  // route or two (below); keep the pair that shares no stretch of gutter and
  // crosses least.
  const place = order => {
    const blocks = order.map(({ el, badge, notes }) => h( 'div', { class: 'pt-note' },
      h( 'div', { class: 'pt-note-head' },
        badge ? h( 'span', { class: 'pt-note-badge' }, badge ) : null,
        h( 'b', {}, el.symbol ), ` ${ el.name }` ),
      ...notes.map(({ text, foot }) => h( 'p', {}, text, foot ? footMark( foot ) : null ))));
    box.replaceChildren( ...blocks );
    // Each block's visible part, should its text overflow the gap and scroll.
    const shown = blocks.map( el => {
      const b = at( rect( el ));
      return { l: b.l, r: b.r, t: Math.max( b.t, gap.t ), b: Math.min( b.b, gap.b ) };
    });
    grid.floor = Math.min( Math.max( ...shown.map( b => b.b )) + 3, gap.b );
    const routes = order.map(( a, i ) => leaderPaths( shown[ i ], a.rect, shown.filter(( _, j ) => j !== i ), gap, grid ));
    let best = null;
    for( const paths of routes.reduce(( combos, r ) => combos.flatMap( c => r.map( p => [ ...c, p ])), [[]])) {
      const score = paths.reduce(( s, p, i ) => s + p.cost + paths.slice( i + 1 ).reduce(( t, q ) => t + tangle( p, q ), 0 ), 0 );
      if( !best || score < best.score ) best = { score, paths };
    }
    return { order, ...best };
  };
  // Left to right by where the lines go (the gap's left side, below it, its
  // right side), then by the cells; the other way round only if its lines
  // are better.
  noted.sort(( a, b ) => sideRank( a.rect, gap ) - sideRank( b.rect, gap ) || a.rect.l - b.rect.l );
  let laid = place( noted );
  if( noted.length === 2 && laid.score > 0 ) {
    const other = place([ ...noted ].reverse());
    if( other.score < laid.score ) laid = other;
    else place( noted );
  }
  laid.order.forEach(( a, i ) => {
    const pts = laid.paths[ i ];
    const line = cls => svgEl( 'polyline', { points: pts.map( p => p.join( ',' )).join( ' ' ), class: cls });
    const g = svgEl( 'g', { 'data-z': a.el.z });
    g.append( line( 'pt-leader-halo' ), line( 'pt-leader' ),
      svgEl( 'circle', { cx: pts[ 0 ][ 0 ], cy: pts[ 0 ][ 1 ], r: 2.2, class: 'pt-leader-dot' }));
    svg.append( g );
  });
}

// A note's footnote marker: a superscript * that opens ⓘ at the footnote.
const footMark = foot => h( 'button', { class: 'pt-note-foot', onclick: () => openFootnote( foot ),
  title: 'Which orbitals are filled: the footnote in ⓘ', 'aria-label': 'Footnote in ⓘ' }, '*' );

// Where a cell is from the gap: beside it on the left, below it, or beside
// it on the right. Rects are { l, t, r, b }.
function side( c, gap ) {
  if(( c.t + c.b ) / 2 > gap.b ) return 'below';
  return ( c.l + c.r ) / 2 < gap.l ? 'left' : 'right';
}
const sideRank = ( c, gap ) => ({ left: 0, below: 1, right: 2 })[ side( c, gap )];

// How badly two lines get in each other's way: a shared stretch of gutter
// (which would make them one line there) far outweighs a crossing.
function tangle( p, q ) {
  let t = 0;
  for( let i = 1; i < p.length; i++ ) {
    for( let j = 1; j < q.length; j++ ) {
      const [ a, b, c, d ] = [ p[ i - 1 ], p[ i ], q[ j - 1 ], q[ j ]];
      const shared = ( k, m ) => Math.abs( a[ k ] - b[ k ]) < 0.5 && Math.abs( c[ k ] - d[ k ]) < 0.5 && Math.abs( a[ k ] - c[ k ]) < 2 &&
        Math.min( Math.max( a[ m ], b[ m ]), Math.max( c[ m ], d[ m ])) - Math.max( Math.min( a[ m ], b[ m ]), Math.min( c[ m ], d[ m ]));
      const run = Math.max( shared( 0, 1 ) || 0, shared( 1, 0 ) || 0 );
      if( run > 0 ) t += 100 + run;
      else if( crosses( a, b, c, d )) t += 10;
    }
  }
  return t;
}
function crosses( a, b, c, d ) {
  const turn = ( p, q, r ) => Math.sign(( q[ 0 ] - p[ 0 ]) * ( r[ 1 ] - p[ 1 ]) - ( q[ 1 ] - p[ 1 ]) * ( r[ 0 ] - p[ 0 ]));
  return turn( a, b, c ) * turn( a, b, d ) <= 0 && turn( c, d, a ) * turn( c, d, b ) <= 0 &&
    Math.max( a[ 0 ], b[ 0 ]) >= Math.min( c[ 0 ], d[ 0 ]) && Math.max( c[ 0 ], d[ 0 ]) >= Math.min( a[ 0 ], b[ 0 ]) &&
    Math.max( a[ 1 ], b[ 1 ]) >= Math.min( c[ 1 ], d[ 1 ]) && Math.max( c[ 1 ], d[ 1 ]) >= Math.min( a[ 1 ], b[ 1 ]);
}

/**
 * The routes a leader line from note block b to its cell c can take, each
 * as points with a cost (all rects { l, t, r, b } in the table's
 * coordinates; others: the other blocks; gap: the notes' box; grid: the
 * gutters, from syncNotes). A line leaves b on the edge facing the cell and
 * keeps to the gutters between cells, so it never crosses a cell or a
 * block's text.
 */
function leaderPaths( b, c, others, gap, grid ) {
  const cx = ( c.l + c.r ) / 2;
  const clamp = ( v, lo, hi ) => Math.min( Math.max( v, lo ), hi );
  const route = ( cost, ...pts ) => Object.assign( pts.filter(( p, i ) => i === 0 || p[ 0 ] !== pts[ i - 1 ][ 0 ] || p[ 1 ] !== pts[ i - 1 ][ 1 ]), { cost });
  if( side( c, gap ) === 'below' ) {
    // Down from the block to the gutter under the gap. A cell in the row
    // just below is reached from above, straight along that gutter; a deeper
    // one down the column gutter nearest the block, then along the gutter
    // over its row onto its top edge. Either can instead come in along the
    // gutter under its row, onto its bottom edge, should the other line
    // take the first way.
    const x0 = clamp( cx, b.l + INSET, b.r - INSET ), y0 = grid.gutter;
    const corner = x => clamp( x, c.l + INSET, c.r - INSET );
    const xc = grid.column( x0 ), under = c.b + grid.half;
    const routes = [];
    if( Math.abs( c.t - grid.rowTop ) < 1 ) {
      const x = corner( x0 );
      routes.push( x === x0 ? route( 0, [ x0, b.b ], [ x0, c.t ]) : route( 0, [ x0, b.b ], [ x0, y0 ], [ x, y0 ], [ x, c.t ]));
    } else {
      const over = c.t - grid.half;
      routes.push( route( 0, [ x0, b.b ], [ x0, y0 ], [ xc, y0 ], [ xc, over ], [ corner( xc ), over ], [ corner( xc ), c.t ]));
    }
    routes.push( route( 1, [ x0, b.b ], [ x0, y0 ], [ xc, y0 ], [ xc, under ], [ corner( xc ), under ], [ corner( xc ), c.b ]));
    return routes;
  }
  const right = side( c, gap ) === 'right';
  const blocked = others.some( o => ( right ? o.l >= b.r : o.r <= b.l ));
  // Cells beside the gap are reached along the gutters between rows (from
  // the free channel at the gap's edge), onto the corner nearest the gap:
  // the gutter above the cell's row, or, when another block takes this
  // side, below the blocks and along the gutter under the row, so the two
  // lines keep apart. A cell in the top row is reached from the side.
  const channel = right ? gap.r + 4 : gap.l - 4, corner = right ? c.l + INSET : c.r - INSET;
  if( blocked ) {
    const x = right ? b.r - INSET : b.l + INSET, gutter = c.b + grid.half;
    return [ route( 0, [ x, b.b ], [ x, grid.floor ], [ channel, grid.floor ], [ channel, gutter ], [ corner, gutter ], [ corner, c.b ]) ];
  }
  const gutter = c.t - grid.half, y = clamp( gutter, b.t + INSET, b.b - INSET ), x = right ? b.r : b.l;
  if( y < gutter ) return [ route( 0, [ x, y ], [ channel, y ], [ channel, gutter ], [ corner, gutter ], [ corner, c.t ]) ];
  if( y === gutter ) return [ route( 0, [ x, y ], [ corner, gutter ], [ corner, c.t ]) ];
  return [ route( 0, [ x, y ], leaderEnd( c, x, y )) ];
}

// Where the line from (x, y) towards the cell's centre meets its border.
function leaderEnd( c, x, y ) {
  const cx = ( c.l + c.r ) / 2, cy = ( c.t + c.b ) / 2;
  const dx = x - cx, dy = y - cy;
  const t = Math.min( dx ? ( c.r - c.l ) / 2 / Math.abs( dx ) : Infinity, dy ? ( c.b - c.t ) / 2 / Math.abs( dy ) : Infinity );
  return t < 1 ? [ cx + dx * t, cy + dy * t ] : [ cx, cy ];
}
