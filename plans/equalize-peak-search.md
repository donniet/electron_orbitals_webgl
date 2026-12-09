# Plan: a faster, more accurate d/f peak search for Equalize

Referenced from `TODO.md` (Performance). Written 2026-12-08.

## Problem

Equalize scales each orbital by its peak column density. For d and f
shapes the peak comes from `searchPeak` (`js/renderer.js`, around line
54): a fixed grid of 120 directions × 48 radii × 24 angles, which is
138,240 `columnRef` calls per shape. It runs lazily, inside the frame,
the first time a shape is needed (`orbitalGains` → `orbitalPeak` →
`shapePeak`, cached per tables object).

Measured on 2026-12-08 (Node 24, a copy of `searchPeak`, this machine):

- **Slow:** 22 d/f shapes take 1.5 s in all, 50 ms (3d) to 104 ms (4f)
  each. Turning on Equalize for Rn (3d, 4d, 5d and 4f all occupied)
  freezes one frame for about 1.5 s; Kr's 3d costs about 0.3 s.
- **Imprecise:** shapes that are rotations of each other have the same
  true peak, but the grid's results differ by up to 2.4%:

  | shape | grid peak |
  |---|---|
  | 3dxy | 0.077596 |
  | 3dx2-y2 | 0.078056 |
  | 3dxz | 0.079016 |
  | 3dyz | 0.079496 |

  The same happens for 4d and 5d, and for the f pairs (4fxz2 0.056484 vs
  4fyz2 0.055885). So equalized brightness varies by a few percent
  between shapes that should match.

Removing allocations from the loop alone (scalar `P`, reused arrays,
same arithmetic, bit-identical results) brought the 1.5 s down to only
about 0.7–0.8 s: the cost is the number of evaluations, not their
overhead. Neither WebAssembly nor micro-optimization fixes that.

## Approach

Search coarse, then refine the best candidates. Keep `columnRef`
(`js/math.js`, the shader's mirror) as the function being maximized; at
about 0.5 µs per call it is cheap enough once there are far fewer calls.

1. **Coarse grid:** the same parametrization (a Fibonacci hemisphere of
   directions d; points P in the plane perpendicular to d, by radius u
   and angle), but sparser. Start around 40 × 24 × 16 (about 15 k
   evaluations) and tune by measuring. Keep the best M points (about 8),
   spread out: skip a candidate that is close to one already kept.
2. **Refine** each candidate over its four parameters (the direction's
   two angles; u and the angle of P within its plane) with a
   deterministic derivative-free method: a compass (pattern) search that
   tries ± a step on each parameter, keeps any improvement, and halves the
   step when nothing improves, until the step is about 1e-6. The tables
   are linearly interpolated, so the function is only piecewise smooth;
   a pattern search copes with that, where gradient methods would not.
3. The peak is the best refined value. s and p shapes keep their closed
   forms (`computePeak`).
4. **Optional, for the owner:** move the peak code (`searchPeak`,
   `computePeak`, `shapePeak`, `orbitalPeak`, `orbitalGains`) into
   `js/peaks.js`. `renderer.js` cannot be imported outside a page (its
   shaders load with top-level `fetch`), whereas a pure module could be
   timed and checked in Node. If wanted, make the move its own commit
   first, with `frames.py` all SAME.

### Files

- `js/renderer.js` (`searchPeak`), or `js/peaks.js` if moved.
- `tests/tests.js`: the new test below.

## Verification

1. **New test, written first:** rotated copies agree to 1e-4 relative:
   {3dxy, 3dyz, 3dxz, 3dx2-y2} and the same for 4d and 5d; {4fxz2,
   4fyz2}, {4fxyz, 4fz(x2-y2)}, {4fx(x2-3y2), 4fy(3x2-y2)}. It must fail
   on `main` (2.4%), which shows the test can catch the problem.
2. The existing "d peak search is not beaten by random rays" still
   passes, and a one-off script shows the new peak ≥ the old grid peak
   for each of the 22 shapes (refining can only find higher maxima).
3. **Timing** with the same Node script before and after (scratch, not
   committed). Target: all 22 shapes under about 200 ms, so turning on
   Equalize causes no visible hitch.
4. `tests/test.html`: all pass.
5. `python3 tests/frames.py --against main --save DIR`: expect `DIFF
   (gl)` in `pair-blend-eq` (Kr's 3d is equalized; its gains change by a
   few percent) and SAME everywhere else. Look at the PNGs: the d
   orbitals should be slightly dimmer, since a higher peak means a lower
   gain. Measure the change in mean brightness of that pane, rather than
   judging it by eye.
