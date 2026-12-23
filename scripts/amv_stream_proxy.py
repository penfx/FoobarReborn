#!/usr/bin/env python3
"""AMV progressive streaming proxy (stdlib only). Serves partial cache + upstream Range."""
from __future__ import annotations

import argparse
import json
import os
import re
import struct
import sys
import threading
import time
import zlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib import error as urlerr
from urllib import parse as urlparse
from urllib import request as urlreq

CHUNK = 262144
IDLE_SEC_DEFAULT = 1800
AUDIO_CT = {
    "flac": "audio/flac",
    "wav": "audio/wav",
    "wave": "audio/wav",
    "mp3": "audio/mpeg",
    "m4a": "audio/mp4",
    "mp4": "audio/mp4",
    "ogg": "audio/ogg",
    "oga": "audio/ogg",
    "opus": "audio/opus",
    "aif": "audio/aiff",
    "aiff": "audio/aiff",
}


def _gd_download_url(fid, rk):
    q = {"id": fid, "export": "download", "confirm": "t"}
    if rk:
        q["resourcekey"] = rk
    return "https://drive.usercontent.google.com/download?" + urlparse.urlencode(q)


def _gd_headers(fid, rk):
    h = {
        "User-Agent": "AppleMusicVinyl/1.0 (foobar2000)",
        "Accept": "*/*",
    }
    if rk:
        h["Cookie"] = "resourcekey=" + rk
    return h


def _http_read(url, headers=None, range_header=None, timeout=45):
    h = dict(headers or {})
    if range_header:
        h["Range"] = range_header
    req = urlreq.Request(url, headers=h)
    try:
        resp = urlreq.urlopen(req, timeout=timeout)
    except urlerr.HTTPError as e:
        body = b""
        try:
            body = e.read(65536)
        except Exception:
            pass
        raise RuntimeError("http " + str(e.code) + " " + body[:200].decode("utf-8", "replace")) from e
    except Exception as e:
        raise RuntimeError("network") from e
    return resp


def _gd_open(fid, rk, range_header=None, timeout=45):
    url = _gd_download_url(fid, rk)
    for _ in range(3):
        h = _gd_headers(fid, rk)
        if range_header:
            h["Range"] = range_header
        try:
            resp = urlreq.urlopen(urlreq.Request(url, headers=h), timeout=timeout)
        except urlerr.HTTPError as e:
            if e.code in (401, 403, 404):
                raise RuntimeError("gdrive " + str(e.code)) from e
            continue
        except Exception as e:
            raise RuntimeError("gdrive network") from e
        return resp
    raise RuntimeError("gdrive fail")


