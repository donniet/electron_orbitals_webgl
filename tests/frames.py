#!/usr/bin/env python3
"""Compare the app's rendered frames between this tree and a git revision.

    python3 tests/frames.py                     # hashes of this tree's frames
    python3 tests/frames.py --against main      # SAME / DIFF per case
    python3 tests/frames.py --against main --save /tmp/frames   # also PNGs
    python3 tests/frames.py --case 'rn:z=86&cut=1' --case 'o:z=8'

Each case is a URL state of the app (tests/frames.js has the default list;
the reproducible-frame options debug=1&paused=1&spin=0&res=full are added
unless the case sets them, e.g. res=half). tests/frames.html loads it in an iframe in headless Chrome
(SwiftShader), waits until the frame has settled and hashes the WebGL and
overlay canvases read back directly. That is deterministic, unlike
screenshots, which can catch a frame drawn before the last resize.

Chrome runs in real time, not under --virtual-time-budget: there the page's
timers skip ahead whenever it only waits, while frames come in real time,
so cases ended "no frame drawn" at random. The page posts its output to
this server (POST /__frames), and Chrome is then stopped.

--against REV exports REV with `git archive` (committed files only), copies
this tree's harness (tests/frames.html, tests/frames.js) into it, so both
sides are measured the same way, and serves each tree on its own port.
This tree is the working tree, uncommitted changes included.

Exit status: 0 when every case is OK (and SAME with --against), 1 when a
case differs, 2 when a case is UNSETTLED or ERROR, or Chrome fails.
With --save DIR, each tree's canvases are written as
DIR/<tree>/<case>-gl.png and -overlay.png (compare them with ImageMagick:
`compare -metric AE a.png b.png diff.png`).

Standard library only; needs Chrome (google-chrome, chromium or $CHROME).
"""

import argparse
import base64
import functools
import io
import os
import re
import shutil
import signal
import subprocess
import sys
import tarfile
import tempfile
import threading
import urllib.parse
from http.server import ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from server import NoCacheHandler  # noqa: E402  (tests/server.py)

ROOT = Path(__file__).resolve().parent.parent
HARNESS = ("tests/frames.html", "tests/frames.js")
CHROME_NAMES = ("google-chrome", "google-chrome-stable", "chromium",
                "chromium-browser")


class HarnessHandler(NoCacheHandler):
    """The tree's files, and POST /__frames: the harness's output."""

    def log_message(self, *args):
        pass

    def do_POST(self):
        if self.path != "/__frames":
            self.send_error(404)
            return
        body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        self.server.output = body.decode("utf-8")
        self.send_response(204)
        self.end_headers()
        self.server.posted.set()


def serve(directory):
    """Serve `directory` on a free local port; returns the server."""
    handler = functools.partial(HarnessHandler, directory=str(directory))
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    server.output, server.posted = None, threading.Event()
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


def export_revision(rev, dest):
    """Committed files of `rev` into `dest`, with this tree's harness."""
    data = subprocess.run(["git", "-C", str(ROOT), "archive", rev],
                          check=True, capture_output=True).stdout
    with tarfile.open(fileobj=io.BytesIO(data)) as tar:
        tar.extractall(dest, filter="data")
    for rel in HARNESS:
        (dest / rel).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(ROOT / rel, dest / rel)


def find_chrome(explicit):
    for name in (explicit, os.environ.get("CHROME"), *CHROME_NAMES):
        if name and shutil.which(name):
            return shutil.which(name)
    sys.exit("frames.py: Chrome not found (use --chrome or $CHROME)")


def run_harness(chrome, directory, query, timeout):
    """Run tests/frames.html served from `directory`; returns its output."""
    server = serve(directory)
    profile = tempfile.mkdtemp(prefix="frames-chrome-")
    url = f"http://127.0.0.1:{server.server_address[1]}/tests/frames.html?{query}"
    # Software 2-D canvases: Chrome otherwise accelerates some and not
    # others from run to run, and anti-aliased lines (the overlay's axes)
    # rasterize differently on the two paths. Its own process group, so
    # that stopping it stops its helper processes too.
    chrome_proc = subprocess.Popen(
        [chrome, "--headless=new", "--no-sandbox", "--use-angle=swiftshader",
         "--enable-unsafe-swiftshader", "--disable-accelerated-2d-canvas",
         f"--user-data-dir={profile}",
         "--window-size=1600,1200", "--hide-scrollbars", url],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        start_new_session=True)
    try:
        done = server.posted.wait(timeout)
    finally:
        try:
            os.killpg(chrome_proc.pid, signal.SIGTERM)
            chrome_proc.wait(10)
        except (ProcessLookupError, subprocess.TimeoutExpired):
            os.killpg(chrome_proc.pid, signal.SIGKILL)
        server.shutdown()
        shutil.rmtree(profile, ignore_errors=True)
    if not done:
        sys.exit(f"frames.py: the harness did not finish in {timeout} s ({url})")
    return server.output


