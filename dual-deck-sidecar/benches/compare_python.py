#!/usr/bin/env python3
"""Compare Rust vs Python dual-deck sidecars: peak RSS, CPU, underruns, p99 chunk interval."""
from __future__ import annotations

import argparse
import json
import math
import os
import socket
import struct
import subprocess
import sys
import threading
import time
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
SAMPLE_RATE = 48000
CHANNELS = 2


def percentile(values, p):
    if not values:
        return None
    ordered = sorted(values)
    idx = min(len(ordered) - 1, max(0, int(math.ceil(p / 100.0 * len(ordered)) - 1)))
    return ordered[idx]


def write_f32_wav(path: Path, frames: int, freq: float, amp: float) -> None:
    samples = []
    for i in range(frames):
        s = math.sin(2.0 * math.pi * freq * i / SAMPLE_RATE) * amp
        samples.extend((s, s))
    payload = b"".join(struct.pack("<f", x) for x in samples)
    with path.open("wb") as f:
        f.write(b"RIFF")
        f.write(struct.pack("<I", 36 + len(payload)))
        f.write(b"WAVEfmt ")
        f.write(struct.pack("<IHHIIHH", 16, 3, 2, SAMPLE_RATE, SAMPLE_RATE * 8, 8, 32))
        f.write(b"data")
        f.write(struct.pack("<I", len(payload)))
        f.write(payload)


def read_f32_wav(path: Path):
    data = path.read_bytes()
    if data[0:4] != b"RIFF" or data[8:12] != b"WAVE":
        raise RuntimeError(f"not a wav: {path}")
    # Minimal parse: find 'data'
    idx = data.find(b"data")
    if idx < 0:
        raise RuntimeError("no data chunk")
    nbytes = struct.unpack_from("<I", data, idx + 4)[0]
    raw = data[idx + 8 : idx + 8 + nbytes]
    count = len(raw) // 4
    return list(struct.unpack("<" + "f" * count, raw[: count * 4]))


def proc_rss_cpu(pid: int):
    try:
        out = subprocess.check_output(["ps", "-o", "rss=,pcpu=", "-p", str(pid)], text=True).strip()
    except (subprocess.CalledProcessError, FileNotFoundError):
        return None, None
    if not out:
        return None, None
    parts = out.split()
    rss_kb = float(parts[0])
    cpu = float(parts[1]) if len(parts) > 1 else None
    return rss_kb / 1024.0, cpu


class PythonDeckState:
    def __init__(self, a, b):
        self.a = a
        self.b = b
        self.pos = 0
        self.underruns = 0
        self.lock = threading.Lock()

    def chunk(self, frames=256):
        out = []
        with self.lock:
            for _ in range(frames):
                ia = self.pos * CHANNELS
                if ia + 1 < len(self.a) and ia + 1 < len(self.b):
                    # equal-power mid blend so both decks are audible
                    g_a = math.cos(0.25 * math.pi)
                    g_b = math.sin(0.25 * math.pi)
                    left = self.a[ia] * g_a + self.b[ia] * g_b
                    right = self.a[ia + 1] * g_a + self.b[ia + 1] * g_b
                else:
                    self.underruns += 1
                    left = 0.0
                    right = 0.0
                out.extend((math.tanh(left), math.tanh(right)))
                self.pos += 1
        return struct.pack("<" + "f" * len(out), *out)


def serve_python(port: int, wav_a: Path, wav_b: Path, ready_file: Path) -> None:
    state = PythonDeckState(read_f32_wav(wav_a), read_f32_wav(wav_b))

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, fmt, *args):
            return

        def do_GET(self):
            if self.path.startswith("/health"):
                body = json.dumps({"ok": True, "amv": "dual-deck-python", "underruns": state.underruns}).encode()
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            if self.path.startswith("/status"):
                body = json.dumps({"underruns": state.underruns}).encode()
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            if self.path.startswith("/stream/live.pcm"):
                self.send_response(200)
                self.send_header("Content-Type", "application/octet-stream")
                self.end_headers()
                try:
                    while True:
                        self.wfile.write(state.chunk())
                        self.wfile.flush()
                        time.sleep(256 / SAMPLE_RATE)
                except BrokenPipeError:
                    return
            self.send_response(404)
            self.end_headers()

    httpd = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    bound = httpd.server_address[1]
    ready_file.write_text(str(bound), encoding="utf-8")
    print(f"listening 127.0.0.1:{bound}", flush=True)
    httpd.serve_forever()


