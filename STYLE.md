# STYLE.md — controls on the view

How controls that sit on the electron-cloud view look and behave. The side
panel is being emptied into the view one control at a time; everything that
moves follows these rules so the view stays one coherent instrument.
Code: `#vbar` and `.vtransport` in `index.html`, the "view controls" section
of `css/style.css`, `buildViewControls` / `syncViewControls` in `js/ui.js`.

## Principles

1. **The image comes first.** No panels, cards or backgrounds behind
   controls. A control is an icon, a short name, a value and a thin track —
   nothing else.
2. **Legible by halo, not by box.** Text, icons and tracks carry a soft halo
   in the background color, exactly like the canvas labels (`haloText` in
   `js/ui.js`). That is what keeps them readable over bright speckle.
3. **Both themes, always.** White mode is the negative of dark, and the
   controls invert with it: foreground and halo swap, nothing is tuned per
   theme. Check every change in both.
4. **One icon per idea, honest to the physics.** An icon must not claim
   more than the mode does (momentum lines have no arrowheads because +p and
   −p are equally likely; the cut-away icon shows a half, not a wedge).
5. **Our words, not a camera's.** Camera ideas are welcome as interaction
   patterns, but names and numbers are the model's own: *Exposure* (mean
   detections per pixel), *Tone* (γ), never ISO or f-stops.
6. **One state, many views.** A control on the view calls the same `app`
   setter as its panel twin; `syncControls()` updates both. Never keep state
   in a control.

## Layout

```
┌──────────────────────────────────────────────────────────────┐
│ [tile] Name                     Rahm atomic radius = … (a₀)  │
│        category                              ▶/❚❚  ▶|  ●     │  transport + record
│        configuration                                         │
│                                                              │
│                       (electron cloud)                       │
│                                                              │
│  y                                                           │
│  └x  ◰ Exposure 1.00  ◿ Tone γ0.50  ◐ ◎ ⁙ ◑ ▦     ├─1 Å─┤    │
└──────────────────────────────────────────────────────────────┘
   gizmo   sliders                    toggles        scale bar
```

- **Top-left:** element tile and labels (canvas). Nothing else goes here.
- **Top-right:** radius label, then the transport row (play/pause, step) to
  the left of the record dot, on the dot's line.
- **Bottom-left:** the axes gizmo (canvas), then the control bar starting
  100 px in. The bar stops short of the scale bar's worst case
  (30% of the pane + margin) and wraps upward (`wrap-reverse`) rather than
  run into it. Mid-width stages (< 1160 px) shorten the sliders to stay on
  one line.
- **Narrow stage (< 620 px, phones):** the bar becomes a strip directly
  below the view, on the view's background color, wrapping onto a second
  line. It never covers the image there.
- **Bottom-right:** the scale bar (canvas). Nothing else goes here.
- While a video renders (`#view.rendering`), the bar and transport hide,
  as the record dot does.
- Order in the bar: sliders first, then toggles. Toggles that interact sit
  together (X-ray, then Momentum, which needs X-ray off).

## Color tokens

| Token | Dark | White | Use |
|---|---|---|---|
| `--ov-fg` | `#f4f6fa` | `#11141a` | text, icons, track, thumb, pressed disc |
| `--ov-halo` | `rgba(0,0,0,.9)` | `rgba(255,255,255,.9)` | halos, thumb ring |
| `--ov-bg` | `#000` | `#fff` | icon inside a pressed disc; the narrow strip |

They switch with `body.mode-white`. The halo matches the canvas overlay's;
change both together. The record dot stays `#e0302a` in both themes.
Do not use the panel's accent blue on the view.

## The halo

- Text: `text-shadow: 0 0 2px H, 0 0 5px H, 0 0 9px H`.
- Icons: `filter: drop-shadow(0 0 1px H) drop-shadow(0 0 3px H)` (`.v-ico`);
  removed inside a pressed disc, which has its own contrast.
- Slider track: 2 px in `--ov-fg` with `box-shadow: 0 0 0 1px H, 0 0 5px H`.
- Slider thumb: 16 px disc in `--ov-fg`, 2 px ring in the halo color.

