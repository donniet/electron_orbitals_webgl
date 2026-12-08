// Rendering (the UI's "Render"): renders the current view offline at a
// chosen resolution, either as a video, frame by frame at a chosen frame
// rate, each frame encoded as it is rendered (WebCodecs VideoEncoder) into
// an MP4 or WebM file, or as one image, a PNG (js/png.js).
//
// Frames are never stored raw (4K at 60 fps is ~2 GB per second); only the
// encoded chunks are kept until the file is written. With Expected (no
// noise) and more than one rotation, every rotation is the same, so only
// the first is rendered and encoded; its chunks are repeated for the rest.
//
// The output frame is a centre crop of the on-screen view: the largest
// rectangle of the output's aspect ratio that fits in the view, rendered at
// the output resolution (same bohr-per-pixel scale as the crop, so what is
// inside the crop rectangle is what the video shows). With two atoms the
// output is split into its own panes, each centred on its atom (paneCrops
// gives the matching rectangle in each on-screen pane). With labels on, the
// frame has the overlay and the controls the view shows in DOM over its
// canvas: the orbital controls bottom-right (js/orbitalchips.js) and the
// control bar bottom-left (a picture of it, js/barsnapshot.js).
//
// Blending: each video frame can be the average of several rendered frames
// (sub-frames), like a longer exposure: less noise, and with spin a motion
// blur over the frame's interval (see shutterTime). An image is the average
// of its sub-frames at one orientation (a still has no interval to blur
// over), kept at 16 bits per sample if asked (quality 'max').

import { createRenderer, splitViews } from './renderer.js';
import { qAxisAngle, qMul, qNormalize } from './math.js';
import { drawOverlay } from './overlay.js';
import { APP_NAME, deepLink } from './about.js';
import { drawOrbitalChips } from './orbitalchips.js';
import { drawBar } from './barsnapshot.js';
import { muxMp4 } from './mux-mp4.js';
import { muxWebm } from './mux-webm.js';
import { encodePng } from './png.js';

// ------------------------------------------------------------ options
// Output sizes offered besides "current" (the view's own device-pixel size).
export const RESOLUTIONS = [
  { id: '1280x720', w: 1280, h: 720, label: '1280 × 720 (720p)' },
  { id: '1920x1080', w: 1920, h: 1080, label: '1920 × 1080 (1080p)' },
  { id: '2560x1440', w: 2560, h: 1440, label: '2560 × 1440 (1440p)' },
  { id: '3840x2160', w: 3840, h: 2160, label: '3840 × 2160 (4K)' },
  { id: '1080x1080', w: 1080, h: 1080, label: '1080 × 1080 (square)' },
  { id: '2160x2160', w: 2160, h: 2160, label: '2160 × 2160 (4K square)' },
  { id: '1080x1920', w: 1080, h: 1920, label: '1080 × 1920 (portrait)' },
];
export const DEFAULT_RESOLUTION = '1080x1080';

export const FPS_CHOICES = [ 24, 30, 50, 60 ];

// Bits per output pixel per frame. Fresh noise in every frame defeats the
// codecs' motion prediction, so these are high by usual video standards.
// Calibrated by eye and PSNR on source vs decoded frames (1280x720, 60 fps):
// at 0.3 the dense core smears into smooth blobs; 0.8 with 2 px grain is the
// first setting that keeps the grain and its colors.
// For an image the setting is its bit depth: High 8 bits per sample, Max 16
// (Standard is not offered).
export const QUALITY = {
  standard: { label: 'Standard', bpp: 0.3 },
  high: { label: 'High', bpp: 0.8, image: '8-bit' },
  max: { label: 'Max', bpp: 1.6, image: '16-bit' },
};
export const imageDepth = quality => ( quality === 'max' ? 16 : 8 );

// Keyframe interval (seconds): seeking granularity.
const KEY_INTERVAL_S = 2;

// The view's size rounded down to even numbers (4:2:0 video needs even sizes).
export function evenSize( w, h ) {
  return [ Math.max( 2, w & ~1 ), Math.max( 2, h & ~1 )];
}

