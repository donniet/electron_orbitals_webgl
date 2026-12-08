// Video tests: encoders, muxers and recording. Media playback needs real
// time, so this page must NOT run under --virtual-time-budget. Serve the repo
// root and open http://localhost:8000/tests/video.html, or headless:
//   google-chrome --headless=new --no-sandbox --use-angle=swiftshader \
//     --enable-unsafe-swiftshader --user-data-dir="$(mktemp -d)" \
//     --enable-logging=stderr --v=0 http://localhost:8000/tests/video.html 2>&1 | grep -m1 -o 'TESTS.*'
// document.title / the console line become "PASS n/n" or "FAIL k/n".

import { muxMp4 } from '../js/mux-mp4.js';
import { muxWebm } from '../js/mux-webm.js';
import { cropRect, paneCrops, framePlan, shutterTime, rotationPeriod, h264Codec, vp9Codec, av1Codec, evenSize, record,
  supportedFormats, FORMATS, PNG_FORMAT, previewLayout } from '../js/record.js';
import { splitViews } from '../js/renderer.js';
import { decodeLink } from '../js/link.js';
import { readPng } from './pngread.js';
import { loadTables } from '../js/tables.js';
import { captureBar, drawBar } from '../js/barsnapshot.js';
import { ELEMENTS, ORBITALS } from '../js/elements.js';
import { viewGeometry } from '../js/renderer.js';
import { qAxisAngle } from '../js/math.js';

const TABLES = await loadTables();

const results = [];
async function atest( name, fn ) {
  try {
    await fn();
    results.push({ name, ok: true });
  } catch( e ) {
    results.push({ name, ok: false, msg: e.message });
  }
}
function assert( cond, msg = 'assertion failed' ) { if( !cond ) throw new Error( msg ); }
function near( a, b, tol, msg = '' ) {
  if( !( Math.abs( a - b ) <= tol )) throw new Error( `${ msg } expected ${ b } got ${ a } (tol ${ tol })` );
}

// ------------------------------------------------------------ video muxers
// Encode `n` solid-color frames with WebCodecs, mux them, then play the file
// in a <video>: size, duration and the decoded color at several frames.
const MUX_COLORS = [[ 230, 40, 40 ], [ 40, 200, 60 ], [ 40, 70, 230 ], [ 230, 220, 40 ], [ 220, 50, 220 ], [ 40, 220, 220 ]];

async function encodeColorFrames( codec, { width = 192, height = 108, fps = 30, n = 12, keyEvery = 4 } = {}) {
  const canvas = new OffscreenCanvas( width, height );
  const ctx = canvas.getContext( '2d' );
  const chunks = [];
  let description = null;
  const encoder = new VideoEncoder({
    output: ( chunk, meta ) => {
      const data = new Uint8Array( chunk.byteLength );
      chunk.copyTo( data );
      chunks.push({ data, pts: chunk.timestamp, key: chunk.type === 'key' });
      if( meta?.decoderConfig?.description ) description = meta.decoderConfig.description;
    },
    error: e => { throw e; },
  });
  const config = { codec, width, height, framerate: fps, bitrate: 2e6 };
  if( codec.startsWith( 'avc1' )) config.avc = { format: 'avc' };
  encoder.configure( config );
  for( let i = 0; i < n; i++ ) {
    const [ r, g, b ] = MUX_COLORS[ i % MUX_COLORS.length ];
    ctx.fillStyle = `rgb(${ r },${ g },${ b })`;
    ctx.fillRect( 0, 0, width, height );
    const frame = new VideoFrame( canvas, { timestamp: Math.round(( i * 1e6 ) / fps ), duration: Math.round( 1e6 / fps )});
    encoder.encode( frame, { keyFrame: i % keyEvery === 0 });
    frame.close();
  }
  await encoder.flush();
  encoder.close();
  return { chunks, description, width, height, fps, n };
}

function videoEvent( video, type ) {
  return new Promise(( resolve, reject ) => {
    const t = setTimeout(() => reject( new Error( `video: no ${ type } event` )), 20000 );
    video.addEventListener( type, () => { clearTimeout( t ); resolve(); }, { once: true });
    video.addEventListener( 'error', () => { clearTimeout( t ); reject( new Error( `video error ${ video.error?.code } ${ video.error?.message }` )); }, { once: true });
  });
}