## Components

### Slider (`.vslider`)
- One line: 16 px icon, name, value right-aligned (tabular figures); the
  track below. 160 px wide (130 mid-width, 140 in the narrow strip); the
  input is 32 px tall for a usable touch target.
- Steps are perceptual: Exposure moves in third-stops (density
  2^(n/3), clamped to the model's 0.01–3); Tone in 0.05.
- Value text: Exposure `1.00` (3 decimals below 0.1), Tone `γ 0.50`.
- **Double-click the name to reset** to the default; say so in the tooltip.
- The icon may draw the value (the Tone icon is the actual curve t^γ).

### Toggle (`.vtog`)
- 44 px round hit target, 22 px icon. Hover: a 16% foreground wash.
- **Pressed:** a solid `--ov-fg` disc with the icon cut out in `--ov-bg`,
  plus a halo ring. Set `aria-pressed` (the CSS keys off it) and `.on`.
- 4 px between toggles.
- A two-icon toggle (momentum: dots ↔ lines) shows the *current* state
  with `.v-when-off` / `.v-when-on`.

### Multi-state control (`.vtog.vmulti`)
- Click cycles the states; it is never "pressed". The icon shows what is
  actually happening; a small badge marks an automatic choice (Resolution:
  fine or coarse grid = full or half, as drawn; **A** = Auto).
- Prefer two states. Add a third only when users truly need it.

### Transport (`.vt`)
- Bare 16 px solid glyphs, 24 px target, like the record dot; grow 15% on
  hover. Play shows ❚❚ while playing and ▶ while paused.

### Dependent and disabled controls
- A control that cannot apply is disabled (opacity 0.35, `not-allowed`)
  and its tooltip says why ("Momentum lines need X-ray off…"). Never hide
  it — the user should see what exists.
- Step is disabled while playing.

## Icons

- Inline SVG, 18-unit view box (16 for transport), `currentColor`.
- Strokes 1.4–1.6, round caps. Planes and filled parts: `fill-opacity`
  0.3–0.5. Something removed or hidden: dashed `1.4 2.2` at 0.7 opacity.
- Current set:

| Control | Icon | Meaning |
|---|---|---|
| Exposure | square split by a diagonal, + and − | exposure |
| Tone | the live curve t^γ in a faint box | tone curve |
| Cut away | back half shaded, front half dashed, cut-plane bar | half removed |
| X-ray | two overlapping circles, shaded overlap | see-through, mixing |
| Momentum | six dots → the same dots with short lines | detections → lines |
| Background | half-filled circle ◐ | invert (white is the negative) |
| Resolution | fine / coarse checkerboard, **A** badge | pixels drawn; Auto |
| Play / Step | ▶ ❚❚ / ▶\| | transport |

- New icons: sketch two or three candidates, compare them at 22 px in
  both themes, off and pressed, before choosing.

## Tooltips and words

- Every control has a `title`; icon-only buttons also an `aria-label`.
- Pattern: **Name: state. What it does (in the model's terms). Click for
  next state. (shortcut)** — e.g. "X-ray: on. Mixing the colors of every
  orbital detected along each line of sight. Click to show only the nearest
  detection, like an opaque surface. (n)".
- Explain the physics briefly and truthfully; say where a mode is a visual
  aid rather than physics.
- Touch devices have no hover: nothing essential may live only in a
  tooltip. Values are always visible; states are always visible in the icon.

## Accessibility

- Real `<button>` / `<input type=range>` inside a `<label>`; the bar is a
  `role=toolbar`.
- Focus ring: 2 px `--ov-fg`, offset 2 px.
- Keep keyboard shortcuts working (`space`, `c`, `n`, `m`, …) and name
  them in tooltips.

## Checking a change

- Screenshots in dark and white, at 1400×1000, 1366×768 (with a pair:
  `&z2=8`) and phone (`--window-size=390,844 --force-device-scale-factor=2`).
  Look for wrapping, overlap with the gizmo, scale bar and labels.
- Over a busy frame (`&density=3`) and a sparse one (`&density=0.02`).
- Hover, long-press and real-device touch can't be checked headless: ask
  the owner.
