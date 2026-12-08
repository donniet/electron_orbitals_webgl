// The 2D overlay drawn over the WebGL canvas: per pane the atomic-radius
// ring, the element tile and labels (and the eye's details), one scale bar,
// the axes gizmo, a divider between two panes, and in the eye's details
// the about card (about.js). Used by the live view (main.js), video frames
// (record.js) and the print page. Where things go is in overlaylayout.js,
// shared with the DOM placed over the canvas.

import { ORBITALS } from './orbitals.js';
import { qToMat3, hslCss, BOHR_PM } from './math.js';
import { drawElementTile, TILE_W } from './tile.js';
import { paneK, scaleBarY, detailLines, topRightPane, bottomLeftPane, cardSpot, cardFloor, TILE_INSET } from './overlaylayout.js';
import { periodGroup, en } from './facts.js';
import { drawAboutCard } from './about.js';

// Fill text with a halo in the background color so labels stay legible
// over the atomic-radius ring and the speckle.
function haloText( ctx, text, x, y, halo, width ) {
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.strokeStyle = halo;
  ctx.lineWidth = width;
  ctx.strokeText( text, x, y );
  ctx.restore();
  ctx.fillText( text, x, y );
}

// Everything drawOverlay reads, as a string: an unchanged key means an
// unchanged drawing, so the live view can skip redrawing it. Keep it in step
// with drawOverlay and the functions it calls.
export function overlayKey( canvas, state, views, scale = null, { chart = false, link = null, frame = null } = {}) {
  const visible = state.preview ?? state.visible;
  return [
    canvas.width, canvas.height, scale ?? canvas.clientWidth, state.overlay, state.mode, !!state.details, chart, link,
    frame ? `${ frame.x },${ frame.y },${ frame.w },${ frame.h }` : '',
    state.orientation.join(), visible ? visible.map( v => ( v ? 1 : 0 )).join( '' ) : '',
    ...views.map(({ element, geo: { rect: r, halfExtent }}) =>
      `${ element.z }:${ r.x },${ r.y },${ r.w },${ r.h }:${ halfExtent[ 1 ]}` ),
  ].join( '|' );
}

