#!/usr/bin/env python3
"""End-to-end tests for amv_stream_proxy.py with mock upstream."""
from __future__ import annotations

import json
import os
import shutil
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import time
import zipfile
import zlib
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib import request as urlreq

ROOT = os.path.dirname(os.path.abspath(__file__))
PROXY = os.path.join(ROOT, "amv_stream_proxy.py")

WAV_HDR = (
    b"RIFF"
    + struct.pack("<I", 36 + 8000)
    + b"WAVEfmt "
    + struct.pack("<IHHIIHH", 16, 1, 1, 44100, 88200, 2, 16)
    + b"data"
    + struct.pack("<I", 8000)
)
WAV_BODY = WAV_HDR + (b"\x01\x02" * 4000)


def free_port() -> int:
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


def _zip_entry_offset(blob: bytes, entry_name: str = "test.wav") -> int:
    sig = b"PK\x03\x04"
    idx = blob.find(sig)
    while idx >= 0:
        if idx + 30 > len(blob):
            break
        nl, el = struct.unpack("<HH", blob[idx + 26 : idx + 30])
        name = blob[idx + 30 : idx + 30 + nl]
        if name.decode() == entry_name:
            return idx + 30 + nl + el
        idx = blob.find(sig, idx + 1)
    raise ValueError("zip entry not found")


def make_stored_zip(payload: bytes) -> tuple[bytes, int]:
    path = os.path.join(tempfile.gettempdir(), "amv-stored.zip")
    with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_STORED) as zf:
        zf.writestr("test.wav", payload)
    blob = open(path, "rb").read()
    return blob, _zip_entry_offset(blob)


def make_deflate_zip(payload: bytes) -> tuple[bytes, int, int]:
    path = os.path.join(tempfile.gettempdir(), "amv-defl.zip")
    with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("test.wav", payload)
    blob = open(path, "rb").read()
    data_start = _zip_entry_offset(blob)
    idx = blob.find(b"PK\x03\x04")
    cs, us = struct.unpack("<II", blob[idx + 18 : idx + 26])
    return blob, data_start, cs


class RangeHandler(BaseHTTPRequestHandler):
    payload = WAV_BODY
    delay = 0.01

    def log_message(self, *a):
        pass

    def do_GET(self):
        data = self.payload
        rng = self.headers.get("Range")
        if rng and rng.startswith("bytes="):
            part = rng[6:].split("-")
            start = int(part[0] or 0)
            end = int(part[1]) if len(part) > 1 and part[1] else len(data) - 1
            time.sleep(self.delay)
            chunk = data[start : end + 1]
            self.send_response(206)
            self.send_header("Content-Range", f"bytes {start}-{start + len(chunk) - 1}/{len(data)}")
            self.send_header("Content-Length", str(len(chunk)))
            self.end_headers()
            self.wfile.write(chunk)
            return
        self.send_response(200)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        for i in range(0, len(data), 800):
            time.sleep(self.delay)
            self.wfile.write(data[i : i + 800])


