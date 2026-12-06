// The orbital controls drawn on a 2-D canvas, for video frames. The live
// view shows them as DOM over its canvas (js/orbitalui.js), which a video
// frame cannot capture, so record.js draws this picture of them instead:
// the chips with their electron counts and shown / hidden / partly shown /
// picked states, and the core menus and axis fans the pick has opened
// (not what a hover opened, nor the Valence and All buttons), in the
// bottom-right corner. Sizes, colors and halos follow css/style.css
// (.vorbs and what is in it, .v-lobe); keep the two in step.

import { chipRows, configModel, shownState } from './orbitalpick.js';
import { iconPath, labelSize, labelUnder, axisLabel } from './orbicons.js';

const FONT = 'system-ui, sans-serif';
const ICON = 34;                        // icon size; its drawing is in an 18-unit box
const THEME = {                         // --ov-fg, --ov-halo, --ov-bg
  dark: { fg: '#f4f6fa', halo: 'rgba(0,0,0,0.9)', bg: '#000' },
  white: { fg: '#11141a', halo: 'rgba(255,255,255,0.9)', bg: '#fff' },
};
const ICON_SHADOWS = [ 1, 3 ];          // .v-lobe: drop-shadow(0 0 1px) drop-shadow(0 0 3px)
const TEXT_SHADOWS = [ 2, 5, 9 ];       // text-shadow: 0 0 2px, 0 0 5px, 0 0 9px

/**
 * Draw the controls into `canvas` (cleared first), bottom-right.
 *   atoms     the atoms shown ([A] or [A, B])
 *   visible   the orbitals shown (state.visible)
 *   pick      what was picked (app.orbPick; null: everything)
 *   mode      'dark' | 'white'
 *   scale     canvas pixels per CSS pixel
 */
export function drawOrbitalChips( canvas, { atoms, visible, pick, mode, scale }) {
  const ctx = canvas.getContext( '2d' );
  ctx.clearRect( 0, 0, canvas.width, canvas.height );
  const theme = THEME[ mode ] ?? THEME.dark;
  const W = canvas.width / scale, H = canvas.height / scale;   // CSS px
  const m = configModel;
  const look = key => ({
    shown: shownState( m.keyOrbitals( key, atoms ), visible, atoms ),
    pressed: m.pressed( pick, key ),
  });
  const { list, pop } = chipRows( atoms );
  const open = m.opens( pick, atoms );
  const chip = spec => chipItem( ctx, spec, look( spec.key ), theme, scale );
  const axis = spec => axisItem( ctx, spec, look( spec.key ), theme, scale );

  ctx.save();
  ctx.scale( scale, scale );
  // .vorbs: right 12px, bottom 12px, at most 32% - 20px wide; the chips
  // wrap upward from its bottom. The stack (.vo-pop) sits on top of it, at
  // most 60% of the width, rows 4px apart, bottom row first.
  const right = W - 12;
  let bottom = H - 12;
  bottom = placeRows( ctx, wrap( list.map( chip ), 0.32 * W - 20 ), right, bottom ) - 4;
  for( const row of pop ) {
    if( !( row.menu ? open.menus.has( row.menu ) : open.fans.has( row.fan ))) continue;
    const items = row.menu ? row.items.map( chip ) : row.items.map( axis );
    bottom = placeRows( ctx, wrap( items, 0.6 * W ), right, bottom ) - 4;
  }
  ctx.restore();
}

// ------------------------------------------------------------ layout
// An item is { w, h, alpha, draw(x, y) } in CSS px (x, y: its top-left).

// Flex rows that wrap (.vo-list, .vo-menu, .vo-fan): 2px gaps, the first
// line on top.
function wrap( items, maxW ) {
  const lines = [];
  for( const it of items ) {
    const line = lines.at( -1 );
    if( line && line.w + 2 + it.w <= maxW ) { line.items.push( it ); line.w += 2 + it.w; line.h = Math.max( line.h, it.h ); }
    else lines.push({ items: [ it ], w: it.w, h: it.h });
  }
  return lines;
}

// Draw the lines right-aligned at `right`, the last line's bottom at
// `bottom`, items centred in their line; returns the top.
function placeRows( ctx, lines, right, bottom ) {
  const height = lines.reduce(( s, l ) => s + l.h, 0 ) + 2 * Math.max( 0, lines.length - 1 );
  let y = bottom - height;
  const top = y;
  for( const line of lines ) {
    let x = right - line.w;
    for( const it of line.items ) {
      ctx.save();
      ctx.globalAlpha = it.alpha;
      it.draw( x, y + ( line.h - it.h ) / 2 );
      ctx.restore();
      x += it.w + 2;
    }
    y += line.h + 2;
  }
  return top;
}