def wait_port_file(path: Path, timeout=8.0) -> int:
    deadline = time.time() + timeout
    while time.time() < deadline:
        if path.exists():
            text = path.read_text(encoding="utf-8").strip()
            if text.isdigit():
                return int(text)
        time.sleep(0.05)
    raise RuntimeError(f"timeout waiting for {path}")


def rust_bin() -> Path:
    target_root = Path(os.environ.get("CARGO_TARGET_DIR", ROOT / "target"))
    release = target_root / "release" / "amv-dual-deck"
    debug = target_root / "debug" / "amv-dual-deck"
    if release.exists():
        return release
    return debug


def start_rust(port_file: Path):
    binary = rust_bin()
    if not binary.exists():
        subprocess.check_call(["cargo", "build"], cwd=ROOT)
        binary = rust_bin()
    proc = subprocess.Popen(
        [str(binary), "--port", "0"],
        cwd=ROOT,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )
    port = None
    deadline = time.time() + 8
    assert proc.stdout is not None
    while time.time() < deadline:
        line = proc.stdout.readline()
        if line.startswith("listening 127.0.0.1:"):
            port = int(line.strip().split(":")[-1])
            break
    if port is None:
        proc.kill()
        raise RuntimeError("rust sidecar did not publish a port")
    port_file.write_text(str(port), encoding="utf-8")
    return proc, port


def ws_send(port: int, payload: dict) -> dict:
    # Minimal RFC6455 client for a single text request/response.
    key = "dGhlIHNhbXBsZSBub25jZQ=="
    req = (
        f"GET /ws HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nUpgrade: websocket\r\n"
        f"Connection: Upgrade\r\nSec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n"
    )
    sock = socket.create_connection(("127.0.0.1", port), timeout=3)
    sock.sendall(req.encode())
    buf = b""
    while b"\r\n\r\n" not in buf:
        chunk = sock.recv(4096)
        if not chunk:
            break
        buf += chunk
    body = json.dumps(payload).encode()
    mask = b"\x11\x22\x33\x44"
    header = bytearray([0x81, 0x80 | len(body)])
    masked = bytes(b ^ mask[i % 4] for i, b in enumerate(body))
    sock.sendall(bytes(header) + mask + masked)
    sock.settimeout(3)
    # read frames until an ack with "ok"
    deadline = time.time() + 3
    leftover = b""
    while time.time() < deadline:
        leftover += sock.recv(4096)
        parsed, leftover = decode_ws_texts(leftover)
        for text in parsed:
            msg = json.loads(text)
            if "ok" in msg:
                sock.close()
                return msg
    sock.close()
    raise RuntimeError("no websocket ack")


def decode_ws_texts(buf: bytes):
    texts = []
    while True:
        if len(buf) < 2:
            break
        opcode = buf[0] & 0x0F
        ln = buf[1] & 0x7F
        idx = 2
        if ln == 126:
            if len(buf) < 4:
                break
            ln = struct.unpack("!H", buf[2:4])[0]
            idx = 4
        elif ln == 127:
            if len(buf) < 10:
                break
            ln = struct.unpack("!Q", buf[2:10])[0]
            idx = 10
        if len(buf) < idx + ln:
            break
        payload = buf[idx : idx + ln]
        buf = buf[idx + ln :]
        if opcode == 1:
            texts.append(payload.decode())
    return texts, buf


def pull_pcm(port: int, seconds: float):
    url = f"http://127.0.0.1:{port}/stream/live.pcm"
    intervals = []
    nbytes = 0
    start = time.perf_counter()
    last = start
    with urlopen(url, timeout=seconds + 3) as resp:
        while time.perf_counter() - start < seconds:
            chunk = resp.read(2048)
            now = time.perf_counter()
            if not chunk:
                break
            intervals.append((now - last) * 1000.0)
            last = now
            nbytes += len(chunk)
    return nbytes, intervals


def rust_underruns(port: int) -> int:
    try:
        ack_sock_unused = None
        del ack_sock_unused
        # status via websocket
        key = "dGhlIHNhbXBsZSBub25jZQ=="
        req = (
            f"GET /ws HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nUpgrade: websocket\r\n"
            f"Connection: Upgrade\r\nSec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n"
        )
        sock = socket.create_connection(("127.0.0.1", port), timeout=3)
        sock.sendall(req.encode())
        buf = b""
        while b"\r\n\r\n" not in buf:
            buf += sock.recv(4096)
        sock.settimeout(1.5)
        deadline = time.time() + 1.5
        leftover = b""
        underruns = 0
        while time.time() < deadline:
            try:
                leftover += sock.recv(4096)
            except socket.timeout:
                break
            texts, leftover = decode_ws_texts(leftover)
            for text in texts:
                msg = json.loads(text)
                if msg.get("type") == "telemetry":
                    underruns = int(msg.get("underruns") or 0)
                    sock.close()
                    return underruns
        sock.close()
        return underruns
    except OSError:
        return -1


