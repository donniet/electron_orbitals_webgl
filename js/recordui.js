// Recording UI: the red dot in the tools dock, and the recording controls that
// replace the periodic-table strip while they are open. The user-facing
// text says "Render" (a video or an image, every frame rendered offline);
// the code says record.
//
// States: closed -> setup (dot blinks, outside the crop dimmed, the view's
//            overlay and controls laid out as the output frame has them:
//            layout(); main.js)
//         -> rendering (dot hidden, live view paused and covered by each
//            rendered frame, letterboxed; progress bar)
//         -> done (download link) or error; back to setup with "Render again".

import {
  RESOLUTIONS, DEFAULT_RESOLUTION, FPS_CHOICES, QUALITY, MAX_BLEND, PNG_FORMAT, evenSize, paneCrops, previewLayout,
  rotationPeriod, framePlan, supportedFormats, estimateBytes, record,
} from './record.js';
import { captureBar } from './barsnapshot.js';
import { $, h } from './dom.js';


function formatBytes( b ) {
  if( b >= 1e9 ) return `${( b / 1e9 ).toFixed( 1 )} GB`;
  if( b >= 1e6 ) return `${( b / 1e6 ).toFixed( b >= 1e8 ? 0 : 1 )} MB`;
  return `${ Math.max( 1, Math.round( b / 1e3 ))} kB`;
}

// Above this estimate, warn that the browser may run out of memory.
const LARGE_BYTES = 1.5e9;
const MAX_ROTATIONS = 100;

/**
 * ctx: {
 *   app,                          the app (state, tables)
 *   viewInfo() -> { width, height, bohrPerPixel, dpr, panes }   the on-screen view
 *                                 now; panes: pane rects (GL origin) as drawn
 *   views() -> [{ element, visible }]                    panes to record
 *   changed()                     redraw (crop preview, frozen view)
 *   tableHeight() -> px           height of the collapsed periodic-table strip
 *   fitDock()                     lay out the dock again (the bar's height changed)
 *   preview(canvas)               show a rendered frame in the view
 * }
 * Returns { phase(), crop(), layout(views), placeControls(layout), drawCrop(overlayCanvas), refresh(), open() }.
 */