def start_upstream(payload: bytes) -> tuple[HTTPServer, int]:
    port = free_port()
    RangeHandler.payload = payload
    srv = HTTPServer(("127.0.0.1", port), RangeHandler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, port


def start_handler(handler_cls) -> tuple[HTTPServer, int]:
    port = free_port()
    srv = HTTPServer(("127.0.0.1", port), handler_cls)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, port


class _BaseHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.0"

    def log_message(self, *a):
        pass


class NoLengthHandler(_BaseHandler):
    """HTTP/1.0 close-delimited body: no Content-Length and no Content-Range total."""

    payload = WAV_BODY

    def do_GET(self):
        self.send_response(200)
        self.send_header("Content-Type", "audio/mp4")
        self.end_headers()
        for i in range(0, len(self.payload), 4096):
            self.wfile.write(self.payload[i : i + 4096])
            self.wfile.flush()


class SlowRangeHandler(_BaseHandler):
    """Delays the response headers so job.total is still 0 when the client request arrives."""

    payload = WAV_BODY
    pre_delay = 0.25

    def do_GET(self):
        time.sleep(self.pre_delay)
        data = self.payload
        rng = self.headers.get("Range")
        start, end = 0, len(data) - 1
        if rng and rng.startswith("bytes="):
            part = rng[6:].split("-")
            start = int(part[0] or 0)
            end = int(part[1]) if len(part) > 1 and part[1] else len(data) - 1
        end = min(end, len(data) - 1)
        chunk = data[start : end + 1]
        if rng:
            self.send_response(206)
            self.send_header("Content-Range", f"bytes {start}-{start + len(chunk) - 1}/{len(data)}")
        else:
            self.send_response(200)
        self.send_header("Content-Length", str(len(chunk)))
        self.end_headers()
        for i in range(0, len(chunk), 2048):
            self.wfile.write(chunk[i : i + 2048])
            self.wfile.flush()


class GooglevideoLikeHandler(_BaseHandler):
    """Continuous GET works, but the 2nd chunked Range request gets 403."""

    payload = WAV_BODY * 60
    lock = threading.Lock()
    range_requests = []
    seen_headers = []
    forbidden = 0

    def do_GET(self):
        rng = self.headers.get("Range")
        with self.lock:
            self.__class__.seen_headers.append(dict(self.headers))
            if rng:
                self.__class__.range_requests.append(rng)
            n_range = len(self.__class__.range_requests)
        data = self.payload
        if rng:
            if n_range > 1:
                with self.lock:
                    self.__class__.forbidden += 1
                self.send_response(403)
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            part = rng[6:].split("-")
            start = int(part[0] or 0)
            end = int(part[1]) if len(part) > 1 and part[1] else len(data) - 1
            end = min(end, len(data) - 1)
            chunk = data[start : end + 1]
            self.send_response(206)
            self.send_header("Content-Range", f"bytes {start}-{start + len(chunk) - 1}/{len(data)}")
            self.send_header("Content-Length", str(len(chunk)))
            self.end_headers()
            self.wfile.write(chunk)
            return
        self.send_response(200)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        for i in range(0, len(data), 65536):
            self.wfile.write(data[i : i + 65536])
            self.wfile.flush()
            time.sleep(0.005)


def http_get_raw(port: int, path: str, extra_headers: dict | None = None, timeout: float = 30.0):
    """Minimal raw HTTP/1.1 client (like foobar2000) returning status/headers/body."""
    lines = [f"GET {path} HTTP/1.1", "Host: 127.0.0.1", "Connection: close"]
    for k, v in (extra_headers or {}).items():
        lines.append(f"{k}: {v}")
    req = ("\r\n".join(lines) + "\r\n\r\n").encode("ascii")
    s = socket.create_connection(("127.0.0.1", port), timeout=timeout)
    s.sendall(req)
    buf = b""
    s.settimeout(timeout)
    try:
        while True:
            chunk = s.recv(65536)
            if not chunk:
                break
            buf += chunk
    finally:
        s.close()
    head, sep, body = buf.partition(b"\r\n\r\n")
    head_lines = head.split(b"\r\n") if head else []
    status = 0
    if head_lines:
        parts = head_lines[0].decode("latin1").split()
        if len(parts) >= 2 and parts[1].isdigit():
            status = int(parts[1])
    headers = {}
    for line in head_lines[1:]:
        if b":" in line:
            k, v = line.split(b":", 1)
            headers[k.decode("latin1").strip().lower()] = v.decode("latin1").strip()
    return {"status": status, "headers": headers, "body": body, "complete_headers": bool(sep), "raw_head": head}


def _read_keepalive_response(s: socket.socket, buf: bytes):
    while b"\r\n\r\n" not in buf:
        chunk = s.recv(65536)
        if not chunk:
            raise AssertionError("connection closed before headers: %r" % buf[:200])
        buf += chunk
    head, _, rest = buf.partition(b"\r\n\r\n")
    lines = head.split(b"\r\n")
    headers = {}
    for line in lines[1:]:
        if b":" in line:
            k, v = line.split(b":", 1)
            headers[k.decode("latin1").strip().lower()] = v.decode("latin1").strip()
    n = int(headers.get("content-length", "-1"))
    assert n >= 0, ("keep-alive response needs Content-Length", headers)
    while len(rest) < n:
        chunk = s.recv(65536)
        if not chunk:
            raise AssertionError("connection closed mid-body")
        rest += chunk
    return lines[0].decode("latin1"), headers, rest[:n], rest[n:]


def http_get_keepalive(port: int, path: str, ranges: list[str], timeout: float = 30.0):
    """Send several GETs on one persistent connection, as foobar2000 does when seeking."""
    s = socket.create_connection(("127.0.0.1", port), timeout=timeout)
    out = []
    buf = b""
    try:
        for rng in ranges:
            s.sendall(f"GET {path} HTTP/1.1\r\nHost: 127.0.0.1\r\nRange: {rng}\r\n\r\n".encode("ascii"))
            status_line, headers, body, buf = _read_keepalive_response(s, buf)
            out.append({"status_line": status_line, "headers": headers, "body": body})
    finally:
        s.close()
    return out


def proxy_status(port: int, tok: str, sid: str) -> dict:
    return json.loads(
        urlreq.urlopen(
            urlreq.Request(
                f"http://127.0.0.1:{port}/status?id={sid}",
                headers={"X-AMV-Token": tok},
            ),
            timeout=5,
        ).read()
    )


def start_proxy(tmp: str) -> tuple[subprocess.Popen, int, str]:
    port = free_port()
    tok = "testtok"
    env = os.environ.copy()
    env["AMV_STREAM_TOKEN"] = tok
    env["AMV_STREAM_INFO"] = os.path.join(tmp, "info.json")
    p = subprocess.Popen(
        [sys.executable, PROXY, "--port", str(port), "--token", tok, "--idle", "3600"],
        env=env,
        stderr=subprocess.DEVNULL,
    )
    for _ in range(80):
        time.sleep(0.05)
        try:
            urlreq.urlopen(
                urlreq.Request(
                    f"http://127.0.0.1:{port}/health",
                    headers={"X-AMV-Token": tok},
                ),
                timeout=1,
            )
            return p, port, tok
        except Exception:
            pass
    p.kill()
    raise RuntimeError("proxy failed to start")


def register(port: int, tok: str, desc: dict) -> dict:
    reg = os.path.join(tempfile.gettempdir(), f"amv-reg-{desc['id']}.json")
    with open(reg, "w", encoding="utf-8") as f:
        json.dump(desc, f)
    url = f"http://127.0.0.1:{port}/register?path={reg}"
    r = urlreq.urlopen(urlreq.Request(url, headers={"X-AMV-Token": tok}), timeout=5)
    return json.loads(r.read().decode())


def fetch_range(stream_url: str, tok: str, start: int, end: int) -> bytes:
    req = urlreq.Request(
        stream_url,
        headers={"X-AMV-Token": tok, "Range": f"bytes={start}-{end}"},
    )
    r = urlreq.urlopen(req, timeout=30)
    return r.read()


def wait_status(port: int, tok: str, sid: str, pred, timeout: float = 20.0) -> dict:
    deadline = time.time() + timeout
    st = {}
    while time.time() < deadline:
        st = proxy_status(port, tok, sid)
        if pred(st):
            return st
        time.sleep(0.05)
    return st


def run_regression_cases(tmp: str) -> None:
    # 1) Unknown total (0) + explicit byte range: valid 206 with "/*", no TypeError/truncated headers.
    NoLengthHandler.payload = WAV_BODY
    _, up = start_handler(NoLengthHandler)
    proxy_p, port, tok = start_proxy(tmp)
    try:
        cache = os.path.join(tmp, "nolen.mp4")
        desc = {
            "id": "nolen",
            "sourceType": "http",
            "url": f"http://127.0.0.1:{up}/v.mp4",
            "headers": {},
            "cachePath": cache,
            "filename": "v.mp4",
            "contentLength": 0,
            "ext": "mp4",
        }
        res = register(port, tok, desc)
        r = http_get_raw(port, res["streamUrl"].split(str(port), 1)[1], {"Range": "bytes=0-1023"})
        assert r["status"] == 206, r
        assert r["complete_headers"], r["raw_head"]
        assert r["headers"].get("content-range") == "bytes 0-1023/*", r["headers"]
        assert r["headers"].get("content-length") == "1024", r["headers"]
        assert r["body"][:1024] == WAV_BODY[:1024], len(r["body"])
        assert len(r["body"]) == 1024, len(r["body"])
        # Unknown length without Range: body ends at connection close, so it must say so.
        r = http_get_raw(port, res["streamUrl"].split(str(port), 1)[1])
        assert r["complete_headers"], r["raw_head"]
        if "content-length" not in r["headers"]:
            assert r["headers"].get("connection", "").lower() == "close", r["headers"]
    finally:
        proxy_p.kill()
        proxy_p.wait(timeout=5)

    # 2) Suffix range bytes=-N returns the exact last N bytes with valid 206 Content-Range.
    _, up = start_upstream(WAV_BODY)
    proxy_p, port, tok = start_proxy(tmp)
    try:
        cache = os.path.join(tmp, "suffix.wav")
        desc = {
            "id": "suffix",
            "sourceType": "http",
            "url": f"http://127.0.0.1:{up}/file.wav",
            "headers": {},
            "cachePath": cache,
            "filename": "test.wav",
            "contentLength": len(WAV_BODY),
        }
        res = register(port, tok, desc)
        path = res["streamUrl"].split(str(port), 1)[1]
        r = http_get_raw(port, path, {"Range": "bytes=-1024"})
        total = len(WAV_BODY)
        assert r["status"] == 206, r
        assert r["complete_headers"], r["raw_head"]
        assert r["headers"].get("content-range") == f"bytes {total - 1024}-{total - 1}/{total}", r["headers"]
        assert r["headers"].get("content-length") == "1024", r["headers"]
        assert r["body"] == WAV_BODY[-1024:], (len(r["body"]), r["body"][:64])
        # start >= total > 0 -> 416
        r416 = http_get_raw(port, path, {"Range": f"bytes={total}-{total + 100}"})
        assert r416["status"] == 416, r416
        # foobar2000 treats HTTP/1.0 streams as non-seekable: fragmented MP4 (YouTube m4a)
        # then stops after the first fragment with "eof". Streams must be HTTP/1.1 keep-alive.
        ka = http_get_keepalive(port, path, ["bytes=0-1023", "bytes=4000-4999", "bytes=-16"])
        assert all(x["status_line"].startswith("HTTP/1.1 206") for x in ka), [x["status_line"] for x in ka]
        assert ka[0]["body"] == WAV_BODY[:1024], len(ka[0]["body"])
        assert ka[1]["body"] == WAV_BODY[4000:5000], len(ka[1]["body"])
        assert ka[2]["body"] == WAV_BODY[-16:], ka[2]["body"]
    finally:
        proxy_p.kill()
        proxy_p.wait(timeout=5)

    # 3) job.total populated during wait_ready(): headers must use the real total.
    SlowRangeHandler.payload = WAV_BODY
    _, up = start_handler(SlowRangeHandler)
    proxy_p, port, tok = start_proxy(tmp)
    try:
        cache = os.path.join(tmp, "slow.wav")
        desc = {
            "id": "slowready",
            "sourceType": "http",
            "url": f"http://127.0.0.1:{up}/slow.wav",
            "headers": {},
            "cachePath": cache,
            "filename": "slow.wav",
            "contentLength": 0,
        }
        res = register(port, tok, desc)
        path = res["streamUrl"].split(str(port), 1)[1]
        r = http_get_raw(port, path, {"Range": "bytes=0-"})
        total = len(WAV_BODY)
        assert r["status"] == 206, r
        assert r["complete_headers"], r["raw_head"]
        assert r["headers"].get("content-range") == f"bytes 0-{total - 1}/{total}", r["headers"]
        assert r["headers"].get("content-length") == str(total), r["headers"]
        assert r["body"] == WAV_BODY, len(r["body"])
    finally:
        proxy_p.kill()
        proxy_p.wait(timeout=5)

    # 4) googlevideo-like upstream: 403 on 2nd chunked Range request; proxy must use one
    #    continuous GET with the custom headers, write progressively, and complete/cleanly serve.
    payload = WAV_BODY * 60
    GooglevideoLikeHandler.payload = payload
    GooglevideoLikeHandler.range_requests = []
    GooglevideoLikeHandler.seen_headers = []
    GooglevideoLikeHandler.forbidden = 0
    _, up = start_handler(GooglevideoLikeHandler)
    proxy_p, port, tok = start_proxy(tmp)
    try:
        cache = os.path.join(tmp, "yt.wav")
        desc = {
            "id": "ytstream",
            "sourceType": "http",
            "url": f"http://127.0.0.1:{up}/videoplayback",
            "headers": {"User-Agent": "MockYTAgent/1.0", "Referer": "https://www.youtube.com/", "Accept": "*/*"},
            "cachePath": cache,
            "filename": "yt.wav",
            "contentLength": 12345,  # wrong on purpose: upstream Content-Length is authoritative
        }
        res = register(port, tok, desc)
        path = res["streamUrl"].split(str(port), 1)[1]
        head = http_get_raw(port, path, {"Range": "bytes=0-1023"})
        assert head["status"] == 206, head
        assert head["complete_headers"], head["raw_head"]
        assert head["headers"].get("content-range") == f"bytes 0-1023/{len(payload)}", head["headers"]
        assert head["headers"].get("content-length") == "1024", head["headers"]
        assert head["body"] == payload[:1024], len(head["body"])
        tail = http_get_raw(port, path, {"Range": "bytes=-1024"})
        assert tail["status"] == 206, tail
        assert tail["headers"].get("content-range") == f"bytes {len(payload) - 1024}-{len(payload) - 1}/{len(payload)}", tail["headers"]
        assert tail["headers"].get("content-length") == "1024", tail["headers"]
        assert tail["body"] == payload[-1024:], len(tail["body"])
        st = wait_status(port, tok, "ytstream", lambda s: s.get("complete") or s.get("error"))
        assert st.get("complete") and not st.get("error"), st
        assert st.get("percent") == 100 and st.get("total") == len(payload), st
        with open(cache, "rb") as f:
            assert f.read() == payload
        assert GooglevideoLikeHandler.forbidden == 0, GooglevideoLikeHandler.forbidden
        assert GooglevideoLikeHandler.range_requests == [], GooglevideoLikeHandler.range_requests
        assert GooglevideoLikeHandler.seen_headers, "upstream never called"
        h0 = GooglevideoLikeHandler.seen_headers[0]
        assert h0.get("User-Agent") == "MockYTAgent/1.0" and h0.get("Referer") == "https://www.youtube.com/", h0
    finally:
        proxy_p.kill()
        proxy_p.wait(timeout=5)


def main() -> int:
    tmp = tempfile.mkdtemp(prefix="amvstrtest-")
    try:
        _, up_port = start_upstream(WAV_BODY)
        proxy_p, pr_port, tok = start_proxy(tmp)
        cache = os.path.join(tmp, "out.wav")
        desc = {
            "id": "t1",
            "sourceType": "http",
            "url": f"http://127.0.0.1:{up_port}/file.wav",
            "headers": {},
            "cachePath": cache,
            "filename": "test.wav",
            "contentLength": len(WAV_BODY),
        }
        t0 = time.time()
        res = register(pr_port, tok, desc)
        assert res.get("streamUrl"), res
        first = fetch_range(res["streamUrl"], tok, 0, 1023)
        # foobar2000 opens the stream URL itself and cannot send X-AMV-Token
        rq = urlreq.Request(res["streamUrl"], headers={"Range": "bytes=0-1023"})
        with urlreq.urlopen(rq, timeout=10) as rr:
            assert rr.status == 206, rr.status
            assert len(rr.read()) == 1024
        # /ping tells the skin whether the proxy on this port is ours (knows the token)
        base = f"http://127.0.0.1:{pr_port}"
        with urlreq.urlopen(urlreq.Request(base + "/ping", headers={"X-AMV-Token": tok}), timeout=5) as rr:
            assert b"stream-proxy" in rr.read()
        try:
            urlreq.urlopen(base + "/ping", timeout=5)
            raise AssertionError("/ping without token must be 403")
        except urlreq.HTTPError as e:
            assert e.code == 403, e.code
        assert len(first) == 1024, len(first)
        assert time.time() - t0 < 0.5, "first bytes too slow"

        seek = fetch_range(res["streamUrl"], tok, 4000, 4999)
        assert len(seek) == 1000

        for _ in range(200):
            if os.path.isfile(cache) and os.path.getsize(cache) == len(WAV_BODY):
                break
            time.sleep(0.05)
        assert os.path.isfile(cache)
        with open(cache, "rb") as f:
            assert f.read() == WAV_BODY

        t1 = time.time()
        allb = fetch_range(res["streamUrl"], tok, 0, len(WAV_BODY) - 1)
        assert len(allb) == len(WAV_BODY)
        assert time.time() - t1 < 0.25

        st = json.loads(
            urlreq.urlopen(
                urlreq.Request(
                    f"http://127.0.0.1:{pr_port}/status?id=t1",
                    headers={"X-AMV-Token": tok},
                )
            ).read()
        )
        assert st.get("ok") and st.get("complete")
        proxy_p.kill()

        # Unknown contentLength (e.g. yt-dlp filesize_approx-only): infer exact total from
        # upstream Content-Range so the proxy streams the whole file instead of truncating at CHUNK.
        big_payload = WAV_BODY * 60
        _, big_up = start_upstream(big_payload)
        proxy_p, pr_port, tok = start_proxy(tmp)
        b_cache = os.path.join(tmp, "big-out.wav")
        b_desc = {
            "id": "bignolen",
            "sourceType": "http",
            "url": f"http://127.0.0.1:{big_up}/big.wav",
            "headers": {},
            "cachePath": b_cache,
            "filename": "big.wav",
            "contentLength": 0,
        }
        b_res = register(pr_port, tok, b_desc)
        first = fetch_range(b_res["streamUrl"], tok, 0, 1023)
        assert len(first) == 1024, len(first)
        for _ in range(300):
            if os.path.isfile(b_cache) and os.path.getsize(b_cache) == len(big_payload):
                break
            time.sleep(0.05)
        assert os.path.isfile(b_cache), "cache file missing"
        assert os.path.getsize(b_cache) == len(big_payload), (os.path.getsize(b_cache), len(big_payload))
        with open(b_cache, "rb") as f:
            assert f.read() == big_payload
        bst = json.loads(
            urlreq.urlopen(
                urlreq.Request(
                    f"http://127.0.0.1:{pr_port}/status?id=bignolen",
                    headers={"X-AMV-Token": tok},
                )
            ).read()
        )
        assert bst.get("complete") and bst.get("total") == len(big_payload), bst
        proxy_p.kill()

        # Stored ZIP entry over HTTP range window
        zip_blob, data_start = make_stored_zip(WAV_BODY)
        _, zip_up = start_upstream(zip_blob)
        proxy_p, pr_port, tok = start_proxy(tmp)
        zcache = os.path.join(tmp, "zout.wav")
        zdesc = {
            "id": "zstored",
            "sourceType": "http",
            "url": f"http://127.0.0.1:{zip_up}/a.zip",
            "rangeOffset": data_start,
            "cachePath": zcache,
            "filename": "z.wav",
            "contentLength": len(WAV_BODY),
        }
        zres = register(pr_port, tok, zdesc)
        zb = fetch_range(zres["streamUrl"], tok, 0, 1023)
        assert len(zb) == 1024
        zseek = fetch_range(zres["streamUrl"], tok, 7000, min(7999, len(WAV_BODY) - 1))
        assert len(zseek) > 0
        for _ in range(200):
            if os.path.isfile(zcache) and os.path.getsize(zcache) == len(WAV_BODY):
                break
            time.sleep(0.05)
        assert os.path.getsize(zcache) == len(WAV_BODY)
        proxy_p.kill()

        # Deflate ZIP entry
        dz, dstart, clen = make_deflate_zip(WAV_BODY)
        _, dup = start_upstream(dz)
        proxy_p, pr_port, tok = start_proxy(tmp)
        dcache = os.path.join(tmp, "dout.wav")
        ddesc = {
            "id": "zdefl",
            "sourceType": "http_zip",
            "url": f"http://127.0.0.1:{dup}/a.zip",
            "rangeOffset": dstart,
            "compressedSize": clen,
            "uncompressedSize": len(WAV_BODY),
            "compressType": 8,
            "cachePath": dcache,
            "filename": "d.wav",
            "contentLength": len(WAV_BODY),
        }
        dres = register(pr_port, tok, ddesc)
        db = fetch_range(dres["streamUrl"], tok, 0, 2047)
        assert len(db) == 2048
        for _ in range(300):
            if os.path.isfile(dcache) and os.path.getsize(dcache) == len(WAV_BODY):
                break
            time.sleep(0.05)
        with open(dcache, "rb") as f:
            assert f.read() == WAV_BODY
        proxy_p.kill()

        run_regression_cases(tmp)

        subprocess.run([sys.executable, "-m", "py_compile", PROXY], check=True)
        print("OK: progressive stream, range seek, stored/deflate zip, disk cache, status/health")
        return 0
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())