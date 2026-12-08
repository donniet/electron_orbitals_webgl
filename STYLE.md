# STYLE.md — controls on the view

How controls that sit on the electron-cloud view look and behave. The side
panel was emptied into the view one control at a time and then removed
(the last version with it is tagged `panel-optional`, `?panel=1`);
everything follows these rules so the view stays one coherent instrument.
Code: `#vbar`, `#vorbs` and the tools dock `#vtools` in `index.html`, the "view
controls" section of `css/style.css`. Toggles and dock buttons, with their
keys and tooltips, are one table in `js/commands.js`; the value buttons
(Exposure, Tone, Depth fog) are specs in `js/valueui.js`. The orbital
controls are in `js/orbitalui.js` (logic `js/orbitalpick.js`, icons
`js/orbicons.js`), the palette picker in `js/paletteui.js` (icons
`js/paletteicons.js`), and popover rows in `js/popover.js`.

## Principles

1. **The image comes first.** No panels, cards or backgrounds behind
   controls. A control is an icon, a short name, a value and a thin track —
   nothing else.
2. **Legible by halo, not by box.** Text, icons and tracks carry a soft halo
   in the background color, exactly like the canvas labels (`haloText` in
   `js/overlay.js`). That is what keeps them readable over bright speckle.
3. **Both themes, always.** White mode is the negative of dark, and the
   controls invert with it: foreground and halo swap, nothing is tuned per
   theme. Check every change in both.
4. **One icon per idea, honest to the physics.** An icon must not claim
   more than the mode does (momentum lines have no arrowheads because +p and
   −p are equally likely; the cut-away icon shows a half, not a wedge).
5. **Our words, not a camera's.** Camera ideas are welcome as interaction
   patterns, but names and numbers are the model's own: *Exposure* (mean
   detections per pixel), *Tone* (γ), never ISO or f-stops.
6. **One state, many views.** A control calls an `app` setter;
   `syncControls()` updates every control from the state. Never keep state
   in a control. A hover preview is not state either: it goes to
   `state.preview` (orbitals) or `state.schemePreview` (palette), which only
   the renderer reads, ahead of the real value. The one thing a control may
   remember is what a hover opened (a menu, a fan, the palette row).
7. **The common task is one tap.** A tap shows only that thing; tapping it
   again steps back out. Combining things (shift-click, long-press) is the
   rarer path. With a mouse, hovering previews and holding the hover opens;
   on touch a tap does both, so nothing depends on hover.

## Layout

```
 ┌─ periodic table (or render bar) ─────────┐ ↻  ▶ ▶|  ⤓ ⎙ ●  👁  ▾
 └──────────────────────────────────────────┘   the tools dock
┌──────────────────────────────────────────────────────────────┐
│ [tile] Name                     Rahm atomic radius = … (a₀)  │
│        category                                     ├─1 Å─┤  │  scale bar
│        configuration                  ┌─ radial density ─┐  │  details only:
│        (Period / group, χ · IE)       │ legend  ╱╲__     │  │  facts, chart
│  ‹ › ⇆ ×                              └──────────────────┘  │  and frame rate
│                       (electron cloud)          60 fps · …   │
│                                                 [Ar] 3d⁶ 4s² │
│  y                                                           │
│  └x   ◰    ◿    ◺     ◐  ◎  ⁙  ◑  ▦  ◕         Valence  All │
│      1.00 γ0.50 off                                          │
└──────────────────────────────────────────────────────────────┘
   gizmo Exp. Tone Fog   toggles      palette      orbital chips
```

