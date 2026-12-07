// Model notes in the periodic table (STYLE.md, "Model notes"): the caveats
// for each atom shown (js/facts.js atomNotes; AGENTS.md asks the UI to
// surface them) in the empty block above the transition metals, groups 3-12
// of periods 1-3 (columns 3-26 in the wide layout), with a leader line from
// each atom's notes to its cell. While comparing, each atom has its own
// notes, ordered by where their lines go so they don't cross. A note's
// mark (* or †) opens its footnote under it, in place (?foot=hund opens
// one at start, for screenshots). The collapsed table has no gap: the ▾
// carries a dot instead (js/ui.js).

import { atomNotes, FOOTNOTES } from './facts.js';
import { $, h } from './dom.js';

const openFeet = new Set();     // the footnotes shown, by name (FOOTNOTES)
let last = null;                // syncNotes' arguments, to lay out again when one opens

const SVG = 'http://www.w3.org/2000/svg';

const svgEl = ( tag, attrs ) => {
  const el = document.createElementNS( SVG, tag );
  for( const [ k, v ] of Object.entries( attrs )) el.setAttribute( k, v );
  return el;
};

export function buildNotes() {
  const foot = new URLSearchParams( location.search ).get( 'foot' );
  if( foot in FOOTNOTES ) openFeet.add( foot );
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
  last = { atoms, collapsed, columns };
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

  // Lay the blocks out in this order and draw their lines: straight, from
  // the block's text to the cell's border.
  const place = order => {
    const blocks = order.map(({ el, badge, notes }) => h( 'div', { class: 'pt-note' },
      h( 'div', { class: 'pt-note-head' },
        badge ? h( 'span', { class: 'pt-note-badge' }, badge ) : null,
        h( 'b', {}, el.symbol ), ` ${ el.name }` ),
      ...notes.flatMap(({ text, foot }) => [
        h( 'p', { class: text.length < 32 ? 'short' : null }, text, foot ? footMark( foot ) : null ),
        foot && openFeet.has( foot ) ? footnote( foot ) : null ])));
    box.replaceChildren( ...blocks );
    // Each block's visible part, should its text overflow the gap and scroll;
    // and its lines of text, which its leader line starts from.
    const shown = blocks.map( el => {
      const b = at( rect( el ));
      return { l: b.l, r: b.r, t: Math.max( b.t, gap.t ), b: Math.min( b.b, gap.b ) };
    });
    const text = blocks.map( el => {
      const range = document.createRange();
      range.selectNodeContents( el );
      return [ ...range.getClientRects() ].map( at )
        .filter( r => r.r - r.l > 0.5 && r.b > gap.t && r.t < gap.b )
        .map( r => ({ l: r.l - 2, r: r.r + 2, t: Math.max( r.t, gap.t ), b: Math.min( r.b, gap.b ) + 1 }));
    });
    // Each line can leave from a few points of its text; keep the pair that
    // gets in the way least (through notes text is worst, its own or the
    // other atom's, then across each other, then over the other atom's
    // cell), then the shortest.
    const starts = order.map(( a, i ) => leaderLines( text[ i ].length ? text[ i ] : [ shown[ i ]], a.rect ));
    // (In pixels of line: a cell passed over is worth a longer line, notes
    // text never.)
    const cost = lines => lines.reduce(( s, [ p, q ], i ) => s +
      2000 * lines.filter(( [ c, d ], j ) => j > i && crosses( p, q, c, d )).length +
      order.reduce(( t, a, j ) => t + ( j === i ? 0 : 3000 * meets( p, q, shown[ j ]) + 200 * meets( p, q, a.rect )), 0 ) +
      3000 * text[ i ].filter( r => meets( p, q, { l: r.l + 2, r: r.r - 2, t: r.t + 1, b: r.b - 2 })).length +
      Math.hypot( q[ 0 ] - p[ 0 ], q[ 1 ] - p[ 1 ]), 0 );
    let lines = null, score = Infinity;
    for( const pair of starts.reduce(( combos, r ) => combos.flatMap( c => r.map( l => [ ...c, l ])), [[]])) {
      const s = cost( pair );
      if( s < score ) { lines = pair; score = s; }
    }
    return { order, lines, score };
  };
  // Left to right by where the lines go (the gap's left side, below it, its
  // right side), then by the cells; the other way round only if its lines
  // are clearer.
  noted.sort(( a, b ) => sideRank( a.rect, gap ) - sideRank( b.rect, gap ) || a.rect.l - b.rect.l );
  let laid = place( noted );
  if( noted.length === 2 && laid.score >= 200 ) {
    const other = place([ ...noted ].reverse());
    if( other.score < laid.score ) laid = other;
    else place( noted );
  }
  // White, as the cell's outline: solid for A (or the one atom), dotted for B.
  laid.order.forEach(( a, i ) => {
    const pts = laid.lines[ i ], b = a.badge === 'B';
    const line = cls => svgEl( 'polyline', { points: pts.map( p => p.join( ',' )).join( ' ' ), class: cls });
    const g = svgEl( 'g', { 'data-z': a.el.z, class: b ? 'pt-leader-b' : 'pt-leader-a' });
    g.append( line( 'pt-leader-halo' ), line( 'pt-leader' ),
      svgEl( 'circle', { cx: pts[ 0 ][ 0 ], cy: pts[ 0 ][ 1 ], r: 2.2, class: 'pt-leader-dot' }));
    svg.append( g );
  });
}