async function checkPlayback( bytes, mime, { width, height, fps, n }) {
  const url = URL.createObjectURL( new Blob([ bytes ], { type: mime }));
  const video = document.createElement( 'video' );
  video.muted = true;
  video.preload = 'auto';
  video.src = url;
  try {
    await videoEvent( video, 'loadeddata' );
    assert( video.videoWidth === width && video.videoHeight === height, `size ${ video.videoWidth }x${ video.videoHeight }` );
    near( video.duration, n / fps, 1.5 / fps, 'duration' );
    const c = document.createElement( 'canvas' );
    c.width = width; c.height = height;
    const ctx = c.getContext( '2d', { willReadFrequently: true });
    for( const i of [ 0, 3, 5, 8, n - 1 ]) {
      video.currentTime = ( i + 0.5 ) / fps;
      await videoEvent( video, 'seeked' );
      ctx.drawImage( video, 0, 0 );
      const px = ctx.getImageData( width >> 1, height >> 1, 1, 1 ).data;
      const want = MUX_COLORS[ i % MUX_COLORS.length ];
      const err = Math.max( ...want.map(( v, j ) => Math.abs( v - px[ j ])));
      assert( err < 24, `frame ${ i }: got ${[ ...px.slice( 0, 3 )]} want ${ want }` );
    }
  } finally {
    URL.revokeObjectURL( url );
  }
}

for( const [ label, codec ] of [[ 'H.264', 'avc1.42E01F' ]]) {
  await atest( `MP4 (${ label }): muxed file plays with the right size, duration and frames`, async () => {
    const e = await encodeColorFrames( codec );
    assert( e.description, 'encoder gave no avcC description' );
    const timescale = e.fps * 1000;
    const bytes = muxMp4({ width: e.width, height: e.height, timescale, frameDuration: 1000, description: e.description,
      chunks: e.chunks.map( c => ({ ...c, pts: Math.round(( c.pts * timescale ) / 1e6 )}))});
    await checkPlayback( bytes, 'video/mp4', e );
  });
}

for( const [ label, codec ] of [[ 'VP9', 'vp09.00.10.08' ], [ 'VP8', 'vp8' ], [ 'AV1', 'av01.0.04M.08' ]]) {
  await atest( `WebM (${ label }): muxed file plays with the right size, duration and frames`, async () => {
    const e = await encodeColorFrames( codec );
    const bytes = muxWebm({ width: e.width, height: e.height, fps: e.fps, codec, description: e.description, chunks: e.chunks });
    await checkPlayback( bytes, 'video/webm', e );
  });
}

// ------------------------------------------------------------ recording
await atest( 'cropRect: largest centred rectangle of the output aspect', async () => {
  const c = cropRect( 1600, 900, 1080, 1080 );
  near( c.w, 900, 1e-9 ); near( c.h, 900, 1e-9 ); near( c.x, 350, 1e-9 ); near( c.y, 0, 1e-9 ); near( c.scale, 900 / 1080, 1e-12 );
  const d = cropRect( 800, 1000, 1920, 1080 );
  near( d.w, 800, 1e-9 ); near( d.h, 450, 1e-9 ); near( d.y, 275, 1e-9 );
  assert( evenSize( 1367, 769 ).join() === '1366,768', 'even size' );
});

await atest( 'paneCrops: one centred crop per output pane, at the recording scale', async () => {
  const one = paneCrops( 1600, 900, [{ x: 0, y: 0, w: 1600, h: 900 }], 1080, 1080 );
  const c = cropRect( 1600, 900, 1080, 1080 );
  near( one[ 0 ].x, c.x, 1e-9 ); near( one[ 0 ].w, c.w, 1e-9 ); near( one[ 0 ].h, c.h, 1e-9 );
  // Two panes side by side on screen, portrait output: panes stack in the
  // video, each crop centred on its own on-screen pane.
  const panes = [{ x: 0, y: 0, w: 800, h: 900 }, { x: 800, y: 0, w: 800, h: 900 }];
  const two = paneCrops( 1600, 900, panes, 1080, 1920 );
  const s = 900 / 1920;
  near( two[ 0 ].x + two[ 0 ].w / 2, 400, 1e-9 ); near( two[ 1 ].x + two[ 1 ].w / 2, 1200, 1e-9 );
  near( two[ 0 ].y + two[ 0 ].h / 2, 450, 1e-9 );
  near( two[ 0 ].w, 1080 * s, 1e-9 ); near( two[ 0 ].h, 960 * s, 1e-9 );
});