- **Top-left:** element tile and labels (canvas), and under the tile the
  element steppers ‹ › (⇆ after A's while comparing). Each pane of a pair
  has its own. Nothing else goes here.
- **Top-right** (of the top-right pane: B side by side, A stacked): the
  radius label, the scale bar right under it, and in the eye's details the
  radial density chart, the frame rate and the gestures below that
  (`js/overlaylayout.js` holds these positions for the canvas and the DOM
  alike). On a compact pane the scale bar sits below the steppers instead
  (the labels span the pane there).
- **Under the tile** (of the bottom-left pane: A side by side, B stacked),
  in the eye's details: the about card (below).
- **Above the view, the dock** (`#dock`): the periodic table (or, while a
  video is set up, the render bar in its place) and, at its top-right,
  the tools (`#vtools`): reset, play/pause, step, save PNG, print, the
  record dot, the eye (labels: shown, details, hidden) and the table's
  ▴/▾. They act on the
  app, not the picture, so they sit outside it and stay whatever the eye
  hides. On the panel's background, in the panel's colors (no halo). On a
  narrow stage the tools take their own right-aligned row above the table
  strip. The ▴/▾ hides while the render bar replaces the table.
  The About, Source code and AGPL-3.0 links sit in the dock's bottom-right
  corner, stacked under the tools, whatever the dock shows (table,
  collapsed strip, render bar). They never make the dock taller: where the
  stack does not fit beside the strip (the collapsed strip, the render bar),
  the dock is `.row` and they sit in one line under the tools; where even
  that does not fit, and on a narrow stage (the tools' own row), it is
  `.short` and they sit left of the tools in two lines (`fitLinks` in
  `js/ui.js`, measured).
  The expanded table carries the model notes in its gap (below).
- **Bottom-left:** the axes gizmo (canvas), then the control bar starting
  100 px in. The bar stops short of
  the orbital controls (32% of the view + margin) and wraps upward
  (`wrap-reverse`) rather than run into them.
- **Bottom-right:** the orbital controls (`#vorbs`), on the bar's baseline,
  right-aligned and at most 32% of the view wide. The configuration chips
  read as one line (a long one wraps, and the block grows upward), with
  *Valence* and *All* under them, on the baseline. Menus and axis fans open in a stack
  right above the chips, so the core menus stack chip on chip (`[Xe]`'s menu
  `[Kr] 4d 5s 5p` on the chip row, `[Kr]`'s above that).
- **Narrow stage (< 620 px, phones):** the orbital controls and then the
  bar become strips directly below the view, on the view's background
  color, left-aligned and wrapping. They never cover the image there. The bar's buttons
  sit edge to edge, 40 px wide, so they fit one line on a 390 px phone
  (narrower phones wrap them). Menus, fans and
  popover rows open upward over the bottom of the view (the view never
  resizes); popover rows, which cover the strips' own controls, take the
  strip's background.
- While a render is set up, the overlay, the steppers, the bar and the
  orbital controls are laid out for the output frame, in its crop (as the
  rendered frame has them; `js/recordui.js` `placeControls`, `previewLayout`
  in `js/record.js`); the details chart, which frames leave out, hides.
  While it renders (`#view.rendering`, `#dock.rendering`), the bar, the
  orbital controls and the tools hide, as the record dot does.
- **The eye** (`state.overlay`, `state.details`, `o`) cycles three states:
  - *Shown* (default): labels and controls.
  - *Details*: also period / group, electronegativity and ionization
    energy under the labels, and top-right the radial density chart
    (`js/details.js`: the radial chart of `radial.js` with its legend drawn in, on a
    backing card in the view's theme — data needs that card over the
    speckle; click cycles Shells, Subshells, A vs B; hover reads values),
    the frame rate and the gestures (a line each, right-aligned: drag,
    scroll / pinch, shift-click / long-press; `hint` in `js/commands.js`).
    Each control with a key shows it on a cap (below), and under the tile
    the about card (below).
  - *Hidden*: a clean picture. The canvas labels are not drawn and every
    control over the view hides: the steppers, the bar, the orbital
    controls, the details. Strips below a narrow view stay, as they
    cover nothing. A new control over the view must hide with it
    (`#viewport.labels-off`).
  Saved PNGs follow it (labels in or out; the details chart too); videos
  take the labels and details lines, not the chart.
- Order in the bar: Exposure, Tone and Depth fog first, then toggles
  (Equalize, Fixed scale, Cut away, X-ray, Momentum, Expected, Background), then
  Resolution and the palette picker. Toggles that interact sit together (X-ray, then Momentum,
  which needs X-ray off, then Expected, which Momentum needs off).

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

### Value button and slider (`.vadj`, `.vslider`)
A continuous setting (Exposure, Tone, Depth fog) is a button in the bar
that shows its value, with its slider in a popover row above it.

- **Button:** toggle-sized (44 px round target) with a 17 px icon and the
  value under it, both inside the circle: 10 px tabular figures with the
  text halo (Exposure `1.00`, 3 decimals below 0.1; Tone `γ 0.50` with a
  thin space, so it fits inside the open ring; Depth fog `off` or
  `0.60`). The value is always
  visible, so nothing needs the slider open to be read. The icon may draw
  the value too (the Tone icon is the actual curve t^γ).
- **Opens:** with a mouse, resting on the button (150 ms) opens the
  slider; it closes 400 ms after the pointer leaves the button and the
  row. A click or tap pins it open; using the slider pins it too. It
  closes on the button again, a click elsewhere or Esc. From the keyboard,
  Enter or Space opens it and focuses the slider (arrows adjust); Esc
  returns to the button.
- **Slider:** one line with the name and the value right-aligned, the
  track below; 160 px wide, the input 32 px tall for a usable touch
  target. The row starts at the button's left edge and runs right, clear
  of the axes gizmo.
- Steps are perceptual: Exposure moves in third-stops (density
  2^(n/3), clamped to the model's 0.01–3); Tone in 0.05; Depth fog in
  0.05 from 0.10 to 1.00.
- **Off is the slider's left end** for a setting that can be off (Depth
  fog): one control, no separate switch. Moving it back on restores the
  last strength (as does `f`).
- **Double-click the slider's name to reset** to the default (off, for
  Depth fog); say so in its tooltip.
- A value button that cannot apply is disabled like a toggle, and its row
  closes: Depth fog needs X-ray off (a blended pixel has no single
  depth).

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
  fine grid, coarse grid or one big block = full, half or quarter, as
  drawn; **A** = Auto).
- Prefer two states. Add a third only when users truly need it.

### Tools (`#vtools`: `.vt`)
- Bare 16 px glyphs, 24 px target, like the record dot; grow 15% on
  hover. Play shows ❚❚ while playing and ▶ while paused. In the dock they
  use the panel's colors, without the view's halo.
- Order: reset ↻, then play/pause and step, then save PNG ⤓, print and
  the record dot, then the eye and the table's ▴/▾. Reset is about the
  picture, not time, and save, print and record all make a file, so each
  stands 6 px apart from play/pause and step; the eye and ▴/▾ are about
  the page, a little further apart.
- **The eye** shows its state (`data-labels`): an open eye (shown), an eye
  with lashes (details), a faded eye with a slash (hidden). It is a
  multi-state control, never "pressed".
- Save PNG and Print are the same actions as `s` / `p`: this frame, with
  the overlay if it is shown; the print page of this view.
- **Reset** (↻ and `r`: one action, `app.reset`)
  returns the view (orientation, zoom, spin), every rendering setting
  (Exposure, Tone and its kmax, Cut away, X-ray, Momentum, Palette,
  Resolution, Equalize, Fixed scale, fog) and the orbitals shown (all) to
  the built-in defaults: the page with no URL options (`DEFAULTS` in
  `js/settings.js`). It keeps the atoms, the background (a viewing preference,
  like a theme), play/pause (transport), the eye and the table's layout. A new
  setting that changes the picture belongs in `DEFAULTS`.

### Element steppers (`.vnav`, `js/atomnav.js`)
- ‹ › under each pane's tile step that pane's atom to the previous or next
  selectable element, drawn like the transport (bare 16 px glyphs, 24 px
  targets), centred under the tile. They are DOM buttons placed from the
  overlay's own layout each time it is drawn (`navSpots` mirrors
  `drawPaneLabel`, compact panes included), in % of the view, so they
  follow the canvas tile even when the browser scales the canvas before
  the next redraw.
