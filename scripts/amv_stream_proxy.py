#!/usr/bin/env python3
"""AMV progressive streaming proxy (stdlib only). Serves partial cache + upstream Range."""
from __future__ import annotations

import argparse
import base64
import json
import os
import re
import struct
import subprocess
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
PROXY_VERSION = 4
TRANSFER_MAX_ATTEMPTS = 4
TRANSFER_RETRY_DELAYS = (1.0, 2.0, 4.0)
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
    "dsf": "audio/x-dsf",
    "dff": "audio/x-dff",
    "dsd": "audio/x-dsd",
    "iso": "application/x-iso9660-image",
}

# Minimal pure-Python AES-128 CTR fallback (only used when openssl is not available).
_SBOX = bytes.fromhex(
    "637c777bf26b6fc53001672bfed7ab76ca82c97dfa5947f0add4a2af9ca472c0"
    "b7fd9326363ff7cc34a5e5f171d8311504c723c31896059a071280e2eb27b275"
    "09832c1a1b6e5aa0523bd6b329e32f8453d100ed20fcb15b6acbbe394a4c58cf"
    "d0efaafb434d338545f9027f503c9fa851a3408f929d38f5bcb6da2110fff3d2"
    "cd0c13ec5f974417c4a77e3d645d197360814fdc222a908846eeb814de5e0bdb"
    "e0323a0a4906245cc2d3ac629195e479e7c8376d8dd54ea96c56f4ea657aae08"
    "ba78252e1ca6b4c6e8dd741f4bbd8b8a703eb5664803f60e613557b986c11d9e"
    "e1f8981169d98e949b1e87e9ce5528df8ca1890dbfe6426841992d0fb054bb16"
)
_RCON = (0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40, 0x80, 0x1B, 0x36)


def _aes_xtime(a):
    return (((a << 1) ^ 0x1B) & 0xFF) if (a & 0x80) else (a << 1)