// Largest centred rectangle with the output's aspect ratio inside a W x H
// view (device px, top-left origin).
export function cropRect( W, H, outW, outH ) {
  const s = Math.min( W / outW, H / outH );
  const w = outW * s, h = outH * s;
  return { x: ( W - w ) / 2, y: ( H - h ) / 2, w, h, scale: s };   // scale: view px per output px
}

// What each output pane shows, as rectangles in the on-screen view (device
// px, top-left origin). Output pane j is centred on its atom like on-screen
// pane j, at the recording's scale (view px per output px), so its rectangle
// is centred on that pane with the output pane's size times the scale.
// panes: the on-screen pane rects (GL origin, bottom-left), as renderViews uses.
export function paneCrops( W, H, panes, outW, outH, grain = 1 ) {
  const { scale } = cropRect( W, H, outW, outH );
  return splitViews( outW, outH, grain, panes.length ).map(( r, j ) => {
    const p = panes[ j ];
    const cx = p.x + p.w / 2, cy = H - ( p.y + p.h / 2 );
    const w = r.w * scale, h = r.h * scale;
    return { x: cx - w / 2, y: cy - h / 2, w, h };
  });
}

// ------------------------------------------------------------ frame plan
// spin: { axis, rate (rad/ms) } in view space, or null.
// Rotation period (seconds), or null without spin.
export function rotationPeriod( spin ) {
  return spin && spin.rate > 0 ? ( 2 * Math.PI ) / spin.rate / 1000 : null;
}

/**
 * Frames to record. duration: { rotations } for exactly that many turns (a
 * whole number, at least 1), or { seconds }. A turn uses
 * turn = round(period * fps) frames and a step of exactly 2 pi / turn, so
 * the video loops seamlessly (frame n would be frame 0), and frame i and
 * frame i + turn have the same orientation.
 * Returns { n, step (rad per frame), axis, orientation(i), turn (frames per
 * turn; null for { seconds }) }.
 */
export function framePlan( orientation, spin, fps, duration ) {
  let n, step = 0, turn = null;
  const axis = spin ? spin.axis : [ 0, 1, 0 ];
  if( 'rotations' in duration ) {
    const period = rotationPeriod( spin );
    if( !period ) throw new Error( 'Rotations need a spinning atom.' );
    if( !Number.isInteger( duration.rotations ) || duration.rotations < 1 )
      throw new Error( `Rotations must be a whole number of at least 1, not ${ duration.rotations }` );
    turn = Math.max( 1, Math.round( period * fps ));
    n = turn * duration.rotations;
    step = ( 2 * Math.PI ) / turn;
  } else {
    n = Math.max( 1, Math.round( duration.seconds * fps ));
    step = spin ? ( spin.rate * 1000 ) / fps : 0;
  }
  // Same composition as the live spin in main.js: rotate in view space.
  const at = i => qNormalize( qMul( qAxisAngle( axis, step * i ), orientation ));
  return { n, step, axis, orientation: at, turn };
}

// ------------------------------------------------------------ blending
// Sub-frames per video frame: 1 (no blending) to MAX_BLEND. The sums are
// 16-bit: 255 * 257 < 65536.
export const MAX_BLEND = 256;

// Time of sub-frame k of video frame i, in frames: the blend sub-frames
// spread evenly over the frame's interval, centred on frame i (a 360 degree
// shutter). So blend 1 is frame i itself, the sub-frames of consecutive
// frames are evenly spaced 1 / blend apart, and one rotation still loops.
export function shutterTime( i, k, blend ) {
  return i + ( k + 0.5 ) / blend - 0.5;
}

