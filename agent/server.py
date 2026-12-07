"""DH2 agent dev server — static files plus a save-export endpoint.

Serves the game like `python -m http.server`, with two additions for an agent
(or anyone) playing through `window.dh2agent` (src/agentApi.ts):

  * Files are looked up in ROOT first, then in FALLBACK (default: ROOT). A git
    worktree has the code but not the extracted assets (art/, maps/, proto/ …,
    all gitignored), so pointing FALLBACK at the main checkout serves both.
  * PUT /agent_saves/<name>.json writes the body to SAVES/<name>.json,
    GET /agent_saves/ lists the exported saves (JSON array), and
    GET /agent_saves/<name>.json reads one back (for import).
  * PUT /agent_shots/<name>.jpg writes a JPEG screenshot to ROOT/agent/shots/<name>.jpg
    (dh2agent.screenshot).

Usage:  python agent/server.py [--port 8124] [--root .] [--fallback PATH] [--saves PATH]
Not part of the asset pipeline; browser code never depends on it (exports fail
softly without it).
"""

import argparse
import json
import os
import re
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urlsplit

SAVE_NAME = re.compile(r'^[A-Za-z0-9_.\-]{1,120}\.json$')
SHOT_NAME = re.compile(r'^[A-Za-z0-9_\-]{1,80}\.jpg$')


def make_handler(root: str, fallback: str, saves: str):
    class Handler(SimpleHTTPRequestHandler):
        def translate_path(self, path: str) -> str:
            rel = unquote(urlsplit(path).path).lstrip('/')
            parts = [p for p in rel.split('/') if p not in ('', '.', '..')]
            primary = os.path.join(root, *parts)
            if os.path.exists(primary) or fallback == root:
                return primary
            return os.path.join(fallback, *parts)

        def end_headers(self) -> None:
            self.send_header('Cache-Control', 'no-store')
            super().end_headers()

        def _save_path(self):
            rel = unquote(urlsplit(self.path).path)
            if not rel.startswith('/agent_saves/'):
                return None
            name = rel[len('/agent_saves/'):]
            if name == '':
                return ''
            if not SAVE_NAME.match(name):
                return None
            return os.path.join(saves, name)

        def _reply(self, code: int, body: bytes, ctype: str = 'application/json') -> None:
            self.send_response(code)
            self.send_header('Content-Type', ctype)
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self) -> None:
            target = self._save_path()
            if target == '':
                os.makedirs(saves, exist_ok=True)
                entries = []
                for n in sorted(os.listdir(saves)):
                    if SAVE_NAME.match(n):
                        st = os.stat(os.path.join(saves, n))
                        entries.append({'name': n, 'bytes': st.st_size, 'mtime': int(st.st_mtime * 1000)})
                self._reply(200, json.dumps(entries).encode())
                return
            if target is not None:
                if not os.path.isfile(target):
                    self._reply(404, b'{"error":"not found"}')
                    return
                with open(target, 'rb') as f:
                    self._reply(200, f.read())
                return
            super().do_GET()

        def _put_shot(self) -> None:
            name = unquote(urlsplit(self.path).path)[len('/agent_shots/'):]
            if not SHOT_NAME.match(name):
                self._reply(400, b'{"error":"bad shot name"}')
                return
            length = int(self.headers.get('Content-Length') or 0)
            data = self.rfile.read(length)
            if data[:2] != bytes((0xFF, 0xD8)):
                self._reply(400, b'{"error":"body is not a JPEG"}')
                return
            shots = os.path.join(root, 'agent', 'shots')
            os.makedirs(shots, exist_ok=True)
            target = os.path.join(shots, name)
            with open(target, 'wb') as f:
                f.write(data)
            self._reply(200, json.dumps({'ok': True, 'path': target, 'bytes': len(data)}).encode())

        def do_PUT(self) -> None:
            if unquote(urlsplit(self.path).path).startswith('/agent_shots/'):
                self._put_shot()
                return
            target = self._save_path()
            if not target:
                self._reply(400, b'{"error":"bad save name"}')
                return
            length = int(self.headers.get('Content-Length') or 0)
            data = self.rfile.read(length)
            try:
                json.loads(data)
            except ValueError:
                self._reply(400, b'{"error":"body is not JSON"}')
                return
            os.makedirs(saves, exist_ok=True)
            tmp = target + '.tmp'
            with open(tmp, 'wb') as f:
                f.write(data)
            os.replace(tmp, target)
            self._reply(200, json.dumps({'ok': True, 'path': target, 'bytes': len(data)}).encode())

        def log_message(self, fmt: str, *args) -> None:
            if 'agent_saves' in self.path or (args and str(args[1])[:1] in '45'):
                sys.stderr.write('%s\n' % (fmt % args))

    return Handler


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('--port', type=int, default=8124)
    ap.add_argument('--root', default='.')
    ap.add_argument('--fallback', default=None)
    ap.add_argument('--saves', default=None)
    a = ap.parse_args()
    root = os.path.abspath(a.root)
    fallback = os.path.abspath(a.fallback) if a.fallback else root
    saves = os.path.abspath(a.saves) if a.saves else os.path.join(fallback, 'agent_saves')
    print(f'DH2 agent server on :{a.port}  root={root}  fallback={fallback}  saves={saves}', flush=True)
    Server(('127.0.0.1', a.port), make_handler(root, fallback, saves)).serve_forever()


class Server(ThreadingHTTPServer):
    # The game requests hundreds of tiles at once on a map load; socketserver's default
    # listen backlog of 5 drops connections then (a failed image stalls the load screen).
    request_queue_size = 256
    daemon_threads = True


if __name__ == '__main__':
    main()
