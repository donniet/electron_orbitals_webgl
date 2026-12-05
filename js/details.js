// The eye's details on the view (#vdetails; STYLE.md): the radial density
// chart and the frame rate, right-aligned under the scale bar of the
// top-right pane (overlaylayout.js). The chart is radial.js's
// with its legend drawn in and a backing card, in the view's theme;
// clicking it cycles Shells -> Subshells (-> A vs B when comparing);
// hovering reads values. The element facts are drawn by the overlay.

import { createRadialPlot, radialMode } from './radial.js';
import { paneK, chartTop, topRightPane } from './overlaylayout.js';
import { $ } from './dom.js';

let plot = null;

export function buildDetails( app ) {
  plot = createRadialPlot( $( '#vradial' ), $( '#vradial-tip' ), { theme: 'auto', backing: true });
  $( '#vradial' ).addEventListener( 'click', () => {
    const { state } = app;
    const modes = state.second ? [ 'shell', 'subshell', 'compare' ] : [ 'shell', 'subshell' ];
    const now = modes.indexOf( radialMode( state, state.element ));
    app.setRadialMode( modes[( now + 1 ) % modes.length ]);
  });
}

/** Shown only in the details state (labels shown, details on). */
export const detailsShown = state => state.overlay && !!state.details;

let placed = '';
/**
 * Place the box under the top-right pane's scale bar and size the chart to
 * the pane; returns true when its size changed (redraw the chart).
 */
export function placeDetails( views, canvas, state ) {
  const box = $( '#vdetails' );
  box.hidden = !detailsShown( state );
  if( box.hidden || !canvas.clientWidth ) return false;
  const dpr = canvas.width / canvas.clientWidth;
  const r = views[ topRightPane( views.map( v => v.geo.rect ))].geo.rect;
  const wCss = r.w / dpr, k = paneK( wCss );
  const top = ( canvas.height - r.y - r.h + chartTop( wCss, k, true ) * dpr ) / canvas.height;
  const right = ( canvas.width - r.x - r.w ) / canvas.width;
  const w = Math.round( Math.min( 300, wCss - 24 )), h = k < 1 ? 110 : 150;
  const key = `${ top }|${ right }|${ w }|${ h }`;
  if( key === placed ) return false;
  placed = key;
  box.style.top = `${( 100 * top ).toFixed( 4 )}%`;
  box.style.right = `calc(${( 100 * right ).toFixed( 4 )}% + 12px)`;
  const c = $( '#vradial' );
  c.style.width = `${ w }px`;
  c.style.height = `${ h }px`;
  return true;
}

/** Draw the chart (state, and the view geometry it shares its r axis with). */
export function drawDetails( state, geo ) {
  if( plot && detailsShown( state )) plot.draw( state, geo );
}

/** The frame-rate line under the chart. */
export function syncPerf( text ) {
  const p = $( '#vperf' );
  if( p && p.textContent !== text ) p.textContent = text;
}

/** For saving a PNG: the chart canvas and where it sits over the view (CSS px), or null. */
export function detailsImage( state ) {
  if( !detailsShown( state )) return null;
  const c = $( '#vradial' ), v = $( '#view' ).getBoundingClientRect(), b = c.getBoundingClientRect();
  return { canvas: c, x: b.left - v.left, y: b.top - v.top, w: b.width, h: b.height };
}
