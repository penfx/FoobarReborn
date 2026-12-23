#!/usr/bin/env python3
"""MEGA-compatible AES decrypt (OpenSSL ``enc`` CBC-nopad + CTR) using vendored pure-Python AES."""
import os
import secrets
import subprocess
import sys
from typing import Optional, Tuple

from amv_aes_pure import AES


def aes128_cbc_decrypt_nopad(ciphertext: bytes, key16: bytes, iv16: Optional[bytes] = None) -> bytes:
    iv16 = iv16 if iv16 is not None else b"\x00" * 16
    aes = AES(key16)
    out = bytearray()
    prev = iv16
    for off in range(0, len(ciphertext), 16):
        blk = ciphertext[off : off + 16]
        if len(blk) < 16:
            blk = blk + b"\x00" * (16 - len(blk))
        pt_blk = bytes(a ^ b for a, b in zip(aes.decrypt_block(blk), prev))
        out.extend(pt_blk)
        prev = blk
    return bytes(out)


def _inc_ctr(counter: bytearray) -> None:
    for i in range(15, -1, -1):
        counter[i] = (counter[i] + 1) & 0xFF
        if counter[i]:
            break


def aes128_ctr_decrypt(ciphertext: bytes, key16: bytes, iv16: bytes) -> bytes:
    aes = AES(key16)
    ctr = bytearray(iv16)
    out = bytearray()
    pos = 0
    stream = b""
    while pos < len(ciphertext):
        if not stream:
            stream = aes.encrypt_block(bytes(ctr))
            _inc_ctr(ctr)
        n = min(len(stream), len(ciphertext) - pos)
        for i in range(n):
            out.append(ciphertext[pos + i] ^ stream[i])
        stream = stream[n:]
        pos += n
    return bytes(out)


def mega_key16_iv(key32: bytes) -> Tuple[bytes, bytes]:
    key16 = bytes(a ^ b for a, b in zip(key32[:16], key32[16:32]))
    iv = key32[16:24] + b"\x00" * 8
    return key16, iv


def _openssl_bin() -> str:
    for p in ("/usr/bin/openssl", "/usr/local/bin/openssl"):
        if os.path.isfile(p):
            return p
    import shutil

    return shutil.which("openssl") or ""


def openssl_cbc_nopad(ct: bytes, key16: bytes) -> bytes:
    ob = _openssl_bin()
    if not ob:
        raise FileNotFoundError("openssl")
    p = subprocess.run(
        [ob, "enc", "-d", "-aes-128-cbc", "-nopad", "-K", key16.hex(), "-iv", "00" * 16],
        input=ct,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=False,
    )
    if p.returncode != 0:
        raise RuntimeError(p.stderr.decode("utf-8", "replace"))
    return p.stdout


def openssl_ctr(ct: bytes, key16: bytes, iv16: bytes) -> bytes:
    ob = _openssl_bin()
    if not ob:
        raise FileNotFoundError("openssl")
    p = subprocess.run(
        [ob, "enc", "-d", "-aes-128-ctr", "-K", key16.hex(), "-iv", iv16.hex()],
        input=ct,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=False,
    )
    if p.returncode != 0:
        raise RuntimeError(p.stderr.decode("utf-8", "replace"))
    return p.stdout


def self_test() -> int:
    ob = _openssl_bin()
    if not ob:
        print("skip: openssl not found")
        return 0
    key = secrets.token_bytes(16)
    plain = secrets.token_bytes(48)
    pad = (16 - len(plain) % 16) % 16
    padded = plain + b"\x00" * pad
    enc = subprocess.run(
        [ob, "enc", "-aes-128-cbc", "-nopad", "-K", key.hex(), "-iv", "00" * 16],
        input=padded,
        stdout=subprocess.PIPE,
        check=True,
    ).stdout
    if aes128_cbc_decrypt_nopad(enc, key) != openssl_cbc_nopad(enc, key):
        print("CBC mismatch")
        return 1
    key32 = secrets.token_bytes(32)
    k16, iv = mega_key16_iv(key32)
    data = secrets.token_bytes(1003)
    ctr_enc = subprocess.run(
        [ob, "enc", "-aes-128-ctr", "-K", k16.hex(), "-iv", iv.hex()],
        input=data,
        stdout=subprocess.PIPE,
        check=True,
    ).stdout
    got = aes128_ctr_decrypt(ctr_enc, k16, iv)
    if got != openssl_ctr(ctr_enc, k16, iv) or got != data:
        print("CTR mismatch")
        return 1
    print("OK: pure Python AES matches openssl")
    return 0


if __name__ == "__main__":
    sys.exit(self_test())