- With two atoms each pane steps its own atom, and stepping passes over the
  other atom, so a pair stays a pair. After A's steppers: with one atom,
  Compare (a tile and a dashed one, as the table marks B; it rings while
  waiting for the tap in the table); with two, ⇆ (swap) and × (back to
  one atom, as Esc).
- What is shown carries over: an orbital pick is re-applied to the new
  atom, so one subshell can be followed along a period.
- At the ends of the table a stepper is disabled and says so. Tooltips
  name the element it goes to ("Next element: Cobalt (→)"; "B: …" when
  comparing). ← → step A, as A's steppers do.
- Hidden with the eye (labels off) and while a video renders.

### Model notes (`#pt-notes`, `js/notesui.js`)
- Model limits must stay visible (AGENTS.md). The notes for the atoms
  shown (a partly filled subshell, Z ≥ 55; `atomNotes` in `js/facts.js`)
  sit in the expanded table's empty block above the transition metals:
  groups 3–12 of periods 1–3, columns 3–26 in the wide layout. Notes text
  amber (`#f0c08a`), a header with the symbol and name (and the A/B badge
  while comparing). Notes are short ("Partly filled 3d"); what needs more
  words goes in a footnote (`FOOTNOTES` in `js/facts.js`), marked with an
  amber superscript that opens it under the note, in the panel's muted
  text (and closes it again; underlined while open): * the Hund order of
  partly filled subshells, † what the non-relativistic model leaves out
  ("Non-relativistic", for Z ≥ 55). Long notes scroll inside the block rather than grow
  the table (compact tables).