def _aes128_expand_key(key):
    w = [list(key[4 * i : 4 * i + 4]) for i in range(4)]
    for i in range(4, 44):
        t = list(w[i - 1])
        if i % 4 == 0:
            t = t[1:] + t[:1]
            t = [_SBOX[x] for x in t]
            t[0] ^= _RCON[i // 4 - 1]
        w.append([w[i - 4][j] ^ t[j] for j in range(4)])
    return [bytes(b for word in w[4 * r : 4 * r + 4] for b in word) for r in range(11)]


def _aes128_encrypt_block(block, rk):
    s = list(block)
    for i in range(16):
        s[i] ^= rk[0][i]
    for rnd in range(1, 11):
        s = [_SBOX[b] for b in s]
        s = [s[((c + r) % 4) * 4 + r] for c in range(4) for r in range(4)]
        if rnd < 10:
            for c in range(4):
                b = 4 * c
                a0, a1, a2, a3 = s[b], s[b + 1], s[b + 2], s[b + 3]
                t = a0 ^ a1 ^ a2 ^ a3
                s[b] = a0 ^ t ^ _aes_xtime(a0 ^ a1)
                s[b + 1] = a1 ^ t ^ _aes_xtime(a1 ^ a2)
                s[b + 2] = a2 ^ t ^ _aes_xtime(a2 ^ a3)
                s[b + 3] = a3 ^ t ^ _aes_xtime(a3 ^ a0)
        for i in range(16):
            s[i] ^= rk[rnd][i]
    return bytes(s)


class _MegaCtrDecryptor(object):
    def __init__(self, key16, iv16):
        self._rk = _aes128_expand_key(key16)
        self._ctr = bytearray(iv16)
        self._stream = b""

    def feed(self, data):
        out = bytearray(len(data))
        pos = 0
        total = len(data)
        while pos < total:
            if not self._stream:
                self._stream = _aes128_encrypt_block(bytes(self._ctr), self._rk)
                for i in range(15, -1, -1):
                    self._ctr[i] = (self._ctr[i] + 1) & 0xFF
                    if self._ctr[i]:
                        break
            n = min(len(self._stream), total - pos)
            for i in range(n):
                out[pos + i] = data[pos + i] ^ self._stream[i]
            self._stream = self._stream[n:]
            pos += n
        return bytes(out)


def _b64u(s):
    s = str(s or "").replace("-", "+").replace("_", "/")
    if len(s) % 4:
        s += "=" * (4 - len(s) % 4)
    return base64.b64decode(s)


def _openssl_bin():
    if os.environ.get("AMV_STREAM_NO_OPENSSL", "") in ("1", "true", "yes"):
        return ""
    import shutil

    cand = os.environ.get("OPENSSL_BIN", "").strip()
    if cand and os.path.isfile(cand):
        return cand
    w = shutil.which("openssl")
    if w:
        return w
    for p in (
        "/opt/homebrew/bin/openssl",
        "/usr/local/bin/openssl",
        "/usr/bin/openssl",
        r"C:\Program Files\Git\usr\bin\openssl.exe",
        r"C:\Program Files\OpenSSL-Win64\bin\openssl.exe",
    ):
        if os.path.isfile(p):
            return p
    return ""


def _audio_magic_ok(head, ext=""):
    ext = str(ext or "").lower().lstrip(".")
    if not head or len(head) < 2:
        return False
    if head.lstrip()[:1] in (b"<", b"{", b"[") or b"<html" in head.lower():
        return False
    if head[:4] == b"DSD ":
        return True
    if head[:4] == b"FRM8":
        return len(head) < 16 or head[12:16] == b"DSD "
    if len(head) >= 12 and head[:4] in (b"RIFF", b"RF64") and head[8:12] == b"WAVE":
        return True
    if head[:4] == b"fLaC":
        return True
    if head[:3] == b"ID3":
        return True
    if len(head) >= 2 and head[0] == 0xFF and (head[1] & 0xE0) == 0xE0 and (head[1] & 0x06) != 0:
        return True
    if head[:4] == b"OggS":
        return True
    if len(head) >= 8 and head[4:8] == b"ftyp":
        return True
    if len(head) >= 4 and head[:4] == b"FORM":
        if len(head) < 12 or head[8:12] in (b"AIFF", b"AIFC"):
            return True
    if ext in ("dsd", "iso"):
        return True
    return False


def _audio_magic_ok_file(path):
    try:
        base = str(path or "")
        if base.lower().endswith(".part"):
            base = base[:-5]
        ext = os.path.splitext(base)[1].lower().lstrip(".")
        with open(path, "rb") as f:
            return _audio_magic_ok(f.read(16), ext)
    except Exception:
        return False


def _mega_cs(xh, seq, body, with_x=True):
    url = "https://bt7.api.mega.co.nz/cs?id=" + str(seq) + (("&x=" + xh) if with_x else "")
    data = json.dumps(body, separators=(",", ":")).encode("utf-8")
    h = {"User-Agent": "Mozilla/5.0", "Content-Type": "application/json"}
    last = None
    for i in range(4):
        try:
            req = urlreq.Request(url, data=data, headers=h, method="POST")
            try:
                with urlreq.urlopen(req, timeout=25) as r:
                    raw = r.read()
            except urlerr.HTTPError as e:
                raw = e.read() if hasattr(e, "read") else b""
                if i < 3:
                    time.sleep(0.5)
                    continue
                raise RuntimeError("mega http " + str(e.code))
            arr = json.loads(raw.decode("utf-8", "replace"))
            if isinstance(arr, list) and arr:
                first = arr[0]
                if isinstance(first, int):
                    if first == -3 and i < 3:
                        time.sleep(0.6)
                        continue
                    raise RuntimeError("mega error " + str(first))
                if isinstance(first, dict) and isinstance(first.get("e"), int):
                    if first.get("e") == -3 and i < 3:
                        time.sleep(0.6)
                        continue
                    raise RuntimeError("mega error " + str(first.get("e")))
                if isinstance(first, dict):
                    return first
            if isinstance(arr, int):
                if arr == -3 and i < 3:
                    time.sleep(0.6)
                    continue
                raise RuntimeError("mega error " + str(arr))
            raise RuntimeError("mega bad response")
        except RuntimeError:
            raise
        except Exception as e:
            last = e
            if i < 3:
                time.sleep(0.5)
    raise RuntimeError("mega network " + str(last or ""))


class _RetryableCdnError(Exception):
    pass


def _response_upstream_total(resp):
    """Authoritative total size advertised by an upstream HTTP response, or 0."""
    try:
        status = getattr(resp, "status", None)
        if status is None:
            status = resp.getcode()
    except Exception:
        status = None
    try:
        cr = resp.headers.get("Content-Range") or ""
    except Exception:
        cr = ""
    m = re.search(r"/(\d+)\s*$", cr)
    if m:
        try:
            v = int(m.group(1))
            if v > 0:
                return v
        except Exception:
            pass
    try:
        cl = int(resp.headers.get("Content-Length") or 0)
    except Exception:
        cl = 0
    if status == 200 and cl > 0:
        return cl
    return 0


def _open_cdn_url(url, timeout=45):
    req = urlreq.Request(url, headers={"User-Agent": "Mozilla/5.0", "Accept": "*/*"})
    try:
        return urlreq.urlopen(req, timeout=timeout)
    except urlerr.HTTPError as e:
        if e.code in (403, 429, 500, 502, 503, 504):
            raise _RetryableCdnError("http " + str(e.code))
        raise
    except urlerr.URLError as e:
        raise _RetryableCdnError("network " + str(getattr(e, "reason", e)))


def _mega_resolve_url(xh, handle):
    d = _mega_cs(xh, 3, [{"a": "g", "n": handle, "g": 1, "ssl": 1}], True)
    url = str(d.get("g") or "")
    if url.startswith("//"):
        url = "https:" + url
    if not url:
        raise RuntimeError("mega missing url")
    try:
        size = int(d.get("s") or 0)
    except Exception:
        size = 0
    return url, size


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
        self._headers_done = False
        # gdrive zip
        self.gdrive_id = str(desc.get("gdriveId") or "")
        self.resource_key = str(desc.get("resourceKey") or "")
        self.zip_offset = int(desc.get("entryOffset") or desc.get("offset") or 0)
        self.comp_size = int(desc.get("compressedSize") or desc.get("compSize") or 0)
        self.method = int(desc.get("compressType") if desc.get("compressType") is not None else desc.get("method") or 0)
        self.archive_size = int(desc.get("archiveSize") or 0)
        self.range_offset = int(desc.get("rangeOffset") or desc.get("dataOffset") or 0)
        self._gd_data_start = 0
        # transfer.it (MEGA encrypted CDN)
        self.xh = str(desc.get("xh") or "")
        self.handle = str(desc.get("handle") or desc.get("nodeId") or "")
        self.key_b64 = str(desc.get("key") or "")
        self.ext = str(desc.get("ext") or "").lstrip(".").lower()
        self._transfer_checked = False

    def _set_error(self, msg):
        self.error = str(msg or "error")
        with self.lock:
            self.lock.notify_all()

    def _cache_ready(self, path, check_transfer=False):
        try:
            if not path or not os.path.isfile(path) or os.path.getsize(path) <= 0:
                return False
            if check_transfer:
                if self.total > 0 and os.path.getsize(path) != self.total:
                    return False
                if not _audio_magic_ok_file(path):
                    return False
            return True
        except Exception:
            return False

    def _ensure_dir(self):
        if self.cache_path:
            os.makedirs(os.path.dirname(self.cache_path) or ".", exist_ok=True)

    def _mark_avail(self, n):
        if n > self.avail:
            self.avail = n
        with self.lock:
            self.lock.notify_all()

    def _adopt_upstream_total(self, total):
        """Record upstream headers: prefer the real Content-Length/Content-Range total."""
        with self.lock:
            if self.source == "http" and self.range_offset == 0 and total > 0:
                self.total = int(total)
            self._headers_done = True
            self.lock.notify_all()

    def _is_youtube_host(self):
        try:
            host = (urlparse.urlparse(self.url).hostname or "").lower()
        except Exception:
            host = ""
        return host.endswith("googlevideo.com") or host.endswith("youtube.com")

    def _is_continuous_http(self):
        """Direct streams with custom headers (YouTube/googlevideo) must use one continuous GET."""
        if self.source != "http" or self.range_offset != 0 or not self.url:
            return False
        if self._is_youtube_host():
            return True
        headers = {}
        try:
            for k, v in (self.headers or {}).items():
                ks = str(k).strip().lower()
                if ks:
                    headers[ks] = str(v).strip()
        except Exception:
            headers = {}
        if not headers:
            return False
        if (
            set(headers.keys()) == {"user-agent"}
            and headers.get("user-agent") == "AppleMusicVinyl/1.0 (foobar2000)"
        ):
            return False
        return True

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
        if self.source == "transfer" and os.path.isfile(self.cache_path or "") and not self._cache_ready(self.cache_path, True):
            try:
                os.remove(self.cache_path)
            except Exception:
                pass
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

    def cancel(self):
        self._stop = True
        if not self.error:
            self.error = "cancelled"
        with self.lock:
            self.lock.notify_all()
        th = self._thread
        if th and th.is_alive() and th is not threading.current_thread():
            th.join(timeout=2.0)

    def _needs_upstream_headers(self):
        if self.source in ("http", "transfer_zip"):
            return True
        return self.source == "http_zip" and self.method != 8

    def wait_ready(self, timeout=120):
        deadline = time.time() + timeout
        need_headers = self._needs_upstream_headers()
        with self.lock:
            while (
                not self._stop
                and not self.error
                and not self.complete
                and (self.avail <= 0 or (need_headers and not self._headers_done))
            ):
                left = deadline - time.time()
                if left <= 0:
                    break
                self.lock.wait(timeout=min(0.25, left))
            if self._stop:
                raise InterruptedError()
            if self.error:
                raise RuntimeError(self.error)
            if (self.avail <= 0 and not self.complete) or (need_headers and not self._headers_done and not self.complete):
                raise RuntimeError("timeout")

    def wait_total(self, timeout=30):
        deadline = time.time() + timeout
        with self.lock:
            while not self._stop and not self.error and not self.complete and self.total <= 0:
                left = deadline - time.time()
                if left <= 0:
                    break
                self.lock.wait(timeout=min(0.25, left))
            if self._stop:
                raise InterruptedError()
            if self.error:
                raise RuntimeError(self.error)
        return self.total

    def read_some(self, start, maxlen):
        if maxlen <= 0:
            return b""
        deadline = time.time() + 300
        while time.time() < deadline:
            if self._stop:
                raise InterruptedError()
            if self.error:
                raise RuntimeError(self.error)
            if self.complete and self.cache_path and os.path.isfile(self.cache_path):
                with open(self.cache_path, "rb") as f:
                    f.seek(start)
                    return f.read(maxlen)
            avail = self.avail
            if avail > start:
                readlen = min(maxlen, avail - start)
                if self.part_path and os.path.isfile(self.part_path):
                    try:
                        with open(self.part_path, "rb") as f:
                            f.seek(start)
                            got = f.read(readlen)
                        if got:
                            return got
                    except Exception:
                        pass
            with self.lock:
                if not self._stop and not self.error and not self.complete and self.avail <= start:
                    self.lock.wait(timeout=0.25)
            if self.avail > start and not self.complete:
                time.sleep(0.01)
        return b""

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
        if self._is_continuous_http():
            self._run_http_continuous()
            return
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
            upstream_total = _response_upstream_total(resp)
            self._adopt_upstream_total(upstream_total)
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

    def _sleep_retry(self, attempt):
        delay = TRANSFER_RETRY_DELAYS[min(attempt - 1, len(TRANSFER_RETRY_DELAYS) - 1)]
        end = time.time() + delay
        while time.time() < end and not self._stop:
            time.sleep(min(0.1, max(0.0, end - time.time())))

    def _run_http_continuous(self):
        """Single continuous GET from byte 0 (resume via Range only after a drop mid-stream)."""
        part = self.part_path
        if not part:
            self._set_error("missing cachePath")
            return
        self._ensure_dir()
        pos = os.path.getsize(part) if os.path.isfile(part) else 0
        self._mark_avail(pos)
        attempts = 0
        while not self._stop:
            headers = dict(self.headers)
            if pos > 0:
                headers["Range"] = "bytes=%d-" % pos
            elif self._is_youtube_host():
                # googlevideo throttles un-ranged GETs (~32 KB/s); bytes=0- is still one
                # continuous full-file GET from byte 0, just without the throttle profile.
                headers["Range"] = "bytes=0-"
            drop_err = None
            try:
                resp = urlreq.urlopen(urlreq.Request(self.url, headers=headers), timeout=45)
            except urlerr.HTTPError as e:
                body = b""
                try:
                    body = e.read(65536)
                except Exception:
                    pass
                if e.code == 416 and pos > 0:
                    break
                msg = "http " + str(e.code)
                if body:
                    msg += " " + body[:200].decode("utf-8", "replace")
                self.error = msg
                break
            except Exception as e:
                drop_err = e
                attempts += 1
                if attempts >= TRANSFER_MAX_ATTEMPTS:
                    self.error = str(e) or "network"
                    break
                self._sleep_retry(attempts)
                continue
            try:
                upstream_total = _response_upstream_total(resp)
                self._adopt_upstream_total(upstream_total)
                status = getattr(resp, "status", None)
                if status is None:
                    try:
                        status = resp.getcode()
                    except Exception:
                        status = None
                skip = 0
                if pos > 0:
                    if status == 206:
                        cr = resp.headers.get("Content-Range") or ""
                        m = re.match(r"bytes\s+(\d+)-", cr)
                        if m:
                            up_start = int(m.group(1))
                            if up_start < pos:
                                skip = pos - up_start
                            elif up_start > pos:
                                raise RuntimeError("bad resume range")
                    elif status == 200:
                        skip = pos
                with open(part, "ab" if pos > 0 else "wb") as out:
                    while not self._stop:
                        try:
                            chunk = resp.read(CHUNK)
                        except Exception as e:
                            drop_err = e
                            break
                        if not chunk:
                            break
                        if skip > 0:
                            if len(chunk) <= skip:
                                skip -= len(chunk)
                                continue
                            chunk = chunk[skip:]
                            skip = 0
                        if self.total > 0 and pos + len(chunk) > self.total:
                            chunk = chunk[: self.total - pos]
                        if chunk:
                            out.write(chunk)
                            try:
                                out.flush()
                            except Exception:
                                pass
                            pos += len(chunk)
                            self._mark_avail(pos)
                        if self.total > 0 and pos >= self.total:
                            break
                if self._stop:
                    break
                if self.total > 0 and pos >= self.total:
                    break
                if drop_err is None and self.total <= 0:
                    break
                # Connection dropped / ended early: resume with Range from the bytes we already have.
                attempts += 1
                if attempts >= TRANSFER_MAX_ATTEMPTS:
                    self.error = str(drop_err) if drop_err else ("short stream %d/%d" % (pos, self.total))
                    break
                self._sleep_retry(attempts)
                continue
            finally:
                try:
                    resp.close()
                except Exception:
                    pass
        if not self._stop and not self.error:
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

    def _run_transfer(self):
        if not self.cache_path or not self.part_path:
            self._set_error("missing cachePath")
            return
        if not re.match(r"^[A-Za-z0-9_-]{4,32}$", self.xh) or not re.match(r"^[A-Za-z0-9_-]{4,32}$", self.handle):
            self._set_error("invalid transfer params")
            return
        try:
            k = _b64u(self.key_b64)
        except Exception:
            k = b""
        if len(k) < 32:
            self._set_error("invalid transfer key")
            return
        key16 = bytes(a ^ b for a, b in zip(k[:16], k[16:32]))
        iv16 = k[16:24] + b"\x00" * 8
        if os.path.isfile(self.cache_path) and self._cache_ready(self.cache_path, True):
            self.total = os.path.getsize(self.cache_path)
            self.avail = self.total
            self.complete = True
            return
        if os.path.isfile(self.cache_path):
            try:
                os.remove(self.cache_path)
            except Exception:
                pass
        use_openssl = bool(_openssl_bin())
        last = "transfer failed"
        attempt = 0
        while attempt < TRANSFER_MAX_ATTEMPTS and not self._stop:
            attempt += 1
            try:
                url, gsize = _mega_resolve_url(self.xh, self.handle)
                if self.total <= 0 and gsize > 0:
                    self.total = gsize
                os.makedirs(os.path.dirname(self.part_path) or ".", exist_ok=True)
                try:
                    if os.path.exists(self.part_path):
                        os.remove(self.part_path)
                except Exception:
                    pass
                self.avail = 0
                with self.lock:
                    self.lock.notify_all()
                if use_openssl:
                    try:
                        written = self._transfer_once_openssl(url, key16, iv16, self.part_path)
                    except _OpensslUnavailable:
                        use_openssl = False
                        continue
                else:
                    written = self._transfer_once_pure(url, key16, iv16, self.part_path)
                if self._stop:
                    try:
                        if os.path.exists(self.part_path):
                            os.remove(self.part_path)
                    except Exception:
                        pass
                    return
                if self.total > 0 and written != self.total:
                    raise _RetryableCdnError("short download " + str(written) + "/" + str(self.total))
                if written <= 0:
                    raise _RetryableCdnError("empty download")
                if not _audio_magic_ok_file(self.part_path):
                    raise _BadAudioError()
                if self.total > 0 and os.path.getsize(self.part_path) != self.total:
                    raise _RetryableCdnError("size mismatch")
                self._finalize()
                return
            except _BadAudioError:
                try:
                    if os.path.exists(self.part_path):
                        os.remove(self.part_path)
                except Exception:
                    pass
                self._set_error("invalid audio")
                return
            except Exception as e:
                last = str(e) or "transfer failed"
                try:
                    if os.path.exists(self.part_path):
                        os.remove(self.part_path)
                except Exception:
                    pass
                self.avail = 0
                with self.lock:
                    self.lock.notify_all()
                if attempt < TRANSFER_MAX_ATTEMPTS and not self._stop:
                    delay = TRANSFER_RETRY_DELAYS[min(attempt - 1, len(TRANSFER_RETRY_DELAYS) - 1)]
                    end = time.time() + delay
                    while time.time() < end and not self._stop:
                        time.sleep(min(0.1, max(0.0, end - time.time())))
        if not self._stop and not self.error:
            self._set_error(last)

    def _transfer_once_openssl(self, url, key16, iv16, part):
        ob = _openssl_bin()
        if not ob:
            raise _OpensslUnavailable("no openssl")
        try:
            proc = subprocess.Popen(
                [ob, "enc", "-aes-128-ctr", "-d", "-nopad", "-K", key16.hex(), "-iv", iv16.hex()],
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
                bufsize=0,
            )
        except Exception as e:
            raise _OpensslUnavailable(str(e))
        try:
            out_f = open(part, "wb", buffering=0)
        except Exception:
            try:
                proc.kill()
            except Exception:
                pass
            raise
        sink = _PlainSink(self, out_f)
        err_box = []

        def _reader():
            try:
                while True:
                    chunk = proc.stdout.read(65536)
                    if not chunk:
                        break
                    sink.feed(chunk)
                    if sink.invalid:
                        break
                if not sink.invalid:
                    sink.finish()
            except Exception as e:
                err_box.append(e)

        rt = threading.Thread(target=_reader, name="transfer-dec-" + self.id, daemon=True)
        rt.start()
        http_err = None
        try:
            with _open_cdn_url(url) as resp:
                while not self._stop and not sink.invalid:
                    chunk = resp.read(CHUNK)
                    if not chunk:
                        break
                    view = memoryview(chunk)
                    try:
                        while view:
                            n = proc.stdin.write(view)
                            if not n:
                                break
                            view = view[n:]
                    except (BrokenPipeError, OSError):
                        break
            try:
                proc.stdin.close()
            except Exception:
                pass
            if sink.invalid:
                try:
                    proc.kill()
                except Exception:
                    pass
            try:
                rc = proc.wait(timeout=60)
            except Exception:
                try:
                    proc.kill()
                except Exception:
                    pass
                rc = -1
        except Exception as e:
            http_err = e
            try:
                proc.stdin.close()
            except Exception:
                pass
            try:
                proc.kill()
            except Exception:
                pass
            try:
                proc.wait(timeout=5)
            except Exception:
                pass
            rc = -1
        rt.join(timeout=10)
        try:
            proc.stdout.close()
        except Exception:
            pass
        try:
            out_f.close()
        except Exception:
            pass
        if self._stop:
            return sink.written
        if http_err is not None:
            raise http_err
        if err_box:
            raise RuntimeError(str(err_box[0]))
        if sink.invalid:
            raise _BadAudioError()
        if rc != 0:
            raise _OpensslUnavailable("openssl rc " + str(rc))
        if not sink.validated:
            sink.finish()
            if sink.invalid:
                raise _BadAudioError()
        return sink.written

    def _transfer_once_pure(self, url, key16, iv16, part):
        dec = _MegaCtrDecryptor(key16, iv16)
        out_f = open(part, "wb", buffering=0)
        sink = _PlainSink(self, out_f)
        try:
            with _open_cdn_url(url) as resp:
                while not self._stop and not sink.invalid:
                    chunk = resp.read(CHUNK)
                    if not chunk:
                        break
                    sink.feed(dec.feed(chunk))
            if not sink.invalid:
                sink.finish()
        finally:
            try:
                out_f.close()
            except Exception:
                pass
        if sink.invalid:
            raise _BadAudioError()
        return sink.written

    def _run(self):
        try:
            st = self.source
            if self.cache_path and os.path.isfile(self.cache_path) and os.path.getsize(self.cache_path) > 0:
                if st != "transfer" or self._cache_ready(self.cache_path, True):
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
            elif st == "transfer":
                self._run_transfer()
            else:
                self.error = "unknown source " + st
        except Exception as e:
            self._set_error(str(e))

    def request_range_priority(self, start, end):
        if self._is_continuous_http():
            return
        end = min(end, self.total - 1) if self.total > 0 else end
        if self.avail >= end + 1:
            return
        self._prio_range = (start, end)
        self._prio.set()


class _BadAudioError(Exception):
    pass


class _OpensslUnavailable(Exception):
    pass


class _PlainSink(object):
    def __init__(self, job, out_f):
        self.job = job
        self.out_f = out_f
        self.buf = b""
        self.validated = False
        self.invalid = False
        self.written = 0

    def _write(self, data):
        if not data:
            return
        self.out_f.write(data)
        self.written += len(data)
        self.job._mark_avail(self.written)

    def feed(self, data):
        if not data or self.invalid:
            return
        if not self.validated:
            self.buf += data
            if len(self.buf) < 16:
                return
            if not _audio_magic_ok(self.buf, getattr(self.job, "ext", "")):
                self.invalid = True
                self.job._set_error("invalid audio")
                return
            self.validated = True
            data = self.buf
            self.buf = b""
        self._write(data)

    def finish(self):
        if self.validated or self.invalid:
            return
        if self.buf:
            if _audio_magic_ok(self.buf, getattr(self.job, "ext", "")):
                self.validated = True
                data = self.buf
                self.buf = b""
                self._write(data)
                return
            self.invalid = True
            self.job._set_error("invalid audio")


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
    server_version = "AMVStream/2"
    # foobar2000 opens HTTP/1.0 responses as non-seekable streams; fragmented MP4
    # (YouTube m4a) then ends with "eof" after the first fragment.
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        pass

    def _auth(self):
        path = self.path.split("?")[0]
        if path in ("/health", "/version"):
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
        try:
            self.wfile.write(body)
        except Exception:
            pass

    def do_GET(self):
        STATE.touch()
        if not self._auth():
            self.send_error(403)
            return
        path, _, qs = self.path.partition("?")
        q = urlparse.parse_qs(qs)
        if path == "/health":
            self._json(200, {"ok": True, "jobs": len(STATE.jobs), "version": PROXY_VERSION})
            return
        if path == "/ping":
            # authenticated liveness probe: 200 only when the caller knows our token
            self._json(200, {"ok": True, "amv": "stream-proxy", "version": PROXY_VERSION})
            return
        if path == "/version":
            self._json(200, {"ok": True, "amv": "stream-proxy", "version": PROXY_VERSION})
            return
        if path == "/cancel":
            sid = (q.get("id") or [""])[0]
            job = STATE.get_job(sid)
            if not job:
                self._json(404, {"ok": False, "error": "not found"})
                return
            job.cancel()
            self._json(200, {"ok": True, "id": sid})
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
        job = STATE.get_job(m.group(1))
        if not job:
            self.send_error(404)
            return
        self._serve_stream(job, m.group(2), head_only=False)

    def do_HEAD(self):
        STATE.touch()
        if not self._auth():
            self.send_error(403)
            return
        path = self.path.partition("?")[0]
        m = re.match(r"^/stream/([^/]+)/(.+)$", path)
        if not m:
            self.send_error(404)
            return
        job = STATE.get_job(m.group(1))
        if not job:
            self.send_error(404)
            return
        self._serve_stream(job, m.group(2), head_only=True)

    def _send_416(self, total=0):
        try:
            self.send_response(416)
            if total > 0:
                self.send_header("Content-Range", "bytes */%d" % total)
            self.send_header("Content-Length", "0")
            self.end_headers()
        except Exception:
            pass

    def _parse_range_header(self, rng):
        if not rng:
            return None
        s = str(rng).strip()
        if not s.lower().startswith("bytes="):
            return None
        spec = s[6:].split(",", 1)[0].strip()
        if "-" not in spec:
            return {"invalid": True}
        a, b = spec.split("-", 1)
        a = a.strip()
        b = b.strip()
        if a == "":
            if not b.isdigit():
                return {"invalid": True}
            return {"suffix": int(b)}
        if not a.isdigit():
            return {"invalid": True}
        start = int(a)
        if b == "":
            return {"start": start, "end": None}
        if not b.isdigit():
            return {"invalid": True}
        end = int(b)
        if end < start:
            return {"invalid": True}
        return {"start": start, "end": end}

    def _serve_stream(self, job, fname, head_only=False):
        ext = fname.rsplit(".", 1)[-1].lower() if "." in fname else "bin"
        ct = AUDIO_CT.get(ext, "application/octet-stream")
        if ext == "bin" and getattr(job, "ext", ""):
            ct = AUDIO_CT.get(job.ext, ct)
        total = job.total
        if job.complete and job.cache_path and os.path.isfile(job.cache_path):
            total = os.path.getsize(job.cache_path)
        rng = self.headers.get("Range") or self.headers.get("range")
        range_spec = self._parse_range_header(rng)
        if range_spec and range_spec.get("invalid"):
            self._send_416(total)
            return
        if not job.complete:
            try:
                job.wait_ready()
            except Exception:
                try:
                    self.send_error(503)
                except Exception:
                    pass
                return
            if job.complete and job.cache_path and os.path.isfile(job.cache_path):
                total = os.path.getsize(job.cache_path)
            else:
                total = job.total
        if range_spec and "suffix" in range_spec and total <= 0 and not job.complete:
            try:
                job.wait_total(30)
            except Exception:
                pass
            total = job.total
        if range_spec:
            if "suffix" in range_spec:
                suffix_len = range_spec["suffix"]
                if suffix_len <= 0 or total <= 0:
                    self._send_416(total)
                    return
                start = max(0, total - suffix_len)
                end = total - 1
            else:
                start = range_spec["start"]
                if total > 0 and start >= total:
                    self._send_416(total)
                    return
                req_end = range_spec.get("end")
                if req_end is not None:
                    end = req_end
                elif total > 0:
                    end = total - 1
                else:
                    end = start + CHUNK - 1
                if total > 0:
                    end = min(end, total - 1)
                if end < start:
                    self._send_416(total)
                    return
            has_range = True
            unknown = False
            length = end - start + 1
        else:
            has_range = False
            start = 0
            if total > 0:
                end = total - 1
                unknown = False
                length = total
            else:
                end = CHUNK * 64 - 1
                unknown = True
                length = 0
        if not unknown and job.avail < end + 1 and not job.complete:
            try:
                job.request_range_priority(start, end)
            except Exception:
                pass
        try:
            if has_range:
                content_range = "bytes %d-%d/%s" % (start, end, str(total) if total > 0 else "*")
                content_length = None if unknown else length
                self.send_response(206)
                self.send_header("Content-Range", content_range)
            else:
                content_length = None if unknown else length
                self.send_response(200)
            self.send_header("Accept-Ranges", "bytes")
            if content_length is not None:
                self.send_header("Content-Length", str(content_length))
            else:
                self.send_header("Connection", "close")
                self.close_connection = True
            self.send_header("Content-Type", ct)
            self.end_headers()
        except Exception:
            self.close_connection = True
            return
        if head_only:
            return
        pos = start
        remaining = None if unknown else length
        try:
            while remaining is None or remaining > 0:
                want = CHUNK if remaining is None else min(CHUNK, remaining)
                data = job.read_some(pos, want)
                if not data:
                    break
                self.wfile.write(data)
                pos += len(data)
                if remaining is not None:
                    remaining -= len(data)
            try:
                self.wfile.flush()
            except Exception:
                pass
        except Exception:
            self.close_connection = True
            return
        if remaining:
            self.close_connection = True

    def _register_job(self, desc):
        sid = str(desc.get("id") or ("s" + str(int(time.time() * 1000))))
        desc["id"] = sid
        is_transfer = str(desc.get("sourceType") or "") == "transfer"
        cp = str(desc.get("cachePath") or "")
        if cp and os.path.isfile(cp) and os.path.getsize(cp) > 0:
            ok_cache = True
            if is_transfer:
                total = int(desc.get("contentLength") or desc.get("size") or 0)
                if total > 0 and os.path.getsize(cp) != total:
                    ok_cache = False
                elif not _audio_magic_ok_file(cp):
                    ok_cache = False
            if ok_cache:
                self._json(
                    200,
                    {
                        "ok": True,
                        "id": sid,
                        "cached": True,
                        "cachePath": cp,
                        "streamUrl": None,
                    },
                )
                return
            if is_transfer:
                try:
                    os.remove(cp)
                except Exception:
                    pass
        fn = re.sub(r"[^\w.\-]+", "_", str(desc.get("filename") or "track.flac"))
        if "." not in fn:
            fn += ".flac"
        stream_url = "http://127.0.0.1:%d/stream/%s/%s" % (self.server.server_port, sid, fn)
        existing = STATE.get_job(sid)
        if existing and not existing.error and not existing._stop and existing.cache_path == (cp or existing.cache_path):
            self._json(200, {"ok": True, "id": sid, "streamUrl": stream_url, "cached": False})
            return
        if existing:
            existing.stop()
        job = StreamJob(desc)
        STATE.add_job(job)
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




# ---- single-instance guard -------------------------------------------------
# Several skin callers (or several webviews) can spawn the proxy at nearly the
# same moment. Serialize startup with a lock file, reuse an already healthy
# proxy of the same version recorded in the --info file, and stop duplicate
# proxies of the same script that nothing points at any more.
_STARTUP_LOCK_FH = None


def _lock_exclusive(fh, timeout=20.0):
    deadline = time.time() + timeout
    if os.name == 'nt':
        import msvcrt
        while True:
            try:
                fh.seek(0)
                msvcrt.locking(fh.fileno(), msvcrt.LK_NBLCK, 1)
                return True
            except OSError:
                if time.time() > deadline:
                    return False
                time.sleep(0.1)
    try:
        import fcntl
    except ImportError:
        return False
    while True:
        try:
            fcntl.flock(fh.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
            return True
        except OSError:
            if time.time() > deadline:
                return False
            time.sleep(0.1)


def _acquire_startup_lock(info_path, preferred):
    global _STARTUP_LOCK_FH
    import tempfile
    if info_path:
        lock_path = info_path + '.lock'
    else:
        lock_path = os.path.join(tempfile.gettempdir(), 'amv-stream-proxy-%d.lock' % preferred)
    try:
        d = os.path.dirname(lock_path)
        if d:
            os.makedirs(d, exist_ok=True)
        fh = open(lock_path, 'a+')
    except Exception:
        return
    _lock_exclusive(fh)
    _STARTUP_LOCK_FH = fh  # held only during startup; see _release_startup_lock


def _release_startup_lock():
    """Drop the startup lock once this process is listening (or decided to reuse)."""
    global _STARTUP_LOCK_FH
    fh = _STARTUP_LOCK_FH
    _STARTUP_LOCK_FH = None
    if fh is None:
        return
    try:
        if os.name == 'nt':
            import msvcrt
            fh.seek(0)
            msvcrt.locking(fh.fileno(), msvcrt.LK_UNLCK, 1)
        else:
            import fcntl
            fcntl.flock(fh.fileno(), fcntl.LOCK_UN)
    except Exception:
        pass
    try:
        fh.close()
    except Exception:
        pass


def _read_info(info_path):
    try:
        with open(info_path, 'r', encoding='utf-8') as r:
            j = json.load(r)
        return j if isinstance(j, dict) else None
    except Exception:
        return None


def _probe_proxy(port, token, path):
    import socket
    try:
        s = socket.create_connection(('127.0.0.1', int(port)), timeout=1.0)
    except Exception:
        return None
    try:
        req = 'GET %s HTTP/1.1\r\nHost: 127.0.0.1\r\nX-AMV-Token: %s\r\nConnection: close\r\n\r\n' % (path, token or '')
        s.sendall(req.encode('ascii'))
        data = b''
        while len(data) < 65536:
            chunk = s.recv(4096)
            if not chunk:
                break
            data += chunk
    except Exception:
        return None
    finally:
        try:
            s.close()
        except Exception:
            pass
    try:
        head, _, body = data.partition(b'\r\n\r\n')
        if b' 200 ' not in head.split(b'\r\n')[0]:
            return None
        j = json.loads(body.decode('utf-8', 'replace'))
        return j if isinstance(j, dict) else None
    except Exception:
        return None


def _existing_healthy(info_path, token):
    """Return (port, token) of a healthy same-version proxy recorded in info_path."""
    if not info_path:
        return None
    j = _read_info(info_path)
    if not j:
        return None
    try:
        port = int(j.get('port') or 0)
        pid = int(j.get('pid') or 0)
    except Exception:
        return None
    info_token = str(j.get('token') or '')
    if port <= 0 or pid <= 0 or pid == os.getpid():
        return None
    if token and info_token and token != info_token:
        return None  # different token requested: the skin wants a fresh proxy
    h = _probe_proxy(port, info_token, '/health')
    if not h or h.get('ok') is not True:
        return None
    try:
        if int(h.get('version')) != PROXY_VERSION:
            return None
    except Exception:
        return None
    p = _probe_proxy(port, info_token, '/ping')
    if not p or p.get('amv') != 'stream-proxy':
        return None
    return port, info_token


def _pid_alive(pid):
    if pid <= 0:
        return False
    if os.name == 'nt':
        try:
            out = subprocess.run(['tasklist', '/FI', 'PID eq %d' % pid, '/NH'], stdout=subprocess.PIPE,
                                 stderr=subprocess.DEVNULL, timeout=5).stdout.decode('utf-8', 'replace')
            return str(pid) in out
        except Exception:
            return True
    try:
        os.kill(pid, 0)
        return True
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    except Exception:
        return True


def _list_proxy_pids(script_path):
    """PIDs of other processes running this same proxy script (best effort)."""
    me = os.getpid()
    found = []
    try:
        if os.name == 'nt':
            ps = ('Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like "*amv-stream-proxy.py*" } '
                  '| ForEach-Object { "$($_.ProcessId)`t$($_.CommandLine)" }')
            out = subprocess.run(['powershell', '-NoProfile', '-Command', ps], stdout=subprocess.PIPE,
                                 stderr=subprocess.DEVNULL, timeout=10).stdout.decode('utf-8', 'replace')
        else:
            out = subprocess.run(['ps', '-axo', 'pid=,command='], stdout=subprocess.PIPE,
                                 stderr=subprocess.DEVNULL, timeout=5).stdout.decode('utf-8', 'replace')
    except Exception:
        return found
    for line in out.splitlines():
        line = line.strip()
        if not line:
            continue
        parts = line.split(None, 1)
        if len(parts) < 2:
            continue
        try:
            pid = int(parts[0].strip())
        except Exception:
            continue
        cmd = parts[1]
        if pid == me or 'amv-stream-proxy.py' not in cmd:
            continue
        if script_path and script_path not in cmd and os.path.basename(script_path) not in cmd:
            continue
        found.append(pid)
    return found


def _pids_listening(ports):
    owners = set()
    if os.name == 'nt':
        try:
            out = subprocess.run(['netstat', '-ano', '-p', 'TCP'], stdout=subprocess.PIPE,
                                 stderr=subprocess.DEVNULL, timeout=10).stdout.decode('utf-8', 'replace')
        except Exception:
            return owners
        for line in out.splitlines():
            parts = line.split()
            if len(parts) >= 5 and parts[0].upper() == 'TCP' and parts[3].upper() == 'LISTENING':
                try:
                    port = int(parts[1].rsplit(':', 1)[1])
                    if port in ports:
                        owners.add(int(parts[4]))
                except Exception:
                    pass
        return owners
    try:
        out = subprocess.run(['lsof', '-nP', '-iTCP', '-sTCP:LISTEN', '-Fpn'], stdout=subprocess.PIPE,
                             stderr=subprocess.DEVNULL, timeout=5).stdout.decode('utf-8', 'replace')
    except Exception:
        return owners
    cur = 0
    for line in out.splitlines():
        if line.startswith('p'):
            try:
                cur = int(line[1:])
            except Exception:
                cur = 0
        elif line.startswith('n') and cur:
            try:
                port = int(line.rsplit(':', 1)[1])
            except Exception:
                continue
            if port in ports:
                owners.add(cur)
    return owners


def _cleanup_duplicates(info_path, preferred, keep_pid):
    """Stop duplicate proxies of this script that no info file references."""
    import signal
    referenced = set()
    try:
        if keep_pid:
            referenced.add(int(keep_pid))
    except Exception:
        pass
    j = _read_info(info_path) if info_path else None
    if j:
        try:
            referenced.add(int(j.get('pid') or 0))
        except Exception:
            pass
    script_path = os.path.abspath(sys.argv[0]) if sys.argv and sys.argv[0] else ''
    candidates = [q for q in _list_proxy_pids(script_path) if q not in referenced]
    if not candidates:
        return
    # Only consider proxies that answer /health on the proxy port range and have
    # no active jobs, so a duplicate still serving audio is left alone.
    idle_ports = set()
    for port in range(preferred, preferred + 8):
        h = _probe_proxy(port, '', '/health')
        if h and h.get('ok') is True:
            try:
                if int(h.get('jobs') or 0) == 0:
                    idle_ports.add(port)
            except Exception:
                pass
    if not idle_ports:
        return
    owners = _pids_listening(sorted(idle_ports))
    for pid in candidates:
        if pid not in owners:
            continue
        try:
            if os.name == 'nt':
                subprocess.run(['taskkill', '/PID', str(pid), '/F'], stdout=subprocess.DEVNULL,
                               stderr=subprocess.DEVNULL, timeout=5)
            else:
                os.kill(pid, signal.SIGTERM)
        except Exception:
            pass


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
    ap.add_argument("--info", default="")
    args = ap.parse_args()
    token = args.token or os.environ.get("AMV_STREAM_TOKEN") or str(os.getpid())
    info_path = args.info or os.environ.get("AMV_STREAM_INFO")
    _acquire_startup_lock(info_path, args.port)
    existing = _existing_healthy(info_path, args.token)
    if existing:
        # Another instance of the same version is already serving: reuse it.
        try:
            _cleanup_duplicates(info_path, args.port, (_read_info(info_path) or {}).get("pid"))
        except Exception:
            pass
        sys.stderr.write("amv-stream-proxy already running on %d\n" % existing[0])
        sys.stderr.flush()
        _release_startup_lock()
        return
    if info_path:
        stale = _read_info(info_path) or {}
        try:
            stale_pid = int(stale.get("pid") or 0)
        except Exception:
            stale_pid = 0
        if stale_pid and stale_pid != os.getpid() and not _pid_alive(stale_pid):
            try:
                os.remove(info_path)  # stale info from a dead proxy
            except Exception:
                pass
    port = pick_port(args.port)
    global STATE
    STATE = ProxyState(token, args.idle)
    threading.Thread(target=STATE.idle_watch, name="idle", daemon=True).start()
    httpd = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    if info_path:
        try:
            d = os.path.dirname(info_path)
            if d:
                os.makedirs(d, exist_ok=True)
            tmp = info_path + ".tmp"
            with open(tmp, "w", encoding="utf-8") as w:
                json.dump({"port": port, "token": token, "pid": os.getpid(), "version": PROXY_VERSION}, w)
            os.replace(tmp, info_path)
        except Exception:
            pass
    sys.stderr.write("amv-stream-proxy listening on %d\n" % port)
    sys.stderr.flush()
    # Listening and info written: let the next starter in so it can reuse us.
    _release_startup_lock()
    try:
        _cleanup_duplicates(info_path, args.port, os.getpid())
    except Exception:
        pass
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()