// views: [{ element, geo }] with geo.rect in device px, GL origin
// (bottom-left), from renderer.renderViews. Each pane gets its own atomic-radius
// ring and element tile; the scale bar and the axes marker (shared scale and
// orientation) are drawn once, and two panes are separated by a thin divider.
// `scale`: device pixels per CSS pixel. Defaults to the canvas' on-screen
// ratio; give it for canvases that are not in the page (video frames).
// The scale bar sits top-right, under the radius label (overlaylayout.js).
// With the details (state.details) and a link (about.js deepLink), the
// about card goes in the bottom-left pane under its tile (overlaylayout.js
// cardSpot; chart: the view shows the details chart, in the top-right pane).
// `frame` (device px, top-left origin): the rectangle the drawing is for,
// if not the whole canvas: the Render preview (js/recordui.js) draws the
// output frame's overlay over the view, the panes at their crop rectangles,
// and the axes gizmo and the divider go by the frame. (Panes are placed by
// their rects either way.)
// Returns { card }: where the card went (about.js drawAboutCard), or null.
export function drawOverlay( canvas, state, views, scale = null, { chart = false, link = null, frame = null } = {}) {
  const ctx = canvas.getContext( '2d' );
  const hgt = canvas.height;
  ctx.clearRect( 0, 0, canvas.width, hgt );
  if( !state.overlay ) return { card: null };
  const dpr = scale ?? ( canvas.width / canvas.clientWidth || 1 );
  const f = frame ?? { x: 0, y: 0, w: canvas.width, h: hgt };
  const cssWidth = f.w / dpr;
  const fg = state.mode === 'white' ? 'rgba(0,0,0,0.55)' : 'rgba(255,255,255,0.55)';
  const halo = state.mode === 'white' ? 'rgba(255,255,255,0.9)' : 'rgba(0,0,0,0.9)';
  const hw = 4 * dpr;

  // Canvas text/line state persists between frames, so isolate this draw
  // and start from known settings.
  ctx.save();
  // The scale is shared between panes, so one scale bar is drawn, in the
  // top-right pane (overlaylayout.js). Each pane's ring, labels and tile are clipped to the pane, so a ring
  // larger than its pane (zoomed in, or sized for the bigger atom) never
  // spills into the neighbouring pane.
  const tr = topRightPane( views.map( v => v.geo.rect ));    // the scale bar goes there, under the radius label
  views.forEach(({ element, geo }, i ) => {
    const r = geo.rect;
    const box = { left: r.x, top: hgt - r.y - r.h, w: r.w, h: r.h };
    ctx.save();
    ctx.beginPath();
    ctx.rect( box.left, box.top, box.w, box.h );
    ctx.clip();
    drawPane( ctx, state, element, geo, box,
      { dpr, fg, halo, hw, badge: views.length > 1 ? 'AB'[ i ] : null,
        scaleBar: i === tr });
    ctx.restore();
  });

  // The about card, in the bottom-left pane under its tile.
  let card = null;
  if( state.details && link && views.length ) {
    const rects = views.map( v => v.geo.rect ), bl = bottomLeftPane( rects );
    const r = rects[ bl ], wCss = r.w / dpr, k = paneK( wCss );
    const top = hgt - r.y - r.h, spot = cardSpot( wCss, k, chart && bl === tr );
    ctx.save();
    ctx.beginPath();
    ctx.rect( r.x, top, r.w, r.h );
    ctx.clip();
    card = drawAboutCard( ctx, { left: r.x + spot.left * dpr, top: top + spot.top * dpr, w: spot.w,
      bottom: top + r.h - cardFloor( k ) * dpr, dpr, mode: state.mode, link });
    ctx.restore();
  }

  // Divider between two panes: at the second pane's left edge (side by
  // side) or top edge (one over the other).
  if( views.length > 1 ) {
    const r = views[ 1 ].geo.rect;
    ctx.strokeStyle = fg;
    ctx.lineWidth = 1 * dpr;
    ctx.beginPath();
    if( r.x > views[ 0 ].geo.rect.x ) { ctx.moveTo( r.x + 0.5, f.y ); ctx.lineTo( r.x + 0.5, f.y + f.h ); }
    else { const yTop = hgt - r.y - r.h; ctx.moveTo( f.x, yTop + 0.5 ); ctx.lineTo( f.x + f.w, yTop + 0.5 ); }
    ctx.stroke();
  }

  // Axes gizmo (atom frame axes projected to the screen), bottom-left.
  const k = paneK( cssWidth );
  const m = qToMat3( state.orientation );   // atom -> view
  const gx = f.x + 50 * k * dpr, gy = f.y + f.h - 50 * k * dpr, gl = 34 * k * dpr;
  ctx.font = `${ 12 * dpr }px system-ui, sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  const axes = [ 0, 1, 2 ]
    .map( a => ({ a, v: [ m[ 0 ][ a ], m[ 1 ][ a ], m[ 2 ][ a ]]}))
    .sort(( p, q ) => p.v[ 2 ] - q.v[ 2 ]);      // draw back-to-front
  for( const { a, v } of axes ) {
    const o = ORBITALS.find( orb => orb.subshell === '2p' && orb.axis === a );
    ctx.strokeStyle = ctx.fillStyle = hslCss( o.hue, 90, state.mode === 'white' ? 40 : 60 );
    ctx.lineWidth = 2 * dpr;
    ctx.beginPath();
    ctx.moveTo( gx, gy );
    ctx.lineTo( gx + v[ 0 ] * gl, gy - v[ 1 ] * gl );
    ctx.stroke();
    ctx.fillText( 'xyz'[ a ], gx + v[ 0 ] * ( gl + 9 * dpr ) - 3 * dpr, gy - v[ 1 ] * ( gl + 9 * dpr ) + 4 * dpr );
  }
  ctx.restore();
  return { card };
}

// One pane: atomic-radius ring, scale bar and element tile within `box`
// (device px, top-left origin).
function drawPane( ctx, state, el, geo, box, { dpr, fg, halo, hw, scaleBar = true, badge = null }) {
  const pxPerBohr = box.h / ( 2 * geo.halfExtent[ 1 ]);
  const cx = box.left + box.w / 2, cy = box.top + box.h / 2;
  // Compact overlay on narrow panes (phones in portrait, split views).
  const k = paneK( box.w / dpr );           // tile and margins
  const compact = k < 1;
  const kt = compact ? 0.8 : 1;           // label text

  ctx.font = `${ 12 * dpr }px system-ui, sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.lineWidth = 1 * dpr;

  // Ring at the element's Rahm atomic radius (free-atom density 0.001
  // e/bohr^3); the view itself is still sized to fit the model's cloud.
  const r = ( el.atomicRadius / BOHR_PM ) * pxPerBohr;
  ctx.strokeStyle = fg;
  ctx.setLineDash([ 6 * dpr, 6 * dpr ]);
  ctx.beginPath();
  ctx.arc( cx, cy, r, 0, 2 * Math.PI );
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = fg;
  haloText( ctx, `${ Math.round( el.atomicRadius )} pm`, cx + r * 0.707 + 4 * dpr, cy - r * 0.707 - 4 * dpr, halo, hw );

  // Scale bar: 1 Å, or 1 a0 if that is too long; top-right, under the
  // radius label (overlaylayout.js).
  if( scaleBar ) drawScaleBar( ctx, box, pxPerBohr, k, { dpr, fg, halo, hw });
  drawPaneLabel( ctx, state, el, box, k, kt, { dpr, fg, halo, hw, badge, compact });

  // An atom with none of the shown orbitals occupied draws nothing: say so,
  // rather than leave an empty pane that looks broken.
  const visible = state.preview ?? state.visible;
  if( visible && !el.occupancy.some(( c, i ) => c > 0 && visible[ i ])) {
    ctx.font = `${ 13 * kt * dpr }px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = fg;
    haloText( ctx, `${ el.name } has no electrons in the orbitals shown`, cx, cy, halo, hw );
  }
}

function drawScaleBar( ctx, box, pxPerBohr, k, { dpr, fg, halo, hw }) {
  let len = 100 / BOHR_PM, label = '1 Å';
  if( len * pxPerBohr > box.w * 0.3 ) { len = 1; label = '1 a₀'; }
  const bx = box.left + box.w - 12 * dpr - len * pxPerBohr;
  const by = box.top + scaleBarY( k ) * dpr;
  ctx.strokeStyle = ctx.fillStyle = fg;
  ctx.lineWidth = 2 * dpr;
  ctx.beginPath();
  ctx.moveTo( bx, by ); ctx.lineTo( bx + len * pxPerBohr, by );
  ctx.moveTo( bx, by - 4 * dpr ); ctx.lineTo( bx, by + 4 * dpr );
  ctx.moveTo( bx + len * pxPerBohr, by - 4 * dpr ); ctx.lineTo( bx + len * pxPerBohr, by + 4 * dpr );
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  haloText( ctx, label, bx + ( len * pxPerBohr ) / 2, by - 7 * dpr, halo, hw );   // centred above the bar
}

// Element tile (as on the print page) with name, category
// and configuration beside it, top-left of the pane.
function drawPaneLabel( ctx, state, el, box, k, kt, { dpr, fg, halo, hw, badge, compact }) {
  const tx = box.left + TILE_INSET * k * dpr, ty = box.top + TILE_INSET * k * dpr;
  drawElementTile( ctx, el, tx, ty, k * dpr );
  if( badge ) {                              // A / B, matching the periodic table
    const r = 9 * k * dpr, bx = tx + TILE_W * k * dpr, by = ty;
    ctx.beginPath();
    ctx.arc( bx, by, r, 0, 2 * Math.PI );
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.fillStyle = '#111';
    ctx.font = `700 ${ 11 * k * dpr }px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText( badge, bx, by + 0.5 * dpr );
  }
  const lx = tx + ( TILE_W * k + 10 ) * dpr;
  ctx.fillStyle = state.mode === 'white' ? 'rgba(0,0,0,0.8)' : 'rgba(255,255,255,0.85)';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = `600 ${ 18 * kt * dpr }px system-ui, sans-serif`;
  haloText( ctx, el.name, lx, ty + 4 * kt * dpr, halo, hw );
  ctx.fillStyle = fg;
  ctx.font = `${ 12 * kt * dpr }px system-ui, sans-serif`;
  haloText( ctx, el.category, lx, ty + 28 * kt * dpr, halo, hw );
  haloText( ctx, el.configShort, lx, ty + 46 * kt * dpr, halo, hw );

  // Rahm atomic radius of this pane's atom: top-right of the pane, or (on
  // compact panes, where it would collide with the name) a fourth line
  // under the configuration.
  const pm = Math.round( el.atomicRadius ), a0 = ( el.atomicRadius / BOHR_PM ).toFixed( 2 );
  ctx.fillStyle = state.mode === 'white' ? 'rgba(0,0,0,0.6)' : 'rgba(255,255,255,0.6)';
  if( compact ) {
    ctx.font = `${ 10 * dpr }px ui-monospace, monospace`;
    haloText( ctx, `Rahm radius ${ pm } pm`, lx, ty + 64 * kt * dpr, halo, hw );
  } else {
    ctx.font = `${ 12 * dpr }px ui-monospace, monospace`;
    ctx.textAlign = 'right';
    haloText( ctx, `Rahm atomic radius = ${ pm } pm (${ a0 } a₀)`, box.left + box.w - 12 * dpr, box.top + 10 * dpr, halo, hw );
  }

  // The eye's details: period / group, electronegativity and first
  // ionization energy, beside the tile (or under the steppers, compact).
  if( state.details ) {
    const d = detailLines( k );
    const x = compact ? tx : lx;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = `${ 12 * kt * dpr }px system-ui, sans-serif`;
    ctx.fillStyle = fg;
    [ `Period / group ${ periodGroup( el )}`, `χ ${ en( el )} · IE ${ el.ionizationEnergy.toFixed( 2 )} eV` ]
      .forEach(( line, n ) => haloText( ctx, line, x, box.top + ( d.top + n * d.pitch ) * dpr, halo, hw ));
  }
}
