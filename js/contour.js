// Marching squares: the closed loops of a level set on a square lattice.
//
// Used by the lobe icons' tracer (js/lobetrace.js); tools/gen_icons.py
// mirrors it step for step (contour_loops), so the two produce the same
// points in the same order.

// The loops where the lattice `g` crosses `level`. `g` holds (N+1)² values,
// row by row (g[ j * ( N + 1 ) + i ] at column i, row j). Each loop is a list
// of [ x, y ] lattice points (x along a row, y down the rows), interpolated
// linearly along the cell edges. A cell whose corners alternate (a saddle)
// is split by the average of its four corners. Loops close only where the
// level set does: keep the border below `level` (e.g. zero it) to close
// them all. Loops of 3 points or fewer are dropped.
export function contourLoops( g, N, level ) {
  const at = ( i, j ) => g[ j * ( N + 1 ) + i ];

  // A crossing on an edge: its key and its interpolated point.
  // hEdge: (i, j) - (i+1, j); vEdge: (i, j) - (i, j+1).
  const hEdge = ( i, j ) => {
    const a = at( i, j ), b = at( i + 1, j );
    return [ `h${ i },${ j }`, [ i + ( level - a ) / ( b - a ), j ]];
  };
  const vEdge = ( i, j ) => {
    const a = at( i, j ), b = at( i, j + 1 );
    return [ `v${ i },${ j }`, [ i, j + ( level - a ) / ( b - a )]];
  };

  // One or two segments per cell, each a pair of edge crossings.
  const segs = [];
  for( let j = 0; j < N; j++ ) {
    for( let i = 0; i < N; i++ ) {
      const tl = at( i, j ) > level, tr = at( i + 1, j ) > level;
      const br = at( i + 1, j + 1 ) > level, bl = at( i, j + 1 ) > level;
      const T = () => hEdge( i, j ), B = () => hEdge( i, j + 1 );
      const L = () => vEdge( i, j ), Rt = () => vEdge( i + 1, j );
      const idx =
        ( tl ? 8 : 0 ) | ( tr ? 4 : 0 ) | ( br ? 2 : 0 ) | ( bl ? 1 : 0 );
      const corners =
        at( i, j ) + at( i + 1, j ) + at( i + 1, j + 1 ) + at( i, j + 1 );
      const center = corners / 4 > level;
      switch( idx ) {
        case 1:
        case 14:
          segs.push([ L(), B()]);
          break;
        case 2:
        case 13:
          segs.push([ B(), Rt()]);
          break;
        case 3:
        case 12:
          segs.push([ L(), Rt()]);
          break;
        case 4:
        case 11:
          segs.push([ T(), Rt()]);
          break;
        case 6:
        case 9:
          segs.push([ T(), B()]);
          break;
        case 7:
        case 8:
          segs.push([ L(), T()]);
          break;
        case 5:
          if( center ) {
            segs.push([ L(), T()], [ B(), Rt()]);
          } else {
            segs.push([ L(), B()], [ T(), Rt()]);
          }
          break;
        case 10:
          if( center ) {
            segs.push([ T(), Rt()], [ L(), B()]);
          } else {
            segs.push([ L(), T()], [ B(), Rt()]);
          }
          break;
        default:
          break;
      }
    }
  }

  // Join segments that share an edge crossing into loops.
  const byKey = new Map();
  segs.forEach(( s, n ) => {
    for( const [ key ] of s ) {
      if( !byKey.has( key )) {
        byKey.set( key, []);
      }
      byKey.get( key ).push( n );
    }
  });

  const used = new Set(), loops = [];
  for( let n = 0; n < segs.length; n++ ) {
    if( used.has( n ))
      continue;
    used.add( n );
    const loop = [ segs[ n ][ 0 ][ 1 ], segs[ n ][ 1 ][ 1 ]];
    let key = segs[ n ][ 1 ][ 0 ];
    for( ;; ) {
      const next = ( byKey.get( key ) ?? []).find( m => !used.has( m ));
      if( next == null )
        break;
      used.add( next );
      const [ a, b ] = segs[ next ];
      const far = a[ 0 ] === key ? b : a;
      loop.push( far[ 1 ]);
      key = far[ 0 ];
    }
    if( loop.length > 3 ) {
      loops.push( loop );
    }
  }
  return loops;
}
