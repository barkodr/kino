"""A tiny local web server the tests point Kino at instead of the real Cinemeta, addons and image hosts. Nothing here talks to the internet.
Routes are set per test with stub.set(path, json or (status, content type, body)), anything not set answers 404 like metahub does for a title
with no picture"""
import json
import os
import ssl
import subprocess
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote

JPEG = b"\xff\xd8\xff\xe0" + b"\0" * 6000  # big enough to not count as a placeholder


class Stub:
    def __init__(self, tls=False):
        self.routes = {}
        self.hits = []
        stub = self

        class H(BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def answer(self, body=True):
                path = unquote(self.path.split("?")[0])
                stub.hits.append((self.command, path))
                r = stub.routes.get(path)
                if r is None:
                    status, ctype, data = 404, "text/plain", b"not found"
                elif isinstance(r, tuple):
                    status, ctype, data = r
                else:
                    status, ctype, data = 200, "application/json", json.dumps(r).encode()
                self.send_response(status)
                self.send_header("Content-Type", ctype)
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                if body:
                    self.wfile.write(data)

            def do_GET(self):
                self.answer(True)

            def do_HEAD(self):
                self.answer(False)

        self.srv = ThreadingHTTPServer(("127.0.0.1", 0), H)
        self.port = self.srv.server_address[1]
        self.base = f"http://127.0.0.1:{self.port}"
        self.cert = None
        if tls:
            # Https with a throwaway certificate for 127.0.0.1, Kino turns every picture link into https so the pictures have to be served that way.
            # SSL_CERT_FILE pointed at self.cert makes httpx trust it
            d = tempfile.mkdtemp(prefix="kino-stub-tls-")
            self.cert, key = os.path.join(d, "cert.pem"), os.path.join(d, "key.pem")
            subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", self.cert, "-days", "2",
                            "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1,DNS:localhost"], check=True, capture_output=True)
            ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            ctx.load_cert_chain(self.cert, key)
            self.srv.socket = ctx.wrap_socket(self.srv.socket, server_side=True)
            self.base = f"https://127.0.0.1:{self.port}"
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()

    def set(self, path, val):
        self.routes[path] = val

    def image(self, path):
        self.routes[path] = (200, "image/jpeg", JPEG)

    def reset(self):
        self.routes.clear()
        self.hits.clear()
