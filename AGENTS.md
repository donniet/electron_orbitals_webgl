# AGENTS.md

Guidance for coding agents (and new contributors) working in this repository.
`NOTES.md` is the owner's original design brief; this file records how the
project actually works today and how changes are expected to be made.

## What this is

A WebGL2 visualization of atomic electron orbitals for H–Rn (Z = 1–86).
Every frame, each pixel's ray samples a Poisson number of electron
"detections" from the exact column density of hydrogen-like orbitals
(Clementi effective nuclear charges), so the cloud looks like live,
static-y noise. Two atoms can be shown side by side (A/B comparison).

**Hard constraints**

- Pure JavaScript (ES modules) / HTML / CSS. **No libraries, no build step,
  no package manager.** Python tools use the **standard library only**.
- The app needs only a static server of the repo root; there is no app
  server. For development and tests use `tests/server.py` (stdlib), which
  is `python3 -m http.server` without browser caching:

  ```sh
  python3 tests/server.py 8000
  # app:    http://localhost:8000/
  # print:  http://localhost:8000/print.html?z=26   (the app's Print… button passes the view)
  # tests:  http://localhost:8000/tests/test.html
  # video:  http://localhost:8000/tests/video.html   (real time; see below)
  # bench:  http://localhost:8000/tests/bench.html?z=36,86   (also &color=blend, &cut=1, &expected=1)
  ```

  With a caching server (`http.server`), a stale module can mix with new
  ones after an edit (this has caused false test failures): hard-reload.
  In headless Chrome use a **fresh `--user-data-dir`** for every run either way.

## Layout