// Averages rendered frames of a WebGL canvas into a 2-D canvas. The average
// is of the 8-bit output values (rounded to nearest), the values the encoder
// would have seen: averaging commutes with the white theme's negative, so it
// stays the dual of the dark one (up to the rounding). finish( true ) also
// returns the average at 16 bits (0..65535 for 0..255), as precise as the
// sum: n frames give log2(255 n) bits.
function createAverager( gl, w, h ) {
  const px = new Uint8Array( w * h * 4 ), sum = new Uint16Array( w * h * 4 );
  const canvas = document.createElement( 'canvas' );
  canvas.width = w; canvas.height = h;
  const g = canvas.getContext( '2d' );
  const image = g.createImageData( w, h );
  let count = 0;
  return {
    canvas,
    // Add the frame just drawn into the WebGL canvas.
    add() {
      gl.bindFramebuffer( gl.READ_FRAMEBUFFER, null );
      gl.readPixels( 0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px );
      for( let j = 0; j < px.length; j++ ) sum[ j ] += px[ j ];
      count++;
    },
    // Write the average into the canvas (rows flipped: GL is bottom-up) and
    // start a new one. deep: also return it as 16-bit RGBA, rows top-down.
    finish( deep = false ) {
      const out = image.data, row = w * 4;   // Uint8ClampedArray: rounds to nearest
      const out16 = deep ? new Uint16Array( w * h * 4 ) : null, k16 = 257 / count;
      for( let y = 0; y < h; y++ ) {
        const src = ( h - 1 - y ) * row, dst = y * row;
        for( let x = 0; x < row; x += 4 ) {
          out[ dst + x ] = sum[ src + x ] / count;
          out[ dst + x + 1 ] = sum[ src + x + 1 ] / count;
          out[ dst + x + 2 ] = sum[ src + x + 2 ] / count;
          out[ dst + x + 3 ] = 255;
          if( out16 ) {
            for( let c = 0; c < 3; c++ ) out16[ dst + x + c ] = Math.round( sum[ src + x + c ] * k16 );
            out16[ dst + x + 3 ] = 65535;
          }
        }
      }
      g.putImageData( image, 0, 0 );
      sum.fill( 0 );
      count = 0;
      return out16;
    },
  };
}

// ------------------------------------------------------------ codecs
// Levels: the lowest that allows the frame size, sample rate and bitrate,
// so the stream declares limits it keeps (hardware decoders check them).
// If none fits, the last; the encoder probe then decides.

// H.264 High profile (ITU-T H.264 Table A-1; High MaxBR = 1.25 x the table).
const H264_LEVELS = [   // [level_idc, max MB per second, max frame MBs, max kbit/s]
  [ 30, 40500, 1620, 12500 ], [ 31, 108000, 3600, 17500 ], [ 32, 216000, 5120, 25000 ],
  [ 40, 245760, 8192, 25000 ], [ 41, 245760, 8192, 62500 ], [ 42, 522240, 8704, 62500 ],
  [ 50, 589824, 22080, 168750 ], [ 51, 983040, 36864, 300000 ], [ 52, 2073600, 36864, 300000 ],
  [ 60, 4177920, 139264, 300000 ], [ 61, 8355840, 139264, 600000 ], [ 62, 16711680, 139264, 1000000 ],
];
export function h264Codec( w, h, fps, bitrate = 0 ) {
  const fs = Math.ceil( w / 16 ) * Math.ceil( h / 16 );
  const lv = H264_LEVELS.find(([ , mbps, mfs, br ]) => fs <= mfs && fs * fps <= mbps && bitrate <= br * 1000 )
    ?? H264_LEVELS.at( -1 );
  return `avc1.6400${ lv[ 0 ].toString( 16 ).toUpperCase().padStart( 2, '0' )}`;
}

// VP9 profile 0 (WebM project level table).
const VP9_LEVELS = [   // [level, max luma samples / s, max picture size, max Mbit/s]
  [ 31, 36864000, 983040, 12 ], [ 40, 83558400, 2228224, 18 ], [ 41, 160432128, 2228224, 30 ],
  [ 50, 311951360, 8912896, 60 ], [ 51, 588251136, 8912896, 120 ], [ 52, 1176502272, 8912896, 180 ],
  [ 60, 1176502272, 35651584, 180 ], [ 61, 2353004544, 35651584, 240 ], [ 62, 4706009088, 35651584, 480 ],
];
export function vp9Codec( w, h, fps, bitrate = 0 ) {
  const lv = VP9_LEVELS.find(([ , rate, size, br ]) => w * h <= size && w * h * fps <= rate && bitrate <= br * 1e6 )
    ?? VP9_LEVELS.at( -1 );
  return `vp09.00.${ lv[ 0 ]}.08`;
}