await atest( 'framePlan: whole rotations loop exactly; seconds use the spin rate', async () => {
  const q0 = [ 0.1, 0.2, 0.3, 0.9 ];
  const spin = { axis: [ 0, 1, 0 ], rate: 0.0025 };
  near( rotationPeriod( spin ), 2 * Math.PI / 2.5, 1e-12 );
  const dot = ( a, b ) => Math.abs( a.reduce(( s, v, i ) => s + v * b[ i ], 0 ));   // q and -q are the same rotation
  const p = framePlan( q0, spin, 60, { rotations: 1 });
  assert( p.n === Math.round( rotationPeriod( spin ) * 60 ) && p.turn === p.n, `n ${ p.n }, turn ${ p.turn }` );
  near( dot( p.orientation( 0 ), p.orientation( p.n )), 1, 1e-9, 'frame n == frame 0' );
  const three = framePlan( q0, spin, 60, { rotations: 3 });
  assert( three.turn === p.n && three.n === 3 * p.n && three.step === p.step, `n ${ three.n }, turn ${ three.turn }` );
  for( const i of [ 0, 5, p.n - 1 ]) near( dot( three.orientation( i ), three.orientation( i + 2 * p.n )), 1, 1e-9, `frame ${ i } + 2 turns` );
  for( const bad of [ 0, 1.5, -1 ]) {
    let threw = false;
    try { framePlan( q0, spin, 60, { rotations: bad }); } catch { threw = true; }
    assert( threw, `${ bad } rotations must fail` );
  }
  const s = framePlan( q0, spin, 30, { seconds: 2 });
  assert( s.n === 60, `n ${ s.n }` );
  near( s.step, 0.0025 * 1000 / 30, 1e-12 );
  const still = framePlan( q0, null, 30, { seconds: 1 });
  assert( still.step === 0 && still.n === 30 && still.turn === null, 'no spin: still' );
  let threw = false;
  try { framePlan( q0, null, 30, { rotations: 1 }); } catch { threw = true; }
  assert( threw, 'one rotation without spin must fail' );
});

await atest( 'shutterTime: blend 1 is the frame; sub-frames evenly spaced, centred', async () => {
  for( const i of [ 0, 1, 7 ]) assert( shutterTime( i, 0, 1 ) === i, `blend 1, frame ${ i }` );
  const ts = [];
  for( let i = 0; i < 3; i++ ) for( let k = 0; k < 4; k++ ) ts.push( shutterTime( i, k, 4 ));
  for( let j = 1; j < ts.length; j++ ) near( ts[ j ] - ts[ j - 1 ], 0.25, 1e-12, `spacing ${ j }` );
  for( let i = 0; i < 3; i++ ) near(( shutterTime( i, 0, 4 ) + shutterTime( i, 3, 4 )) / 2, i, 1e-12, `centre ${ i }` );
});

await atest( 'codec strings: levels by size, frame rate and bitrate', async () => {
  const eq = ( got, want ) => assert( got === want, `${ got } != ${ want }` );
  eq( h264Codec( 1280, 720, 30 ), 'avc1.64001F' );
  eq( h264Codec( 1920, 1080, 30 ), 'avc1.640028' );
  eq( h264Codec( 1920, 1080, 60 ), 'avc1.64002A' );
  eq( h264Codec( 3840, 2160, 30 ), 'avc1.640033' );
  eq( h264Codec( 3840, 2160, 60 ), 'avc1.640034' );
  eq( h264Codec( 1920, 1080, 60, 100e6 ), 'avc1.640032' );    // 100 Mbit/s needs level 5.0
  eq( vp9Codec( 1920, 1080, 60 ), 'vp09.00.41.08' );
  eq( vp9Codec( 3840, 2160, 30 ), 'vp09.00.50.08' );
  eq( vp9Codec( 1920, 1080, 60, 100e6 ), 'vp09.00.51.08' );
  eq( av1Codec( 1920, 1080, 30 ), 'av01.0.08M.08' );
  eq( av1Codec( 3840, 2160, 60 ), 'av01.0.13M.08' );
  eq( av1Codec( 1920, 1080, 60, 45e6 ), 'av01.0.09H.08' );     // over main tier 4.1, within high
});