// ------------------------------------------------------------ items

// .vchip: 40px high, 3px padding, the icon, the count as a superscript
// (10px, margin 1px 1px 0 -2px). Pressed: a solid disc.
function chipItem( ctx, { label, shape, count, core }, look, theme, s ) {
  ctx.font = `10px ${ FONT }`;
  const cw = count != null ? ctx.measureText( count ).width : 0;
  const w = 3 + ICON + ( count != null ? cw - 1 : 0 ) + 3, h = 40;
  return {
    w, h, alpha: look.shown === 'empty' ? 0.35 : 1,
    draw( x, y ) {
      if( look.pressed ) disc( ctx, x, y, w, h, 20, theme, s );
      drawIcon( ctx, x + 3, y + 3, shape, label, core, look, theme, s );
      if( count != null ) {
        drawText( ctx, count, x + 3 + ICON - 2, y + 4, { size: 10, align: 'left', alpha: dim( look ) ? 0.6 : 1 }, look, theme, s );
      }
      if( look.shown === 'some' ) badge( ctx, x + w - 6, y + h - 6, look, theme );
    },
  };
}

// .vaxis: at least 40px wide, padding 3px 3px 2px; a column (1px gaps) of
// the icon, the name under it when too long for the icon (10px), and the
// pips (9px, one line per atom); line height 1.1.
function axisItem( ctx, { shape, pips }, look, theme, s ) {
  const label = axisLabel( shape ), under = labelUnder( label );
  ctx.font = `10px ${ FONT }`;
  const aw = under ? ctx.measureText( label ).width : 0;
  ctx.font = `9px ${ FONT }`;
  const pw = Math.max( 0, ...pips.map( p => ctx.measureText( p ).width ));
  const w = Math.max( 40, Math.max( ICON, aw, pw ) + 6 );
  const h = 3 + ICON + ( under ? 1 + 11 : 0 ) + ( pips.length ? 1 + 9.9 * pips.length : 0 ) + 2;
  return {
    w, h, alpha: look.shown === 'empty' ? 0.35 : 1,
    draw( x, y ) {
      if( look.pressed ) disc( ctx, x, y, w, h, 10, theme, s );
      const cx = x + w / 2;
      drawIcon( ctx, cx - ICON / 2, y + 3, shape, under ? null : label, 0, look, theme, s );
      let ty = y + 3 + ICON + 1;
      if( under ) { drawText( ctx, label, cx, ty + 0.5, { size: 10, align: 'center' }, look, theme, s ); ty += 12; }
      pips.forEach(( p, i ) => drawText( ctx, p, cx, ty + 9.9 * i + 0.45,
        { size: 9, align: 'center', alpha: 0.85 * ( dim( look ) ? 0.6 : 1 ) }, look, theme, s ));
      if( look.shown === 'some' ) badge( ctx, x + w - 6, y + h - 6, look, theme );
    },
  };
}

// Hidden and not picked: dashed outline, no fill, faded name and count.
const dim = look => look.shown === 'none' && !look.pressed;

// Pressed: the button a disc of --ov-fg, ringed by the halo (box-shadow
// 0 0 0 2px halo, 0 0 8px halo); its contents in --ov-bg.
function disc( ctx, x, y, w, h, r, theme, s ) {
  ctx.save();
  ctx.fillStyle = theme.halo;
  ctx.shadowColor = theme.halo;
  ctx.shadowBlur = 8 * s;
  ctx.beginPath();
  ctx.roundRect( x - 2, y - 2, w + 4, h + 4, r + 2 );
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = theme.fg;
  ctx.beginPath();
  ctx.roundRect( x, y, w, h, r );
  ctx.fill();
}

// Partly shown: a half-filled dot, 6px, bottom-right (::after), centred at (cx, cy).
function badge( ctx, cx, cy, look, theme ) {
  const color = look.pressed ? theme.bg : theme.fg;
  ctx.save();
  ctx.fillStyle = theme.halo;                       // box-shadow: 0 0 0 1px halo
  ctx.beginPath(); ctx.arc( cx, cy, 4, 0, 2 * Math.PI ); ctx.fill();
  ctx.fillStyle = color;                             // left half filled
  ctx.beginPath(); ctx.arc( cx, cy, 3, Math.PI / 2, 3 * Math.PI / 2 ); ctx.fill();
  ctx.strokeStyle = color;                           // 1.2px border
  ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.arc( cx, cy, 2.4, 0, 2 * Math.PI ); ctx.stroke();
  ctx.restore();
}