// AV1 main profile; main tier (M), or high tier (H) where the bitrate needs it.
const AV1_LEVELS = [   // [seq_level_idx, max display rate, max picture size, main Mbit/s, high Mbit/s]
  [ 5, 24969600, 665856, 10, 0 ], [ 8, 66846720, 2359296, 12, 30 ], [ 9, 133693440, 2359296, 20, 50 ],
  [ 12, 267386880, 8912896, 30, 100 ], [ 13, 534773760, 8912896, 40, 160 ], [ 14, 1069547520, 8912896, 60, 240 ],
  [ 16, 1069547520, 35651584, 60, 240 ], [ 17, 2139095040, 35651584, 100, 480 ], [ 18, 4278190080, 35651584, 160, 800 ],
];
export function av1Codec( w, h, fps, bitrate = 0 ) {
  for( const [ idx, rate, size, main, high ] of AV1_LEVELS ) {
    if( w * h > size || w * h * fps > rate ) continue;
    if( bitrate <= main * 1e6 ) return `av01.0.${ String( idx ).padStart( 2, '0' )}M.08`;
    if( bitrate <= high * 1e6 ) return `av01.0.${ String( idx ).padStart( 2, '0' )}H.08`;
  }
  return 'av01.0.18H.08';
}

// Formats in order of preference (most widely playable first).
export const FORMATS = [
  { id: 'mp4-h264', label: 'MP4 · H.264', mime: 'video/mp4', ext: 'mp4', tag: 'h264', codec: h264Codec },
  { id: 'webm-vp9', label: 'WebM · VP9', mime: 'video/webm', ext: 'webm', tag: 'vp9', codec: vp9Codec },
  { id: 'webm-av1', label: 'WebM · AV1', mime: 'video/webm', ext: 'webm', tag: 'av1', codec: av1Codec },
  { id: 'webm-vp8', label: 'WebM · VP8', mime: 'video/webm', ext: 'webm', tag: 'vp8', codec: () => 'vp8' },
];

// One image: needs no encoder from the browser, so it is always offered.
export const PNG_FORMAT = { id: 'png', label: 'PNG image', mime: 'image/png', ext: 'png', image: true };

export function bitrateFor( w, h, fps, quality ) {
  return Math.round( QUALITY[ quality ].bpp * w * h * fps );
}

export function estimateBytes( w, h, fps, n, quality ) {
  return ( bitrateFor( w, h, fps, quality ) * ( n / fps )) / 8;
}

function encoderConfig( format, w, h, fps, quality ) {
  const config = {
    codec: format.codec( w, h, fps, bitrateFor( w, h, fps, quality )), width: w, height: h, framerate: fps,
    bitrate: bitrateFor( w, h, fps, quality ), latencyMode: 'quality',
  };
  if( format.id === 'mp4-h264' ) config.avc = { format: 'avc' };
  return config;
}

export function videoSupported() {
  return typeof VideoEncoder === 'function' && typeof VideoFrame === 'function';
}

// The formats this browser can encode at these settings: the video formats
// the encoder probe accepts (most widely playable first), then PNG.
// TODO: guess from the user agent which video formats really work, rather
// than trusting the probe alone (MP4 has given trouble in Chrome on Linux).
export async function supportedFormats( w, h, fps, quality ) {
  if( !videoSupported()) return [ PNG_FORMAT ];
  const ok = await Promise.all( FORMATS.map( async f => {
    try { return ( await VideoEncoder.isConfigSupported( encoderConfig( f, w, h, fps, quality ))).supported; }
    catch { return false; }
  }));
  return [ ...FORMATS.filter(( f, i ) => ok[ i ]), PNG_FORMAT ];
}