| Path | Role |
|---|---|
| `index.html`, `css/style.css` | Page and styles: the dock (periodic table or render bar, the tools, and the About / Source / license links in its corner), and below it the view with its controls. Narrow stages put the view's controls in strips below it; the table collapses to one row on phones and short windows. `css/categories.css`: element-category colors, shared with the print page. |
| `STYLE.md` | Style guide for the controls on the view and in the dock (bar, orbital chips, popovers, tools, the eye, key caps, the about card): halo legibility, both themes, toggle/slider anatomy, tap/hover behaviour, icons, tooltips. Follow it when moving a panel control onto the view. |
| `print.html`, `js/print.js`, `css/print.css` | Print page: one frame on white at 300 px/in in a box (Letter/A4, grain 1/2/4; a pair fills the width at 4:3, a single atom gets one pane's box, centred), ruled notes above and below; page 2 has the element card, orbital table, radial density (light theme), model notes, and the about card with a QR code of the view. State comes in the URL (`js/settings.js`, as the app reads its own). |
| `js/main.js` | App state, frame loop, resize, render scale (Auto/Full/Half/Quarter; Auto drops to half, then quarter, when frames are slow), spin, selection actions. |
| `js/settings.js` | The view's settings in URLs: `DEFAULTS` (what Reset returns to), `readSettings` (app and print page), `settingsParams` (the Print button's query), `readSpin`; the sliders' grids. |
| `js/link.js` | The view packed into one parameter, `x=` (bits, base64url): the deep link's query (`linkQuery`), and `expandLink`, which turns `x=` back into the readable parameters before they are read. Its field orders are append-only; a change that reads old links differently needs a new version. |
| `js/renderer.js` | WebGL renderer: `renderViews` (one pane per atom) by one of two paths, *image* (one pass) or *streaks* (detect into an RGBA8 + RGBA32F target pair, then draw; needs `EXT_color_buffer_float`, else `canStreak` is false and the Momentum button is disabled); `splitViews`, view geometry (`viewRadius`, `baseHalf`), equalize gains, d/f peak search. |
| `js/gl.js` | WebGL helpers; `createProgram(..., { defines })` injects `#define`s after `#version` plus `#line 2`; `createTextureTarget` (one texture per color attachment, each on its own texture unit). |
| `js/shaders.js` | Loads `shaders/*.glsl` (top-level await), resolving `#include "path"` (relative, once per shader, each file its own `#line` source-string number so `gl.js` names the file in compile errors), and exports `SHADER_DEFINES`. |
| `shaders/vertex.glsl` | Full-screen triangle **and** per-pixel ray geometry (`vP`, `vD`). `fullscreen.glsl`: the triangle alone, for passes that only read textures. |
| `shaders/image.glsl` | The image path: `main()` only (blend loop, or the nearest detection), from the library below. |
| `shaders/streaks/` | The streak path: `detect.glsl` (nearest detection → color target and a float target of half-vector, depth, slot) and `draw.glsl` (gathers the (2R+1)² neighbours, nearest covering segment wins). |
| `shaders/lib/` | Shared GLSL, included: `orbitals` (tables, orbital block, column densities, counts), `nearest` (the march, `nearestDetection`), `local` (psi's sign, local momentum spread), `momentum` (streak momenta), `shade` (tone curve, themes, palettes, fog), `random` (pcg4d, Poisson, the stream registry), `common`. |
| `js/orbitals.js` | The 43 real orbitals (s/p/d/f), angular forms (p axis, d quadratic `Q`, f cubic tensor `C`), radial functions, chroma, valence rules. |
| `js/elements.js` | Loads `data/elements.json`; occupancy (Hund fill), configurations, `MAX_Z`. |
| `js/selection.js` | The selected atoms A (+ optional B) and everything derived from their union. |
| `js/math.js` | CPU mirrors of the shader (column density, `pcg4d`, Poisson) used by tests, plus quaternions. |
| `js/record.js`, `js/recordui.js`, `js/mux-mp4.js`, `js/mux-webm.js`, `js/png.js`, `js/barsnapshot.js` | Rendering videos and images: frame plan (whole rotations), offscreen rendering at a fixed scale (centre crop of the view), blending sub-frames, WebCodecs encoding, codec levels, Expected's repeated rotations; the red dot and render controls, and the preview while setting up (overlay and view controls laid out for the output frame); hand-written MP4 (H.264) and WebM (VP9/AV1/VP8) muxers and PNG encoder (8/16-bit, text); a picture of the view's control bar (DOM: icons serialized with computed styles) drawn into the frames. The UI calls it *Render*; the code says record. |
| `js/ui.js`, `js/commands.js`, `js/valueui.js` | The periodic table and the build/sync entry points; every key and bar/dock button in one table (keys, the control its cap goes on, button, action, pressed state and tooltip; the gestures); Exposure, Tone and Depth fog, one spec each. There is no side panel (removed; tag `panel-optional` has the last version with it). |
| `js/overlay.js`, `js/facts.js` | The 2D canvas overlay (ring, tile and labels, scale bar, axes), drawn for the view, video frames and the print page; element facts and model notes as text. |
| `js/radial.js`, `js/tile.js`, `js/controls.js`, `js/view.js`, `js/tables.js` | Radial-density chart (details and print page; legend in the canvas); element tile; input; scale animation; table loader. |
| `js/dom.js`, `js/bytes.js` | `$` and `h()` for building DOM; `concat` for the muxers. |
| `js/orbitalpick.js`, `js/orbitalui.js`, `js/orbicons.js`, `js/orbitalchips.js` | Orbital show/hide on the view: pick models (pure: tap = show only, tap again = one level up, noble-gas core menus; writes `state.visible`; `chipRows`, what the controls show), the chips with hover preview (`state.preview`) and menus, and the lobe icons (outlines loaded from `icons/lobes.svg`); `orbitalchips.js` draws the same controls on a canvas for video frames (mirrors their CSS). |
| `js/paletteui.js`, `js/paletteicons.js` | Palette picker on the view: a row of palette icons drawn in the renderer's colors (white theme = exact dual), hover preview via `state.schemePreview`. |
| `js/press.js` | Long-press (touch stand-in for shift-click) and hover preview (orbital chips, palettes). |
| `js/atomnav.js` | Element steppers on the view: ‹ › under each pane's tile (A and B step on their own, past each other), ⇆ while comparing; `navSpots` mirrors the overlay's tile layout. |
| `js/details.js`, `js/overlaylayout.js` | The eye's details on the view (radial chart from `radial.js`, frame rate, gestures), and the overlay's shared layout (compact panes, scale bar, details, about card, top-right and bottom-left panes) used by the canvas and the DOM over it. |
| `js/about.js`, `js/qr.js` | The app's name and description, the deep link (the view as `x=` on the app's site, `http://difficult-tech.com/eo/`, opening with the eye's details) and the about card the overlay draws in the eye's details (and the print page on page 2); a QR encoder (byte mode, level M, versions 1–10; no libraries). |
| `js/notesui.js` | The model notes for the atoms shown, in the expanded periodic table's gap with a leader line to each atom's cell (collapsed: a dot on ▾); a note's mark opens its footnote under it. |
| `js/popover.js` | A bar button's row above it (palette picker, Exposure, Tone and Depth fog sliders): click pins, optional hover-open, one open at a time, kept on the stage. |
| `js/lobetrace.js`, `js/contour.js` | The lobe icons' tracer (contours of the projected density, start orientation): the reference `tools/gen_icons.py` mirrors; only the tests run it. `contour.js`: marching squares (closed loops of a level set on a lattice). |
| `tools/gen_tables.py`, `tools/orbitals.py` | Generate the moment tables (`data/orbital_tables*`, incl. the odd cut-away moments). |
| `tools/gen_icons.py`, `icons/lobes.svg` | Trace the lobe outlines ahead of time (mirrors `js/lobetrace.js` and `js/contour.js`) into one SVG, a cell per shape and level, which `js/orbicons.js` loads; open it to see them all. |
| `tools/build_elements.py` | Builds `data/elements.json` from cached, cited sources in `data/sources/`. |
| `plans/` | Plans for deferred work (problem, approach, files, verification), each referenced from `TODO.md`. |
| `tests/` | `test.html` + `tests.js` (browser, incl. GPU), `video.html` + `video.js` (encoders, muxers, recording, rendered images; real time), `pngread.js` (an independent PNG reader for the tests), `test_*.py` (stdlib unittest), `frames.py` + `frames.html`/`frames.js` (what the app draws for a list of URL states, hashed from its canvases; compares with a git revision), `server.py` (no-cache dev server), `bench.*` (frame-time probe). |

## Physics and math (don't break these)

- **Column densities from 1-D moment tables.** For each radial function the
  tables hold `I_k(u) = ∫ R² t^k / r^(2l) dt`, k = 0, 2, 4, 6, in the scaled
  variable `u = Z_eff·b/n` (texture: 1024 × rows, RGBA = I0, I2, I4, I6).
  s/p/d/f column densities are exact combinations of these (see the header of
  `tools/orbitals.py`). New radial rows are **appended**; never reorder rows.
- **Cut-away** (front half removed): the odd half-line moments
  `J_k = ∫_0^∞ R² t^k / r^(2l) dt`, k = 1, 3, 5, live in
  `data/orbital_tables_odd.bin` (same layout, RGBA = J1, J3, J5, 0). The shader
  adds `2·uCut·(odd terms)` to the whole-ray column (uCut = −1: the half
  behind the plane, view z < 0, shown at double gain). It works only because
  the plane passes through the nucleus; a movable plane would need 2-D tables.
- **Nearest color** (`uColorMode` 1): per-orbital counts are unchanged; for
  each orbital with k > 0 the nearest of its k detections sits at cumulative
  fraction 1 − v^(1/k) from the front. `nearestDepthRef` finds it by marching
  q2(r)·A(t)² (`data/orbital_tables_radial.bin`, q2 = R²/u^(2l); `angularPoly`
  gives A) over the row's `extent`, with t = H·s³ to resolve the inner lobes
  near the nucleus, and stops once behind the nearest so far. The pixel shows
  only that orbital (its hue, chroma and tone-mapped count). Mirrored in
  `js/math.js`.
- **Ray geometry** lives in the vertex shader; the fragment shader starts at
  the physics. `gl_FragCoord` is used only for the random-number key.
- **Randomness:** counter-based `pcg4d(x, y, frameSeed, stream)`; uniforms
  from the top 24 bits (`[0,1)`, never 1.0). **Poisson:** inversion for
  λ < 10 (with a tail guard), PTRS (Hörmann 1993) for λ ≥ 10. Keep the shader
  and `js/math.js` mirrors in sync. The streams (keys) are listed in
  `shaders/lib/random.glsl`; the tests cannot see them, `tests/frames.py` can.
- **Display:** noise must map 1:1 onto device pixels (ResizeObserver
  `devicePixelContentBoxSize`). Reduced resolution renders 1/k into a
  framebuffer and blits by exactly k; pane splits fall on multiples of k.
  Non-integer browser rescaling of per-pixel noise causes moiré. Expected
  (no noise) is the exception: Auto draws it at half resolution or lower and
  the blit is bilinear.
- **Color:** hue = angular shape; chroma by depth (valence vivid, inner
  shells paler; s stays vivid). White background is the exact dual of dark
  (negative of the 180°-hue-rotated dark image) — not a bespoke mapping.
- **View scale:** the Rahm atomic radius ring fills 90% of the shorter
  half-dimension; a pair shares one scale (the larger radius). The model's
  hydrogen-like cloud may extend past the ring — that is expected.
- Known model limits are surfaced in the UI, not hidden: non-relativistic
  hydrogen-like orbitals (note shown for Z ≥ 55); partly filled subshells use
  a fixed Hund order (note shown).

## Data and provenance

- Element data is **generated**: edit `tools/build_elements.py` or the cached
  sources, then run `python3 tools/build_elements.py`. Never hand-edit
  `data/elements.json`.
- Every number has a cited source (PubChem periodic table; Clementi & Raimondi
  1963 / Clementi, Raimondi & Reinhardt 1967 Z_eff; Rahm, Hoffmann & Ashcroft
  2016 radii; reviewed overrides for Z ≤ 36). Record new sources in
  `data/sources/` and in the generated JSON's `sources`.
- **Do not invent or estimate values** to fill gaps. If a source lacks a value
  the model needs, ask the owner. Precedent: La, Ce and Gd have no Clementi 5d
  Z_eff, so they are marked `supported: false` and greyed out. Fr–Og
  (Z = 87–118) are listed the same way so the table is complete: the Z_eff
  and radius sources, and the orbitals (to 6p), end at Rn.
- Check fetched data against independent values before trusting it (e.g. the
  Wikipedia Kr 4p Z_eff was wrong; the Clementi table value replaced it).
- Downloaded material goes in a scratch directory first and is read before use.
- Regenerating tables: `timeout 600 python3 tools/gen_tables.py --verify`
  (Monte Carlo cross-check must PASS). Rows that already existed must stay
  bit-identical.
- `icons/lobes.svg` is **generated** too: after changing an angular form
  (`tools/orbitals.py` and `js/orbitals.js`), the start orientation
  (`defaultOrientation`) or the icon style (`tools/gen_icons.py` and
  `js/lobetrace.js` / `js/contour.js` together), run
  `python3 tools/gen_icons.py`. The browser tests fail while the file and the
  JS tracer disagree; `--check` and the unit tests catch a stale file.

## Verifying changes

The checks below are meant to be deterministic: the same tree gives the
same result on every run (`frames.py` and `tests/test.html` are verified to
be). A failure or a difference is information about the code (or about
the check), never noise, so **do not rerun a check hoping it goes
away, and do not run things in duplicate "to be sure"**. If a result looks
random, the method is wrong; find out why (see Pitfalls) before anything
else.

### Which checks

| Change | Checks |
|---|---|
| Anything non-trivial | unit tests and `tests/test.html` (below); `tests/video.html` when recording, encoding or the renderer change |
| Should not change what the app draws (refactor, file move, cleanup, performance) | `python3 tests/frames.py --against main`: expect `all SAME` |
| Changes what the app draws on purpose | `frames.py --against main --save DIR`: DIFF exactly where expected, SAME elsewhere; look at the PNGs; measure claims (below) |
| UI, layout, CSS, the dock or the controls on the view | screenshots, looked at (below): not for pixel comparisons |

```sh
python3 tests/server.py 8000 &                     # no-cache server (see the top)
python3 -m unittest discover tests                 # expect: OK
google-chrome --headless=new --no-sandbox --use-angle=swiftshader \
  --enable-unsafe-swiftshader --user-data-dir="$(mktemp -d)" \
  --virtual-time-budget=200000 --dump-dom http://localhost:8000/tests/test.html \
  | grep -oE '<title>[^<]*|class="fail">[^<]*'      # expect: PASS n/n
# (test.html?only=link runs only the tests whose names contain "link")
# Video tests play media, which needs real time: no --virtual-time-budget.
# Chrome stays open, hence the timeout; the result is a console line.
timeout 240 google-chrome --headless=new --no-sandbox --use-angle=swiftshader \
  --enable-unsafe-swiftshader --user-data-dir="$(mktemp -d)" \
  --enable-logging=stderr --v=0 http://localhost:8000/tests/video.html 2>&1 \
  | grep -m1 -o 'TESTS.*'                          # expect: TESTS PASS n/n
# What the app draws, against a revision (its own servers, Chrome in real time; ~3 min):
timeout 1200 python3 tests/frames.py --against main   # expect: all SAME (exit 0)
```

### Frames: `tests/frames.py`

It loads the app in headless Chrome for each case of a list of URL states
(`CASES` in `tests/frames.js`: blend, nearest, cut-away, fog, dense
(Poisson PTRS), white, phase and momentum palettes, pairs, hidden orbitals,
zoom, streaks, half resolution, no overlay), waits until the frame has
settled, and hashes the WebGL and overlay canvases read back directly.
`--against REV` exports REV with `git archive` and runs the same harness
on it; the working tree side includes uncommitted changes. Each case
reports SAME, `DIFF (gl)` (the noise), `DIFF (overlay)` (labels, ring,
axes) or `DIFF (size)`; exit status 0 all SAME, 1 differences, 2 a case
did not settle or errored (no verdict). UNSETTLED means the frame was
still changing after 40 s: a case that animates (no `paused=1`, a spin) or
an app that keeps redrawing; ERROR, that the app showed an error or never
drew. Hashes are for comparing on one machine: another Chrome or
SwiftShader version may rasterize differently. `--case name:query` (repeatable)
replaces the list, e.g. to narrow a difference down; `--save DIR` writes
each tree's canvases as PNGs (`compare -metric AE a.png b.png diff.png`
counts and marks the differing pixels).

