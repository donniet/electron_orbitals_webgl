# Heisenberg Scope

*Electron orbitals, H to Rn.* Live at
<http://difficult-tech.com/eo/>.

An animation of the electron cloud of any atom from hydrogen to radon
(Z = 1–86). Each frame, every pixel looks along its line of sight and counts
simulated electron "detections". The counts are drawn at random from the
orbital's probability density |ψ|². Rendering of the electron cloud can be 
adjusted to highlight struture, density, and average momentum. Orbitals can be 
rendered individually and hidden. The rendering can be rotated and zoomed. Two 
elements can be compared side-by-side. Renderings can be on a dark background
with additive colors for screens, or on a white background with subtractive
colors for printing. Animations can be rendered to a higher or lower quality
than what is displayed. 

The name is after Heisenberg's 1927 thought-experiment microscope for
locating an electron. The dots themselves are the Born rule at work
(detections drawn from |ψ|²), and each frame is a fresh, independent
sample of the same state: the app does not model a measurement disturbing
the electron, nor claim to demonstrate the uncertainty principle.

## Purpose

A tool to understand the structure of the periodic table from illustrations 
of the atoms' electron orbitals:

### Elements from the same group have similar properties. 
Comparing two elements from the same group will show similar valence electron 
patterns indicating similar behavior in chemical reactions.

### Atomic radii increase with period and decreases with group number. 
The Rahm atomic radius is drawn to scale in an overlay on top of the 
simulation and the density of the electron cloud can be compared 
visually. 

### Ionization energy generally increases with group number and period.
The electron cloud appears more diffuse in the alkalai metals than it does for 
the noble gasses, and similarly as you increase the period.

## Dependencies and Build

It is plain JavaScript, HTML and CSS: no libraries, no build step, nothing to
install.

## Running it

Get the code from <https://github.com/donniet/electron_orbitals_webgl> and
serve the repository root with Python's built-in web server:

```sh
git clone https://github.com/donniet/electron_orbitals_webgl.git
cd electron_orbitals_webgl
python3 -m http.server 8000
```

Then open <http://localhost:8000/> in a browser that supports WebGL2 (almost all do).

## Using it

- **Choose an element** in the periodic table above the view, or step through
  them with ‹ › under the element's tile on the view (or ← / →). Stepping
  keeps the orbitals you picked, so you can follow, say, 3d along a period.
  La, Ce and Gd are greyed out (see *Limits* below).

- **Rotate** by dragging. A flick keeps the atom spinning. **Zoom** with the
  scroll wheel or a pinch.

- **Compare two atoms** side by side: press Compare (the tile and dashed
  tile next to the ‹ › under the element) and tap a second element, or
  shift-click (long-press on touch) an element in the table. Each atom has its 
  own ‹ › under its tile, so either can be stepped on its own (stepping passes 
  over the other atom). ⇆ swaps them; × or Esc goes back to one atom.

- **Orbitals on the view** (bottom right; below the view on a phone): the
  configuration as buttons, e.g. `[Ar] 3d⁶ 4s²`, each with the orbital's
  shape and its electron count. Click one to show only it; click it again
  to step back out (orbital → subshell → core → everything). Shift-click
  (long-press on touch) adds or removes one. A p, d or f subshell opens its
  separate orbitals (x, y, z, xy, …); a noble-gas core such as `[Ar]` opens
  what it is made of (`[Ne] 3s 3p`). *Valence* and *All* are below. With a
  mouse, hovering previews what a click would show, and holding the hover
  opens a core or subshell without changing anything. When two atoms are
  compared, the buttons cover both, with one electron count per atom.

- **Palette** (the colored button in the bar at the bottom left): what hue
  shows. *Shape* (the default), *Gray*, *Subshell*, *Shell*, *Valence*
  (core electrons blue, valence amber), *Phase* (the sign of the
  wavefunction, red + and blue −) and *Momentum* (slow blue to fast amber).
  Each icon is drawn in the palette's own colors; hover one to preview it.
  Phase and Momentum color the nearest detection, so they turn X-ray off.

- **Exposure, Tone and Depth fog** (the first three buttons in the bar at
  the bottom left) show their values; hover or click one to open its
  slider, and double-click the slider's name to reset it. *Depth fog*
  dims each detection by how far behind the front of the atom it is, as a
  depth cue (not physics); the slider's left end is off. It needs X-ray
  off.

- **Equalize** in the bar at the bottom left, every orbital at the same peak 
  brightness, which brings out faint outer orbitals; brightness is then no 
  longer to scale

- **Fixed scale** the same scale for every element, so sizes compare

- **Cut away** only the cloud behind a plane through the nucleus, parallel to the
  screen, at double brightness 