// ------------------------------------------------------------ frames
// The output frame over the on-screen view, for the preview while setting
// up (main.js draws the overlay and places the view's controls with it):
// per pane its crop rectangle (paneCrops; here GL origin, device px) with
// the geometry the output pane has, at the view's scale; the frame, the
// output's size at the view's scale, its bottom-left corner the crops'
// (top-left origin): the overlay's axes gizmo and divider go by it; and the
// box around the crops (top-left origin). One crop is the frame and the
// box; two panes' crops each stay centred on their atom, so they can have
// a gap between them, and the box is then wider (or taller) than the frame.
// views: the on-screen panes [{ element, geo }] as drawn; W, H the view.
export function previewLayout( W, H, views, outW, outH, grain = 1 ) {
  const crops = paneCrops( W, H, views.map( v => v.geo.rect ), outW, outH, grain );
  const { scale } = cropRect( W, H, outW, outH );
  const shown = views.map(( v, j ) => {
    const c = crops[ j ], bpp = v.geo.bohrPerPixel;
    return { element: v.element, geo: { ...v.geo,
      rect: { x: c.x, y: H - c.y - c.h, w: c.w, h: c.h }, halfExtent: [( c.w / 2 ) * bpp, ( c.h / 2 ) * bpp ]}};
  });
  const w = outW * scale, h = outH * scale;
  const left = Math.min( ...crops.map( c => c.x )), top = Math.min( ...crops.map( c => c.y ));
  const right = Math.max( ...crops.map( c => c.x + c.w )), bottom = Math.max( ...crops.map( c => c.y + c.h ));
  return { views: shown, frame: { x: left, y: bottom - h, w, h },
    box: { x: left, y: top, w: right - left, h: bottom - top }};
}

// The link in the frames' about card and in an image's text: the view
// with its orientation if it does not turn, else its spin (so a video's
// code stays the same from frame to frame).
const frameLink = state => deepLink( state, { still: !state.spin });

// What both paths share: an offscreen renderer at the output size and at
// the view's scale (the crop), the averager (blending, and always for an
// image: a 2-D canvas to read, and its 16 bits), and the overlay and the
// view's controls drawn over each frame. render() draws frame i into
// `source` (a canvas): sub-frame k at orientation sub(k), the overlay at
// `centre`. `step(k)`, if given, is awaited before each sub-frame.
function createFrameMaker( opts, average = false ) {
  const { tables, state, views, pick = null, bar = null, view, width, height, grain = 2, blend = 1 } = opts;
  if( !Number.isInteger( blend ) || blend < 1 || blend > MAX_BLEND )
    throw new Error( `Blend must be a whole number from 1 to ${ MAX_BLEND }` );
  const crop = cropRect( view.width, view.height, width, height );
  const glCanvas = document.createElement( 'canvas' );
  glCanvas.width = width; glCanvas.height = height;
  const renderer = createRenderer( glCanvas, tables );
  const averager = blend > 1 || average ? createAverager( renderer.gl, width, height ) : null;
  const image = averager ? averager.canvas : glCanvas;   // the frame without overlay
  let source = image, compose = null, overlay = null, controls = null;
  if( state.overlay ) {
    overlay = document.createElement( 'canvas' );
    compose = document.createElement( 'canvas' );
    controls = document.createElement( 'canvas' );
    overlay.width = compose.width = controls.width = width;
    overlay.height = compose.height = controls.height = height;
    source = compose;
  }
  const rects = splitViews( width, height, grain, views.length );
  const rs = {
    ...state,
    bohrPerPixel: view.bohrPerPixel * crop.scale,
    baseHalf: null,
  };
  const overlayScale = view.dpr / crop.scale;   // keep the overlay's on-screen proportions
  // In the details, the about card (no chart in the frames).
  const card = state.details ? { link: frameLink( state ) } : {};
  if( controls ) {                               // the same in every frame
    drawOrbitalChips( controls, { atoms: views.map( v => v.element ), visible: state.visible, pick,
      mode: state.mode, scale: overlayScale });
    if( bar ) drawBar( controls, bar, overlayScale );
  }
  return {
    source, overlay, controls,
    // Returns the 16-bit average if deep (and averaging), else null.
    async render( i, sub, centre, { step = null, deep = false } = {}) {
      rs.frame = i;
      let geos;
      for( let k = 0; k < blend; k++ ) {
        if( step ) await step( k );
        rs.orientation = sub( k );
        rs.seed = state.debugSeed ? i * blend + k + 1 : ( Math.random() * 4294967296 ) >>> 0;
        geos = renderer.renderViews( rs, grain, views.map(( v, j ) => ({ ...v, rect: rects[ j ]})));
        averager?.add();
      }
      const deepImage = averager ? averager.finish( deep ) : null;
      rs.orientation = centre;                    // the overlay's axes: the frame's centre
      if( compose ) {
        drawOverlay( overlay, rs, views.map(( v, j ) => ({ element: v.element, geo: geos[ j ]})), overlayScale, card );
        const ctx = compose.getContext( '2d' );
        ctx.drawImage( image, 0, 0 );
        ctx.drawImage( overlay, 0, 0 );
        ctx.drawImage( controls, 0, 0 );
      }
      return deepImage;
    },
    close() { renderer.gl.getExtension( 'WEBGL_lose_context' )?.loseContext(); },
  };
}