await atest( 'supportedFormats: H.264 MP4 and VP9 WebM available at 1080p60', async () => {
  const ids = ( await supportedFormats( 1920, 1080, 60, 'high' )).map( f => f.id );
  assert( ids.includes( 'mp4-h264' ) && ids.includes( 'webm-vp9' ), ids.join());
});

// A short, deterministic recording of hydrogen spinning fast (12 frames per
// turn at 24 fps): output plays with the planned size, length and frames,
// and the source frames are centred (the crop keeps the atom in the middle).
function recState( over = {}) {
  return {
    element: ELEMENTS[ 0 ], orientation: [ 0, 0, 0, 1 ], zoom: 1, density: 1, equalize: false, kMax: 4,
    gamma: 0.5, mode: 'dark', fixedScale: false, visible: ORBITALS.map(() => true ), cut: false,
    color: 'blend', spin: { axis: [ 0, 1, 0 ], rate: ( 2 * Math.PI ) / 500 }, overlay: false, debugSeed: true, ...over,
  };
}
const VIEW = (() => {
  const g = viewGeometry( ELEMENTS[ 0 ], 400, 300, 1 );
  return { width: 400, height: 300, bohrPerPixel: g.bohrPerPixel, dpr: 1 };
})();

for( const formatId of [ 'mp4-h264', 'webm-vp9' ]) {
  await atest( `record (${ formatId }): one rotation, plays with the planned frames`, async () => {
    const state = recState();
    let progress = 0, centroids = [];
    const res = await record({
      tables: TABLES, state, views: [{ element: state.element, visible: state.visible }], view: VIEW,
      width: 320, height: 240, fps: 24, duration: { rotations: 1 }, grain: 2, formatId, quality: 'high',
      onProgress: i => { progress = i; },
      onFrame: ( canvas, i ) => {
        if( i > 1 ) return;
        const c = document.createElement( 'canvas' );
        c.width = canvas.width; c.height = canvas.height;
        const ctx = c.getContext( '2d' );
        ctx.drawImage( canvas, 0, 0 );
        const px = ctx.getImageData( 0, 0, c.width, c.height ).data;
        let sx = 0, sy = 0, sw = 0;
        for( let y = 0; y < c.height; y++ ) for( let x = 0; x < c.width; x++ ) {
          const v = px[ 4 * ( y * c.width + x )] + px[ 4 * ( y * c.width + x ) + 1 ] + px[ 4 * ( y * c.width + x ) + 2 ];
          sx += v * ( x + 0.5 ); sy += v * ( y + 0.5 ); sw += v;
        }
        centroids.push([ sx / sw, sy / sw ]);
      },
    });
    assert( res.frames === 12 && progress === 12, `frames ${ res.frames }, progress ${ progress }` );
    assert( res.filename.endsWith( formatId === 'mp4-h264' ? '.mp4' : '.webm' ), res.filename );
    for( const [ cx, cy ] of centroids ) { near( cx, 160, 3, 'centroid x' ); near( cy, 120, 3, 'centroid y' ); }
    const url = URL.createObjectURL( res.blob );
    const video = document.createElement( 'video' );
    video.muted = true; video.src = url;
    await videoEvent( video, 'loadeddata' );
    assert( video.videoWidth === 320 && video.videoHeight === 240, `${ video.videoWidth }x${ video.videoHeight }` );
    near( video.duration, 12 / 24, 1.5 / 24, 'duration' );
    URL.revokeObjectURL( url );
  });
}

