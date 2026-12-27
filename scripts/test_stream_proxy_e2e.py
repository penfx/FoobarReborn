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

        subprocess.run([sys.executable, "-m", "py_compile", PROXY], check=True)
        print("OK: progressive stream, range seek, stored/deflate zip, disk cache, status/health")
        return 0
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())