- **X-ray** mixes the colors of every detection along the line of sight; off, 
  the default, shows each pixel in the color of the nearest detection, and with 
  the cut-away a colored cross-section 

- **Momentum lines** each detection drawn as a short line along a momentum the 
  electron could have there (needs X-ray off)

- **Background** (dark or white)

- **Resolution** auto, full or half 
  
- **Model notes** for the atoms shown sit in the periodic table, above
  the transition metals, with a line to each atom's cell; when the table
  is collapsed, an amber dot on its ▾ says there are some. A * or † after
  a note opens its footnote under it: the order in which a partly filled
  subshell's orbitals are filled, or what the non-relativistic model
  leaves out. The links to this page, the source code and the license are
  in the top bar's bottom-right corner.

- **The eye** (or `o`) cycles three states. *Shown* is the default. *Details*
  adds the element's period and group, electronegativity and ionization
  energy, the radial density chart at the top right (electrons per bohr
  radius against distance; click it to switch between shells, subshells
  and, for a pair, A vs B; hover to read values), the frame rate and the
  mouse and touch gestures. Each control with a key shows it on a small
  cap (not on phones). Under the element's tile, a card says what this is
  and has a QR code of this view: the atoms, the orbitals shown, the
  settings, and the orientation (or, while the atom turns, its spin); it
  opens with these details, the same card and code. The card is in saved
  pictures and videos too. *Hidden* removes the labels and every control over the picture, for a
  clean view to project or capture (saved pictures and videos then leave
  the labels out too).

- **⤓ Save PNG** downloads the current frame as a picture (with the
  labels, if shown), as the `s` key does. The printer next to it opens the
  print page (`p`), which also has the element card, the orbital table
  (electron counts, Z<sub>eff</sub>, RMS radius), the radial density, and
  a QR code of the printed view.

- **↻ Reset** starts over with the same atoms: the start orientation, zoom and spin,
  every setting at its default and every orbital shown. The
  background and play/pause stay as they are. The `r` key does the same.

- **Render a video or an image:** click the red dot among the tools above
  the view. The periodic table makes way for the render controls:
  - *Format:* the video formats your browser can encode (MP4 · H.264, the
    default, plays almost everywhere; WebM offers VP9, AV1 and VP8), or a
    PNG image.
  - *Resolution:* the current view, 720p to 4K, square (1080 × 1080, the
    default, or 2160 × 2160) or portrait. Parts of the view outside the
    frame are dimmed (one crop per atom when comparing), and the labels and
    controls move into the frame, where the rendered frame will have them.
  - *Duration* (video): a whole number of rotations (the video loops
    seamlessly; the atom must be spinning) or a number of seconds. With
    *Expected* on, only the first rotation is rendered; the others repeat it.
  - *FPS* (video), *grain* (default 2 px, which keeps each detection's color
    intact in compressed video and makes smaller files), *blend* (frames
    averaged into each frame or the image, like a longer exposure: less
    noise; in a video with spin, also motion blur).
  - *Quality:* a video's bitrate; an image's depth, 8-bit or 16-bit (which
    keeps the extra precision blending adds).
  *Render* draws the frames offline; meanwhile the view shows each frame
  as it is made, scaled to fit with black bars (*Cancel* stops it). Then
  the file is offered for download. The overlay is included if
  it is shown. Per-pixel noise is hard to compress, so videos are large (High
  at 1080p60 is about 100 Mbit/s); videos need a browser with WebCodecs. An
  image carries the view's link in its text (a PNG `Comment`). Unlike
  *Save PNG*, which saves the view as it is, *Render* makes a new frame at
  the chosen size and exposure.

- **Keys:** space pause · r reset · s save PNG · p print · c cut away · n X-ray
  · m momentum lines · e expected · f depth fog · v valence orbitals · a all
  orbitals · o labels: shown, details, hidden · ←/→ element · Esc stop
  comparing. In the eye's details each is shown on its control.

### Reading the picture

- **Hue shows the orbital's shape** (s, each p, each d, each f orientation).
  Inner shells are drawn paler, so the outer (valence) electrons stand out.
- **The ring is the atom's size:** the Rahm atomic radius, where the free
  atom's electron density falls to 0.001 electrons per bohr³. The view is
  zoomed so this ring fills about 90% of the view. Some of the modelled cloud
  can reach past the ring; that is expected.
- By default, brightness is to scale, so the dense inner shells dominate.
  Turn on *Equalize orbitals* to see the faint outer orbitals clearly.
- The nucleus is not drawn.

### URL options

Settings can be given in the address, which is handy for sharing a view or
for reproducible screenshots:

| Option | Meaning |
|---|---|
| `z=26` | Element by atomic number. |
| `z2=8` | Second element, shown side by side. |
| `mode=white` | White background (default `dark`). |
| `equalize=1` | Equalize orbital brightness. |
| `scale=fixed` | Same view scale for every element. |
| `cut=1` | Cut away the front half of the cloud. |
| `color=blend` | Mix every orbital's colors (default `nearest`: color by the nearest detection). |
| `scheme=shell` | Palette: `shape` (default), `gray`, `subshell`, `shell`, `valence`, `phase`, `momentum`. |
| `hide=3,4` | Hide orbitals, by index (as the print page does). |
| `pick=3d` | Show only these orbitals, as if clicked on the view (`valence`, `core:Ar`, `3d`, `3dz2`; more keys after a comma are added). |
| `density=0.5` | Exposure. |
| `kmax=4`, `gamma=0.5` | Tone curve: counts for full brightness, and gamma. |
| `fog=0.6` | Depth fog on, at this strength (0.1–1). |
| `overlay=0` | Hide the labels and controls on the view (the eye); `overlay=details` shows the details. |
| `res=full` | Noise resolution: `auto` (default), `full` or `half`. |
| `record=1` | Open the render controls (video or image). |
| `paused=1` | Start paused. |
| `spin=0` | Start without the slow rotation. |
| `debug=1` | Seed = frame number, so frames are reproducible. |

Example: `http://localhost:8000/?z=26&z2=44&equalize=1`

## How it works

- **The model.** Each electron is in a hydrogen-like orbital whose nuclear
  charge is the effective charge Z<sub>eff</sub> (Clementi & Raimondi). This
  includes s, p, d and f orbitals in real (not complex) form. Electrons fill
  the subshells in the element's ground-state configuration.
- **Exact densities along each ray.** The amount of each orbital along a line
  of sight is an integral. It is computed from precomputed 1-D tables
  (`data/orbital_tables.*`, made by `tools/gen_tables.py` and checked against
  a Monte Carlo simulation). That keeps the shader fast.
- **Random detections.** Every frame, each pixel draws a Poisson-distributed
  count from that expected value, using a counter-based random-number
  generator. The counts are colored by orbital, added, and tone-mapped.
- **One sample per screen pixel.** The noise is drawn at the display's real
  pixel resolution (or an exact half).

`AGENTS.md` describes the architecture and conventions in detail. `NOTES.md`
is the original design brief.

## Data sources

All element data is generated from cited sources by
`tools/build_elements.py` into `data/elements.json`. The cached source files
are in `data/sources/`.

- Names, masses, configurations, electronegativity, ionization energy:
  [PubChem periodic table](https://pubchem.ncbi.nlm.nih.gov/periodic-table/).
- Effective nuclear charges: Clementi & Raimondi, *J. Chem. Phys.* **38**,
  2686 (1963); Clementi, Raimondi & Reinhardt, *J. Chem. Phys.* **47**, 1300
  (1967).
- Atomic radii: Rahm, Hoffmann & Ashcroft, *Chem. Eur. J.* **22**, 14625
  (2016); corrigendum **23**, 4017 (2017).
- Reviewed corrections for Z ≤ 36: `data/sources/overrides.json`.

## Limits

These are shown in the app as well:

- **Not relativistic.** For heavy atoms (Z ≥ 55), the real contraction or
  expansion of orbitals such as 6s and 5d is not included.
- **Partly filled subshells** use one fixed filling order (Hund's rule). Other
  equally valid fillings would look different.
- **La, Ce and Gd are unavailable.** The published Z<sub>eff</sub> tables have
  no value for their 5d electron, and the app does not estimate one.
- Hydrogen-like orbitals are a simple model. They show the shapes and the
  shell structure well, but are not exact many-electron densities.

## Development

```sh
python3 -m unittest discover tests        # Python tests (data, tables)
# with the server running:
#   http://localhost:8000/tests/test.html   browser and GPU tests
#   http://localhost:8000/tests/bench.html  frame-time benchmark
python3 tools/build_elements.py           # regenerate data/elements.json
timeout 600 python3 tools/gen_tables.py --verify   # regenerate orbital tables
```

The Python tools use only the standard library. See `AGENTS.md` for the
project layout, the rules for changing physics and data, and how to verify
changes.

## License

Copyright © 2026 Donnie Tolbert.

This program is free software: you can redistribute it and/or modify it under
the terms of the GNU Affero General Public License, version 3 or (at your
option) any later version. See [`LICENSE`](LICENSE).

The AGPL also covers use over a network: if you host a modified version for
others to use, you must offer them its source code.