- Its hashes are reproducible (five runs byte-identical), and it catches
  small changes (`NEAREST_STEPS` 48 → 47 gives `DIFF (gl)` in nearest
  color and SAME in blend).
- A DIFF is a real change. Find its cause: narrow it to cases with
  `--case`, then to a file by reverting one file at a time, then measure at
  the source (a GPU readback or the CPU mirror) rather than reasoning from
  pictures.
- It covers the app's view (`/`), not the print page, the video frames or
  DOM controls. Add a case to `CASES` when a feature needs one
  (`overlay=details` is fine: the frame rate it shows is DOM, not hashed).

### Screenshots: for looking, not comparing

`--screenshot` with `--window-size` (desktop 1400×1000, 1366×768, phone
`--window-size=390,844 --force-device-scale-factor=2`). Look at them:
overlaps, clipping, both themes. Do **not** compare screenshots pixel by
pixel: while the page lays out, the view changes size a few times, and a
screenshot sometimes captures an earlier frame scaled to the final size
(vertically stretched noise), so screenshots of unchanged code differ.
`frames.py` exists for comparisons.

Reproducible frames for screenshots (and for `frames.py` cases, which add
the first four): URL options `?z=26&debug=1&paused=1&spin=0&res=full`
(also `z2=` for a second atom, `mode=white`, `equalize=1`, `scale=fixed`,
`cut=1`, `color=blend` (default is nearest), `scheme=`, `record=1`,
`overlay=0` / `overlay=details` (the eye), `density=`, `hide=`, `pick=3d`;
for things hover opens, `unfold=3d` or `unfold=core:Ar`, `palettes=open`,
`open=exposure`, `open=tone` or `open=fog`; the view's settings, also `q=`
and `zoom=`, are listed in `js/settings.js`, the app's own at the top of
`js/main.js`).