// ------------------------------------------------------------ rendering
/**
 * Render a video, or an image (PNG_FORMAT). Options:
 *   tables, state     the app's tables and (live) state; copied, not changed
 *   views             [{ element, visible }] panes, as in main.js
 *   pick              the orbital pick (app.orbPick), for the orbital controls
 *   bar               the control bar as shown (barsnapshot.js captureBar), or null
 *   view              { width, height, bohrPerPixel, dpr }: the on-screen view
 *                     (device px), its scale and device pixel ratio
 *   width, height     output size (even for a video)
 *   fps, duration     see framePlan (a video)
 *   grain             1 or 2: output pixels per noise sample (render scale k)
 *   blend             rendered frames averaged into each frame (1: none; at
 *                     most MAX_BLEND); see shutterTime
 *   formatId, quality see FORMATS, PNG_FORMAT, QUALITY (an image: its depth)
 *   onProgress(i, n)  after each frame (an image: each sub-frame)
 *   onFrame(canvas, i) optional: sees each source frame before it is encoded
 *   signal            AbortSignal to cancel
 * Resolves to { blob, filename, frames, bytes }.
 */
export async function record( opts ) {
  const format = opts.formatId === PNG_FORMAT.id ? PNG_FORMAT : FORMATS.find( f => f.id === opts.formatId );
  if( !format ) throw new Error( `Unknown format ${ opts.formatId }` );
  return format.image ? recordImage( opts ) : recordVideo( opts, format );
}

const yieldToPage = () => new Promise( r => setTimeout( r ));
const cancelled = () => new DOMException( 'Recording cancelled', 'AbortError' );
const atomNames = views => views.map( v => v.element.symbol ).join( '-' );

// Draw the overlay layer (labels, controls: unpremultiplied 8-bit RGBA)
// over a 16-bit image, as source-over does.
function over16( image, layer ) {
  for( let i = 0; i < image.length; i += 4 ) {
    const a = layer[ i + 3 ];
    if( !a ) continue;
    const t = a / 255;
    for( let c = 0; c < 3; c++ ) image[ i + c ] = Math.round( image[ i + c ] * ( 1 - t ) + layer[ i + c ] * 257 * t );
  }
}

async function recordImage( opts ) {
  const { state, views, width, height, blend = 1, quality = 'high', onProgress = () => {}, onFrame = null, signal } = opts;
  const depth = imageDepth( quality );
  const maker = createFrameMaker( opts, true );
  let pixels;
  try {
    const q = state.orientation;
    const step = async k => {
      if( signal?.aborted ) throw cancelled();
      if( k ) { onProgress( k, blend ); await yieldToPage(); }
    };
    const deep = await maker.render( 0, () => q, q, { step, deep: depth === 16 });
    // Read back once, right after drawing (a 2-D canvas read repeatedly
    // moves to software rendering).
    const read = c => c.getContext( '2d', { willReadFrequently: true }).getImageData( 0, 0, width, height ).data;
    if( deep ) {
      pixels = deep;
      if( maker.overlay ) {
        const layer = document.createElement( 'canvas' );
        layer.width = width; layer.height = height;
        const g = layer.getContext( '2d', { willReadFrequently: true });
        g.drawImage( maker.overlay, 0, 0 );
        g.drawImage( maker.controls, 0, 0 );
        over16( pixels, g.getImageData( 0, 0, width, height ).data );
      }
    } else pixels = read( maker.source );
    onProgress( blend, blend );
    if( onFrame ) onFrame( maker.source, 0 );
  } finally {
    maker.close();
  }
  const names = atomNames( views );
  const bytes = await encodePng({ width, height, pixels, depth, text: {
    Title: `${ APP_NAME }: ${ names }`, Software: APP_NAME, Comment: frameLink( state ),
  }});
  const blended = blend > 1 ? `-blend${ blend }` : '';
  const filename = `orbitals-${ names }-${ width }x${ height }${ blended }${ depth === 16 ? '-16bit' : '' }.png`;
  return { blob: new Blob([ bytes ], { type: PNG_FORMAT.mime }), filename, frames: 1, bytes: bytes.length };
}

