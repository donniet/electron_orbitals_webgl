// Where the view's overlay puts things, in CSS pixels from a pane's top-left
// (scaled by k on compact panes). Shared by the canvas overlay (overlay.js) and the
// DOM placed over it (atomnav.js, details.js), so they cannot drift apart.

import { TILE_H } from './tile.js';

/** Panes narrower than this (CSS px) get the compact overlay. */
export const COMPACT_W = 520;
/** Tile and margin scale for a pane this wide (CSS px). */
export const paneK = wCss => ( wCss < COMPACT_W ? 0.7 : 1 );

/** The element tile's inset from the pane's top-left corner (scaled by k). */
export const TILE_INSET = 16;
/** Bottom of the element tile. */
export const tileBottom = k => ( TILE_INSET + TILE_H ) * k;
/** Bottom of the element steppers under the tile. */
export const steppersBottom = k => tileBottom( k ) + 4 + 24;

/**
 * Detail lines (the eye's details): beside the tile, under the
 * configuration, on a full pane; under the steppers on a compact one.
 * Returns the first line's top (CSS px) and the line pitch.
 */
export function detailLines( k ) {
  return k < 1 ? { top: steppersBottom( k ) + 4, pitch: 14 } : { top: 16 + 64, pitch: 18 };
}
const DETAIL_ROWS = 2;
const detailsBottom = k => { const d = detailLines( k ); return d.top + DETAIL_ROWS * d.pitch; };

/**
 * The scale bar's y (CSS px below the pane top), right-aligned 12 px in:
 * under the radius label on a full pane; on a compact one (no radius label
 * there, the labels span the pane) beside the detail lines, below the
 * steppers.
 */
export const scaleBarY = k => ( k < 1 ? steppersBottom( k ) + 18 : 48 );

/**
 * Top of the details chart (CSS px below the pane top), right-aligned under
 * the scale bar: straight under it on a wide pane, below the labels and
 * details otherwise (they would collide).
 */
export function chartTop( wCss, k, details ) {
  if( wCss >= 700 ) return scaleBarY( k ) + 14;
  return Math.max( steppersBottom( k ), details ? detailsBottom( k ) : 0, scaleBarY( k )) + 14;
}

/** The pane whose top-right corner is the view's (rects in canvas px, y up): B side by side, A stacked. */
export function topRightPane( rects ) {
  let best = 0;
  rects.forEach(( r, i ) => {
    const b = rects[ best ];
    if( r.x + r.w > b.x + b.w || ( r.x + r.w === b.x + b.w && r.y + r.h > b.y + b.h )) best = i;
  });
  return best;
}
