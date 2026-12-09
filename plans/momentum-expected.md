# Plan: the momentum palette with Expected (nearest and X-ray)

Written 2026-12-09; implemented on branch `momentum-expected` the same day
(see Result at the end). Follow-ups are in `TODO.md`.

## Problem

The momentum palette ("Momentum (local)") colors the nearest detection by
the local RMS momentum there: `kappa sqrt(tr T+)`, where
`T = -Hess ln|psi| / 2` is the Wigner function's second moment of momentum
at a point (`shaders/lib/local.glsl`) and `+` drops negative eigenvalues.
It needs a detected point, so `js/renderer.js` (`palettesOn`) draws it
only with nearest color and Expected off. With X-ray or Expected on, Shape
is drawn instead, and the palette button says so.

The physics does not need that restriction:

- **Nearest + Expected** is the expected color of the nearest detection:
  `expectedNearestRGB` (`shaders/lib/shade.glsl`) already marches every
  orbital along the ray, weighting each point by the chance that the
  nearest detection is there. Each point can take its palette color
  instead of its orbital's hue. The result is the mean of the noisy
  momentum frames (up to the tone approximation Expected already makes).
- **X-ray + Expected** is a column integral. The natural value is the
  density-weighted mean of `tr T+` along the ray: the RMS momentum of the
  electrons on that line of sight. `rho T` is smooth at nodes, where `T`
  alone diverges (`rho T = (grad psi grad psi^T - psi Hess psi) / 2`), so
  the integral is well behaved. Over the whole atom, without the clipping,
  it gives exactly `<p^2>` (the existing test "|psi|^2-weighted local spread
  = the momentum distribution").
- **Noisy X-ray** stays gated: a blended frame counts detections but never
  places them.

## Approach

### Shaders (`PALETTES` programs only; the default programs are unchanged)

1. `local.glsl`: factor `localSpread( o, X )` = `tr T+` (units of kappa^2)
   out of `localMomentum`, which becomes `kappa sqrt( localSpread )` with
   the same clamps (same arithmetic, so the noisy palette draws the same).
2. `shade.glsl`:
   - `momentumT( lnp )`: the palette position
     `clamp(( ln p - uMomentumRange.x ) / ( .y - .x ), 0, 1 )`, shared by
     the three uses. The palette color is `mix( h0, h1, t )`, linear in t.
   - **Nearest + Expected** (`expectedNearestRGB`): with `uPalette == 2`,
     an orbital's contribution at a march point is its tone times
     `mix( h0, h1, t( X ))` instead of `orbitalChroma`. Because `mix` is
     linear in t, the trapezoid needs only one more scalar per orbital (the
     previous point's `f t`); `localSpread` is evaluated only where the
     density is non-zero.
   - **X-ray + Expected** (`shadeOrbitals`): with `uPalette == 2` and
     `uExpected`, each orbital's `columnSpread( o, P, d )`, its mean square
     momentum on the line of sight, `∫ rho tr T+ dt / ∫ rho dt` over the
     drawn part of its ray (the trapezoid rule in s, t = H s^3, like
     `nearestDepthRef`; 20 steps like Expected's march; the cut-away marches
     the back half). Then `p^2 = sum occ kappa^4 colRef spread / sum occ
     kappa^2 colRef` over the shown orbitals (electrons, not the equalize
     gains), and the pixel is `total * mix( h0, h1, t( ln p ))` with the
     usual X-ray total.
   - Both integrands come from `densitySpread( o, X )` (`local.glsl`):
     `( psi^2, rho tr T+ )` with `rho T = (grad psi grad psi^T - psi Hess
     psi) / 2` and `psi = exp(-u) P(u) A(X)`, up to the normalization (it
     cancels in the ratio; `columnRef` weights the orbitals). Not the
     tabulated rho times `localSpread`: a first version did that, and near
     a radial node the interpolated table does not vanish as `P(u)^2` does
     while `localSpread` diverges, so 2s came out at `<q^2>` = 426 instead
     of about 1.
3. Phase stays as it is (nearest, detections only).

### JavaScript

- `js/orbitals.js`: `NEAREST_ONLY_SCHEMES` becomes `POINT_SCHEMES` (they
  color points, not orbitals), plus `schemeBlockers( scheme, state )`: the
  modes that stop it, `[ 'X-ray' ]`, `[ 'Expected' ]`, both or none. Phase:
  X-ray and Expected; momentum: X-ray only without Expected.
- `js/renderer.js` (`palettesOn`), `js/main.js` (`setScheme`,
  `previewed`), `js/paletteui.js` (notes, fallback), `js/print.js`
  (caption) all use it. Picking momentum under noisy X-ray turns X-ray
  off, as now; under X-ray + Expected it changes nothing.
- `js/math.js` mirrors: `localSpread`, `columnSpread`, and an optional
  per-point value in `expectedNearestWeights` (weighted like the color).
- Tooltips (palette button and row, print caption) say what is drawn:
  under X-ray + Expected, the RMS momentum along each line of sight.

### Files

`shaders/lib/local.glsl`, `shaders/lib/shade.glsl`, `shaders/image.glsl`
(comment), `js/orbitals.js`, `js/renderer.js`, `js/main.js`,
`js/paletteui.js`, `js/print.js`, `js/math.js`, `tests/tests.js`,
`tests/frames.js`, `TODO.md`.

## Verification

1. **CPU (tests.js):** away from nodes, `densitySpread`'s ratio is
   `localSpread`. Over the whole plane, the column-weighted spread is
   `<q^2> = 1` for 1s (`T >= 0`) and slightly more for 2s (the dropped
   negative part). The 20-step march agrees with a fine march for s, p, d,
   f rays, cut and whole. `expectedNearestWeights` with a constant value
   returns its weights times that value.
2. **GPU vs CPU:** for opposite palette hues (220 and 40) a pixel's signed
   purity is `1 - 2 t`. X-ray + Expected: t from the pixel matches the CPU
   `columnSpread` mirror (H, Ar, Fe). Nearest + Expected, hydrogen: t
   matches the CPU expected mean of t from `expectedNearestWeights`.
3. **UI tests:** momentum keeps Expected on, and X-ray when Expected is on;
   phase still turns both off; the palette button no longer says Shape is
   drawn under X-ray + Expected.
4. **frames.py --against main:** every existing case SAME (in particular
   `momentum` and `half`, which use `localMomentum`). New cases
   `expected-momentum` and `expected-blend-momentum` DIFF (main draws
   Shape there); look at their PNGs.
5. **Cost:** `tests/bench.html?z=36,86&expected=1&scheme=momentum`, with
   and without `&color=blend`, against `scheme=shape`. Expected draws at
   half resolution under Auto; report the numbers.

## Not in this change

- **Line-of-sight momentum p_z.** The pixel position (x, y) commutes with
  p_z, so `<p_z^2 | x, y> = ∫ (d psi/dz)^2 dz / ∫ psi^2 dz` is a genuine
  conditional moment, not a Wigner quasi-probability. It could be a variant
  of the X-ray + Expected palette (the same march, `T_zz` in view space
  instead of `tr T+`), or come exactly from new 1-D moment tables.
- Phase with Expected (nearest): the expected sign color is just as easy
  in the march; not asked for.

## Result

- Tests: unit tests OK; `tests/test.html` all new tests pass. The full run
  had three failures, none from this change: "model notes in the table gap"
  fails on `main` too; "the eye's details" (also on `main`) and "picking
  3d" timed out with no frame drawn (the virtual-time pitfall in AGENTS.md;
  "picking 3d" passes alone). `tests/video.html` 20/20.
- `frames.py --against main`: every existing case SAME (so the noisy
  momentum palette is bit-identical after the `local.glsl` refactor); the
  two new cases DIFF (gl), as expected.
- Accuracy (Node, CPU mirror): plane integral 1.0015 for 1s; 20 steps vs
  4000 within 0.010 in ln p on the test rays. The worst seen anywhere was
  0.12 (6s, a ray 0.05 n from the nucleus: the s cusp), about 0.025 of a
  palette range.
- Cost (`tests/bench.html`, SwiftShader, 200 x 200, ms per frame, O / Kr /
  Rn): nearest + Expected 40 / 98 / 202, with momentum 211 / 521 / 1036;
  X-ray + Expected 9.5 / 20 / 37, with momentum 125 / 194 / 299. The cost
  is the Jacobi eigen-solve at every march step. Real GPUs untested.