// Blending: with debug seeds and no spin, video frame 0 blended from 3 is the
// rounded average of frames 0..2 unblended (the same seeds 1..3).
await atest( 'record: blend averages the sub-frames exactly', async () => {
  const state = recState({ spin: null });
  const pixels = canvas => {
    const c = document.createElement( 'canvas' );
    c.width = canvas.width; c.height = canvas.height;
    const ctx = c.getContext( '2d' );
    ctx.drawImage( canvas, 0, 0 );
    return ctx.getImageData( 0, 0, c.width, c.height ).data;
  };
  const run = async ( blend, seconds ) => {
    const frames = [];
    const res = await record({
      tables: TABLES, state, views: [{ element: state.element, visible: state.visible }], view: VIEW,
      width: 160, height: 120, fps: 30, duration: { seconds }, grain: 1, blend, formatId: 'webm-vp9',
      onFrame: canvas => frames.push( pixels( canvas )),
    });
    return { res, frames };
  };
  const single = await run( 1, 0.1 );
  const blended = await run( 3, 1 / 30 );
  assert( single.frames.length === 3 && blended.frames.length === 1, `${ single.frames.length }, ${ blended.frames.length } frames` );
  assert( blended.res.frames === 1 && blended.res.filename.includes( '-blend3-' ), blended.res.filename );
  const [ a, b, c ] = single.frames, avg = blended.frames[ 0 ];
  let bad = 0, varied = 0;
  for( let j = 0; j < avg.length; j += 4 ) for( let ch = 0; ch < 3; ch++ ) {
    const want = Math.round(( a[ j + ch ] + b[ j + ch ] + c[ j + ch ]) / 3 );   // thirds never tie
    if( avg[ j + ch ] !== want ) bad++;
    if( a[ j + ch ] !== b[ j + ch ]) varied++;
  }
  assert( varied > 100, `sub-frames do not differ (${ varied })` );
  assert( bad === 0, `${ bad } channel values differ from the average` );
  let threw = false;
  try { await run( 0, 0.1 ); } catch { threw = true; }
  assert( threw, 'blend 0 must fail' );
});

// Expected over whole turns: the first turn is rendered and encoded, the
// others repeat its chunks; the file plays every turn, and the same frame
// of two turns decodes the same.
for( const formatId of [ 'mp4-h264', 'webm-vp9' ]) {
  await atest( `record (${ formatId }): Expected over 3 rotations renders one and repeats it`, async () => {
    const state = recState({ expected: true, color: 'nearest', element: ELEMENTS[ 5 ]});   // carbon: 2p lobes turn (1s would not)
    let rendered = 0, progress = 0;
    const res = await record({
      tables: TABLES, state, views: [{ element: state.element, visible: state.visible }], view: VIEW,
      width: 160, height: 120, fps: 24, duration: { rotations: 3 }, grain: 1, formatId,
      onFrame: () => { rendered++; }, onProgress: i => { progress = i; },
    });
    assert( res.frames === 36 && rendered === 12 && progress === 36, `frames ${ res.frames }, rendered ${ rendered }, progress ${ progress }` );
    const url = URL.createObjectURL( res.blob );
    const video = document.createElement( 'video' );
    video.muted = true; video.src = url;
    await videoEvent( video, 'loadeddata' );
    near( video.duration, 36 / 24, 1.5 / 24, 'duration' );
    const c = document.createElement( 'canvas' );
    c.width = 160; c.height = 120;
    const g = c.getContext( '2d', { willReadFrequently: true });
    const at = async i => {
      video.currentTime = ( i + 0.5 ) / 24;
      await videoEvent( video, 'seeked' );
      g.drawImage( video, 0, 0 );
      return g.getImageData( 0, 0, 160, 120 ).data;
    };
    const a = await at( 5 ), b = await at( 29 ), other = await at( 8 );
    let diff = 0, moved = 0;
    for( let i = 0; i < a.length; i++ ) { if( a[ i ] !== b[ i ]) diff++; if( a[ i ] !== other[ i ]) moved++; }
    assert( diff === 0, `frame 5 and frame 29 differ in ${ diff } values` );
    assert( moved > 100, `the atom does not turn (${ moved })` );
    URL.revokeObjectURL( url );
  });
}