- A leader line joins each atom's notes to its cell, white as the cell's
  outline: solid for A (or the one atom), dotted for B (whose cell is
  dashed); on a panel-coloured halo, with a dot where it leaves the notes.
  It runs straight, from the point of the text nearest the cell's centre to
  the cell's border (it may pass over other cells).
- Notes text at 13 px (11 px on compact tables). Each block is as wide as
  its text: the name and short notes stay on one line, and only a long
  note wraps, so two blocks share the gap.
- Comparing: a block per atom with notes, left to right by where their
  lines go (the gap's left side, below it, its right side), then by cell;
  the other way round if then the lines get in the way less (through the
  other atom's notes is worst, then across each other, then over the other
  atom's cell).
- Collapsed table: no gap, so the ▾ carries an amber dot and its tooltip
  counts the notes; it expands the table.

### Key caps (`body.keycaps`, `js/commands.js`)
- In the eye's details every control with a key shows it on a cap at its
  bottom-right corner, overhanging it: 9 px monospace on an `--ov-fg`
  rounded tab, the text in `--ov-halo`, a 1 px halo ring. Space reads
  "space", the arrows ← →, Escape "Esc" (on the steppers' ×, shown while
  comparing).
- The caps are one rule per control in a style sheet `js/commands.js`
  writes from the command table (a key on its `button`, or on `cap`, the
  control another module builds), so a key added there gets its cap, and a
  rebuilt control (the orbital chips) keeps it. They are pseudo-elements,
  so saved pictures and the bar drawn into videos leave them out.
- Not on phones (the narrow and short stages): no keys there.

### About card (`js/about.js`)
- In the eye's details, under the tile of the bottom-left pane (below the
  steppers and the detail lines), left-aligned at the tile's inset; on a
  pane that also holds the details chart and is too narrow for both side
  by side, under the chart and the gestures. Drawn by the canvas overlay,
  so the view, saved pictures and video frames all have it; the print page
  has it on page 2 instead.
- On the details chart's backing card, in its inks: the name (15 px,
  600), the subtitle (12 px, muted), a line on what the picture is, and a
  QR code of the deep link with the address beside it and "Scan for this
  view". The code is dark on white with a quiet zone of four modules in
  both themes (not every scanner reads a light-on-dark code), its modules
  whole device pixels, 3 CSS px.
- Where it does not fit above the axes and the bar (100 px, scaled), the
  line goes, then the modules shrink to 2 px; then the card is left out.
- The deep link: the app's address (`http://difficult-tech.com/eo/`) with
  the whole view in one parameter, `x=` (`js/link.js`): the atoms, the
  orbitals shown, every setting on the view, the orientation of a still
  view or the spin of a turning one, and the eye's details, so the page it
  opens shows the same card and code. 41 to 55 bytes: a code of 29 or 33
  modules.

### Popover row (`.vpop`, `js/popover.js`)
- A bar button can open a row above it: the palette picker (every option)
  and the value buttons (their slider). One row is open at a time; opening
  another closes it, and hovering never takes over from a pinned one. The
  row is kept inside the view, and the button is outlined while it is open
  (`aria-expanded`).
- A click or tap opens and pins the row; the button again, a click
  elsewhere or Esc closes it. Rows that adjust a value also open on hover
  (above); the palette row opens only on click, since hovering its
  options already previews them.
- The palette button shows the current palette; its row is centred on
  it.