### Measuring

- For numeric/visual claims (noise quality, alignment, performance),
  measure: spectra/autocorrelation of frames (`frames.py --save`), GPU
  readbacks in a test, the bench page. In headless Chrome,
  `performance.now()` stalls under `--virtual-time-budget`; capture bench
  output via `console.log` and `--enable-logging=stderr` instead.
- A temporary probe (a `console.log` in the app, read with
  `--enable-logging=stderr --v=0`; a throwaway page under `tests/`) is
  fine for finding a cause; delete it before committing. Give
  `--screenshot` a real file when a run is only for its console output:
  with `--screenshot=/dev/null` no console lines came out.
- Things headless can't do (long-press, shift-click, real-device fps,
  touch, the GPU path on real hardware): say so and ask the owner to check.
- When a test fails, find out whether the test or the code is wrong before
  changing either; tune tests only with a stated reason.
- Wrap long-running commands in `timeout`.

### Pitfalls that have cost time

- **Screenshots of unchanged code differ** (stretched noise): a capture
  race, above. Use `frames.py`.
- **Stale modules** after an edit: a caching server. Use `tests/server.py`
  and a fresh `--user-data-dir`.
- **Random streams are not covered by the unit tests.** The CPU mirrors
  (`js/math.js` `poisson`, ...) take a `rand()` callback, so the GPU tests
  compare distributions and per-pixel results of the mirrored functions,
  not which `pcg4d` key the shader hashes. A changed key (stream layout in
  `shaders/lib/random.glsl`) passes every test and changes the picture;
  only `frames.py` sees it.
