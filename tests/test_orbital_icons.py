"""Validate icons/lobes.svg (built by tools/gen_icons.py).

The browser tests check it against the JS tracer (js/lobetrace.js); these
check that it is current and well formed. Run: python3 -m unittest discover tests
"""
import os
import re
import sys
import unittest
import xml.etree.ElementTree as ET

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tools"))
import gen_icons as gi  # noqa: E402

PATH = os.path.join(ROOT, "icons", "lobes.svg")
NS = "{http://www.w3.org/2000/svg}"
with open(PATH, encoding="utf-8") as f:
    TEXT = f.read()
CELLS = {
    (g.get("data-shape"), g.get("data-level")): [(int(p.get("data-sign")), p.get("d"))
                                                 for p in g.iter(NS + "path")]
    for g in ET.fromstring(TEXT).iter(NS + "g") if g.get("data-shape") is not None
}
NUM = re.compile(r"-?\d+\.\d+")


class TestOrbitalIcons(unittest.TestCase):
    def test_current(self):
        self.assertEqual(TEXT, gi.render_svg(gi.all_lobes()),
                         "icons/lobes.svg is stale: run python3 tools/gen_icons.py")

    def test_every_shape_and_level(self):
        keys = [k for k, _, _ in gi.shapes()]
        self.assertEqual(len(keys), 16)
        self.assertEqual(set(CELLS), {(k, str(lv)) for k in keys for lv in gi.LEVELS})
        for cell, loops in CELLS.items():
            self.assertTrue(loops, cell)

    def test_lobe_counts_and_signs(self):
        # At the default level tilted lobes may merge into one outline (and
        # a loop's sign is then that of its centre), so only what the icons
        # rely on: s is one outline; the phase icon's d_xy at 0.45 is four
        # lobes, two of each sign.
        self.assertEqual([s for s, _ in CELLS[("0:", str(gi.LEVELS[0]))]], [1])
        self.assertEqual(sorted(s for s, _ in CELLS[("2:xy", "0.45")]), [-1, -1, 1, 1])

    def test_inside_box(self):
        for cell, loops in CELLS.items():
            for _, d in loops:
                self.assertRegex(d, r"^M[\d. L]+Z$", cell)
                for x in map(float, NUM.findall(d)):
                    self.assertTrue(0 <= x <= gi.BOX, (cell, x))


if __name__ == "__main__":
    unittest.main()
