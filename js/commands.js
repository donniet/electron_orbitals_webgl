// Every action with a key or a button in the bar or the dock, listed once:
// its key(s) and the line in the ⓘ sheet's key list (help), its button,
// what it does (run), and how the button shows the state (a toggle's
// pressed and tip, or sync for the rest). bindCommands wires the keys and
// buttons; syncCommands updates the buttons; keyHelp lists the keys.
// (The orbital chips, palette picker, value controls and steppers have
// modules of their own.)

import { $ } from './dom.js';
import { RES_K } from './settings.js';

const RES_NEXT = { auto: 'full', full: 'half', half: 'quarter', quarter: 'auto' };
const RES_TEXT = {
  auto: 'Auto: full resolution, dropping to half, then quarter, only if frames are slow (Expected: half or lower)',
  full: 'Full: one sample per screen pixel',
  half: 'Half: one sample per 2×2 pixels (crisp grains, faster)',
  quarter: 'Quarter: one sample per 4×4 pixels (coarse grains, fastest)',
};
const capital = s => s[ 0 ].toUpperCase() + s.slice( 1 );
const LABELS_TIP = {
  shown: 'Labels: shown. Click to add the details: period and group, electronegativity, ionization ' +
    'energy, the radial density chart and the frame rate. (o)',
  details: 'Labels: shown with details. Click for a clean picture: the labels, scale, axes and the controls ' +
    'over the view hide (saved pictures and videos leave the labels out too). (o)',
  hidden: 'Labels: hidden, a clean picture. Click to show the labels and controls again. (o)',
};
const MOMENTUM_WHAT = 'Draws each detection as a short line along a momentum the electron could have there ' +
  '(from its local momentum spread, the Wigner function). No arrowheads: +p and −p are equally likely. (m)';

// Depth fog, momentum lines and the phase / momentum palettes color the
// nearest detection: turning them on turns X-ray off.
const nearest = app => { if( app.state.color !== 'nearest' ) app.setColor( 'nearest' ); };
// Momentum lines and those palettes draw single detections: turning them on turns Expected off.
const detections = app => { if( app.state.expected ) app.setExpected( false ); };

/**
 * keys: KeyboardEvent.key values; help: [keys, what] for the ⓘ sheet (also
 * for gestures, with no keys); button: the id it is wired to; run(app);
 * pressed(state) and tip(state) for a toggle; sync(button, state) otherwise;
 * disabled(state).
 */