// A note's footnote mark (* or †, superscript): opens or closes the
// footnote under the note, and lays the notes out again.
const footMark = foot => {
  const open = openFeet.has( foot );
  return h( 'button', {
    class: 'pt-note-foot', 'aria-expanded': String( open ),
    title: open ? 'Hide the footnote' : 'Show the footnote', 'aria-label': open ? 'Hide the footnote' : 'Show the footnote',
    onclick: () => {
      if( !openFeet.delete( foot )) openFeet.add( foot );
      if( last ) syncNotes( last );
    },
  }, FOOTNOTES[ foot ].mark );
};

// A footnote: its mark and text, and its list of [ term, what ] if any.
function footnote( name ) {
  const { mark, text, list } = FOOTNOTES[ name ];
  return h( 'div', { class: 'pt-foot', 'data-foot': name },
    h( 'p', {}, h( 'sup', {}, mark ), ` ${ text }${ list ? ':' : '' }` ),
    list ? h( 'dl', {}, ...list.flatMap(([ k, what ]) => [ h( 'dt', {}, k ), h( 'dd', {}, what )])) : null );
}

// Where a cell is from the gap: beside it on the left, below it, or beside
// it on the right. Rects are { l, t, r, b }.
function side( c, gap ) {
  if(( c.t + c.b ) / 2 > gap.b ) return 'below';
  return ( c.l + c.r ) / 2 < gap.l ? 'left' : 'right';
}
const sideRank = ( c, gap ) => ({ left: 0, below: 1, right: 2 })[ side( c, gap )];

// The leader lines to cell c from the note whose lines of text are boxes
// (all { l, t, r, b } in the table's coordinates), each [ start, end ]:
// from the point of a line of text nearest the cell's centre, or a point
// along its bottom, straight to where that line meets the cell's border.
function leaderLines( boxes, c ) {
  const cx = ( c.l + c.r ) / 2, cy = ( c.t + c.b ) / 2;
  const clamp = ( v, lo, hi ) => Math.min( Math.max( v, lo ), hi );
  return boxes.flatMap( b => [[ clamp( cx, b.l, b.r ), clamp( cy, b.t, b.b ) ],
    ...[ 0, 0.25, 0.5, 0.75, 1 ].map( f => [ b.l + f * ( b.r - b.l ), b.b ])])
    .map( start => [ start, leaderEnd( c, ...start ) ]);
}

// Whether segments ab and cd cross or touch.
function crosses( a, b, c, d ) {
  const turn = ( p, q, r ) => Math.sign(( q[ 0 ] - p[ 0 ]) * ( r[ 1 ] - p[ 1 ]) - ( q[ 1 ] - p[ 1 ]) * ( r[ 0 ] - p[ 0 ]));
  return turn( a, b, c ) * turn( a, b, d ) <= 0 && turn( c, d, a ) * turn( c, d, b ) <= 0 &&
    Math.max( a[ 0 ], b[ 0 ]) >= Math.min( c[ 0 ], d[ 0 ]) && Math.max( c[ 0 ], d[ 0 ]) >= Math.min( a[ 0 ], b[ 0 ]) &&
    Math.max( a[ 1 ], b[ 1 ]) >= Math.min( c[ 1 ], d[ 1 ]) && Math.max( c[ 1 ], d[ 1 ]) >= Math.min( a[ 1 ], b[ 1 ]);
}

// Whether segment ab passes through rect r.
function meets( a, b, r ) {
  const inside = ([ x, y ]) => x > r.l && x < r.r && y > r.t && y < r.b;
  const corners = [[ r.l, r.t ], [ r.r, r.t ], [ r.r, r.b ], [ r.l, r.b ]];
  return inside( a ) || inside( b ) || corners.some(( p, i ) => crosses( a, b, p, corners[( i + 1 ) % 4 ]));
}

// Where the line from (x, y) towards the cell's centre meets its border.
function leaderEnd( c, x, y ) {
  const cx = ( c.l + c.r ) / 2, cy = ( c.t + c.b ) / 2;
  const dx = x - cx, dy = y - cy;
  const t = Math.min( dx ? ( c.r - c.l ) / 2 / Math.abs( dx ) : Infinity, dy ? ( c.b - c.t ) / 2 / Math.abs( dy ) : Infinity );
  return t < 1 ? [ cx + dx * t, cy + dy * t ] : [ cx, cy ];
}