- Each palette is an icon over its name (11 px). The current one is ringed
  (an inset 2 px `--ov-fg` ring), not filled, because its colors are the
  point.
- Hovering an option previews it on the view; clicking picks it and
  closes the row. Esc, a click elsewhere or clicking the button again close
  it unchanged.
- An option that changes another setting says so in its tooltip (Phase and
  Momentum color the nearest detection, so picking them turns X-ray off).

### Orbital chips (`#vorbs`)
What is shown is `state.visible` (shared with the print
page and the URL); what was picked is `app.orbPick`, kept only to know what
"tap again" steps out to and which menus and fans stay open.

- **Chips** read as the written configuration: `[Ar] 3d⁶ 4s²`. Each is a
  34 px lobe icon with the name inside and the electron count as a
  superscript. Comparing two atoms, the chips are the union outside the
  noble-gas core both atoms share, with one count per atom in pane order
  (`3d⁶|¹⁰`, `–` where an atom has none). Periods 1–2 have no core chip.
- **A core** (`[Ar]`) is a menu: it opens above the chips with the next
  core and its own subshells (`[Ne] 3s 3p`), and that core opens the next.
  A core stays where it is when opened, so nothing under the pointer moves.
- **A p, d or f subshell** fans out its orbitals above the chips: one
  icon per orientation, named by its axes (x, xy, z², …), with occupancy
  pips (↑↓, ↑, · for empty; one row per atom when comparing).
- **Valence** and **All** are text buttons under the chips (`v`, `a`).
- **Tap** shows only that item and opens its menu or fan. **Tap the
  selection again** to go one level up: orbital → subshell → the core whose
  menu holds it → the core around that → everything.
  **Shift-click / long-press** adds or removes it.
- **Hover** (150 ms) previews what a click would show; **holding the
  hover** (600 ms) opens a menu or fan without picking. What a hover opened
  folds 400 ms after the pointer leaves the controls.
- **States:** shown is plain; pressed (the current pick) is a solid disc,
  as for toggles; hidden is the dashed outline with no fill; partly shown
  carries a small half-filled dot at the bottom right; empty in every atom
  is disabled, and the tooltip says why (for an empty orbital of a partly
  filled subshell, the Hund order it fills in).
- A pane whose atom has no electrons in the orbitals shown says so on the
  view, rather than going black.
- A second layout, shape × shell (shapes s p d f against shells 1–6 or
  valence), was prototyped alongside and dropped in favour of the chips,
  which read as the configuration and handle pairs well. It is kept in the
  git tag `orbs-shape-layout`.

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
| Exposure | square split by a diagonal, + and −; value under it | exposure |
| Tone | the live curve t^γ in a faint box; γ under it | tone curve |
| Depth fog | the live curve exp(−(3sd)²), brightness against depth, filled under, in a faint box; flat when off | farther is dimmer |
| Cut away | back half shaded, front half dashed, cut-plane bar | half removed |
| X-ray | two overlapping circles, shaded overlap | see-through, mixing |
| Momentum | six dots → the same dots with short lines | detections → lines |
| Expected | \|ψ\|², drawn (bars, ψ as cup and stem, a small ²) | the density itself, not samples of it |
| Background | half-filled circle ◐ | invert (white is the negative) |
| Resolution | fine / coarse checkerboard, one big block in the corner, **A** badge | pixels drawn; Auto |
| Palette | the current palette's icon (below) | what hue encodes |
| Reset | clockwise circular arrow ↻ | back to the start view and defaults |
| Play / Step | ▶ ❚❚ / ▶\| | transport |
| ▴ / ▾ | the table's toggle; an amber dot on ▾ while a model note applies | expand / collapse the table |
| Labels (the eye) | open eye / eye with lashes / faded eye with a slash | labels and controls shown / with details / hidden |
| Save PNG | arrow down into a tray | download this frame |
| Print | a printer: paper in, body, sheet out | the print page |
| Steppers / Swap | chevrons ‹ › / two opposed arrows ⇆ | previous, next element / swap A and B |
| Compare / × | a tile and a dashed tile / a cross | pick atom B / back to one atom |
| Equalize | three bars of equal height | every orbital at the same peak |
| Fixed scale | a padlock on a scale bar | one scale for every element |