export const COMMANDS = [
  { help: [ 'drag', 'rotate' ]},
  { help: [ 'scroll / pinch', 'zoom' ]},
  { keys: [ 'ArrowLeft' ], run: app => app.stepAtom( 0, -1 )},
  { keys: [ 'ArrowRight' ], help: [ '← →', 'element' ], run: app => app.stepAtom( 0, +1 )},
  {
    keys: [ ' ' ], help: [ 'space', 'pause' ], button: 'v-play',
    run: app => app.setPaused( !app.state.paused ),
    sync( play, state ) {
      play.classList.toggle( 'on', state.paused );       // on: show the play glyph
      play.setAttribute( 'aria-label', state.paused ? 'Play' : 'Pause' );
      play.title = state.paused ? 'Play (space)' : 'Pause (space)';
    },
  },
  {
    button: 'v-step', run: app => app.step(), disabled: s => !s.paused,
    sync( step, state ) { step.title = state.paused ? 'Step: draw one new frame' : 'Step: draw one new frame (pause first)'; },
  },
  { keys: [ 'r' ], help: [ 'r', 'reset' ], button: 'v-reset', run: app => app.reset()},
  { keys: [ 's' ], help: [ 's', 'save PNG' ], button: 'v-save', run: app => app.savePng()},
  { keys: [ 'p' ], help: [ 'p', 'print' ], button: 'v-print', run: app => app.openPrintPage()},
  {
    // The eye: labels and controls shown, with details, or a clean picture.
    keys: [ 'o' ], help: [ 'o', 'labels: shown, details, hidden' ], button: 'v-overlay',
    run: app => app.cycleLabels(),
    sync( eye, state ) {
      const labels = !state.overlay ? 'hidden' : state.details ? 'details' : 'shown';
      eye.dataset.labels = labels;
      eye.title = LABELS_TIP[ labels ];
      eye.setAttribute( 'aria-label', `Labels: ${ labels }` );
      $( '#viewport' ).classList.toggle( 'labels-off', !state.overlay );
    },
  },
  {
    keys: [ 'c' ], help: [ 'c', 'cut away' ], button: 'v-cut',
    run: app => app.setCut( !app.state.cut ),
    pressed: s => s.cut,
    tip: s => ( s.cut
      ? 'Whole (c)'
      : 'Cut away (c)' ),
  },
  {
    keys: [ 'n' ], help: [ 'n', 'X-ray' ], button: 'v-xray',
    run: app => app.setColor( app.state.color === 'nearest' ? 'blend' : 'nearest' ),
    pressed: s => s.color === 'blend',
    tip: s => ( s.color === 'blend'
      ? 'Nearest (n)'
      : 'X-ray (n)' ),
  },
  {
    // Off <-> local. The button is disabled under X-ray; the key turns it off.
    keys: [ 'm' ], help: [ 'm', 'momentum lines' ], button: 'v-momentum',
    // Disabled under X-ray and Expected too; the key turns them off.
    run( app ) {
      if( app.state.canStreak === false ) return;
      const next = app.state.streaks ? false : 'local';
      if( next ) { nearest( app ); detections( app ); }
      app.setStreaks( next );
    },
    disabled: s => s.color === 'blend' || s.expected || s.canStreak === false,
    pressed: s => !!s.streaks && s.color !== 'blend' && !s.expected,
    tip: s => ( s.canStreak === false
      ? `Momentum lines need float render targets (WebGL's EXT_color_buffer_float), which this browser does not offer. ${ MOMENTUM_WHAT }`
      : s.color === 'blend'
        ? `Momentum lines need X-ray OFF. ${ MOMENTUM_WHAT }`
        : s.expected
          ? `Momentum lines need Expected OFF: they draw single detections. ${ MOMENTUM_WHAT }`
          : `Momentum lines: ${ s.streaks ? 'on. Click for detection dots.' : 'off. Click to show them.' } ${ MOMENTUM_WHAT }` ),
  },
  {
    // Expected counts instead of Poisson draws (shaders: uExpected). Momentum
    // lines draw single detections, so turning it on turns them off.
    keys: [ 'e' ], help: [ 'e', 'expected (no noise)' ], button: 'v-expected',
    run( app ) {
      const on = !app.state.expected;
      if( on && app.state.streaks ) app.setStreaks( false );
      app.setExpected( on );
    },
    pressed: s => !!s.expected,
    tip: s => ( s.expected
      ? 'Expected: on. Each pixel shows the mean number of detections along its line of sight, ∝ ∫|ψ|² dz, without the noise: ' +
        'the probability density itself, not what one frame of a detector sees. With X-ray off, the expected color of ' +
        'the nearest detection: see-through at low exposure, opaque at high. Click for detections. (e)'
      : 'Expected: off. Each frame draws random detections, samples of |ψ|². Click to show the expected count instead: ' +
        'the probability density itself, without the noise. (e)' ),
  },
  {
    // Its button is a value control (js/valueui.js), disabled under X-ray; the key turns X-ray off.
    keys: [ 'f' ], help: [ 'f', 'depth fog' ],
    run( app ) {
      if( !app.state.fogOn ) nearest( app );
      app.setFog( !app.state.fogOn );
    },
  },
  { keys: [ 'v' ], help: [ 'v', 'valence orbitals' ], run: app => app.orbValence()},
  { keys: [ 'a' ], help: [ 'a', 'all orbitals' ], run: app => app.setOrbPick( null )},
  { help: [ 'shift-click / long-press', 'compare' ]},
  {
    keys: [ 'Escape' ], help: [ 'Esc', 'stop comparing' ],
    run: app => { if( app.pickingSecond ) app.togglePicking(); else app.clearSecond(); },
  },
  {
    button: 'v-equalize', run: app => app.setEqualize( !app.state.equalize ),
    pressed: s => s.equalize,
    tip: s => ( s.equalize
      ? 'Equalize orbitals: on. Each orbital is scaled so its peak expected count is the same, which brings out the faint outer orbitals; brightness is no longer to scale. Click for true relative densities.'
      : 'Equalize orbitals: scale each orbital so its peak expected count is the same, bringing out the faint outer orbitals next to the dense core (brightness is then no longer to scale).' ),
  },
  {
    button: 'v-fixed', run: app => app.setFixedScale( !app.state.fixedScale ),
    pressed: s => s.fixedScale,
    tip: s => ( s.fixedScale
      ? 'Fixed scale: on. Every element is drawn at the same scale (sized for the largest atom), so sizes compare. Click to fit each element to the view.'
      : 'Fixed scale: draw every element at the same scale (sized for the largest atom), so atom sizes can be compared. Off fits each element to the view.' ),
  },
  {
    button: 'v-bg', run: app => app.setMode( app.state.mode === 'white' ? 'dark' : 'white' ),
    pressed: s => s.mode === 'white',
    tip: s => ( s.mode === 'white'
      ? 'Background: white, the exact negative of the dark image (hues rotated 180°), for print and bright rooms. Click for dark.'
      : 'Background: dark. Click for white, the exact negative of the dark image (hues rotated 180°), for print and bright rooms.' ),
  },
  {
    // Auto -> Full -> Half -> Quarter. The icon shows what is drawn
    // (updatePerf in ui.js: Auto may have dropped to half or quarter).
    button: 'v-res', run: app => app.setResMode( RES_NEXT[ app.state.resMode ]),
    sync( res, state ) {
      res.toggleAttribute( 'data-auto', state.resMode === 'auto' );
      if( state.resMode !== 'auto' ) res.dataset.k = String( RES_K[ state.resMode ]);
      res.title = `Resolution — ${ RES_TEXT[ state.resMode ]}. Click for ${ capital( RES_NEXT[ state.resMode ])}.`;
      res.setAttribute( 'aria-label', `Resolution: ${ state.resMode }` );
    },
  },
];

export function bindCommands( app ) {
  for( const c of COMMANDS ) {
    if( c.button ) $( `#${ c.button }` ).addEventListener( 'click', () => c.run( app ));
  }
  window.addEventListener( 'keydown', e => {
    if( e.target.tagName === 'INPUT' ) return;
    const c = COMMANDS.find( cmd => cmd.keys?.includes( e.key ));
    if( !c ) return;
    if( e.key === ' ' ) e.preventDefault();             // not a page scroll
    c.run( app );
  });
}

export function syncCommands( state ) {
  for( const c of COMMANDS ) {
    if( !c.button ) continue;
    const b = $( `#${ c.button }` );
    if( c.disabled ) b.disabled = c.disabled( state );
    if( c.pressed ) {
      const on = c.pressed( state );
      b.setAttribute( 'aria-pressed', String( on ));
      b.classList.toggle( 'on', on );
      b.title = c.tip( state );
    }
    c.sync?.( b, state );
  }
}

/** [keys, what] for the ⓘ sheet, in table order. */
export const keyHelp = () => COMMANDS.filter( c => c.help ).map( c => c.help );
