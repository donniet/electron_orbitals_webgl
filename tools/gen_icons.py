#!/usr/bin/env python3
"""Generate the orbital lobe outlines as one SVG (stdlib only).

The view's orbital chips and palette icons draw each angular shape (l, m) as
the outline where its projected density (|psi|^2 summed along the line of
sight, a stand-in radial falloff times the real angular part) falls to a
fraction `level` of its peak, seen from the app's start orientation. Tracing
them in the browser cost ~0.25 s at startup, so they are traced here once:

    icons/lobes.svg   one cell per (shape, level): <g data-shape data-level>
                      holding one <path data-sign d> per closed outline,
                      in the cell's own 18-unit box

The file is also a contact sheet: open it in a browser to see every outline,
filled by the sign of psi. js/orbicons.js reads the paths back.

This mirrors js/lobetrace.js (and js/contour.js) step for step (same names, same order, same
arithmetic, numbers formatted as JS toFixed(2)); the browser tests compare
the two. Regenerate after changing an angular form (tools/orbitals.py and
js/orbitals.js), the start orientation (js/view.js defaultOrientation) or the
style below:

    python3 tools/gen_icons.py           write icons/lobes.svg
    python3 tools/gen_icons.py --check   exit 1 if the file is stale
"""
import argparse
import math
import os
import sys
from decimal import Decimal, ROUND_HALF_UP

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import orbitals as orb  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "icons", "lobes.svg")

# Style (js/lobetrace.js LOBE_STYLE, ICON_REACH; js/orbicons.js DEFAULT_LEVEL).
LEVELS = (0.33, 0.45)       # the first is the default; phase uses 0.45
GRID = 48                   # lattice cells per side
EXT = 1.7                   # lattice half-width
DEPTH = 40                  # samples along the line of sight
ICON_REACH = 0.68           # lobes peak at r = reach (unit box)
BOX = 18                    # icon box (SVG units)
FILL = 8.3                  # half-size the outlines are fitted to


# ------------------------------------------------------------ orientation
# js/math.js qAxisAngle, qMul, qToMat3; js/view.js defaultOrientation.

def q_axis_angle(axis, angle):
    n = math.hypot(*axis) or 1
    s = math.sin(angle / 2) / n
    return [axis[0] * s, axis[1] * s, axis[2] * s, math.cos(angle / 2)]


def q_mul(a, b):
    ax, ay, az, aw = a
    bx, by, bz, bw = b
    return [
        aw * bx + ax * bw + ay * bz - az * by,
        aw * by - ax * bz + ay * bw + az * bx,
        aw * bz + ax * by - ay * bx + az * bw,
        aw * bw - ax * bx - ay * by - az * bz,
    ]


def q_to_mat3(q):
    x, y, z, w = q
    return [
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ]


def default_orientation():
    return q_mul(q_axis_angle([1, 0, 0], 0.45), q_axis_angle([0, 1, 0], -0.6))


# ------------------------------------------------------------ shapes
# Keys 'l:m' as the app writes them ('0:', '1:x', '2:x2-y2', '3:y(3x2-y2)').

def _dot3(a, b):
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def angular_fn(l, m):
    """A(x) = angularPoly(o, x, 0)[0] (js/math.js), in the same arithmetic."""
    if l == 0:
        return lambda x: 1.0          # the icons use 1 for s (no normalisation)
    if l == 1:
        e = [0.0, 0.0, 0.0]
        e[orb.P_AXES[m]] = orb.P_NORM
        return lambda x: _dot3(e, x)
    if l == 2:
        Q = orb.D_SHAPES[m]
        return lambda x: _dot3(x, [_dot3(Q[0], x), _dot3(Q[1], x), _dot3(Q[2], x)])
    # cform(C, x, x, x), summed in i, j, k order; the zero terms add nothing.
    C = orb.F_SHAPES[m]
    terms = [(C[i][j][k], i, j, k) for i in range(3) for j in range(3) for k in range(3)
             if C[i][j][k] != 0]

    def a3(x):
        s = 0
        for c, i, j, k in terms:
            s += c * x[i] * x[j] * x[k]
        return s
    return a3


def shapes():
    """[(key, l, A)] for every angular shape, s, p, d, f."""
    out = [("0:", 0, angular_fn(0, ""))]
    out += [(f"1:{m}", 1, angular_fn(1, m)) for m in orb.P_AXES]
    out += [(f"2:{m}", 2, angular_fn(2, m)) for m in orb.D_SHAPES]
    out += [(f"3:{m}", 3, angular_fn(3, m)) for m in orb.F_SHAPES]
    return out


