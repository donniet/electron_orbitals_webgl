// Value controls on the view (#vbar .vadjust; STYLE.md "Value button"):
// Exposure, Tone and Depth fog. Each is a button showing its value under
// the icon; its slider opens in a row above it (js/popover.js), on hover or
// pinned by a click or tap. Double-clicking the slider's name resets it.
// Each control is one spec below: its slider, what moving it does, and how
// the state shows on it.

import { $, h } from './dom.js';
import { createPopover } from './popover.js';
import { DEFAULTS, exposureText } from './settings.js';

// Exposure moves in third-stops: value n -> density 2^(n/3), within the
// model's range [0.01, 3]; 0 is the default (1).
const EXPOSURE_MIN = 0.01, EXPOSURE_MAX = 3;
const exposureToDensity = n => Math.min( EXPOSURE_MAX, Math.max( EXPOSURE_MIN, 2 ** ( n / 3 )));
const densityToExposure = d => Math.round( 3 * Math.log2( d ));
// Depth fog's slider: 0 is off, n = 1..19 is strength 0.05 (n + 1), so
// 0.10 to 1.00 in steps of 0.05 (the shader's uFog; 0.6 by default).
const fogToStrength = n => 0.05 * ( n + 1 );
const strengthToFog = s => Math.min( 19, Math.max( 1, Math.round( s / 0.05 ) - 1 ));

// A curve y = f(t), t in [0, 1], drawn in the icon's 18-unit box.
function curve( f ) {
  let d = '';
  for( let i = 0; i <= 16; i++ ) {
    const t = i / 16;
    d += `${ i ? 'L' : 'M' }${( 3 + 12 * t ).toFixed( 2 )} ${( 15 - 12 * f( t )).toFixed( 2 )}`;
  }
  return d;
}
// Tone icon: brightness = t^gamma.
const toneCurve = gamma => curve( t => t ** gamma );
// Depth fog icon: brightness exp(-(3 s d)^2) against depth d (front at the
// left), as the shader dims detections; s = 0 (off) is flat.
const fogCurve = s => curve( t => Math.exp( -(( 3 * s * t ) ** 2 )));

const SVG = '<svg class="v-ico" aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-linecap="round"';
const FRAME = '<rect x="2" y="2" width="14" height="14" rx="2.5" stroke-width="1" opacity="0.5"/>';

const TONE_WHAT = 'brightness = (count ÷ full)^γ. Lower lifts single detections; 1 is linear.';
const FOG_WHAT = 'dims each detection by how far it lies behind the front of the atom (or the cut plane), ' +
  'falling off with depth squared: a depth cue, not physics.';

/**
 * id: the elements' ids (#v-<id>, -btn, -pop, -wrap, -slider, -val, -cap);
 * open: its ?open= name; range: [min, max, step] of the slider; icon: SVG;
 * input(app, n): the slider moved to n; reset(app); view(state) -> what it
 * shows: { value (slider), text (in the row), cap (under the icon; default
 * text), label (aria), tip (button), sliderTip, paths: { id: d } (icon),
 * disabled }.
 */
