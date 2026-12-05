// Pointer gestures shared by the periodic table and the view controls:
// long-press, and hover preview.

// Long-press (touch: the equivalent of shift-click). Fires after `ms` unless
// the pointer lifts or moves > 10 px first; the click that follows is
// swallowed by the cell's click handler, and the browser's long-press menu
// is suppressed.
export function onLongPress( el, fn, ms = 500 ) {
  let timer = null, x0 = 0, y0 = 0;
  const cancel = () => { if( timer ) { clearTimeout( timer ); timer = null; }};
  el.addEventListener( 'pointerdown', e => {
    if( e.button !== 0 ) return;
    delete el.dataset.longpressed;
    x0 = e.clientX; y0 = e.clientY;
    timer = setTimeout(() => { timer = null; el.dataset.longpressed = '1'; fn(); }, ms );
  });
  el.addEventListener( 'pointermove', e => { if( timer && Math.hypot( e.clientX - x0, e.clientY - y0 ) > 10 ) cancel(); });
  for( const ev of [ 'pointerup', 'pointercancel', 'pointerleave' ]) el.addEventListener( ev, cancel );
  el.addEventListener( 'contextmenu', e => e.preventDefault());
}

// Hover preview (mouse only): resting on an item inside `root` (matching
// `selector`, not disabled) for `delay` ms calls show(item); moving on to
// another item while previewing shows it at once (scrubbing); leaving for
// `linger` ms calls clear(). onEnter / onLeave(item) run as the pointer
// arrives at or leaves an item, for timers of the caller's own. Returns
// { hovered, cancel() (a click took over: stop previewing), reset() }.
export function hoverPreview( root, selector, { show, clear, delay = 150, linger = 120, onEnter = () => {}, onLeave = () => {}}) {
  let hovered = null, previewing = false, showTimer = null, clearTimer = null;
  root.addEventListener( 'pointerover', e => {
    if( e.pointerType !== 'mouse' ) return;
    const item = e.target.closest( selector );
    if( !item || item === hovered || item.disabled ) return;
    hovered = item;
    clearTimeout( showTimer ); clearTimeout( clearTimer );
    const go = () => { if( hovered === item ) { previewing = true; show( item ); }};
    if( previewing ) go(); else showTimer = setTimeout( go, delay );
    onEnter( item );
  });
  root.addEventListener( 'pointerout', e => {
    if( e.pointerType !== 'mouse' ) return;
    const item = e.target.closest( selector );
    if( !item || item !== hovered || ( e.relatedTarget && item.contains( e.relatedTarget ))) return;
    hovered = null;
    clearTimeout( showTimer );
    clearTimer = setTimeout(() => { if( !hovered ) { previewing = false; clear(); }}, linger );
    onLeave( item );
  });
  return {
    get hovered() { return hovered; },
    cancel() { clearTimeout( showTimer ); previewing = false; },
    reset() { clearTimeout( showTimer ); previewing = false; hovered = null; },
  };
}