async function recordVideo( opts, format ) {
  const { state, views, width, height, fps, duration, blend = 1, quality = 'high',
    onProgress = () => {}, onFrame = null, signal } = opts;
  const plan = framePlan( state.orientation, state.spin, fps, duration );
  // With Expected (no noise) the picture depends only on the orientation:
  // without spin every frame is the first (drawn once, encoded each time);
  // over whole turns, every turn is the first (rendered and encoded once,
  // its chunks repeated).
  const same = state.expected && !state.spin;
  const turn = state.expected && plan.turn && plan.n > plan.turn ? plan.turn : 0;
  const encoded = turn || plan.n;
  const maker = createFrameMaker( opts );

  const chunks = [];
  let description = null, failure = null;
  const encoder = new VideoEncoder({
    output: ( chunk, meta ) => {
      const data = new Uint8Array( chunk.byteLength );
      chunk.copyTo( data );
      chunks.push({ data, pts: chunk.timestamp, key: chunk.type === 'key' });
      if( meta?.decoderConfig?.description ) description = meta.decoderConfig.description;
    },
    error: e => { failure = e; },
  });
  const config = encoderConfig( format, width, height, fps, quality );
  encoder.configure( config );

  const keyEvery = Math.max( 1, Math.round( KEY_INTERVAL_S * fps ));
  const frameUs = 1e6 / fps;
  try {
    for( let i = 0; i < encoded; i++ ) {
      if( signal?.aborted ) throw cancelled();
      if( failure ) throw failure;
      if( !same || i === 0 )
        await maker.render( i, k => plan.orientation( shutterTime( i, k, blend )), plan.orientation( i ));
      if( onFrame ) onFrame( maker.source, i );
      const frame = new VideoFrame( maker.source, { timestamp: Math.round( i * frameUs ), duration: Math.round( frameUs )});
      encoder.encode( frame, { keyFrame: i % keyEvery === 0 });
      frame.close();
      // Backpressure: keep only a few frames queued in the encoder.
      while( encoder.encodeQueueSize > 2 && !failure ) {
        await new Promise( r => {                           // (timeout: never hang on an encoder error)
          encoder.addEventListener( 'dequeue', r, { once: true });
          setTimeout( r, 50 );
        });
      }
      onProgress( i + 1, plan.n );
      await yieldToPage();
    }
    await encoder.flush();
    if( failure ) throw failure;
  } finally {
    if( encoder.state !== 'closed' ) encoder.close();
    maker.close();
  }
  // The other turns: the first turn's chunks (it starts on a key frame),
  // each frame's time moved on by whole turns.
  if( turn ) {
    const first = chunks.slice();
    for( let r = 1; r < plan.n / turn; r++ ) {
      for( const c of first )
        chunks.push({ ...c, pts: Math.round(( Math.round( c.pts / frameUs ) + r * turn ) * frameUs ) });
    }
    onProgress( plan.n, plan.n );
  }

  let bytes;
  if( format.mime === 'video/mp4' ) {
    if( !description ) throw new Error( 'The H.264 encoder gave no avcC description.' );
    const timescale = fps * 1000;
    bytes = muxMp4({ width, height, timescale, frameDuration: 1000, description,
      chunks: chunks.map( c => ({ ...c, pts: Math.round(( c.pts * timescale ) / 1e6 )}))});
  } else {
    bytes = muxWebm({ width, height, fps, codec: config.codec, description, chunks });
  }
  const blended = blend > 1 ? `-blend${ blend }` : '';
  const filename = `orbitals-${ atomNames( views ) }-${ width }x${ height }-${ fps }fps${ blended }-${ format.tag }.${ format.ext }`;
  return { blob: new Blob([ bytes ], { type: format.mime }), filename, frames: plan.n, bytes: bytes.length };
}