# ------------------------------------------------------------ outlines

def projected(l, A, R):
    """Projected density on a (GRID+1)^2 lattice over [-EXT, EXT]^2 (view x
    right, y up; row 0 is the top), normalised to a peak of 1, border zeroed."""
    N, ext = GRID, EXT
    g = [0.0] * ((N + 1) * (N + 1))
    mx = 0
    c = 1.6 if l == 0 else l / ICON_REACH
    ws = [-ext + (2 * ext * (k + 0.5)) / DEPTH for k in range(DEPTH)]
    for j in range(N + 1):
        for i in range(N + 1):
            u = -ext + (2 * ext * i) / N
            v = ext - (2 * ext * j) / N
            s = 0
            for w in ws:
                # view -> atom is the transpose of atom -> view
                x = [R[0][0] * u + R[1][0] * v + R[2][0] * w,
                     R[0][1] * u + R[1][1] * v + R[2][1] * w,
                     R[0][2] * u + R[1][2] * v + R[2][2] * w]
                r = math.hypot(*x)
                s += (A(x) * math.exp(-c * r)) ** 2
            g[j * (N + 1) + i] = s
            mx = max(mx, s)
    g = [x / mx for x in g]
    for k in range(N + 1):
        g[k] = g[N * (N + 1) + k] = g[k * (N + 1)] = g[k * (N + 1) + N] = 0
    return g


def contour_loops(g, N, level):
    """Marching squares: closed loops of the level set, as [x, y] lattice points
    (mirrors js/contour.js)."""
    def at(i, j):
        return g[j * (N + 1) + i]

    def h_edge(i, j):       # (i, j) - (i+1, j)
        a, b = at(i, j), at(i + 1, j)
        return (f"h{i},{j}", (i + (level - a) / (b - a), j))

    def v_edge(i, j):       # (i, j) - (i, j+1)
        a, b = at(i, j), at(i, j + 1)
        return (f"v{i},{j}", (i, j + (level - a) / (b - a)))

    segs = []
    for j in range(N):
        for i in range(N):
            tl, tr = at(i, j) > level, at(i + 1, j) > level
            br, bl = at(i + 1, j + 1) > level, at(i, j + 1) > level
            T = lambda: h_edge(i, j)            # noqa: E731
            B = lambda: h_edge(i, j + 1)        # noqa: E731
            L = lambda: v_edge(i, j)            # noqa: E731
            Rt = lambda: v_edge(i + 1, j)       # noqa: E731
            idx = (8 if tl else 0) | (4 if tr else 0) | (2 if br else 0) | (1 if bl else 0)
            centre = (at(i, j) + at(i + 1, j) + at(i + 1, j + 1) + at(i, j + 1)) / 4 > level
            if idx in (1, 14):
                segs.append((L(), B()))
            elif idx in (2, 13):
                segs.append((B(), Rt()))
            elif idx in (3, 12):
                segs.append((L(), Rt()))
            elif idx in (4, 11):
                segs.append((T(), Rt()))
            elif idx in (6, 9):
                segs.append((T(), B()))
            elif idx in (7, 8):
                segs.append((L(), T()))
            elif idx == 5:
                if centre:
                    segs += [(L(), T()), (B(), Rt())]
                else:
                    segs += [(L(), B()), (T(), Rt())]
            elif idx == 10:
                if centre:
                    segs += [(T(), Rt()), (L(), B())]
                else:
                    segs += [(L(), T()), (B(), Rt())]
    # Join segments that share an edge crossing into loops.
    by_key = {}
    for n, s in enumerate(segs):
        for key, _ in s:
            by_key.setdefault(key, []).append(n)
    used, loops = set(), []
    for n in range(len(segs)):
        if n in used:
            continue
        used.add(n)
        loop = [segs[n][0][1], segs[n][1][1]]
        key = segs[n][1][0]
        while True:
            nxt = next((m for m in by_key.get(key, []) if m not in used), None)
            if nxt is None:
                break
            used.add(nxt)
            a, b = segs[nxt]
            far = b if a[0] == key else a
            loop.append(far[1])
            key = far[0]
        if len(loop) > 3:
            loops.append(loop)
    return loops