// An image: one frame at the view's orientation, its sub-frames averaged
// (the same as a video's first frame with the same blend and seeds), the
// view's link in its text; at 16 bits, the average's extra precision.
await atest( 'record (png): the blended frame, 8 and 16 bits, with the view\'s link', async () => {
  const state = recState({ spin: null });
  const opts = { tables: TABLES, state, views: [{ element: state.element, visible: state.visible }], view: VIEW,
    width: 160, height: 120, grain: 1, blend: 3 };
  let video = null;
  await record({ ...opts, fps: 30, duration: { seconds: 1 / 30 }, formatId: 'webm-vp9',
    onFrame: canvas => { video = canvas.getContext( '2d' ).getImageData( 0, 0, 160, 120 ).data; }});
  let progress = 0;
  const res = await record({ ...opts, formatId: PNG_FORMAT.id, quality: 'high', onProgress: ( i, n ) => { progress = i; assert( n === 3 ); }});
  assert( res.filename === 'orbitals-H-160x120-blend3.png' && res.blob.type === 'image/png', `${ res.filename } ${ res.blob.type }` );
  assert( progress === 3, `progress ${ progress }` );
  const png = await readPng( new Uint8Array( await res.blob.arrayBuffer()));
  assert( png.width === 160 && png.height === 120 && png.depth === 8, `${ png.width }x${ png.height }/${ png.depth }` );
  const params = decodeLink( new URL( png.text.Comment ).searchParams.get( 'x' ));
  assert( params?.get( 'z' ) === '1' && png.text.Title.endsWith( ': H' ), JSON.stringify( png.text ));
  let differ = 0;
  for( let j = 0, i = 0; j < png.samples.length; j += 3, i += 4 ) for( let c = 0; c < 3; c++ ) if( png.samples[ j + c ] !== video[ i + c ]) differ++;
  assert( differ === 0, `${ differ } samples differ from the video's first frame` );
  const odd = await record({ ...opts, width: 161, height: 121, blend: 1, formatId: PNG_FORMAT.id });   // any size, unlike video
  const pngOdd = await readPng( new Uint8Array( await odd.blob.arrayBuffer()));
  assert( pngOdd.width === 161 && pngOdd.height === 121 && odd.filename === 'orbitals-H-161x121.png', `${ odd.filename }` );
  const deep = await record({ ...opts, formatId: PNG_FORMAT.id, quality: 'max' });
  assert( deep.filename === 'orbitals-H-160x120-blend3-16bit.png', deep.filename );
  const png16 = await readPng( new Uint8Array( await deep.blob.arrayBuffer()));
  assert( png16.depth === 16, `depth ${ png16.depth }` );
  let bad = 0, finer = 0;
  for( let j = 0, i = 0; j < png16.samples.length; j += 3, i += 4 ) for( let c = 0; c < 3; c++ ) {
    const v = png16.samples[ j + c ];
    if( Math.abs( v / 257 - video[ i + c ]) > 0.5 + 1e-9 ) bad++;    // the 8-bit frame is its rounding
    if( v % 257 ) finer++;                                         // thirds: not on the 8-bit grid
  }
  assert( bad === 0, `${ bad } samples are not the 8-bit average's` );
  assert( finer > 100, `no extra precision (${ finer })` );
});

// The preview while setting up: each pane at its crop with the geometry
// the output pane has at the view's scale; the frame the output's size at
// that scale, its bottom-left at the crops'.
await atest( 'previewLayout: the output frame\'s panes over the view', async () => {
  for( const [ W, H, outW, outH, n ] of [[ 1600, 900, 1080, 1080, 1 ], [ 1600, 900, 1080, 1080, 2 ], [ 900, 1600, 1920, 1080, 2 ]]) {
    const panes = splitViews( W, H, 1, n );
    const els = [ ELEMENTS[ 25 ], ELEMENTS[ 78 ]].slice( 0, n );
    const bpp = 0.02;
    const views = els.map(( element, j ) => ({ element, geo: { ...viewGeometry( element, panes[ j ].w, panes[ j ].h, 1, false, null, bpp ), rect: panes[ j ]}}));
    const { views: pv, frame } = previewLayout( W, H, views, outW, outH, 2 );
    const crops = paneCrops( W, H, panes, outW, outH, 2 );
    const { scale } = cropRect( W, H, outW, outH );
    const out = splitViews( outW, outH, 2, n );
    pv.forEach(( v, j ) => {
      const r = v.geo.rect, c = crops[ j ];
      near( r.x, c.x, 1e-9 ); near( H - r.y - r.h, c.y, 1e-9 ); near( r.w, c.w, 1e-9 ); near( r.h, c.h, 1e-9 );
      const o = viewGeometry( els[ j ], out[ j ].w, out[ j ].h, 1, false, null, bpp * scale );   // the output pane's
      near( v.geo.halfExtent[ 0 ], o.halfExtent[ 0 ], 1e-9, 'half-extent x' );
      near( v.geo.halfExtent[ 1 ], o.halfExtent[ 1 ], 1e-9, 'half-extent y' );
    });
    near( frame.w, outW * scale, 1e-9 ); near( frame.h, outH * scale, 1e-9 );
    near( frame.x, Math.min( ...crops.map( c => c.x )), 1e-9 );
    near( frame.y + frame.h, Math.max( ...crops.map( c => c.y + c.h )), 1e-9 );
  }
});