// A lobe icon (orbicons.js lobeIcon, .v-lobe) at (x, y): the outline
// filled at 30% and stroked (dashed and empty when hidden), the name inside
// on a halo; the whole with a drop-shadow halo unless pressed.
function drawIcon( ctx, x, y, shape, label, core, look, theme, s ) {
  const color = look.pressed ? theme.bg : theme.fg, hidden = dim( look );
  shadowed( ctx, x, y, ICON, ICON, look.pressed ? [] : ICON_SHADOWS, true, theme.halo, s, g => {
    g.scale( ICON / 18, ICON / 18 );
    const path = new Path2D( iconPath( shape, core ));
    g.fillStyle = g.strokeStyle = color;
    if( !core && !hidden ) {
      g.globalAlpha = 0.3;
      g.fill( path, 'evenodd' );
    }
    g.globalAlpha = hidden ? 0.7 : 1;
    if( hidden ) g.setLineDash([ 1.4, 2.2 ]);
    g.lineWidth = 1.1;
    g.lineJoin = 'round';
    g.stroke( path );
    if( label ) {
      g.setLineDash([]);
      g.globalAlpha = hidden ? 0.6 : 1;
      g.font = `700 ${ labelSize( label )}px ${ FONT }`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineJoin = 'miter';
      g.strokeStyle = look.pressed ? theme.fg : theme.halo;     // paint-order: stroke
      g.lineWidth = look.pressed ? 2.2 : 1.6;
      g.strokeText( label, 9, 9 );
      g.fillText( label, 9, 9 );
    }
  });
}

// Text with the controls' text-shadow halo (none when pressed); `y` is the
// top of its line box.
function drawText( ctx, text, x, y, { size, align, alpha = 1 }, look, theme, s ) {
  ctx.font = `${ size }px ${ FONT }`;
  const w = ctx.measureText( text ).width;
  const left = align === 'center' ? x - w / 2 : x;
  shadowed( ctx, left, y, w, size * 1.1, look.pressed ? [] : TEXT_SHADOWS, false, theme.halo, s, g => {
    g.globalAlpha = alpha;
    g.fillStyle = look.pressed ? theme.bg : theme.fg;
    g.font = `${ size }px ${ FONT }`;
    g.textBaseline = 'top';
    g.fillText( text, 0, 0 );
  });
}

// Paint `paint(g)` (CSS px, origin at the box's top-left) for a w x h box
// at (x, y) with halo shadows: chained, each blurring what is drawn so far
// (CSS filter: drop-shadow() drop-shadow()), or all from the paint itself
// (text-shadow). Canvas shadowBlur, like a CSS blur radius, is twice the
// Gaussian's standard deviation; it is in device px.
const PAD = 14;
function shadowed( ctx, x, y, w, h, blurs, chained, halo, s, paint ) {
  const cw = Math.ceil(( w + 2 * PAD ) * s ), ch = Math.ceil(( h + 2 * PAD ) * s );
  const layer = () => {
    const c = document.createElement( 'canvas' );
    c.width = cw; c.height = ch;
    return [ c, c.getContext( '2d' )];
  };
  const [ src, g ] = layer();
  g.scale( s, s );
  g.translate( PAD, PAD );
  paint( g );
  let out = src;
  if( blurs.length ) {
    const [ dst, o ] = layer();
    o.shadowColor = halo;
    if( chained ) {
      let cur = src;
      for( const b of blurs ) {
        const [ next, n ] = layer();
        n.shadowColor = halo;
        n.shadowBlur = b * s;
        n.drawImage( cur, 0, 0 );
        cur = next;
      }
      o.drawImage( cur, 0, 0 );
    } else {
      // Shadows only (the image itself drawn off the canvas, its shadow
      // offset back on), the last one first like CSS, then the image once.
      o.shadowOffsetX = cw;
      for( const b of [ ...blurs ].reverse()) {
        o.shadowBlur = b * s;
        o.drawImage( src, -cw, 0 );
      }
      o.shadowColor = 'transparent';
      o.shadowOffsetX = 0;
      o.drawImage( src, 0, 0 );
    }
    out = dst;
  }
  ctx.drawImage( out, x - PAD, y - PAD, cw / s, ch / s );
}
