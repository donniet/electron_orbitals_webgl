// Pointer gestures shared by the periodic table and the view controls.

// Long-press (touch: the equivalent of shift-click). Fires after `ms` unless
// the pointer lifts or moves > 10 px first; the click that follows is
// swallowed by the cell's click handler, and the browser's long-press menu
// is suppressed.
export function onLongPress(el, fn, ms = 500) {
  let timer = null, x0 = 0, y0 = 0;
  const cancel = () => { if (timer) { clearTimeout(timer); timer = null; } };
  el.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    delete el.dataset.longpressed;
    x0 = e.clientX; y0 = e.clientY;
    timer = setTimeout(() => { timer = null; el.dataset.longpressed = '1'; fn(); }, ms);
  });
  el.addEventListener('pointermove', e => { if (timer && Math.hypot(e.clientX - x0, e.clientY - y0) > 10) cancel(); });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(ev, cancel);
  el.addEventListener('contextmenu', e => e.preventDefault());
}