export function createRecorderUI( ctx ) {
  const { app } = ctx;
  const dot = $( '#rec-dot' );
  const bar = $( '#recbar' );
  const ptable = $( '#ptable' );

  const settings = { res: DEFAULT_RESOLUTION, durMode: 'rotation', rotations: 1, seconds: 5, fps: 60, grain: 2, blend: 1,
    quality: 'high', format: null };
  let phase = 'closed';                 // closed | setup | rendering | done | error
  let formats = [];
  let abort = null, result = null, url = null, error = null, progress = [ 0, 0 ];

  dot.addEventListener( 'click', () => ( phase === 'closed' ? open() : phase !== 'rendering' && close()));

  const isImage = () => settings.format === PNG_FORMAT.id;

  // The output size; "current" is the view's (even for a video: 4:2:0).
  function outSize() {
    if( settings.res === 'current' ) {
      const v = ctx.viewInfo();
      return isImage() ? [ v.width, v.height ] : evenSize( v.width, v.height );
    }
    const r = RESOLUTIONS.find( x => x.id === settings.res );
    return [ r.w, r.h ];
  }

  function duration() {
    return settings.durMode === 'rotation' && rotationPeriod( app.state.spin )
      ? { rotations: settings.rotations } : { seconds: settings.seconds };
  }

  // Sub-frames per video frame: with Expected every frame is already the
  // mean, so there is nothing to blend.
  const blendN = () => ( app.state.expected ? 1 : settings.blend );

  function frameCount() {
    return isImage() ? 1 : framePlan( app.state.orientation, app.state.spin, settings.fps, duration()).n;
  }

  function open() { phase = 'setup'; refreshFormats(); render(); }
  function close() {
    if( url ) { URL.revokeObjectURL( url ); url = null; }
    result = null; error = null; phase = 'closed'; render();
  }

  // Probe the encoders for the current size / fps / quality; keep the chosen
  // format if it is still available (the first, the most widely playable
  // video format, if none was chosen; PNG is last and always there).
  let probe = 0;
  async function refreshFormats() {
    const id = ++probe;
    const [ w, h ] = outSize();
    const list = await supportedFormats( w, h, settings.fps, settings.quality );
    if( id !== probe ) return;
    formats = list;
    if( !formats.some( f => f.id === settings.format )) settings.format = formats[ 0 ]?.id ?? null;
    if( phase === 'setup' ) render();
  }

  async function start() {
    if( abort ) return;                   // already starting or rendering
    abort = new AbortController();
    const [ w, h ] = outSize();
    try {
      // The control bar as shown, before rendering hides it.
      const bar = app.state.overlay ? await captureBar( $( '#vbar' )) : null;
      phase = 'rendering';
      progress = [ 0, isImage() ? blendN() : frameCount()];
      render();
      result = await record({
        tables: app.tables, state: { ...app.state }, views: ctx.views(), pick: app.orbPick, bar, view: ctx.viewInfo(),
        width: w, height: h, fps: settings.fps, duration: duration(), grain: settings.grain, blend: blendN(),
        formatId: settings.format, quality: settings.quality, signal: abort.signal,
        onProgress: ( i, n ) => { progress = [ i, n ]; updateProgress(); },
        onFrame: canvas => ctx.preview( canvas ),
      });
      url = URL.createObjectURL( result.blob );
      phase = 'done';
    } catch( e ) {
      if( e.name === 'AbortError' ) phase = 'setup';
      else { error = e.message || String( e ); phase = 'error'; }
    }
    abort = null;
    render();
  }

  // ---------------------------------------------------------------- DOM
  function field( label, control ) {
    return h( 'label', { class: 'rb-field' }, h( 'span', {}, label ), control );
  }

  function select( options, value, onchange ) {
    const s = h( 'select', { onchange: e => onchange( e.target.value )},
      options.map(([ v, text ]) => h( 'option', { value: v, selected: String( v ) === String( value )}, text )));
    return s;
  }

  function setupControls() {
    const v = ctx.viewInfo();
    const image = isImage();
    const [ cw, ch ] = image ? [ v.width, v.height ] : evenSize( v.width, v.height );
    const period = rotationPeriod( app.state.spin );
    const [ w, hgt ] = outSize();
    const n = frameCount();
    const bytes = estimateBytes( w, hgt, settings.fps, n, settings.quality );
    const set = ( k, parse = x => x ) => val => { settings[ k ] = parse( val ); refreshFormats(); render(); };
    const videoOnly = image ? 'Not for an image' : null;   // the tooltip of what an image does not use

    // Whole turns: the video loops seamlessly. (With Expected, only the
    // first is rendered; the others repeat it.)
    const turns = h( 'input', { type: 'number', min: 1, max: MAX_ROTATIONS, step: 1, value: settings.rotations, class: 'rb-num',
      disabled: image || !period,
      onchange: e => {
        settings.rotations = Math.min( MAX_ROTATIONS, Math.max( 1, Math.round( +e.target.value ) || 1 ));
        settings.durMode = 'rotation';
        render();
      }});
    const durRotation = h( 'label', { title: videoOnly ?? ( period
      ? 'Whole turns: the video loops seamlessly.' + ( app.state.expected ? ' With Expected only the first is rendered; the others repeat it.' : '' )
      : 'The atom is not spinning (flick it, or Reset).' )},
      h( 'input', { type: 'radio', name: 'rb-dur', checked: settings.durMode === 'rotation' && !!period, disabled: image || !period,
        onchange: () => { settings.durMode = 'rotation'; render(); }}),
      ' ', turns, settings.rotations === 1 ? ' rotation' : ' rotations',
      period ? ` (${( period * settings.rotations ).toFixed( 1 )} s)` : '' );
    const secs = h( 'input', { type: 'number', min: 0.5, max: 600, step: 0.5, value: settings.seconds, class: 'rb-num',
      disabled: image,
      onchange: e => { settings.seconds = Math.min( 600, Math.max( 0.5, +e.target.value || 5 )); settings.durMode = 'seconds'; render(); }});
    const durSeconds = h( 'label', { title: videoOnly ?? '' },
      h( 'input', { type: 'radio', name: 'rb-dur', checked: settings.durMode === 'seconds' || !period, disabled: image,
        onchange: () => { settings.durMode = 'seconds'; render(); }}), ' ', secs, ' s' );

    const grain = h( 'span', { class: 'rb-radios', title: 'Output pixels per noise sample. 2 px keeps each detection\'s color exact in compressed video and makes smaller files.' },
      [ 1, 2 ].map( g => h( 'label', {}, h( 'input', { type: 'radio', name: 'rb-grain', checked: settings.grain === g,
        onchange: () => { settings.grain = g; render(); }}), ` ${ g } px` )));

    const blend = h( 'input', { type: 'number', min: 1, max: MAX_BLEND, step: 1, value: blendN(), class: 'rb-num',
      disabled: !!app.state.expected,
      title: app.state.expected
        ? 'Blend: off with Expected on: every frame is already the mean, with no noise to average.'
        : image
          ? 'Rendered frames averaged into the image: less noise, like a longer exposure. 1: no blending. ' +
            'Rendering takes this many times longer.'
          : 'Rendered frames averaged into each video frame: less noise, like a longer exposure; with spin, ' +
            'motion blur over the frame\'s interval. 1: no blending. Rendering takes this many times longer.',
      onchange: e => { settings.blend = Math.min( MAX_BLEND, Math.max( 1, Math.round( +e.target.value ) || 1 )); render(); }});

    const formatSel = formats.length
      ? select( formats.map( f => [ f.id, f.label ]), settings.format, val => { settings.format = val; render(); })
      : h( 'span', { class: 'rb-muted' }, 'none available at this size' );

    const fpsSel = select( FPS_CHOICES.map( f => [ f, String( f )]), settings.fps, set( 'fps', Number ));
    fpsSel.disabled = image;
    if( videoOnly ) fpsSel.title = videoOnly;

    // A video's bitrate, or an image's bit depth (16 bits keep the precision
    // that blending adds).
    const quality = image
      ? select( Object.entries( QUALITY ).filter(([ , q ]) => q.image ).map(([ k, q ]) => [ k, q.image ]),
        settings.quality === 'max' ? 'max' : 'high', set( 'quality' ))
      : select( Object.entries( QUALITY ).map(([ k, q ]) => [ k, q.label ]), settings.quality, set( 'quality' ));
    if( image ) quality.title = 'Bits per color sample. 16-bit keeps the precision blending adds (a smoother falloff into the background).';

    const rendered = blendN() > 1 ? ` (${ n * blendN() } rendered)` : '';
    const summary = image
      ? h( 'span', { class: 'rb-muted' }, `1 image${ rendered }` )
      : h( 'span', { class: 'rb-muted' + ( bytes > LARGE_BYTES ? ' rb-warn' : '' )},
        `${ n } frames${ rendered } · ≈ ${ formatBytes( bytes )}` + ( bytes > LARGE_BYTES ? ' (may not fit in memory)' : '' ));

    return [
      h( 'span', { class: 'rb-title' }, 'Render' ),
      field( 'Format', formatSel ),
      field( 'Resolution', select([[ 'current', `Current view (${ cw } × ${ ch })` ], ...RESOLUTIONS.map( r => [ r.id, r.label ])],
        settings.res, set( 'res' ))),
      field( 'Duration', h( 'span', { class: 'rb-radios' }, durRotation, durSeconds )),
      field( 'FPS', fpsSel ),
      field( 'Grain', grain ),
      field( 'Blend', blend ),
      field( 'Quality', quality ),
      summary,
      h( 'span', { class: 'rb-actions' },
        h( 'button', { class: 'rb-primary', disabled: !settings.format, onclick: start,
          title: image ? 'Render the image' : 'Render every frame and encode the video' }, '▶ Render' ),
        h( 'button', { onclick: close, title: 'Close the render controls' }, '✕' )),
    ];
  }

  function updateProgress() {
    const p = bar.querySelector( 'progress' ), t = bar.querySelector( '.rb-progress-text' );
    if( p ) { p.max = progress[ 1 ]; p.value = progress[ 0 ]; }
    if( t ) t.textContent = isImage()
      ? `Rendering sub-frame ${ progress[ 0 ]} / ${ progress[ 1 ]}`
      : `Rendering frame ${ progress[ 0 ]} / ${ progress[ 1 ]}`;
  }

  function render() {
    dot.hidden = phase === 'rendering';
    $( '#view' ).classList.toggle( 'rendering', phase === 'rendering' );   // hides the view controls too
    dot.classList.toggle( 'blink', phase === 'setup' || phase === 'done' || phase === 'error' );
    dot.setAttribute( 'aria-pressed', String( phase !== 'closed' ));
    dot.title = phase === 'closed' ? 'Render a video or an image' : 'Close the render controls';
    ptable.hidden = phase !== 'closed';
    $( '#ptable-toggle' ).hidden = phase !== 'closed';                 // the table's own toggle
    $( '#dock' ).classList.toggle( 'rendering', phase === 'rendering' ); // only the dot's place stays
    bar.hidden = phase === 'closed';
    bar.replaceChildren();
    if( phase === 'setup' ) bar.append( ...setupControls());
    else if( phase === 'rendering' ) {
      bar.append( h( 'span', { class: 'rb-title' }, 'Rendering' ),
        h( 'progress', { max: progress[ 1 ] || 1, value: progress[ 0 ]}),
        h( 'span', { class: 'rb-progress-text rb-muted' }),
        h( 'span', { class: 'rb-actions' }, h( 'button', { onclick: () => abort?.abort()}, 'Cancel' )));
      updateProgress();
    } else if( phase === 'done' ) {
      bar.append( h( 'span', { class: 'rb-title' }, result.blob.type.startsWith( 'image/' ) ? 'Image ready' : 'Video ready' ),
        h( 'a', { class: 'rb-primary rb-download', href: url, download: result.filename },
          `⬇ Download ${ result.filename } (${ formatBytes( result.bytes )})` ),
        h( 'span', { class: 'rb-actions' },
          h( 'button', { onclick: () => { URL.revokeObjectURL( url ); url = null; result = null; open(); }}, 'Render again' ),
          h( 'button', { onclick: close }, 'Close' )));
    } else if( phase === 'error' ) {
      bar.append( h( 'span', { class: 'rb-title' }, 'Rendering failed' ),
        h( 'span', { class: 'rb-warn' }, error ),
        h( 'span', { class: 'rb-actions' }, h( 'button', { onclick: open }, 'Back' ), h( 'button', { onclick: close }, 'Close' )));
    }
    fit();
    ctx.changed();
  }

  // Same height as the collapsed periodic-table strip; controls that do not
  // fit in that height go on one row that scrolls sideways.
  function fit() {
    if( phase !== 'closed' ) {
      bar.classList.remove( 'one-row' );
      bar.style.height = `${ ctx.tableHeight()}px`;
      if( bar.scrollHeight > bar.clientHeight + 1 ) bar.classList.add( 'one-row' );
    }
    ctx.fitDock();
  }

  // What the video will show: one rectangle per pane (device px, top-left
  // origin) while setting up, else null.
  function crop() {
    if( phase !== 'setup' ) return null;
    const v = ctx.viewInfo();
    const [ w, hgt ] = outSize();
    return paneCrops( v.width, v.height, v.panes, w, hgt, settings.grain );
  }

  // The view's panes as the output frame lays them out, over the view
  // (record.js previewLayout) while setting up, else null. views: the
  // on-screen panes [{ element, geo }] as drawn.
  function layout( views ) {
    if( phase !== 'setup' || !views?.length ) return null;
    const v = ctx.viewInfo();
    const [ w, hgt ] = outSize();
    return previewLayout( v.width, v.height, views, w, hgt, settings.grain );
  }

  // The view's controls (the bar, the orbital controls) where the output
  // frame has them: laid out by css/style.css's rules for .vbar and .vorbs
  // (which drawBar and drawOrbitalChips mirror) for the frame's width, not
  // the view's: the orbital controls in the crops' bottom-right corner, the
  // bar from their bottom-left (with a gap between two panes' crops, the
  // bar's width is still the frame's). layout: from layout(), or null to
  // put them back. Not on narrow stages, where they are strips below the view.
  let placedAt = '';
  function placeControls( pre ) {
    const vbar = $( '#vbar' ), vorbs = $( '#vorbs' ), view = $( '#view' ), port = view.parentElement;
    const narrow = pre && getComputedStyle( vbar ).position === 'static';
    const key = pre && !narrow ? JSON.stringify([ pre.frame, pre.box ]) + `|${ port.clientWidth }|${ port.clientHeight }` : '';
    if( key === placedAt ) return;
    placedAt = key;
    const props = [ 'left', 'right', 'bottom', 'maxWidth' ];
    if( !key ) { for( const el of [ vbar, vorbs ]) for( const p of props ) el.style[ p ] = ''; return; }
    const dpr = ctx.viewInfo().dpr, W = port.clientWidth;
    const left = pre.box.x / dpr, right = W - ( pre.box.x + pre.box.w ) / dpr;
    const bottom = port.clientHeight - (( pre.box.y + pre.box.h ) / dpr + view.offsetTop );
    const w = pre.frame.w / dpr;
    Object.assign( vorbs.style, { right: `${ right + 12 }px`, bottom: `${ bottom + 12 }px`, maxWidth: `${ 0.32 * w - 20 }px` });
    Object.assign( vbar.style, { left: `${ left + 100 }px`, right: `${ W - ( left + w - 0.32 * w - 8 )}px`, bottom: `${ bottom + 12 }px` });
  }

  // Dim everything outside the crop rectangles (live overlay only; never
  // part of the video). No outline: the blinking dot marks recording mode,
  // and with "Current view" nothing is dimmed at all.
  function drawCrop( canvas ) {
    const rects = crop();
    if( !rects ) return;
    const g = canvas.getContext( '2d' );
    g.save();
    g.fillStyle = app.state.mode === 'white' ? 'rgba(255,255,255,0.6)' : 'rgba(0,0,0,0.55)';
    g.beginPath();
    g.rect( 0, 0, canvas.width, canvas.height );
    for( const c of rects ) g.rect( c.x, c.y, c.w, c.h );
    g.fill( 'evenodd' );
    g.restore();
  }

  // The view size or spin can change while the controls are open (resize,
  // device rotation, a fling): refresh sizes, formats and frame counts.
  function refresh() {
    if( phase === 'setup' ) { refreshFormats(); render(); } else fit();
  }

  return { phase: () => phase, crop, layout, placeControls, drawCrop, refresh, open: () => { if( phase === 'closed' ) open(); }};
}