await atest( 'record: overlay composited, cancel via AbortSignal', async () => {
  const state = recState({ overlay: true, spin: null });
  const ac = new AbortController();
  let frames = 0, lit = 0, chipLit = 0;
  const p = record({
    tables: TABLES, state, views: [{ element: state.element, visible: state.visible }], view: VIEW,
    width: 320, height: 240, fps: 30, duration: { seconds: 10 }, grain: 1, formatId: 'mp4-h264',
    onFrame: ( canvas, i ) => {
      if( i === 0 ) {   // tile label top-left, the 1s chip bottom-right: some bright pixels there
        const c = document.createElement( 'canvas' ); c.width = 80; c.height = 80;
        const ctx = c.getContext( '2d' );
        const bright = () => {
          const px = ctx.getImageData( 0, 0, 80, 80 ).data;
          let n = 0;
          for( let j = 0; j < px.length; j += 4 ) if( px[ j ] + px[ j + 1 ] + px[ j + 2 ] > 300 ) n++;
          return n;
        };
        ctx.drawImage( canvas, 0, 0 );
        lit = bright();
        ctx.fillRect( 0, 0, 80, 80 );
        ctx.drawImage( canvas, 80 - canvas.width, 80 - canvas.height );
        chipLit = bright();
      }
    },
    onProgress: i => { frames = i; if( i === 5 ) ac.abort(); },
    signal: ac.signal,
  });
  let err = null;
  try { await p; } catch( e ) { err = e; }
  assert( err && err.name === 'AbortError', `expected AbortError, got ${ err }` );
  assert( frames === 5, `stopped after ${ frames } frames` );
  assert( lit > 200, `overlay tile not drawn (${ lit } bright px)` );
  assert( chipLit > 50, `orbital chip not drawn (${ chipLit } bright px)` );
});

// The control bar's picture: a pressed toggle (a disc, the icon cut out)
// and a caption under a plain icon land where .vbar puts them, and the
// canvas stays usable for VideoFrame (the SVG images do not taint it).
await atest( 'captureBar / drawBar: boxes, icons and text, at the frame\'s scale', async () => {
  const root = document.createElement( 'div' );
  root.style.cssText = 'position:fixed;left:0;top:0;display:flex;align-items:flex-end;gap:24px;color:#fff';
  root.innerHTML =
    '<div style="display:flex"><button style="width:44px;height:44px;border:0;padding:0;background:transparent;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center">' +
      '<svg width="18" height="18" viewBox="0 0 18 18"><rect x="2" y="2" width="14" height="14" fill="currentColor"/></svg>' +
      '<span style="font:10px/1 sans-serif">1.00</span></button></div>' +
    '<div style="display:flex"><button style="width:44px;height:44px;border:0;padding:0;border-radius:50%;background:#fff;color:#000;display:flex;align-items:center;justify-content:center">' +
      '<svg width="22" height="22" viewBox="0 0 18 18"><rect x="7" y="2" width="4" height="14" fill="currentColor"/></svg></button>' +
    '<div class="vpop"><button>popover</button></div></div>';
  document.body.append( root );
  let bar;
  try { bar = await captureBar( root ); } finally { root.remove(); }
  assert( bar && bar.length === 2, `groups ${ bar?.length }` );
  const boxes = bar[ 1 ].ops.filter( op => op.kind === 'box' ).length;
  assert( boxes === 1, `popover buttons left out: ${ boxes } boxes in group 2` );
  const c = document.createElement( 'canvas' );
  c.width = 1200; c.height = 400;                // scale 2: 600 x 200 CSS px, room for both on one line
  const g = c.getContext( '2d' );
  g.fillStyle = '#000'; g.fillRect( 0, 0, 1200, 400 );
  drawBar( c, bar, 2 );
  const at = ( x, y ) => [ ...g.getImageData( x * 2, y * 2, 1, 1 ).data.slice( 0, 3 )];
  // Group 1 at x 100..144, bottom at 200 - 12; group 2 24 px after it.
  const bright = p => p[ 0 ] + p[ 1 ] + p[ 2 ] > 600, dark = p => p[ 0 ] + p[ 1 ] + p[ 2 ] < 150;
  assert( bright( at( 122, 167 )), `icon: ${ at( 122, 167 )}` );
  assert( bright( at( 168 + 4, 166 )) && dark( at( 168 + 22, 166 )), `pressed disc ${ at( 172, 166 )}, cut-out icon ${ at( 190, 166 )}` );
  let caption = 0;
  for( let x = 110; x < 135; x++ ) for( let y = 176; y < 186; y++ ) if( bright( at( x, y ))) caption++;
  assert( caption > 5, `caption pixels ${ caption }` );
  new VideoFrame( c, { timestamp: 0 }).close();     // throws if tainted
});