def sample_metrics(pid: int, seconds: float):
    peak_rss = 0.0
    peak_cpu = 0.0
    deadline = time.time() + seconds
    while time.time() < deadline:
        rss, cpu = proc_rss_cpu(pid)
        if rss is not None:
            peak_rss = max(peak_rss, rss)
        if cpu is not None:
            peak_cpu = max(peak_cpu, cpu)
        time.sleep(0.1)
    return peak_rss, peak_cpu


def run_one(name: str, port: int, pid: int, seconds: float, underruns: int):
    sampler = {}

    def _sample():
        sampler["rss_cpu"] = sample_metrics(pid, seconds)

    t = threading.Thread(target=_sample)
    t.start()
    nbytes, intervals = pull_pcm(port, seconds)
    t.join()
    rss, cpu = sampler.get("rss_cpu", (None, None))
    p99 = percentile(intervals[1:], 99) if len(intervals) > 1 else None
    print(
        f"{name}: bytes={nbytes} peak_rss_mb={rss:.2f} peak_cpu={cpu:.1f} "
        f"underruns={underruns} p99_chunk_ms={p99:.3f}"
        if rss is not None and cpu is not None and p99 is not None
        else f"{name}: bytes={nbytes} peak_rss_mb={rss} peak_cpu={cpu} underruns={underruns} p99_chunk_ms={p99}"
    )
    return {
        "name": name,
        "bytes": nbytes,
        "peak_rss_mb": rss,
        "peak_cpu": cpu,
        "underruns": underruns,
        "p99_chunk_ms": p99,
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--seconds", type=float, default=2.0)
    parser.add_argument("--serve-python", action="store_true")
    parser.add_argument("--port", type=int, default=0)
    parser.add_argument("--a")
    parser.add_argument("--b")
    parser.add_argument("--ready-file")
    args = parser.parse_args()

    if args.serve_python:
        serve_python(args.port, Path(args.a), Path(args.b), Path(args.ready_file))
        return

    work = ROOT / "fixtures"
    work.mkdir(exist_ok=True)
    wav_a = work / "bench-a.wav"
    wav_b = work / "bench-b.wav"
    write_f32_wav(wav_a, SAMPLE_RATE * 4, 440.0, 0.4)
    write_f32_wav(wav_b, SAMPLE_RATE * 4, 554.0, 0.3)

    rust_port_file = work / "rust.port"
    py_port_file = work / "py.port"
    for p in (rust_port_file, py_port_file):
        if p.exists():
            p.unlink()

    rust_proc, rust_port = start_rust(rust_port_file)
    py_proc = subprocess.Popen(
        [
            sys.executable,
            str(Path(__file__).resolve()),
            "--serve-python",
            "--port",
            "0",
            "--a",
            str(wav_a),
            "--b",
            str(wav_b),
            "--ready-file",
            str(py_port_file),
        ]
    )
    try:
        py_port = wait_port_file(py_port_file)
        for deck, path in (("A", wav_a), ("B", wav_b)):
            ack = ws_send(rust_port, {"op": "load", "deck": deck, "path": str(path)})
            if not ack.get("ok"):
                raise RuntimeError(f"rust load failed: {ack}")
        play = ws_send(rust_port, {"op": "play"})
        if not play.get("ok"):
            raise RuntimeError(f"rust play failed: {play}")
        time.sleep(0.2)
        rust_metrics = run_one("rust", rust_port, rust_proc.pid, args.seconds, rust_underruns(rust_port))
        py_underruns = json.loads(urlopen(f"http://127.0.0.1:{py_port}/status", timeout=2).read()).get("underruns", -1)
        py_metrics = run_one("python", py_port, py_proc.pid, args.seconds, int(py_underruns))
        print(json.dumps({"rust": rust_metrics, "python": py_metrics}, indent=2))
    finally:
        rust_proc.kill()
        py_proc.kill()
        rust_proc.wait(timeout=2)
        py_proc.wait(timeout=2)


if __name__ == "__main__":
    if "--serve-python" not in sys.argv:
        try:
            import numpy  # noqa: F401
            import psutil  # noqa: F401
        except ImportError:
            print("note: numpy/psutil not required; using stdlib ps + sockets", file=sys.stderr)
    main()