const SPECS = [
  {
    id: 'exposure', open: 'exposure', name: 'Exposure', range: [ -20, 5, 1 ],
    icon: `${ SVG } stroke-width="1.6"><rect x="2" y="2" width="14" height="14" rx="2.5"/><path d="M2.8 15.2 15.2 2.8"/><path d="M4.5 6.5h4M6.5 4.5v4M10 12.5h4"/></svg>`,
    input: ( app, n ) => app.setDensity( exposureToDensity( n )),
    reset: app => app.setDensity( DEFAULTS.density ),
    view( state ) {
      const text = exposureText( state.density );
      const what = state.equalize
        ? 'with Equalize on, each orbital\'s peak expected detections per pixel is exposure × 20.'
        : 'mean electron detections per pixel per frame (if the whole atom were in view). More exposure, less noise.';
      return {
        value: densityToExposure( state.density ), text, label: `Exposure ${ text }`,
        tip: `Exposure ${ text }: ${ what } Hover or click to adjust.`,
        sliderTip: `Exposure: ${ what } Double-click the name to reset.`,
      };
    },
  },
  {
    id: 'gamma', open: 'tone', name: 'Tone', range: [ 0.2, 1.5, 0.05 ],
    icon: `${ SVG }>${ FRAME }<path id="v-tone-curve" stroke-width="1.7"/></svg>`,
    input: ( app, n ) => app.setGamma( n ),
    reset: app => app.setGamma( DEFAULTS.gamma ),
    view( state ) {
      const g = state.gamma.toFixed( 2 );
      return {
        value: state.gamma, text: `γ ${ g }`, cap: `γ ${ g }`,      // thin space: fits the ring
        label: `Tone γ ${ g }`,
        tip: `Tone γ ${ g }: ${ TONE_WHAT } Hover or click to adjust.`,
        sliderTip: `Tone: ${ TONE_WHAT } Double-click the name to reset.`,
        paths: { 'v-tone-curve': toneCurve( state.gamma )},
      };
    },
  },
  // Depth fog starts at Off. It needs nearest color (a blended pixel has no
  // single depth), so under X-ray it is disabled and says why.
  {
    id: 'fog', open: 'fog', name: 'Depth fog', range: [ 0, 19, 1 ],
    icon: `${ SVG }>${ FRAME }<path id="v-fog-fill" fill="currentColor" fill-opacity="0.35" stroke="none"/>` +
      '<path id="v-fog-curve" stroke-width="1.7"/></svg>',
    input( app, n ) {
      if( n > 0 ) app.setFogStrength( fogToStrength( n ));
      app.setFog( n > 0 );
    },
    reset: app => app.setFog( false ),
    view( state ) {
      const on = state.fogOn, s = state.fogStrength, nearest = state.color === 'nearest';
      const text = on ? s.toFixed( 2 ) : 'off';
      const d = fogCurve( on ? s : 0 );
      return {
        value: on ? strengthToFog( s ) : 0, text, label: `Depth fog ${ text }`, disabled: !nearest,
        tip: nearest
          ? `Depth fog ${ text }: ${ FOG_WHAT } Hover or click to adjust; the far left is off. (f)`
          : `Depth fog needs X-ray off: a blended pixel has no single depth. It ${ FOG_WHAT } (f turns X-ray off and fog on.)`,
        sliderTip: `Depth fog: ${ FOG_WHAT } The far left is off. Double-click the name to turn it off.`,
        paths: { 'v-fog-curve': d, 'v-fog-fill': `${ d }L15 15L3 15Z` },
      };
    },
  },
];

const controls = [];      // [{ spec, popover, parts }]

export function buildValueControls( app ) {
  const root = $( '#vbar .vadjust' );
  const openParam = new URLSearchParams( location.search ).get( 'open' );     // for screenshots
  for( const spec of SPECS ) {
    const { id, name } = spec;
    const [ min, max, step ] = spec.range;
    const input = h( 'input', { id: `v-${ id }`, type: 'range', min, max, step });
    const lbl = h( 'span', { class: 'v-lbl', 'data-reset': id }, h( 'span', {}, name ), h( 'output', { id: `v-${ id }-val` }));
    const slider = h( 'label', { class: 'vslider', id: `v-${ id }-slider` }, lbl, input );
    const pop = h( 'div', { id: `v-${ id }-pop`, class: 'vpop', hidden: true }, slider );
    const cap = h( 'span', { class: 'v-cap', id: `v-${ id }-cap` });
    const btn = h( 'button', { id: `v-${ id }-btn`, class: 'vtog vadj', 'aria-label': name, 'aria-expanded': 'false' });
    btn.innerHTML = spec.icon;
    btn.append( cap );
    const wrap = h( 'div', { class: 'vpop-wrap', id: `v-${ id }-wrap` }, pop, btn );
    root.append( wrap );

    input.addEventListener( 'input', () => spec.input( app, +input.value ));
    lbl.addEventListener( 'dblclick', e => { e.preventDefault(); spec.reset( app ); });
    const popover = createPopover({ wrap, btn, pop, hover: true });
    if( openParam === spec.open ) requestAnimationFrame(() => popover.open( true ));
    controls.push({ spec, popover, parts: { input, val: lbl.querySelector( 'output' ), cap, btn, slider }});
  }
}

export function syncValueControls( state ) {
  for( const { spec, popover, parts: { input, val, cap, btn, slider }} of controls ) {
    const v = spec.view( state );
    input.value = v.value;
    val.textContent = v.text;
    cap.textContent = v.cap ?? v.text;
    for( const [ id, d ] of Object.entries( v.paths ?? {})) btn.querySelector( `#${ id }` ).setAttribute( 'd', d );
    btn.disabled = !!v.disabled;
    if( v.disabled ) popover.close();
    btn.title = v.tip;
    btn.setAttribute( 'aria-label', v.label );
    slider.title = v.sliderTip;
  }
}