// An icon's halo (a drop-shadow filter, drawn as canvas shadows): dark
// just outside the icon, gone a few px further out, the icon unchanged.
await atest( 'captureBar / drawBar: drop-shadow halos', async () => {
  const root = document.createElement( 'div' );
  root.style.cssText = 'position:fixed;left:0;top:0;display:flex';
  root.innerHTML =
    '<div style="display:flex"><button style="width:44px;height:44px;border:0;padding:0;background:transparent;display:flex;align-items:center;justify-content:center">' +
      '<svg width="18" height="18" viewBox="0 0 18 18" style="filter:drop-shadow(#000 0 0 1px) drop-shadow(#000 0 0 2px)">' +
      '<rect x="2" y="2" width="14" height="14" fill="#fff"/></svg></button></div>';
  document.body.append( root );
  let bar;
  try { bar = await captureBar( root ); } finally { root.remove(); }
  const c = document.createElement( 'canvas' );
  c.width = 1200; c.height = 400;
  const g = c.getContext( '2d' );
  g.fillStyle = '#fff'; g.fillRect( 0, 0, 1200, 400 );
  drawBar( c, bar, 2 );
  const sum = ( x, y ) => [ ...g.getImageData( x * 2, y * 2, 1, 1 ).data.slice( 0, 3 )].reduce(( a, b ) => a + b );
  // The button at x 100..144, y 144..188; the icon's square at 115..129, 159..173.
  assert( sum( 122, 166 ) > 750, `icon: ${ sum( 122, 166 )}` );
  // (canvas px 228 and 259: their centres 0.75 CSS px outside the square)
  assert( sum( 114, 166 ) < 600 && sum( 129.5, 166 ) < 600, `halo: ${ sum( 114, 166 )}, ${ sum( 129.5, 166 )}` );
  assert( sum( 106, 166 ) > 750 && sum( 138, 180 ) > 750, `beyond the halo: ${ sum( 106, 166 )}, ${ sum( 138, 180 )}` );
});

// ------------------------------------------------------------ report
const pass = results.filter( r => r.ok ).length;
const out = document.getElementById( 'results' );
for( const r of results ) {
  const li = document.createElement( 'li' );
  li.className = r.ok ? 'ok' : 'fail';
  li.textContent = ( r.ok ? '✔ ' : '✘ ' ) + r.name + ( r.ok ? '' : ' — ' + r.msg );
  out.append( li );
}
const summary = `${ pass === results.length ? 'PASS' : 'FAIL' } ${ pass }/${ results.length }`;
document.getElementById( 'summary' ).textContent = summary;
document.title = summary;
console.log( `TESTS ${ summary }` + results.filter( r => !r.ok ).map( r => ` | FAIL ${ r.name }: ${ r.msg }` ).join( '' ));
