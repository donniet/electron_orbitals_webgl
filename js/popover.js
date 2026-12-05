// A bar button that opens a row above it (STYLE.md, "Popover row"): the
// palette picker and the Exposure and Tone sliders. One is open at a time.
//
//   click / tap      open and pin it: it stays until the button is clicked
//                    again, a click lands elsewhere, or Esc
//   hover (mouse)    with { hover: true }, resting on the button opens it
//                    too; it closes when the mouse has left the button and
//                    the row for a moment, unless pinned
//   using the row    (pressing in it, e.g. dragging a slider) pins it
//
// The row is placed over the button by CSS and kept on the stage here.

const HOVER_OPEN_MS = 150, HOVER_CLOSE_MS = 400;
let current = null;           // the open popover

/**
 * wrap holds btn and pop (pop is positioned above btn by CSS). onClose runs
 * whenever the row closes. Returns { open(pin), close(), isOpen }.
 */
export function createPopover({ wrap, btn, pop, hover = false, onClose = () => {}}) {
  let pinned = false, openTimer = null, closeTimer = null;
  const stage = document.getElementById( 'stage' );

  // Shift the row if where CSS puts it would clip it (again
  // whenever it or the stage changes size: fonts loading, a phone turning).
  const clamp = () => {
    if( pop.hidden ) return;
    pop.style.marginLeft = '0px';
    const r = pop.getBoundingClientRect(), s = stage.getBoundingClientRect();
    pop.style.marginLeft = `${ Math.max( s.left + 8 - r.left, 0 ) + Math.min( s.right - 8 - r.right, 0 )}px`;
  };
  const ro = new ResizeObserver( clamp );
  ro.observe( pop );
  ro.observe( stage );

  const stopTimers = () => { clearTimeout( openTimer ); clearTimeout( closeTimer ); };
  const self = {
    get isOpen() { return !pop.hidden; },
    open( pin = true ) {
      stopTimers();
      if( current && current !== self ) current.close();
      current = self;
      pinned = pinned || pin;
      if( !pop.hidden ) return;
      pop.hidden = false;
      btn.setAttribute( 'aria-expanded', 'true' );
      clamp();
    },
    close() {
      stopTimers();
      pinned = false;
      if( current === self ) current = null;
      if( pop.hidden ) return;
      pop.hidden = true;
      btn.setAttribute( 'aria-expanded', 'false' );
      onClose();
    },
  };

  btn.addEventListener( 'click', e => {
    if( !pop.hidden && pinned ) { self.close(); return; }
    self.open( true );
    // From the keyboard (no pointer: detail 0), go into the row.
    if( e.detail === 0 ) pop.querySelector( 'input, button' )?.focus();
  });
  pop.addEventListener( 'pointerdown', () => { pinned = true; });
  if( hover ) {
    wrap.addEventListener( 'pointerenter', e => {
      if( e.pointerType !== 'mouse' ) return;
      clearTimeout( closeTimer );
      // Hovering never takes over from a row the viewer pinned.
      if( pop.hidden && !( current && current !== self && current.pinned )) {
        openTimer = setTimeout(() => self.open( false ), HOVER_OPEN_MS );
      }
    });
    wrap.addEventListener( 'pointerleave', e => {
      if( e.pointerType !== 'mouse' ) return;
      clearTimeout( openTimer );
      if( !pop.hidden && !pinned ) closeTimer = setTimeout(() => self.close(), HOVER_CLOSE_MS );
    });
  }
  Object.defineProperty( self, 'pinned', { get: () => pinned });

  // Close on a click elsewhere, or Esc (before the app's own Esc handling).
  document.addEventListener( 'pointerdown', e => { if( !pop.hidden && !wrap.contains( e.target )) self.close(); });
  document.addEventListener( 'keydown', e => {
    if( e.key === 'Escape' && !pop.hidden ) {
      const inside = wrap.contains( document.activeElement );
      self.close();
      if( inside ) btn.focus();
      e.stopPropagation();
    }
  }, true );
  return self;
}
