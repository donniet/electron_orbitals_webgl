#!/usr/bin/env python3
"""Development web server for this repo: no caching, explicit MIME types.

    python3 tests/server.py [port]        # default port 8000, like http.server

Serves the repository root (wherever it is run from), so the URLs are the
same as with `python3 -m http.server`: /, /print.html, /tests/test.html, ...

Unlike http.server it tells the browser not to cache anything and never
answers 304 Not Modified, so edited JS modules and shaders are always
fetched fresh (no stale module mixed with new ones after an edit).
"""

import argparse
import functools
import mimetypes
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

UTF8 = "; charset=utf-8"

# Every file type in the repo, plus what a page may load or save
# (images, recordings). Anything else falls back to mimetypes, then
# application/octet-stream.
MIME_TYPES = {
    ".html": "text/html" + UTF8,
    ".js": "text/javascript" + UTF8,
    ".mjs": "text/javascript" + UTF8,
    ".css": "text/css" + UTF8,
    ".glsl": "text/plain" + UTF8,
    ".json": "application/json" + UTF8,
    ".bin": "application/octet-stream",
    ".csv": "text/csv" + UTF8,
    ".md": "text/markdown" + UTF8,
    ".txt": "text/plain" + UTF8,
    ".py": "text/x-python" + UTF8,
    ".svg": "image/svg+xml" + UTF8,
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".ico": "image/x-icon",
    ".wasm": "application/wasm",
    ".mp4": "video/mp4",
    ".webm": "video/webm",
}


class NoCacheHandler(SimpleHTTPRequestHandler):
    """Serves files with no-cache headers and the MIME types above."""

    def do_GET(self):
        self._drop_conditional_headers()
        super().do_GET()

    def do_HEAD(self):
        self._drop_conditional_headers()
        super().do_HEAD()

    def _drop_conditional_headers(self):
        # Without these the parent never replies 304, always the full file.
        for name in ("If-Modified-Since", "If-None-Match"):
            del self.headers[name]

    def end_headers(self):
        self.send_header(
            "Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()

    def guess_type(self, path):
        ext = Path(path).suffix.lower()
        if ext in MIME_TYPES:
            return MIME_TYPES[ext]
        guess, _ = mimetypes.guess_type(path)
        return guess or "application/octet-stream"


def main(argv=None):
    parser = argparse.ArgumentParser(
        description="Serve the repo root without caching.")
    parser.add_argument(
        "port", nargs="?", type=int, default=8000,
        help="port to listen on (default: 8000)")
    parser.add_argument(
        "-b", "--bind", default="",
        help="address to bind to (default: all interfaces)")
    args = parser.parse_args(argv)

    handler = functools.partial(NoCacheHandler, directory=str(ROOT))
    with ThreadingHTTPServer((args.bind, args.port), handler) as server:
        host = args.bind or "localhost"
        print(f"Serving {ROOT} at http://{host}:{args.port}/ (no cache)",
              flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            print("\nStopped.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