def parse(output):
    """{case: (status, key or detail)}, {case: {canvas: png bytes}}."""
    frames, pngs = {}, {}
    for line in output.splitlines():
        parts = line.split(" ", 3)
        if parts[0] == "FRAME":
            frames[parts[1]] = (parts[2], parts[3] if len(parts) > 3 else "")
        elif parts[0] == "PNG":
            data = parts[3].split(",", 1)[1]
            pngs.setdefault(parts[1], {})[parts[2]] = base64.b64decode(data)
    return frames, pngs


def save(pngs, directory):
    directory.mkdir(parents=True, exist_ok=True)
    for case, canvases in pngs.items():
        for canvas, data in canvases.items():
            (directory / f"{case}-{canvas}.png").write_bytes(data)


def main(argv=None):
    parser = argparse.ArgumentParser(
        description="Hash the app's rendered frames; compare with a revision.")
    parser.add_argument("--against", metavar="REV",
                        help="git revision to compare with (e.g. main)")
    parser.add_argument("--case", action="append", default=[],
                        metavar="NAME:QUERY",
                        help="a URL state instead of the default cases "
                             "(repeatable)")
    parser.add_argument("--size", default="1200x900", metavar="WxH",
                        help="iframe CSS size (default 1200x900)")
    parser.add_argument("--save", type=Path, metavar="DIR",
                        help="write each tree's canvases as PNG files")
    parser.add_argument("--chrome", help="Chrome binary")
    parser.add_argument("--timeout", type=int, default=900,
                        help="seconds per Chrome run (default 900)")
    args = parser.parse_args(argv)

    w, h = args.size.lower().split("x")
    query = urllib.parse.urlencode(
        [("w", w), ("h", h)] + [("case", c) for c in args.case]
        + ([("png", "1")] if args.save else []))
    chrome = find_chrome(args.chrome)

    trees = [("work", ROOT)]
    tmp = None
    if args.against:
        tmp = Path(tempfile.mkdtemp(prefix="frames-rev-"))
        export_revision(args.against, tmp)
        trees.append((args.against, tmp))
    try:
        results = {}
        for label, directory in trees:
            frames, pngs = parse(run_harness(chrome, directory, query,
                                             args.timeout))
            results[label] = frames
            if args.save:
                save(pngs, args.save / re.sub(r"[^\w.-]", "_", label))
    finally:
        if tmp:
            shutil.rmtree(tmp, ignore_errors=True)

    status = 0
    work = results["work"]
    other = results.get(args.against) if args.against else None
    width = max(len(c) for c in work)
    for case, (state, key) in work.items():
        line = f"{case:<{width}}  {state:<9} {key}"
        if state != "OK":
            status = max(status, 2)
        if other is not None:
            ostate, okey = other.get(case, ("MISSING", ""))
            if state != "OK" or ostate != "OK":
                # no verdict without two settled frames
                verdict = f"work {state}, {args.against} {ostate}"
                status = max(status, 2)
                line = f"{case:<{width}}  {verdict}: {key} | {okey}"
            elif key == okey:
                line = f"{case:<{width}}  {'SAME':<20} {key}"
            else:
                a, b = key.split(), okey.split()
                what = [n for n, i in (("size", slice(0, 2)), ("gl", 2),
                                       ("overlay", 3)) if a[i] != b[i]]
                verdict = f"DIFF ({', '.join(what)})"
                status = max(status, 1)
                line = f"{case:<{width}}  {verdict:<20} {key} | {okey}"
        print(line)
    if other is not None:
        print("all SAME" if status == 0 else
              "differences" if status == 1 else "incomplete: see above")
    return status


if __name__ == "__main__":
    sys.exit(main())