def to_fixed2(x):
    """JS x.toFixed(2) for x >= 0: the exact value, ties rounded up."""
    assert x >= 0, x
    return str(Decimal(x).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def lobe_loops(g, A, R, level):
    """[{d, sign}] for one shape at one level, fitted to the 18-unit box."""
    N, ext = GRID, EXT
    loops = contour_loops(g, N, level)
    # Each shape fills the box (they are symbols; sizes are not compared here).
    reach = 1
    for lp in loops:
        for i, j in lp:
            reach = max(reach, abs(i - N / 2), abs(j - N / 2))
    k = FILL / reach
    half = BOX / 2

    def to_box(p):
        return f"{to_fixed2(half + k * (p[0] - N / 2))} {to_fixed2(half + k * (p[1] - N / 2))}"

    out = []
    for lp in loops:
        ci = cj = 0
        for p in lp:
            ci += p[0]
        for p in lp:
            cj += p[1]
        ci /= len(lp)
        cj /= len(lp)
        u = -ext + (2 * ext * ci) / N
        v = ext - (2 * ext * cj) / N
        x = [R[0][0] * u + R[1][0] * v, R[0][1] * u + R[1][1] * v, R[0][2] * u + R[1][2] * v]
        a = A(x)
        out.append({"d": "M" + "L".join(to_box(p) for p in lp) + "Z", "sign": -1 if a < 0 else 1})
    return out


def all_lobes():
    """{(key, level): [{d, sign}]} for every shape at every level in LEVELS."""
    R = q_to_mat3(default_orientation())
    out = {}
    for key, l, A in shapes():
        g = projected(l, A, R)
        for level in LEVELS:
            out[(key, level)] = lobe_loops(g, A, R, level)
    return out


# ------------------------------------------------------------ SVG

PITCH, CAPTION, HEAD = 24, 6, 8
INK = {1: "#c8553d", -1: "#3d7ec8"}


def esc(s):
    return s.replace("&", "&amp;").replace("<", "&lt;").replace('"', "&quot;")


def render_svg(lobes):
    keys = [key for key, _, _ in shapes()]
    rows_by_l = [[k for k in keys if k.startswith(f"{l}:")] for l in range(4)]
    cols = max(len(r) for r in rows_by_l)
    block = HEAD + 4 * (BOX + CAPTION)
    width, height = cols * PITCH, len(LEVELS) * block
    lines = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" '
        f'width="{width * 4}" height="{height * 4}" font-family="sans-serif">',
        "<!-- Generated by tools/gen_icons.py: do not edit. Orbital lobe outlines",
        "     (js/orbicons.js), one cell per shape and level. Regenerate with",
        "     python3 tools/gen_icons.py -->",
        f'<rect width="{width}" height="{height}" fill="#fff"/>',
    ]
    for b, level in enumerate(LEVELS):
        y0 = b * block
        tag = " (default)" if b == 0 else ""
        lines.append(f'<text x="2" y="{y0 + 5}" font-size="3.6" fill="#333">level {level}{tag}</text>')
        for l, row in enumerate(rows_by_l):
            for c, key in enumerate(row):
                x, y = c * PITCH + (PITCH - BOX) / 2, y0 + HEAD + l * (BOX + CAPTION)
                lines.append(f'<g data-shape="{esc(key)}" data-level="{level}" transform="translate({x:g} {y:g})">')
                lines.append(f'  <rect width="{BOX}" height="{BOX}" fill="none" stroke="#ddd" stroke-width="0.1"/>')
                for lp in lobes[(key, level)]:
                    lines.append(f'  <path data-sign="{lp["sign"]}" fill="{INK[lp["sign"]]}" '
                                 f'fill-rule="evenodd" d="{lp["d"]}"/>')
                lines.append(f'  <text x="{BOX / 2:g}" y="{BOX + 3.6:g}" font-size="2.6" '
                             f'text-anchor="middle" fill="#555">{esc(key)}</text>')
                lines.append("</g>")
    lines.append("</svg>")
    return "\n".join(lines) + "\n"


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--check", action="store_true", help="exit 1 if icons/lobes.svg is stale")
    args = ap.parse_args()
    text = render_svg(all_lobes())
    if args.check:
        try:
            with open(OUT, encoding="utf-8") as f:
                same = f.read() == text
        except FileNotFoundError:
            same = False
        print("icons/lobes.svg: " + ("up to date" if same else "STALE (run tools/gen_icons.py)"))
        return 0 if same else 1
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        f.write(text)
    print(f"wrote {os.path.relpath(OUT, ROOT)} ({len(text)} bytes, {len(LEVELS)} levels)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