class StreamJob:
    def __init__(self, desc):
        self.id = str(desc["id"])
        self.source = str(desc.get("sourceType") or "http")
        self.url = str(desc.get("url") or "")
        self.headers = desc.get("headers") if isinstance(desc.get("headers"), dict) else {}
        self.cache_path = str(desc.get("cachePath") or "")
        self.part_path = self.cache_path + ".part" if self.cache_path else ""
        self.total = int(desc.get("contentLength") or desc.get("uncompressedSize") or desc.get("size") or 0)
        self.filename = str(desc.get("filename") or "audio.flac")
        self.complete = False
        self.error = ""
        self.lock = threading.Condition()
        self.avail = 0
        self._stop = False
        self._thread = None
        self._prio = threading.Event()
        self._prio_range = None
        # gdrive zip
        self.gdrive_id = str(desc.get("gdriveId") or "")
        self.resource_key = str(desc.get("resourceKey") or "")
        self.zip_offset = int(desc.get("entryOffset") or desc.get("offset") or 0)
        self.comp_size = int(desc.get("compressedSize") or desc.get("compSize") or 0)
        self.method = int(desc.get("compressType") if desc.get("compressType") is not None else desc.get("method") or 0)
        self.archive_size = int(desc.get("archiveSize") or 0)
        self.range_offset = int(desc.get("rangeOffset") or desc.get("dataOffset") or 0)
        self._gd_data_start = 0

    def _ensure_dir(self):
        if self.cache_path:
            os.makedirs(os.path.dirname(self.cache_path) or ".", exist_ok=True)

    def _mark_avail(self, n):
        if n > self.avail:
            self.avail = n
        with self.lock:
            self.lock.notify_all()

    def _wait_range(self, start, length):
        need = start + length
        if self.total > 0:
            need = min(need, self.total)
        with self.lock:
            while not self._stop and not self.error:
                if self.complete:
                    break
                if self.avail >= need:
                    break
                self.lock.wait(timeout=0.25)
            if self._stop:
                raise InterruptedError()
            if self.error:
                raise RuntimeError(self.error)

    def status(self):
        got = self.avail
        if self.complete and self.cache_path and os.path.isfile(self.cache_path):
            got = os.path.getsize(self.cache_path)
        total = self.total or got
        pct = int(min(100, (got * 100) // total)) if total > 0 else 0
        return {
            "id": self.id,
            "buffered": got,
            "total": total,
            "percent": 100 if self.complete else pct,
            "complete": self.complete,
            "error": self.error,
        }

    def start(self):
        if self.cache_path and os.path.isfile(self.cache_path) and os.path.getsize(self.cache_path) > 0:
            self.total = self.total or os.path.getsize(self.cache_path)
            self.complete = True
            self.avail = self.total
            return
        if self._thread and self._thread.is_alive():
            return
        self._ensure_dir()
        self._thread = threading.Thread(target=self._run, name="stream-" + self.id, daemon=True)
        self._thread.start()

    def stop(self):
        self._stop = True
        with self.lock:
            self.lock.notify_all()

    def read(self, start, length):
        if self.complete and self.cache_path and os.path.isfile(self.cache_path):
            with open(self.cache_path, "rb") as f:
                f.seek(start)
                return f.read(length)
        self._wait_range(start, length)
        deadline = time.time() + 120
        while time.time() < deadline:
            if self.complete and self.cache_path and os.path.isfile(self.cache_path):
                with open(self.cache_path, "rb") as f:
                    f.seek(start)
                    got = f.read(length)
                if len(got) >= length or self.complete:
                    return got
            if self.part_path and os.path.isfile(self.part_path):
                with open(self.part_path, "rb") as f:
                    f.seek(start)
                    got = f.read(length)
                if len(got) >= length:
                    return got
                if self.complete:
                    return got
            if self.error:
                raise RuntimeError(self.error)
            time.sleep(0.05)
        return b""

    def _finalize(self):
        if not self.part_path or not self.cache_path:
            self.complete = True
            self._mark_avail(self.avail)
            return
        try:
            if os.path.isfile(self.part_path):
                os.replace(self.part_path, self.cache_path)
            self.complete = True
            if os.path.isfile(self.cache_path):
                self.total = os.path.getsize(self.cache_path)
                self.avail = self.total
        except Exception as e:
            self.error = str(e)
        self._mark_avail(self.avail)

    def _run_http(self):
        part = self.part_path
        mode = "ab" if os.path.isfile(part) else "wb"
        pos = os.path.getsize(part) if os.path.isfile(part) else 0
        self._mark_avail(pos)
        headers = dict(self.headers)
        while not self._stop:
            if self._prio.is_set() and self._prio_range:
                pr = self._prio_range
                self._prio.clear()
                self._prio_range = None
                try:
                    self._fetch_range_http(pr[0], pr[1], hole=True)
                except Exception as e:
                    self.error = str(e)
                    break
                continue
            if self.total > 0 and pos >= self.total:
                break
            rh = "bytes=%d-%d" % (self.range_offset + pos, self.range_offset + pos + CHUNK - 1)
            try:
                resp = _http_read(self.url, headers, rh)
            except Exception as e:
                self.error = str(e)
                break
            with open(part, mode) as out:
                while not self._stop:
                    chunk = resp.read(CHUNK)
                    if not chunk:
                        break
                    if self.total > 0 and pos + len(chunk) > self.total:
                        chunk = chunk[: self.total - pos]
                    if chunk:
                        out.write(chunk)
                        pos += len(chunk)
                        self._mark_avail(pos)
                    if self.total > 0 and pos >= self.total:
                        break
            try:
                resp.close()
            except Exception:
                pass
            mode = "ab"
            if self.total > 0 and pos >= self.total:
                break
            cl = self.total
            if cl <= 0:
                break
        if not self.error:
            self._finalize()

    def _fetch_range_http(self, start, end, hole=False):
        if not self.part_path:
            return
        os.makedirs(os.path.dirname(self.part_path) or ".", exist_ok=True)
        if not hole:
            with open(self.part_path, "r+b" if os.path.isfile(self.part_path) else "wb") as out:
                pass
        rh = "bytes=%d-%d" % (self.range_offset + start, self.range_offset + end)
        resp = _http_read(self.url, self.headers, rh)
        data = resp.read()
        resp.close()
        with open(self.part_path, "r+b") as out:
            out.seek(start)
            out.write(data)
            endp = start + len(data)
            if endp > self.avail:
                self._mark_avail(endp)

    def _run_gdrive_stored_zip(self):
        fid, rk = self.gdrive_id, self.resource_key
        hdr, _ = self._gd_read_range(fid, rk, self.zip_offset, self.zip_offset + 29)
        if not hdr or len(hdr) < 30 or hdr[:4] != b"PK\x03\x04":
            self.error = "zip header"
            return
        nl, el = struct.unpack("<HH", hdr[26:30])
        data_start = self.zip_offset + 30 + nl + el
        self._gd_data_start = data_start
        uncomp = self.total or self.comp_size
        self.total = uncomp
        self.url = ""  # use gdrive reader
        part = self.part_path
        pos = os.path.getsize(part) if os.path.isfile(part) else 0
        self._mark_avail(pos)
        while not self._stop and (uncomp <= 0 or pos < uncomp):
            if self._prio.is_set() and self._prio_range:
                pr = self._prio_range
                self._prio.clear()
                self._prio_range = None
                self._gd_fetch_file_range(data_start + pr[0], data_start + pr[1], pr[0])
                pos = os.path.getsize(part) if os.path.isfile(part) else pos
                continue
            end_b = min(pos + CHUNK - 1, uncomp - 1) if uncomp > 0 else pos + CHUNK - 1
            self._gd_fetch_file_range(data_start + pos, data_start + end_b, pos)
            pos = os.path.getsize(part)
            self._mark_avail(pos)
        if not self.error:
            self._finalize()

    def _gd_read_range(self, fid, rk, start, end):
        rh = "bytes=%d-%d" % (start, end)
        resp = _gd_open(fid, rk, rh)
        data = resp.read()
        resp.close()
        return data, None

    def _gd_fetch_file_range(self, gstart, gend, file_pos):
        fid, rk = self.gdrive_id, self.resource_key
        rh = "bytes=%d-%d" % (gstart, gend)
        resp = _gd_open(fid, rk, rh)
        data = resp.read()
        resp.close()
        part = self.part_path
        with open(part, "r+b" if os.path.isfile(part) else "wb") as out:
            if not os.path.isfile(part):
                out.seek(0)
            out.seek(file_pos)
            out.write(data)
            if file_pos + len(data) > self.avail:
                self._mark_avail(file_pos + len(data))

    def _run_http_deflate_zip(self):
        part = self.part_path
        pos = os.path.getsize(part) if os.path.isfile(part) else 0
        self._mark_avail(pos)
        comp_end = self.range_offset + (self.comp_size or 0) - 1 if self.comp_size > 0 else self.range_offset + CHUNK * 64
        resp = _http_read(self.url, self.headers, "bytes=%d-%d" % (self.range_offset, comp_end))
        dec = zlib.decompressobj(-15)
        written = pos
        with open(part, "r+b" if os.path.isfile(part) else "wb") as out:
            if pos > 0:
                out.seek(pos)
            while not self._stop:
                chunk = resp.read(CHUNK)
                if not chunk:
                    break
                plain = dec.decompress(chunk)
                if plain:
                    out.write(plain)
                    written += len(plain)
                    self._mark_avail(written)
            tail = dec.flush()
            if tail:
                out.write(tail)
                written += len(tail)
                self._mark_avail(written)
        resp.close()
        if not self.error:
            self._finalize()

    def _run_gdrive_deflate_zip(self):
        fid, rk = self.gdrive_id, self.resource_key
        hdr, _ = self._gd_read_range(fid, rk, self.zip_offset, self.zip_offset + 29)
        if not hdr or hdr[:4] != b"PK\x03\x04":
            self.error = "zip header"
            return
        nl, el = struct.unpack("<HH", hdr[26:30])
        data_start = self.zip_offset + 30 + nl + el
        uncomp = int(self.total or 0)
        part = self.part_path
        pos = os.path.getsize(part) if os.path.isfile(part) else 0
        self._mark_avail(pos)
        dec = zlib.decompressobj(-15)
        gpos = 0
        rh_end = data_start + self.comp_size - 1 if self.comp_size > 0 else data_start
        resp = _gd_open(fid, rk, "bytes=%d-%d" % (data_start, rh_end))
        written = pos
        crc = 0
        with open(part, "r+b" if os.path.isfile(part) else "wb") as out:
            if pos > 0:
                out.seek(pos)
            while not self._stop:
                chunk = resp.read(CHUNK)
                if not chunk:
                    break
                plain = dec.decompress(chunk)
                if plain:
                    out.write(plain)
                    written += len(plain)
                    self._mark_avail(written)
            tail = dec.flush()
            if tail:
                out.write(tail)
                written += len(tail)
                self._mark_avail(written)
        resp.close()
        if not self.error:
            self._finalize()

    def _run_gdrive_file(self):
        fid, rk = self.gdrive_id, self.resource_key
        part = self.part_path
        pos = os.path.getsize(part) if os.path.isfile(part) else 0
        self._mark_avail(pos)
        while not self._stop:
            if self.total > 0 and pos >= self.total:
                break
            rh = "bytes=%d-%d" % (pos, pos + CHUNK - 1)
            try:
                resp = _gd_open(fid, rk, rh)
            except Exception as e:
                self.error = str(e)
                break
            with open(part, "ab" if os.path.isfile(part) else "wb") as out:
                while not self._stop:
                    chunk = resp.read(CHUNK)
                    if not chunk:
                        break
                    out.write(chunk)
                    pos += len(chunk)
                    self._mark_avail(pos)
            resp.close()
            if self.total > 0 and pos >= self.total:
                break
        if not self.error:
            self._finalize()

    def _run(self):
        try:
            st = self.source
            if self.cache_path and os.path.isfile(self.cache_path) and os.path.getsize(self.cache_path) > 0:
                self.complete = True
                self.total = self.total or os.path.getsize(self.cache_path)
                self.avail = self.total
                return
            if st in ("http", "transfer_zip", "http_zip") and self.url:
                if st == "http_zip" and self.method == 8:
                    self._run_http_deflate_zip()
                else:
                    self._run_http()
            elif st == "gdrive":
                self._run_gdrive_file()
            elif st == "gdrive_zip":
                if self.method == 0:
                    self._run_gdrive_stored_zip()
                elif self.method == 8:
                    self._run_gdrive_deflate_zip()
                else:
                    self.error = "zip method " + str(self.method)
            else:
                self.error = "unknown source " + st
        except Exception as e:
            self.error = str(e)
            with self.lock:
                self.lock.notify_all()

    def request_range_priority(self, start, end):
        end = min(end, self.total - 1) if self.total > 0 else end
        if self.avail >= end + 1:
            return
        self._prio_range = (start, end)
        self._prio.set()


class ProxyState:
    def __init__(self, token, idle_sec):
        self.token = token
        self.idle_sec = idle_sec
        self.last_req = time.time()
        self.jobs = {}
        self.lock = threading.Lock()

    def touch(self):
        self.last_req = time.time()

    def get_job(self, sid):
        with self.lock:
            return self.jobs.get(sid)

    def add_job(self, job):
        with self.lock:
            self.jobs[job.id] = job
        job.start()

    def idle_watch(self):
        while True:
            time.sleep(30)
            if time.time() - self.last_req > self.idle_sec:
                os._exit(0)


STATE = None


class Handler(BaseHTTPRequestHandler):
    server_version = "AMVStream/1"

    def log_message(self, fmt, *args):
        pass

    def _auth(self):
        path = self.path.split("?")[0]
        if path == "/health":
            return True
        # foobar2000 opens /stream/... itself and cannot send X-AMV-Token.
        # The proxy only binds 127.0.0.1 and stream ids are unguessable, so allow it.
        if path.startswith("/stream/"):
            return True
        got = self.headers.get("X-AMV-Token") or self.headers.get("x-amv-token") or ""
        return got == STATE.token

    def _json(self, code, obj):
        body = json.dumps(obj, ensure_ascii=True).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        STATE.touch()
        if not self._auth():
            self.send_error(403)
            return
        path, _, qs = self.path.partition("?")
        q = urlparse.parse_qs(qs)
        if path == "/health":
            self._json(200, {"ok": True, "jobs": len(STATE.jobs)})
            return
        if path == "/ping":
            # authenticated liveness probe: 200 only when the caller knows our token
            self._json(200, {"ok": True, "amv": "stream-proxy"})
            return
        if path == "/register":
            fp = (q.get("path") or [""])[0]
            try:
                fp = urlparse.unquote(fp)
            except Exception:
                pass
            if not fp or not os.path.isfile(fp):
                self._json(400, {"ok": False, "error": "missing path"})
                return
            try:
                with open(fp, "r", encoding="utf-8") as f:
                    desc = json.load(f)
            except Exception:
                self._json(400, {"ok": False, "error": "bad json"})
                return
            self._register_job(desc)
            return
        if path == "/status":
            sid = (q.get("id") or [""])[0]
            job = STATE.get_job(sid)
            if not job:
                self._json(404, {"ok": False, "error": "not found"})
                return
            self._json(200, {"ok": True, **job.status()})
            return
        m = re.match(r"^/stream/([^/]+)/(.+)$", path)
        if not m:
            self.send_error(404)
            return
        sid, fname = m.group(1), m.group(2)
        job = STATE.get_job(sid)
        if not job:
            self.send_error(404)
            return
        ext = fname.rsplit(".", 1)[-1].lower() if "." in fname else "bin"
        ct = AUDIO_CT.get(ext, "application/octet-stream")
        total = job.total
        if job.complete and job.cache_path and os.path.isfile(job.cache_path):
            total = os.path.getsize(job.cache_path)
        rng = self.headers.get("Range") or self.headers.get("range")
        start, end = 0, total - 1 if total > 0 else CHUNK * 64
        if rng and rng.startswith("bytes="):
            part = rng[6:].split("-")
            try:
                start = int(part[0]) if part[0] else 0
                end = int(part[1]) if len(part) > 1 and part[1] else (total - 1 if total > 0 else start + CHUNK - 1)
            except Exception:
                pass
        if total > 0:
            end = min(end, total - 1)
        length = end - start + 1
        if job.avail < end + 1 and not job.complete:
            job.request_range_priority(start, end)
        try:
            data = job.read(start, length)
        except Exception:
            self.send_error(503)
            return
        if rng:
            self.send_response(206)
            self.send_header("Content-Range", "bytes %d-%d/%d" % (start, start + len(data) - 1, total if total > 0 else "*"))
        else:
            self.send_response(200)
        self.send_header("Accept-Ranges", "bytes")
        if total > 0:
            self.send_header("Content-Length", str(len(data)))
        self.send_header("Content-Type", ct)
        self.end_headers()
        self.wfile.write(data)

    def _register_job(self, desc):
        sid = str(desc.get("id") or ("s" + str(int(time.time() * 1000))))
        desc["id"] = sid
        if desc.get("cachePath") and os.path.isfile(desc["cachePath"]) and os.path.getsize(desc["cachePath"]) > 0:
            self._json(
                200,
                {
                    "ok": True,
                    "id": sid,
                    "cached": True,
                    "cachePath": desc["cachePath"],
                    "streamUrl": None,
                },
            )
            return
        job = StreamJob(desc)
        STATE.add_job(job)
        fn = re.sub(r"[^\w.\-]+", "_", str(desc.get("filename") or "track.flac"))
        if "." not in fn:
            fn += ".flac"
        stream_url = "http://127.0.0.1:%d/stream/%s/%s" % (self.server.server_port, sid, fn)
        self._json(200, {"ok": True, "id": sid, "streamUrl": stream_url, "cached": False})

    def do_POST(self):
        STATE.touch()
        if not self._auth():
            self.send_error(403)
            return
        if self.path != "/register":
            self.send_error(404)
            return
        n = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(n) if n > 0 else b"{}"
        try:
            desc = json.loads(raw.decode("utf-8"))
        except Exception:
            self._json(400, {"ok": False, "error": "bad json"})
            return
        self._register_job(desc)


def pick_port(preferred):
    import socket

    for port in [preferred] + list(range(preferred + 1, preferred + 8)):
        try:
            s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
            s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            s.bind(("127.0.0.1", port))
            s.close()
            return port
        except OSError:
            continue
    return preferred


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=43821)
    ap.add_argument("--token", default="")
    ap.add_argument("--idle", type=int, default=IDLE_SEC_DEFAULT)
    args = ap.parse_args()
    token = args.token or os.environ.get("AMV_STREAM_TOKEN") or str(os.getpid())
    port = pick_port(args.port)
    global STATE
    STATE = ProxyState(token, args.idle)
    threading.Thread(target=STATE.idle_watch, name="idle", daemon=True).start()
    httpd = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    info_path = os.environ.get("AMV_STREAM_INFO")
    if info_path:
        try:
            with open(info_path, "w", encoding="utf-8") as w:
                json.dump({"port": port, "token": token, "pid": os.getpid()}, w)
        except Exception:
            pass
    sys.stderr.write("amv-stream-proxy listening on %d\n" % port)
    sys.stderr.flush()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()