- **Readbacks change what they measure.** Repeated `getImageData` on a 2-D
  canvas makes Chrome move it to software rendering, and Chrome
  accelerates some 2-D canvases and not others from run to run; the two
  paths anti-alias lines differently. `frames.py` polls only the WebGL
  canvas, reads the overlay once, and runs Chrome with
  `--disable-accelerated-2d-canvas`. Calling `getContext` on a canvas the
  app has not set up yet creates the context, with the wrong attributes.
- **Headless virtual time and frames:** under `--virtual-time-budget`
  timers run in virtual time, which skips ahead whenever the page only
  waits, while frames come in real time (a page waiting on
  `requestAnimationFrame` alone lost the whole 3600 s budget in under a
  second; keeping a request in flight held virtual time, but frames then
  came seconds apart). A wait counted in timers can end with no frame
  drawn. Symptom: ERROR "no frame drawn (canvases 300x150)" on varying
  cases, with the app loaded and waiting for its first frame; the harness
  page's own callbacks had run 0 times in 40 s of polling. `frames.py`
  therefore runs Chrome in real time (the page posts its output to
  `/__frames`). `tests/test.html` still runs under virtual time: its two
  tests that wait for the app to draw can fail this way.

## Charts and color

Chart colors are validated with the dataviz palette validator (lightness band,
CVD separation, contrast against the dark surface `#151922`, the dock and the details chart's card). The radial chart
uses color = shell n and dash = l (s solid, p dashed, d dotted, f dash-dot);
A vs B uses solid/dashed with a validated pair. Re-validate when adding series.

## Code style

For JS and GLSL. CSS and HTML keep their own plain style (no bracket
padding); Python keeps 4-space indents. Apply the style to new
and edited code; existing files are brought over as they are reviewed.

- **Indents** are 2 spaces. No trailing whitespace (`git diff --check`).
- **Brackets are padded:** a space inside `()`, `[]`, `{}` and template
  `${ }`: `f( a, b )`, `[ 1, 2 ]`, `{ x: 1 }`, `` `${ n }` ``. An empty pair
  stays empty, `f()`, and adjacent brackets take no space between them:
  `f({ x: 1 })`, `g( h( x ))`, `[[ 1 ], [ 2 ]]`.
- **Control keywords** take their parenthesis directly: `if( x )`,
  `for( … )`, `while( … )`, `switch( … )`, `catch( e )`.
- **Braces always** around the body of `if`, `else` and loops, even a single
  statement, with `} else {` on one line. The exception: a body that is only
  `return …;`, `break;` or `continue;` may stay unbraced, on the next line:

  ```js
  if( !el || !el.supported )
    return;
  if( which ) {
    state.second = elementByZ( z );
  } else {
    state.element = elementByZ( z );
  }
  ```

- **One statement per line**; no `{ a; b; }` one-liners.
- **Lines** wrap at about 80 columns. A long import breaks before `from`.
- **Comments** are `//` (not `/** */`). A comment about a statement goes on
  its own line above it; a short note on a declaration or object field may
  sit at the end of its line.
- **Ternaries** only for a simple two-way choice; put the usual
  (happy-path) case first. More cases, or nesting, become `if` / `else`.
- **Magic numbers** get a name that says what they mean (`UINT32_RANGE`,
  `QUIET`), with their units in the comment.
- **`??` vs `||`:** `??` when the fallback is for a missing value (null or
  undefined); `||` when falsy values such as `0` or `NaN` are invalid too
  (`window.devicePixelRatio || 1`).

The repo's [`.vimrc`](.vimrc) types the bracket and indent rules in Vim (its
header says how to load it).

## Working agreements

- **Branch per change**, off the current `main` tip. Commit there; the owner
  reviews, then asks to fast-forward `main` and push. **Never push, merge or
  move `main` unless asked.** Keep history linear (`git merge --ff-only`).
- Tag revisions the owner wants to compare (e.g. `poisson-knuth`,
  `poisson-ptrs`, `display-1to1`, `rng-pcg4d`); tags stay local unless asked.
- Commit messages: a short summary line, then what changed and why, how it was
  verified, and the co-author trailer used in this repo.
- Don't commit generated junk (`__pycache__/`, `*.pyc` are ignored).
- Plan larger changes first (problem, approach, files, verification), ask about
  genuine design decisions (with a recommendation), then implement.
- Prefer clarity and separation of concerns over micro-optimization; keep
  comments accurate when moving code.
- Features may land undocumented at first (e.g. shift-click compare); user
  documentation is written once a feature settles.