- New icons: sketch two or three candidates, compare them at 22 px in
  both themes, off and pressed, before choosing. (Reset was compared
  with a counter-clockwise arrow round a dot, a house, a crosshair and a
  frame; the plain ↻ was kept. Expected's |ψ|² replaced an interim ⟨n⟩;
  wider glyphs touched the bars, and a ψ with flicked arms blurred at
  22 px.)

### Orbital icons (`lobeIcon`, `js/orbicons.js`)
- The outline of each angular shape's lobes, traced where its projected
  density (|ψ|² summed along the line of sight, as the view shows it) falls
  to a third of its peak, seen from the start orientation. They never turn
  with the view; the axes gizmo shows the frame the view is in.
- Filled at 0.3 with a 1.1 stroke; the name (`3d`, `xy`, `z²`) is set
  inside on a halo, bold, smaller for longer names. Each shape is fitted to
  the 18-unit box: these are symbols, not sizes.
- A noble-gas core is nested rings, one per closed shell, with `[Ar]`
  inside.
- s, p, d and f families use one member each (s, p_x, d_xy, f_y(3x²−y²)).

### Palette icons (`paletteIcon`, `js/paletteicons.js`)
- Each palette is drawn in the colors the renderer uses, from the same
  tables, so the icon is a small picture of the view: Shape p_x p_y p_z in
  their hues; Gray the same without hue; Subshell a d, p and s; Shell
  rings n = 1–4; Valence a d lobe in amber round a blue core; Phase d_xy
  with its lobes red + and blue −; Momentum a fast-to-slow gradient.
- Dark: `hsv(hue, chroma, 1)` blended with `screen` (light on black).
  White: the exact dual, `1 − hsv(hue + 180°, chroma, 1)`, blended with
  `multiply` (ink on paper). Inks come in as `--cd` / `--cw`; nothing is
  tuned per theme.
- Under X-ray (blend), a palette that only colors the nearest detection
  cannot apply, so the bar button shows Shape, which is what is drawn.

## Tooltips and words

- Every control has a `title`; icon-only buttons also an `aria-label`.
- Pattern: **Name: state. What it does (in the model's terms). Click for
  next state. (shortcut)** — e.g. "X-ray: on. Mixing the colors of every
  orbital detected along each line of sight. Click to show only the nearest
  detection, like an opaque surface. (n)".
- Explain the physics briefly and truthfully; say where a mode is a visual
  aid rather than physics.
- Orbital chips: **Name: shown / partly shown / hidden. What it is. What a
  click does. How to add or remove. (shortcut)** — e.g. "[Ar] core: shown.
  The 18 electrons of Ar's closed shells; together they are spherical.
  Click to show only them and open the menu of what is inside. …"
- Palettes: **Name: what hue encodes** (and, for Phase, that which lobe is
  + is a convention).
- Touch devices have no hover: nothing essential may live only in a
  tooltip. Values are always visible; states are always visible in the icon.

## Accessibility

- Real `<button>` / `<input type=range>` inside a `<label>`; the bar is a
  `role=toolbar`.
- Focus ring: 2 px `--ov-fg`, offset 2 px.
- Keep keyboard shortcuts working (`space`, `r`, `c`, `n`, `m`, `v`, `a`,
  …) and name them in tooltips.
- Orbital chips take their `aria-label` from the tooltip's name. A pick
  shows as `aria-pressed`, an open row as `aria-expanded`.

## Checking a change

- Screenshots in dark and white, at 1400×1000, 1366×768 (with a pair:
  `&z2=8`) and phone (`--window-size=390,844 --force-device-scale-factor=2`).
  Look for wrapping, overlap with the gizmo, scale bar and labels.
- For the orbital controls, include a long configuration and a pair
  (`?z=86`, `?z=26&z2=86`). Open things that hover would open:
  `&pick=3d`, `&unfold=3d` or `&unfold=core:Ar`, `&palettes=open`,
  `&open=exposure`, `&open=tone` or `&open=fog`.
- Headless Chrome lays the page out at about 500 px wide before resizing to
  a phone width; anything placed by measuring must re-measure on resize.
- Over a busy frame (`&density=3`) and a sparse one (`&density=0.02`).
- Hover, long-press and real-device touch can't be checked headless: ask
  the owner.
