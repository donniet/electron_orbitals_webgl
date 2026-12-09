# Plan: average the recording's sub-frames on the GPU

Referenced from `TODO.md` (Performance). Written 2026-12-08.

## Problem

Rendering a video or an image with blending averages `blend` sub-frames
(up to `MAX_BLEND` = 256) into each output frame. `createAverager`
(`js/record.js`, around line 152) does it on the CPU:

- `add()`, after every sub-frame: a synchronous `gl.readPixels` of the
  whole frame, then a JavaScript loop adding w·h·4 bytes into a
  `Uint16Array`. At 1920×1080 that is 8.3 M additions per sub-frame, and
  the read forces the CPU to wait for the GPU to finish the frame (no
  overlap between drawing and adding).
- `finish()`, once per output frame: a second loop over every pixel to
  divide, flip rows (GL is bottom-up) and write an `ImageData`, plus the
  16-bit copy when `deep`; then `putImageData`.

The rest of a sub-frame is GPU work, so the CPU loops and the stall likely
make up much of the recording time at large sizes and high blends. This is
not yet measured (step 1).

WebAssembly would make the additions faster but would leave the
`readPixels` stall in place. Doing the sum on the GPU removes both.

## Approach

Keep `createAverager`'s interface (`canvas`, `add()`, `finish( deep )`)
and how `createFrameMaker` uses it. Change only what happens inside.

1. **Accumulator: two RGBA16UI textures, used in turn ("ping-pong").**
   Integer sums are exact: 255 · 256 = 65280 < 65536, the same bound the
   `Uint16Array` relies on. RGBA16UI is color-renderable in core WebGL2,
   so no extension is needed. Integer targets cannot use blending, which
   is why there are two: each pass reads one and writes the other. Make
   each with `createTextureTarget` (`js/gl.js`), which already gives
   NEAREST filtering as integer textures require.
2. **Frame copy.** After `renderer.renderViews`, the frame is in the
   default framebuffer (k = 1 draws there; k > 1 blits there). Copy it with
   `copyTexSubImage2D` into an RGBA8 texture. The context has
   `preserveDrawingBuffer: true`.
3. **Accumulate pass** (`shaders/record/accumulate.glsl`, with
   `fullscreen.glsl` as the vertex shader): `out uvec4 sum =
   texelFetch( uSum ) + uvec4( round( texelFetch( uFrame ) * 255.0 ))`.
   The fetch of an RGBA8 texel gives exactly c/255, so this is exact.
   On the first sub-frame, clear the accumulator with `clearBufferuiv`.
4. **Resolve pass** (`shaders/record/resolve.glsl`) into the default
   framebuffer: the 8-bit average with **today's rounding**.
   `Uint8ClampedArray` rounds ties to even, so in integers:
   `q = s / n; r = s % n; q += ( 2r > n || ( 2r == n && q odd )) ? 1 : 0`,
   written as `q / 255.0` with alpha 1. Ties happen only for an even
   `blend`, which the current tests never use (blend 3).
5. **Keep `canvas` a 2-D canvas.** After the resolve, `drawImage` the
   WebGL canvas into it. That is a GPU-side copy, and it keeps `source`
   readable with `getContext( '2d' )`, which both the PNG path
   (`recordImage`) and `tests/video.js` (`onFrame`) rely on. No row flip
   is needed: `drawImage` presents the WebGL canvas upright.
6. **`deep` (16-bit, still images only):** `readPixels` the accumulator
   once as `RGBA_INTEGER` / `UNSIGNED_INT` (always readable for
   unsigned-integer buffers) into a `Uint32Array`. Keep the current JS
   expression `Math.round( sum * ( 257 / count ))` and the row flip
   unchanged, so 16-bit PNGs stay bit-identical. This runs once per image,
   next to the PNG encode, so it costs little.
7. **Texture units.** The renderer uses units 0–3 (tables) and 4–5
   (streak targets), and expects them to stay bound (comment in
   `createRenderer`, `js/renderer.js`). Give the averager units 6 (frame
   copy), 7 and 8 (the two sums). Restore `activeTexture( TEXTURE0 )` and
   leave the framebuffer and viewport the way `renderViews` sets them up
   each time.
8. **Shaders** load with the others in `js/shaders.js` (the
   `Promise.all` list), so `#include`, `#line` and the defines work the
   same way.

### Files

- `js/record.js`: `createAverager` (and its comment) only.
- `shaders/record/accumulate.glsl`, `shaders/record/resolve.glsl` (new).
- `js/shaders.js`: load the two shaders.
- `AGENTS.md` layout table: mention the new shader folder.

## Verification

1. **Baseline first, on `main`.** Time `record()` with a temporary probe
   (`console.log`, read with `--enable-logging=stderr --v=0`) at
   1920×1080, `blend` 8, 30 frames, PNG and WebM. Save the numbers to
   compare against.
2. **A test for ties** (`tests/video.js`): `blend` 2 and 4 with debug
   seeds, comparing against a JS reference that rounds the way the old
   code did (assign `sum / count` into a `Uint8ClampedArray`). Run it on
   `main` first: it describes current behaviour, so it must pass there
   before it is used to judge the change.
3. `tests/video.html`: every test passes unchanged, in particular
   "blend averages the sub-frames exactly" and the 8/16-bit PNG test.
4. **Bit-identical frames.** Video encoding is lossy, so compare the
   `onFrame` canvases (before encoding) and 16-bit PNG files between
   `main` and the branch, with debug seeds, at a size with k = 2 (blit)
   and with the overlay on. Expect zero differing samples.
5. `tests/test.html` and `python3 tests/frames.py --against main`: all
   SAME (the live view is not touched).
6. Repeat the timing from step 1. Headless SwiftShader runs the GPU's work
   on the CPU, so its numbers understate the gain on a real GPU. Ask the
   owner to time a real 1080p render with blending before and after.
