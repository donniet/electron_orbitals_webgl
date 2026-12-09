# TODO

Deferred work, each item its own change (branch) when it is taken up.

## Bugs

### Phone layout (re-check)

Found 2026-11-20, before the side panel was removed; check what still applies:

- the per-pane overlay label (name, category, configuration, "Rahm radius")
  overlapped the atomic-radius ring;
- the panel subtitle wrapped "|ψ|²" across two lines (the panel is gone);
- at device-pixel-ratio 2 with `res=half` (390×844 headless) the ring and
  cloud sometimes came out as a tall ellipse. Not deterministic, so possibly
  the headless screenshot race (AGENTS.md, Pitfalls); check `?res=half` on a
  real phone.

## Code

### GLSL includes: a search path, like the compiler's `-I`

`#include "path"` is resolved only relative to the including file
(`expandIncludes` in `js/shaders.js`), so shaders outside `shaders/lib/`
reach the library with relative paths: `streaks/detect.glsl` has
`#include "../lib/shade.glsl"`, `vertex.glsl` has `#include "lib/triangle.glsl"`.
Moving a shader means rewriting its includes.

Give `expandIncludes` / `loadShader` a list of include directories (e.g.
`[ 'lib/' ]` under `shaders/`), searched in order, so any shader can write
`#include "shade.glsl"`. Following C: `"path"` tries the including file's
directory first, then the search path; `<path>` searches only the path.
Points to settle:

- Ambiguity: a name found both next to the file and on the path (C takes the
  first; an error may be clearer).
- "Included once" must compare resolved URLs, not the names as written.
- Compile errors keep naming files relative to `shaders/`.
- Tests: the existing `expandIncludes` tests (it takes `readText`, so they
  can use an in-memory file set) plus search order, `<>` vs `""`, not found.
- After it lands, rewrite the `../lib/` and `lib/` includes; `frames.py`
  should be all SAME.

## Performance

Nothing in the live frame is CPU-bound: per-pixel work is in the shaders,
and the JavaScript per frame is small bookkeeping and WebGL / Canvas calls
(so WebAssembly would not help there; considered 2026-12-08). The CPU loops
that do cost time are outside the live frame:

### Recording: average sub-frames on the GPU

Blending reads every sub-frame back with `readPixels` and adds it up in
JavaScript (`createAverager`, `js/record.js`). Instead, sum on the GPU in
two RGBA16UI textures used in turn, and divide with today's rounding in a
resolve pass. Plan: [`plans/record-gpu-average.md`](plans/record-gpu-average.md).

### Point palettes: closed-form eigenvalues instead of Jacobi

The momentum palette under Expected runs a 6-sweep Jacobi eigen-solve
(`jacobiEigen`, `shaders/lib/local.glsl`) at every march step of every
orbital: in SwiftShader 5x the cost of Expected nearest, 8-13x of Expected
X-ray (numbers in [`plans/momentum-expected.md`](plans/momentum-expected.md)).
Only the sum of the positive eigenvalues is needed: the closed-form roots of
the 3x3 characteristic polynomial (trigonometric) would do, or just the trace
where the matrix is positive semi-definite. The noisy palette and the local
streaks share the solver, so `frames.py` will DIFF there; measure the
eigenvalue error against Jacobi first.

### Equalize: faster, more accurate d/f peak search

`searchPeak` (`js/renderer.js`) takes about 1.5 s for all 22 d/f shapes,
inside the frame where Equalize is first used, and its grid is off by up to
2.4% (rotated copies of a shape get different peaks). Replace it with a
coarse grid plus a local refinement. Plan:
[`plans/equalize-peak-search.md`](plans/equalize-peak-search.md).

## Model

### Momentum palette: line-of-sight momentum under X-ray + Expected

X-ray + Expected colors each pixel by the RMS momentum (full 3-D local
spread) of the electrons on its line of sight. The pixel position (x, y)
commutes with p_z, so `<p_z^2 | x, y> = ∫ (d psi/dz)^2 dz / ∫ psi^2 dz` is a
genuine conditional moment, not a Wigner quasi-probability: a possible
variant (the same march with T_zz in view space, or exactly from new 1-D
moment tables). See [`plans/momentum-expected.md`](plans/momentum-expected.md).

### Hartree–Fock orbitals instead of hydrogen-like ones

Draw each atom's orbitals from published Roothaan–Hartree–Fock wavefunctions
(each orbital a sum of Slater-type orbitals with tabulated exponents and
coefficients) instead of hydrogen-like Laguerre functions scaled by
Clementi's Z_eff (added 2026-12-08).

Why: the model only borrows Clementi & Raimondi's single exponent
ζ = Z_eff/n. For nodeless orbitals (1s, 2p, 3d, 4f) that is exactly their
function, but the others are hydrogenic, with radial nodes, and come out larger
than Clementi's (⟨r⟩ for 4s: 24/Z_eff against 18/Z_eff for a Slater-type
orbital; 6s: 54 against 39), and orbitals with a different Z_eff per shell are
not orthogonal. The aim is a detection density that is quantitatively right
(non-relativistic).

Sketch, to plan before starting:

- Sources to find, read and check (no invented values; see AGENTS.md):
  Clementi & Roetti 1974 (At. Data Nucl. Data Tables 14, 177); Bunge,
  Barrientos & Bunge 1993 (ADNDT 53, 113); for Z > 54 something like Koga et
  al. Which elements each covers is unverified. Gaps get `supported: false`,
  as La, Ce and Gd do now.
- There is no longer one shape per (n, l) scaled by u = Z_eff·b/n: the moment
  tables (I_k, the odd J_k for the cut-away, the radial table for nearest
  color) need a row per (atom, orbital). Rows are append-only; plan the
  layout.
- Momentum palettes use hydrogenic momentum densities
  (`momentum_density_q` in `tools/orbitals.py`); sums of Slater-type orbitals
  have analytic Fourier transforms.
- Unaffected: angular forms and the lobe icons. To change: the
  "hydrogen-like" wording in `APP_DESCRIPTION` and the model notes; whether
  Z_eff is still shown.
- Verify: normalization and orthogonality per atom, ⟨r⟩ against published
  values, `tools/gen_tables.py --verify`, `tests/frames.py` (DIFF everywhere
  the radial functions change).
