  // ======================= Downcode =======================
  const DC_SCRIPT_HASH_KEY = 'amv.dcScriptHash.v1';
  const DC_PLAY_PL_NAME = 'Downcode — Đang phát';
  const DC_ADD_PL_NAME = 'Danh sách Downcode';
  const DC_RECENT_KEY = 'amv.dcRecent';
  const DC_RECENT_LABEL_KEY = 'amv.dcRecentLabels';
  const DC_AUDIO_EXT = ['wav', 'wave', 'flac', 'mp3', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'aif', 'aiff', 'aifc', 'alac', 'wma', 'ape', 'wv', 'dsf', 'dff', 'dsd', 'iso'];
  const DC_IMG_EXT = ['jpg', 'jpeg', 'png', 'webp'];
  const DC_MAX_PARALLEL = 2;
  const DC_SCRIPT = String.raw`import sys, os, json, base64, re, time, subprocess, urllib.request, urllib.error, struct, zlib, tarfile, html, shutil, tempfile, zipfile, hashlib, hmac, ctypes, array, http.cookiejar
from urllib.parse import urlsplit, parse_qs, urlencode, unquote

s_box = (
    0x63, 0x7C, 0x77, 0x7B, 0xF2, 0x6B, 0x6F, 0xC5, 0x30, 0x01, 0x67, 0x2B, 0xFE, 0xD7, 0xAB, 0x76,
    0xCA, 0x82, 0xC9, 0x7D, 0xFA, 0x59, 0x47, 0xF0, 0xAD, 0xD4, 0xA2, 0xAF, 0x9C, 0xA4, 0x72, 0xC0,
    0xB7, 0xFD, 0x93, 0x26, 0x36, 0x3F, 0xF7, 0xCC, 0x34, 0xA5, 0xE5, 0xF1, 0x71, 0xD8, 0x31, 0x15,
    0x04, 0xC7, 0x23, 0xC3, 0x18, 0x96, 0x05, 0x9A, 0x07, 0x12, 0x80, 0xE2, 0xEB, 0x27, 0xB2, 0x75,
    0x09, 0x83, 0x2C, 0x1A, 0x1B, 0x6E, 0x5A, 0xA0, 0x52, 0x3B, 0xD6, 0xB3, 0x29, 0xE3, 0x2F, 0x84,
    0x53, 0xD1, 0x00, 0xED, 0x20, 0xFC, 0xB1, 0x5B, 0x6A, 0xCB, 0xBE, 0x39, 0x4A, 0x4C, 0x58, 0xCF,
    0xD0, 0xEF, 0xAA, 0xFB, 0x43, 0x4D, 0x33, 0x85, 0x45, 0xF9, 0x02, 0x7F, 0x50, 0x3C, 0x9F, 0xA8,
    0x51, 0xA3, 0x40, 0x8F, 0x92, 0x9D, 0x38, 0xF5, 0xBC, 0xB6, 0xDA, 0x21, 0x10, 0xFF, 0xF3, 0xD2,
    0xCD, 0x0C, 0x13, 0xEC, 0x5F, 0x97, 0x44, 0x17, 0xC4, 0xA7, 0x7E, 0x3D, 0x64, 0x5D, 0x19, 0x73,
    0x60, 0x81, 0x4F, 0xDC, 0x22, 0x2A, 0x90, 0x88, 0x46, 0xEE, 0xB8, 0x14, 0xDE, 0x5E, 0x0B, 0xDB,
    0xE0, 0x32, 0x3A, 0x0A, 0x49, 0x06, 0x24, 0x5C, 0xC2, 0xD3, 0xAC, 0x62, 0x91, 0x95, 0xE4, 0x79,
    0xE7, 0xC8, 0x37, 0x6D, 0x8D, 0xD5, 0x4E, 0xA9, 0x6C, 0x56, 0xF4, 0xEA, 0x65, 0x7A, 0xAE, 0x08,
    0xBA, 0x78, 0x25, 0x2E, 0x1C, 0xA6, 0xB4, 0xC6, 0xE8, 0xDD, 0x74, 0x1F, 0x4B, 0xBD, 0x8B, 0x8A,
    0x70, 0x3E, 0xB5, 0x66, 0x48, 0x03, 0xF6, 0x0E, 0x61, 0x35, 0x57, 0xB9, 0x86, 0xC1, 0x1D, 0x9E,
    0xE1, 0xF8, 0x98, 0x11, 0x69, 0xD9, 0x8E, 0x94, 0x9B, 0x1E, 0x87, 0xE9, 0xCE, 0x55, 0x28, 0xDF,
    0x8C, 0xA1, 0x89, 0x0D, 0xBF, 0xE6, 0x42, 0x68, 0x41, 0x99, 0x2D, 0x0F, 0xB0, 0x54, 0xBB, 0x16,
)

inv_s_box = (
    0x52, 0x09, 0x6A, 0xD5, 0x30, 0x36, 0xA5, 0x38, 0xBF, 0x40, 0xA3, 0x9E, 0x81, 0xF3, 0xD7, 0xFB,
    0x7C, 0xE3, 0x39, 0x82, 0x9B, 0x2F, 0xFF, 0x87, 0x34, 0x8E, 0x43, 0x44, 0xC4, 0xDE, 0xE9, 0xCB,
    0x54, 0x7B, 0x94, 0x32, 0xA6, 0xC2, 0x23, 0x3D, 0xEE, 0x4C, 0x95, 0x0B, 0x42, 0xFA, 0xC3, 0x4E,
    0x08, 0x2E, 0xA1, 0x66, 0x28, 0xD9, 0x24, 0xB2, 0x76, 0x5B, 0xA2, 0x49, 0x6D, 0x8B, 0xD1, 0x25,
    0x72, 0xF8, 0xF6, 0x64, 0x86, 0x68, 0x98, 0x16, 0xD4, 0xA4, 0x5C, 0xCC, 0x5D, 0x65, 0xB6, 0x92,
    0x6C, 0x70, 0x48, 0x50, 0xFD, 0xED, 0xB9, 0xDA, 0x5E, 0x15, 0x46, 0x57, 0xA7, 0x8D, 0x9D, 0x84,
    0x90, 0xD8, 0xAB, 0x00, 0x8C, 0xBC, 0xD3, 0x0A, 0xF7, 0xE4, 0x58, 0x05, 0xB8, 0xB3, 0x45, 0x06,
    0xD0, 0x2C, 0x1E, 0x8F, 0xCA, 0x3F, 0x0F, 0x02, 0xC1, 0xAF, 0xBD, 0x03, 0x01, 0x13, 0x8A, 0x6B,
    0x3A, 0x91, 0x11, 0x41, 0x4F, 0x67, 0xDC, 0xEA, 0x97, 0xF2, 0xCF, 0xCE, 0xF0, 0xB4, 0xE6, 0x73,
    0x96, 0xAC, 0x74, 0x22, 0xE7, 0xAD, 0x35, 0x85, 0xE2, 0xF9, 0x37, 0xE8, 0x1C, 0x75, 0xDF, 0x6E,
    0x47, 0xF1, 0x1A, 0x71, 0x1D, 0x29, 0xC5, 0x89, 0x6F, 0xB7, 0x62, 0x0E, 0xAA, 0x18, 0xBE, 0x1B,
    0xFC, 0x56, 0x3E, 0x4B, 0xC6, 0xD2, 0x79, 0x20, 0x9A, 0xDB, 0xC0, 0xFE, 0x78, 0xCD, 0x5A, 0xF4,
    0x1F, 0xDD, 0xA8, 0x33, 0x88, 0x07, 0xC7, 0x31, 0xB1, 0x12, 0x10, 0x59, 0x27, 0x80, 0xEC, 0x5F,
    0x60, 0x51, 0x7F, 0xA9, 0x19, 0xB5, 0x4A, 0x0D, 0x2D, 0xE5, 0x7A, 0x9F, 0x93, 0xC9, 0x9C, 0xEF,
    0xA0, 0xE0, 0x3B, 0x4D, 0xAE, 0x2A, 0xF5, 0xB0, 0xC8, 0xEB, 0xBB, 0x3C, 0x83, 0x53, 0x99, 0x61,
    0x17, 0x2B, 0x04, 0x7E, 0xBA, 0x77, 0xD6, 0x26, 0xE1, 0x69, 0x14, 0x63, 0x55, 0x21, 0x0C, 0x7D,
)


def sub_bytes(s):
    for i in range(4):
        for j in range(4):
            s[i][j] = s_box[s[i][j]]


def inv_sub_bytes(s):
    for i in range(4):
        for j in range(4):
            s[i][j] = inv_s_box[s[i][j]]


def shift_rows(s):
    s[0][1], s[1][1], s[2][1], s[3][1] = s[1][1], s[2][1], s[3][1], s[0][1]
    s[0][2], s[1][2], s[2][2], s[3][2] = s[2][2], s[3][2], s[0][2], s[1][2]
    s[0][3], s[1][3], s[2][3], s[3][3] = s[3][3], s[0][3], s[1][3], s[2][3]


def inv_shift_rows(s):
    s[0][1], s[1][1], s[2][1], s[3][1] = s[3][1], s[0][1], s[1][1], s[2][1]
    s[0][2], s[1][2], s[2][2], s[3][2] = s[2][2], s[3][2], s[0][2], s[1][2]
    s[0][3], s[1][3], s[2][3], s[3][3] = s[1][3], s[2][3], s[3][3], s[0][3]

def add_round_key(s, k):
    for i in range(4):
        for j in range(4):
            s[i][j] ^= k[i][j]


# learned from https://web.archive.org/web/20100626212235/http://cs.ucsb.edu/~koc/cs178/projects/JT/aes.c
xtime = lambda a: (((a << 1) ^ 0x1B) & 0xFF) if (a & 0x80) else (a << 1)


def mix_single_column(a):
    # see Sec 4.1.2 in The Design of Rijndael
    t = a[0] ^ a[1] ^ a[2] ^ a[3]
    u = a[0]
    a[0] ^= t ^ xtime(a[0] ^ a[1])
    a[1] ^= t ^ xtime(a[1] ^ a[2])
    a[2] ^= t ^ xtime(a[2] ^ a[3])
    a[3] ^= t ^ xtime(a[3] ^ u)


def mix_columns(s):
    for i in range(4):
        mix_single_column(s[i])


def inv_mix_columns(s):
    # see Sec 4.1.3 in The Design of Rijndael
    for i in range(4):
        u = xtime(xtime(s[i][0] ^ s[i][2]))
        v = xtime(xtime(s[i][1] ^ s[i][3]))
        s[i][0] ^= u
        s[i][1] ^= v
        s[i][2] ^= u
        s[i][3] ^= v

    mix_columns(s)


r_con = (
    0x00, 0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40,
    0x80, 0x1B, 0x36, 0x6C, 0xD8, 0xAB, 0x4D, 0x9A,
    0x2F, 0x5E, 0xBC, 0x63, 0xC6, 0x97, 0x35, 0x6A,
    0xD4, 0xB3, 0x7D, 0xFA, 0xEF, 0xC5, 0x91, 0x39,
)


def bytes2matrix(text):
    """ Converts a 16-byte array into a 4x4 matrix.  """
    return [list(text[i:i+4]) for i in range(0, len(text), 4)]

def matrix2bytes(matrix):
    """ Converts a 4x4 matrix into a 16-byte array.  """
    return bytes(sum(matrix, []))

def xor_bytes(a, b):
    """ Returns a new byte array with the elements xor'ed. """
    return bytes(i^j for i, j in zip(a, b))

def inc_bytes(a):
    """ Returns a new byte array with the value increment by 1 """
    out = list(a)
    for i in reversed(range(len(out))):
        if out[i] == 0xFF:
            out[i] = 0
        else:
            out[i] += 1
            break
    return bytes(out)

def pad(plaintext):
    """
    Pads the given plaintext with PKCS#7 padding to a multiple of 16 bytes.
    Note that if the plaintext size is a multiple of 16,
    a whole block will be added.
    """
    padding_len = 16 - (len(plaintext) % 16)
    padding = bytes([padding_len] * padding_len)
    return plaintext + padding

def unpad(plaintext):
    """
    Removes a PKCS#7 padding, returning the unpadded text and ensuring the
    padding was correct.
    """
    padding_len = plaintext[-1]
    assert padding_len > 0
    message, padding = plaintext[:-padding_len], plaintext[-padding_len:]
    assert all(p == padding_len for p in padding)
    return message

def split_blocks(message, block_size=16, require_padding=True):
        assert len(message) % block_size == 0 or not require_padding
        return [message[i:i+16] for i in range(0, len(message), block_size)]


class AES:
    """
    Class for AES-128 encryption with CBC mode and PKCS#7.

    This is a raw implementation of AES, without key stretching or IV
    management. Unless you need that, please use 'encrypt' and 'decrypt'.
    """
    rounds_by_key_size = {16: 10, 24: 12, 32: 14}
    def __init__(self, master_key):
        """
        Initializes the object with a given key.
        """
        assert len(master_key) in AES.rounds_by_key_size
        self.n_rounds = AES.rounds_by_key_size[len(master_key)]
        self._key_matrices = self._expand_key(master_key)

    def _expand_key(self, master_key):
        """
        Expands and returns a list of key matrices for the given master_key.
        """
        # Initialize round keys with raw key material.
        key_columns = bytes2matrix(master_key)
        iteration_size = len(master_key) // 4

        i = 1
        while len(key_columns) < (self.n_rounds + 1) * 4:
            # Copy previous word.
            word = list(key_columns[-1])

            # Perform schedule_core once every "row".
            if len(key_columns) % iteration_size == 0:
                # Circular shift.
                word.append(word.pop(0))
                # Map to S-BOX.
                word = [s_box[b] for b in word]
                # XOR with first byte of R-CON, since the others bytes of R-CON are 0.
                word[0] ^= r_con[i]
                i += 1
            elif len(master_key) == 32 and len(key_columns) % iteration_size == 4:
                # Run word through S-box in the fourth iteration when using a
                # 256-bit key.
                word = [s_box[b] for b in word]

            # XOR with equivalent word from previous iteration.
            word = xor_bytes(word, key_columns[-iteration_size])
            key_columns.append(word)

        # Group key words in 4x4 byte matrices.
        return [key_columns[4*i : 4*(i+1)] for i in range(len(key_columns) // 4)]

    def encrypt_block(self, plaintext):
        """
        Encrypts a single block of 16 byte long plaintext.
        """
        assert len(plaintext) == 16

        plain_state = bytes2matrix(plaintext)

        add_round_key(plain_state, self._key_matrices[0])

        for i in range(1, self.n_rounds):
            sub_bytes(plain_state)
            shift_rows(plain_state)
            mix_columns(plain_state)
            add_round_key(plain_state, self._key_matrices[i])

        sub_bytes(plain_state)
        shift_rows(plain_state)
        add_round_key(plain_state, self._key_matrices[-1])

        return matrix2bytes(plain_state)

    def decrypt_block(self, ciphertext):
        """
        Decrypts a single block of 16 byte long ciphertext.
        """
        assert len(ciphertext) == 16

        cipher_state = bytes2matrix(ciphertext)

        add_round_key(cipher_state, self._key_matrices[-1])
        inv_shift_rows(cipher_state)
        inv_sub_bytes(cipher_state)

        for i in range(self.n_rounds - 1, 0, -1):
            add_round_key(cipher_state, self._key_matrices[i])
            inv_mix_columns(cipher_state)
            inv_shift_rows(cipher_state)
            inv_sub_bytes(cipher_state)

        add_round_key(cipher_state, self._key_matrices[0])

        return matrix2bytes(cipher_state)

def aes128_cbc_decrypt_nopad(ciphertext, key16, iv16=None):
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



def _openssl_bin():
    import shutil
    if os.environ.get('AMV_DOWNCODE_NO_OPENSSL', '') in ('1', 'true', 'yes'):
        return ''
    if os.name == 'nt':
        for c in (os.environ.get('OPENSSL_BIN', '').strip(), shutil.which('openssl')):
            if c and os.path.isfile(c):
                return c
        for p in (r'C:\Program Files\Git\usr\bin\openssl.exe', r'C:\Program Files\OpenSSL-Win64\bin\openssl.exe'):
            if os.path.isfile(p):
                return p
        return ''
    c = os.environ.get('OPENSSL_BIN', '').strip()
    if c and os.path.isfile(c):
        return c
    w = shutil.which('openssl')
    if w:
        return w
    for p in ('/opt/homebrew/bin/openssl', '/usr/local/bin/openssl', '/usr/bin/openssl'):
        if os.path.isfile(p):
            return p
    return ''

def _aes_cbc_nopad(ct, key16):
    try:
        ob = _openssl_bin()
        if ob:
            p = subprocess.run([ob, 'enc', '-d', '-aes-128-cbc', '-nopad', '-K', key16.hex(), '-iv', '00'*16], input=ct, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
            if p.returncode == 0:
                return p.stdout
    except Exception:
        pass
    return aes128_cbc_decrypt_nopad(ct, key16)

class _MegaCtrDecryptor(object):
    def __init__(self, key16, iv16):
        self._aes = AES(key16)
        self._ctr = bytearray(iv16)
        self._stream = b''
    def feed(self, data):
        out = bytearray()
        pos = 0
        while pos < len(data):
            if not self._stream:
                self._stream = self._aes.encrypt_block(bytes(self._ctr))
                for i in range(15, -1, -1):
                    self._ctr[i] = (self._ctr[i] + 1) & 0xFF
                    if self._ctr[i]:
                        break
            n = min(len(self._stream), len(data) - pos)
            for i in range(n):
                out.append(data[pos + i] ^ self._stream[i])
            self._stream = self._stream[n:]
            pos += n
        return bytes(out)

def _b64u(s):
    s = str(s or '').replace('-', '+').replace('_', '/')
    if len(s) % 4:
        s += '=' * (4 - len(s) % 4)
    return base64.b64decode(s)

def _json_write(obj, outfile):
    txt = json.dumps(obj, ensure_ascii=True)
    if outfile:
        try:
            d = os.path.dirname(outfile)
            if d:
                os.makedirs(d, exist_ok=True)
            tmp = outfile + '.tmp'
            with open(tmp, 'w', encoding='utf-8') as w:
                w.write(txt)
            os.replace(tmp, outfile)
        except Exception:
            pass
    print(txt)

def _post_json(url, body, headers=None, timeout=25):
    data = json.dumps(body, separators=(',', ':')).encode('utf-8')
    h = {'User-Agent': 'Mozilla/5.0', 'Content-Type': 'application/json'}
    if headers:
        h.update(headers)
    req = urllib.request.Request(url, data=data, headers=h, method='POST')
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.getcode(), r.read()
    except urllib.error.HTTPError as e:
        try:
            return e.code, e.read()
        except Exception:
            return e.code, b''

def _decode_text(data, default=''):
    try:
        return data.decode('utf-8', 'replace')
    except Exception:
        return default

def _mega_err(code):
    if code == -9:
        return {'ok': False, 'code': 'not_found', 'error': 'Link đã hết hạn hoặc không tồn tại'}
    if code == -14:
        return {'ok': False, 'code': 'password', 'error': 'Link có mật khẩu, chưa hỗ trợ'}
    if code == -3:
        return {'ok': False, 'code': 'busy', 'error': 'Máy chủ bận, thử lại sau'}
    return {'ok': False, 'code': 'api', 'error': 'Lỗi transfer.it (' + str(code) + ')'}

def _cs(xh, seq, body, with_x=True):
    url = 'https://bt7.api.mega.co.nz/cs?id=' + str(seq) + (('&x=' + xh) if with_x else '')
    last = None
    for i in range(4):
        try:
            code, raw = _post_json(url, body)
            if code != 200:
                return {'ok': False, 'code': 'network', 'error': 'Máy chủ transfer.it trả về mã ' + str(code)}
            data = json.loads(raw.decode('utf-8', 'replace'))
            if isinstance(data, list) and data:
                first = data[0]
                if isinstance(first, int):
                    if first == -3 and i < 3:
                        time.sleep(0.6)
                        continue
                    return _mega_err(first)
                if isinstance(first, dict) and isinstance(first.get('e'), int):
                    if first.get('e') == -3 and i < 3:
                        time.sleep(0.6)
                        continue
                    return _mega_err(first.get('e'))
                return {'ok': True, 'data': first}
            if isinstance(data, int):
                if data == -3 and i < 3:
                    time.sleep(0.6)
                    continue
                return _mega_err(data)
            return {'ok': False, 'code': 'api', 'error': 'Phản hồi transfer.it không hợp lệ'}
        except Exception as e:
            last = e
            if i < 3:
                time.sleep(0.5)
    return {'ok': False, 'code': 'network', 'error': 'Không kết nối được transfer.it'}

GD_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36'
GD_EMBEDDED_BASE = 'https://drive.google.com/embeddedfolderview'
GD_AUDIO_EXT = {'wav', 'wave', 'flac', 'mp3', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'aif', 'aiff', 'aifc', 'alac', 'wma', 'ape', 'wv', 'dsf', 'dff', 'dsd', 'iso'}
GD_IMG_EXT = {'jpg', 'jpeg', 'png', 'webp'}
GD_ARCHIVE_EXT = {'zip', 'rar', '7z'}
TI_ARCHIVE_EXT = {'zip', 'rar', '7z'}
def _amv_dc_cache_root():
    env = os.environ.get('AMV_DC_CACHE')
    if env:
        return env
    try:
        here = os.path.dirname(os.path.abspath(__file__))
        marker = os.path.join(here, 'amv-dc-cache-root.txt')
        if os.path.isfile(marker):
            with open(marker, 'r', encoding='utf-8') as f:
                v = f.read().strip()
            if v:
                return v
    except Exception:
        pass
    return os.path.join(tempfile.gettempdir(), 'amv-downcode-cache')
GD_CACHE = _amv_dc_cache_root()

def _gd_norm_rk(v):
    s = str(v or '').strip()
    return '' if s == '-' else s

GD_DIAG_BODY_MAX = 65536
GD_DIAG_HEADER_MAX = 16
GD_DIAG_HEADERS = ('content-type', 'content-length', 'content-range', 'content-disposition', 'location', 'date', 'server', 'cache-control', 'expires', 'accept-ranges', 'retry-after')
GD_REASON_TEXT = {
    'quota': ('Google Drive đã vượt quá hạn mức lượt tải cho tệp này.', 'Google Drive download quota exceeded for this file.'),
    'login': ('Google Drive yêu cầu đăng nhập để tải tệp này.', 'Google Drive requires a signed-in Google account.'),
    'permission': ('Link Google Drive ở chế độ riêng tư hoặc không có quyền truy cập.', 'This Google Drive link is private or permission is denied.'),
    'not_found': ('Không tìm thấy tệp hoặc thư mục Google Drive.', 'Google Drive file or folder was not found.'),
    'virus_scan': ('Google Drive trả về trang cảnh báo quét vi rút thay vì tệp.', 'Google Drive returned a virus-scan warning page instead of the file.'),
    'virus_confirm_failed': ('Không vượt qua được bước xác nhận quét vi rút của Google Drive.', 'Could not pass the Google Drive virus-scan confirmation step.'),
    'html': ('Google Drive trả về trang HTML thay vì nội dung tệp.', 'Google Drive returned an HTML page instead of file data.'),
    'network': ('Không kết nối được tới Google Drive.', 'Could not connect to Google Drive.'),
    'ssl_cert': ('Lỗi chứng chỉ SSL khi kết nối Google Drive.', 'SSL certificate verification failed while connecting to Google Drive.'),
    'http_error': ('Google Drive trả về mã lỗi HTTP.', 'Google Drive returned an HTTP error status.'),
    'range': ('Google Drive không hỗ trợ tải theo khoảng byte.', 'Google Drive did not honor the byte range request.'),
    'zip': ('Không đọc được cấu trúc tệp ZIP từ Google Drive.', 'Could not read the ZIP structure from Google Drive.'),
    'download_failed': ('Tải tệp từ Google Drive thất bại.', 'Downloading from Google Drive failed.'),
    'extract': ('Giải nén tệp tải từ Google Drive thất bại.', 'Extracting the archive downloaded from Google Drive failed.'),
    'empty': ('Google Drive trả về tệp rỗng.', 'Google Drive returned an empty file.'),
    'size': ('Tệp tải từ Google Drive không đủ dung lượng.', 'The file downloaded from Google Drive has the wrong size.'),
    'crc': ('CRC tệp tải từ Google Drive không khớp.', 'CRC check failed for the file downloaded from Google Drive.'),
    'io': ('Không ghi được tệp tải từ Google Drive.', 'Could not write the downloaded Google Drive file.'),
    'unsupported': ('Định dạng tệp Google Drive chưa được hỗ trợ.', 'This Google Drive file format is not supported.'),
    'invalid': ('Link hoặc yêu cầu Google Drive không hợp lệ.', 'Invalid Google Drive link or request.'),
}
GD_CODE_REASON = {
    'quota': 'quota', 'private': 'permission', 'not_found': 'not_found', 'html': 'html',
    'network': 'network', 'range': 'range', 'zip': 'zip', 'extract': 'extract',
    'empty': 'empty', 'size': 'size', 'crc': 'crc', 'io': 'io',
    'unsupported': 'unsupported', 'invalid': 'invalid', 'missing_tool': 'extract',
    'archive_tool_password_required': 'extract', 'zip_aes': 'extract', 'zip_aes_unsupported': 'extract',
    'timeout': 'extract', 'paused': 'download_failed', 'cancelled': 'download_failed',
}
GD_CODE_CATEGORY = {
    'quota': 'QUOTA_EXCEEDED', 'private': 'PERMISSION_DENIED', 'not_found': 'NOT_FOUND',
    'html': 'HTML_RESPONSE', 'network': 'NETWORK_ERROR', 'range': 'RANGE_UNSUPPORTED',
    'zip': 'ZIP_ERROR', 'extract': 'EXTRACT_FAILED', 'empty': 'EMPTY_RESPONSE',
    'size': 'SIZE_MISMATCH', 'crc': 'CRC_MISMATCH', 'io': 'IO_ERROR',
    'unsupported': 'UNSUPPORTED', 'invalid': 'INVALID_REQUEST', 'missing_tool': 'EXTRACT_TOOL_MISSING',
    'archive_tool_password_required': 'EXTRACT_PASSWORD_TOOL_MISSING', 'zip_aes': 'UNSUPPORTED_ZIP_AES',
    'zip_aes_unsupported': 'UNSUPPORTED_ZIP_AES', 'timeout': 'EXTRACT_TIMEOUT',
    'paused': 'PAUSED', 'cancelled': 'CANCELLED',
}

def _gd_safe_headers(headers):
    out = {}
    if not headers:
        return out
    try:
        items = list(headers.items())
    except Exception:
        return out
    for k, v in items[:32]:
        lk = str(k or '').strip().lower()
        if not lk:
            continue
        if any(w in lk for w in ('cookie', 'authorization', 'auth', 'token', 'secret', 'password', 'key', 'session')):
            continue
        if lk in GD_DIAG_HEADERS or lk.startswith('x-goog-'):
            if len(out) >= GD_DIAG_HEADER_MAX:
                break
            s = str(v if v is not None else '')
            if len(s) > 512:
                s = s[:512] + '...'
            out[str(k)] = s
    return out

def _gd_headers_content_type(headers):
    if not headers:
        return ''
    try:
        return str(headers.get('Content-Type') or headers.get('content-type') or '')
    except Exception:
        return ''

def _gd_text(body):
    if body is None:
        return ''
    if isinstance(body, str):
        return body
    try:
        return body.decode('utf-8', 'replace')
    except Exception:
        try:
            return str(body)
        except Exception:
            return ''

def _gd_clip_body(text):
    s = _gd_text(text)
    raw = len(s)
    try:
        encoded = s.encode('utf-8', 'replace')
    except Exception:
        encoded = s.encode('utf-8', 'ignore')
    if len(encoded) <= GD_DIAG_BODY_MAX:
        return s, raw, False
    lo, hi = 0, len(s)
    while lo < hi:
        mid = (lo + hi + 1) // 2
        try:
            n = len(s[:mid].encode('utf-8', 'replace'))
        except Exception:
            n = mid
        if n <= GD_DIAG_BODY_MAX:
            lo = mid
        else:
            hi = mid - 1
    return s[:lo], raw, True

def _gd_make_diag(code, category, reason_key, status=0, url='', final_url='', content_type='',
                  headers=None, body='', method='GET', operation='', stage='', link='', extra=None):
    reason_key = reason_key or GD_CODE_REASON.get(code) or 'download_failed'
    pair = GD_REASON_TEXT.get(reason_key) or GD_REASON_TEXT['download_failed']
    b, blen, btrunc = _gd_clip_body(body)
    d = {
        'source': 'gdrive',
        'operation': str(operation or ''),
        'stage': str(stage or ''),
        'code': str(code or 'error'),
        'category': str(category or ''),
        'reasonKey': str(reason_key or ''),
        'reasonVi': pair[0],
        'reasonEn': pair[1],
        'httpStatus': int(status or 0),
        'method': str(method or 'GET').upper(),
        'url': str(url or ''),
        'finalUrl': str(final_url or ''),
        'contentType': str(content_type or ''),
        'headers': _gd_safe_headers(headers),
        'body': b,
        'bodyBytes': int(blen),
        'bodyTruncated': bool(btrunc),
        'link': str(link or ''),
    }
    if extra:
        for k, v in extra.items():
            if k not in ('headers', 'body') and v is not None:
                d[k] = v
    return d

def _gd_local_diag(code, msg='', operation='', stage='', link=''):
    key = GD_CODE_REASON.get(code) or 'download_failed'
    cat = GD_CODE_CATEGORY.get(code) or 'DOWNLOAD_FAILED'
    return _gd_make_diag(code, cat, key, operation=operation, stage=stage, link=link, extra={'message': str(msg or '')[:300]})

def _gd_link_for(fid, rk=''):
    u = 'https://drive.google.com/file/d/' + str(fid or '') + '/view'
    if rk:
        u += '?' + urlencode({'resourcekey': rk})
    return u

def _gd_err(code, msg, diag=None):
    out = {'ok': False, 'code': code, 'error': msg}
    if diag:
        out['diag'] = diag
    return out

def _gd_ensure_diag(err, fid='', rk='', operation='', stage='', link=''):
    if not isinstance(err, dict) or err.get('ok') or err.get('diag'):
        return err
    lk = link or (_gd_link_for(fid, rk) if fid else '')
    err['diag'] = _gd_local_diag(err.get('code') or 'error', err.get('error') or '', operation=operation, stage=stage, link=lk)
    if fid and not err['diag'].get('url'):
        err['diag']['url'] = _gd_download_url(fid, rk)
    return err

def _gd_ext(name):
    base = str(name or '').replace('\\', '/').split('/')[-1]
    if '.' not in base:
        return ''
    return base.rsplit('.', 1)[1].lower()

def _gd_strip_ext(name):
    base = str(name or '').replace('\\', '/').split('/')[-1]
    if '.' in base:
        return base.rsplit('.', 1)[0]
    return base

def _gd_nat_key(s):
    return [int(p) if p.isdigit() else p.lower() for p in re.split(r'(\d+)', str(s or ''))]

def _gd_parse_link(link):
    try:
        u = urlsplit(link)
    except Exception:
        return None
    host = (u.hostname or '').lower()
    if host.startswith('www.'):
        host = host[4:]
    if host not in ('drive.google.com', 'docs.google.com'):
        return None
    q = parse_qs(u.query or '')
    rk = (q.get('resourcekey') or [''])[0].strip()
    path = u.path or ''
    typ = 'file'
    fid = ''
    m = re.search(r'/folders/([A-Za-z0-9_-]{10,})', path)
    if m:
        fid = m.group(1)
        typ = 'folder'
    if not fid:
        m = re.search(r'/file/d/([A-Za-z0-9_-]{10,})', path)
        if m:
            fid = m.group(1)
    if not fid:
        m = re.search(r'/(?:document|spreadsheets|presentation|drawings|forms)/d/([A-Za-z0-9_-]{10,})', path)
        if m:
            fid = m.group(1)
    if not fid:
        v = (q.get('id') or [''])[0].strip()
        if re.match(r'^[A-Za-z0-9_-]{10,}$', v):
            fid = v
    if not fid or not re.match(r'^[A-Za-z0-9_-]{10,}$', fid):
        return None
    if re.search(r'/(?:drive/)?(?:u/\d+/)?folders/', path):
        typ = 'folder'
    return {'type': typ, 'id': fid, 'resourceKey': rk}

def _gd_attr(tag, name):
    m = re.search(r'\b' + name + r'\s*=\s*(?:"([^"]*)"|\'([^\']*)\'|([^\s>]+))', tag, re.I)
    if not m:
        return ''
    v = m.group(1)
    if v is None:
        v = m.group(2)
    if v is None:
        v = m.group(3)
    return html.unescape(v or '')

def _gd_headers(fid, rk='', extra=None):
    h = {'User-Agent': GD_UA, 'Accept': '*/*', 'Accept-Language': 'vi,en;q=0.8'}
    if fid and rk:
        h['X-Goog-Drive-Resource-Keys'] = str(fid) + '/' + str(rk)
    if extra:
        h.update(extra)
    return h

def _gd_download_url(fid, rk=''):
    q = [('id', fid), ('export', 'download'), ('confirm', 't')]
    if rk:
        q.append(('resourcekey', rk))
    return 'https://drive.usercontent.google.com/download?' + urlencode(q)

def _gd_cd_filename(cd):
    if not cd:
        return ''
    m = re.search(r'filename\*\s*=\s*([^;]+)', cd, re.I)
    if m:
        v = m.group(1).strip().strip('"')
        if "''" in v:
            v = v.split("''", 1)[1]
        try:
            v = unquote(v)
        except Exception:
            pass
        return v
    m = re.search(r'filename\s*=\s*"((?:[^"\\]|\\.)*)"', cd, re.I)
    if m:
        return m.group(1).replace('\\"', '"')
    m = re.search(r'filename\s*=\s*([^;]+)', cd, re.I)
    if m:
        return m.group(1).strip().strip('"')
    return ''

def _gd_confirm_request(body, fallback=''):
    txt = _gd_text(body)
    if '<input' not in txt.lower():
        return None
    form_tag = ''
    form_body = txt
    for fm in re.finditer(r'<form\b[^>]*>([\s\S]*?)</form>', txt, re.I):
        if re.search(r'<input\b[^>]*\bname\s*=\s*["\']?confirm\b', fm.group(0), re.I):
            tag_m = re.match(r'<form\b[^>]*>', fm.group(0), re.I)
            form_tag = tag_m.group(0) if tag_m else ''
            form_body = fm.group(1)
            break
    inputs = {}
    for m in re.finditer(r'<input\b[^>]*>', form_body, re.I):
        tag = m.group(0)
        n = _gd_attr(tag, 'name')
        if n:
            inputs[n] = _gd_attr(tag, 'value')
    if 'confirm' not in inputs:
        return None
    action = ''
    method = 'get'
    if not form_tag:
        fm = re.search(r'<form\b[^>]*>', txt, re.I)
        if fm:
            form_tag = fm.group(0)
    if form_tag:
        action = _gd_attr(form_tag, 'action')
        method = (_gd_attr(form_tag, 'method') or 'get').strip().lower()
    if not action:
        action = 'https://drive.usercontent.google.com/download'
    elif action.startswith('//'):
        try:
            u = urlsplit(fallback)
            action = (u.scheme or 'https') + ':' + action
        except Exception:
            action = 'https:' + action
    elif action.startswith('/'):
        try:
            u = urlsplit(fallback)
            action = (u.scheme or 'https') + '://' + u.netloc + action
        except Exception:
            action = 'https://drive.usercontent.google.com/download'
    elif not re.match(r'^https?://', action, re.I):
        action = 'https://drive.usercontent.google.com/download'
    payload = urlencode(inputs)
    if method == 'post':
        return {'url': action, 'method': 'POST', 'data': payload.encode('utf-8'), 'inputs': inputs}
    sep = '&' if '?' in action else '?'
    return {'url': action + sep + payload, 'method': 'GET', 'data': None, 'inputs': inputs}

def _gd_confirm_url(body, fallback=''):
    req = _gd_confirm_request(body, fallback)
    return req['url'] if req else ''

def _gd_detect_kind(status, body, final_url=''):
    txt = _gd_text(body)
    low = txt.lower()
    plain = html.unescape(re.sub(r'<[^>]+>', ' ', txt)).lower()
    plain = re.sub(r'\s+', ' ', plain)
    hay = low + '\n' + plain
    fu = str(final_url or '').lower()
    if status == 404 or 'file not found' in hay or '404. that' in hay or "doesn't exist" in hay or 'không tìm thấy' in hay or 'khong tim thay' in hay or 'không tồn tại' in hay or 'khong ton tai' in hay or 'đã bị xoá' in hay or 'da bi xoa' in hay:
        return 'not_found', 'NOT_FOUND', 'not_found'
    if status == 429 or 'quota exceeded' in hay or 'download quota' in hay or 'too many users have viewed or downloaded' in hay or 'vượt quá hạn mức' in hay or 'vuot qua han muc' in hay or 'quá nhiều người dùng' in hay or 'qua nhieu nguoi dung' in hay or 'không thể xem hoặc tải tệp này' in hay or 'khong the xem hoac tai tep nay' in hay:
        return 'quota', 'QUOTA_EXCEEDED', 'quota'
    if status == 401 or 'accounts.google.com' in fu or 'accounts.google.com' in hay or 'bạn cần đăng nhập' in hay or 'ban can dang nhap' in hay or 'đăng nhập' in hay or 'dang nhap' in hay or 'sign in' in hay:
        return 'private', 'LOGIN_REQUIRED', 'login'
    if status == 403 or 'you need access' in hay or 'request access' in hay or 'need permission' in hay or 'permission denied' in hay or 'cần quyền truy cập' in hay or 'can quyen truy cap' in hay or 'không có quyền' in hay or 'khong co quyen' in hay or 'bạn không có quyền' in hay or 'chế độ riêng tư' in hay or 'che do rieng tu' in hay:
        return 'private', 'PERMISSION_DENIED', 'permission'
    if ('download-form' in low and 'confirm' in low) or 'virus scan warning' in hay or 'cảnh báo quét vi rút' in hay or 'canh bao quet vi rut' in hay or 'cảnh báo quét virus' in hay or 'vẫn tải xuống' in hay or 'van tai xuong' in hay or 'download anyway' in hay:
        return 'html', 'VIRUS_SCAN_CONFIRM', 'virus_scan'
    if status >= 400:
        return 'html', 'HTTP_' + str(status), 'http_error'
    if '<html' in low or '<!doctype' in low:
        return 'html', 'HTML_RESPONSE', 'html'
    return None

def _gd_err_message(code, category, reason_key, status):
    if reason_key == 'quota':
        return 'Google Drive tạm giới hạn lượt tải, thử lại sau'
    if reason_key == 'login':
        return 'Google Drive yêu cầu đăng nhập để tải tệp này'
    if reason_key == 'permission':
        return 'Link Google Drive ở chế độ riêng tư, cần quyền truy cập'
    if reason_key == 'not_found':
        return 'File Google Drive không tồn tại hoặc đã bị xoá'
    if reason_key == 'virus_confirm_failed':
        return 'Google Drive không vượt qua được bước xác nhận quét vi rút'
    if reason_key == 'virus_scan':
        return 'Google Drive trả về trang cảnh báo quét vi rút'
    if reason_key == 'http_error':
        return 'Google Drive trả về mã lỗi HTTP ' + str(status)
    return 'Google Drive không trả về file hợp lệ'

def _gd_error_from(status, body, final_url='', fallback=True, req_url='', headers=None, operation='', stage='', method='GET', link=''):
    kind = _gd_detect_kind(status, body, final_url)
    if kind:
        code, category, reason_key = kind
        if reason_key == 'virus_scan' and not fallback:
            return None
        if category == 'VIRUS_SCAN_CONFIRM':
            if not fallback:
                return None
            category = 'VIRUS_SCAN_CONFIRM_FAILED'
            reason_key = 'virus_confirm_failed'
        elif reason_key == 'http_error':
            category = 'HTTP_' + str(status)
        msg = _gd_err_message(code, category, reason_key, status)
        diag = _gd_make_diag(code, category, reason_key, status=status, url=req_url, final_url=final_url,
                             content_type=_gd_headers_content_type(headers), headers=headers, body=_gd_text(body),
                             method=method, operation=operation, stage=stage, link=link)
        return _gd_err(code, msg, diag)
    if not fallback:
        return None
    diag = _gd_make_diag('html', 'HTML_RESPONSE', 'html', status=status, url=req_url, final_url=final_url,
                         content_type=_gd_headers_content_type(headers), headers=headers, body=_gd_text(body),
                         method=method, operation=operation, stage=stage, link=link)
    return _gd_err('html', 'Google Drive không trả về file hợp lệ', diag)

def _gd_network_error(exc, url='', operation='', stage='', method='GET', link=''):
    detail = str(exc or '')
    low = detail.lower()
    is_ssl = ('certificate' in low and 'verify' in low) or 'sslcertverificationerror' in low or ('ssl' in low and 'certificate' in low)
    if is_ssl:
        key, category, code = 'ssl_cert', 'SSL_CERT_ERROR', 'network'
        msg = 'Lỗi chứng chỉ SSL khi kết nối Google Drive'
    else:
        key, category, code = 'network', 'NETWORK_ERROR', 'network'
        msg = 'Không kết nối được Google Drive'
    diag = _gd_make_diag(code, category, key, status=0, url=url, method=method, operation=operation, stage=stage,
                         link=link, extra={'networkError': detail[:300]})
    return _gd_err(code, msg, diag)

def _gd_status_err(status_path, code, msg, err=None, fid='', rk='', operation='', stage=''):
    if isinstance(err, dict):
        _gd_ensure_diag(err, fid, rk, operation, stage)
    obj = {'state': 'error', 'code': code, 'error': msg}
    diag = None
    if isinstance(err, dict):
        diag = err.get('diag')
    if diag:
        obj['diag'] = diag
    _status_job(status_path, obj)

class _PReader(object):
    def __init__(self, resp, prefix, final_url):
        self._resp = resp
        self._prefix = prefix or b''
        self._final_url = final_url or ''
        self.headers = resp.headers
        self.status = getattr(resp, 'status', None) or resp.getcode()
        self.url = self._final_url
    def geturl(self):
        return self._final_url
    def read(self, n=-1):
        if n is None:
            n = -1
        if not self._prefix:
            return self._resp.read(n)
        if n < 0:
            data = self._prefix + self._resp.read()
            self._prefix = b''
            return data
        if n == 0:
            return b''
        if n <= len(self._prefix):
            data = self._prefix[:n]
            self._prefix = self._prefix[n:]
            return data
        data = self._prefix + self._resp.read(n - len(self._prefix))
        self._prefix = b''
        return data
    def close(self):
        try:
            self._resp.close()
        except Exception:
            pass
    def __enter__(self):
        return self
    def __exit__(self, *a):
        self.close()

def _gd_open(fid, rk='', range_header=None, timeout=30, operation='', stage='download', link=''):
    url = _gd_download_url(fid, rk)
    link = link or _gd_link_for(fid, rk)
    jar = http.cookiejar.CookieJar()
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
    pending_method = None
    pending_data = None
    last = None
    for attempt in range(5):
        h = _gd_headers(fid, rk)
        if range_header:
            h['Range'] = range_header
        method = pending_method or 'GET'
        data = pending_data
        pending_method = None
        pending_data = None
        if data is not None:
            h['Content-Type'] = 'application/x-www-form-urlencoded'
        req = urllib.request.Request(url, data=data, headers=h, method=method)
        try:
            raw = opener.open(req, timeout=timeout)
        except urllib.error.HTTPError as e:
            body = b''
            try:
                body = e.read(200000) or b''
            except Exception:
                pass
            final = e.geturl() if hasattr(e, 'geturl') else url
            return None, _gd_error_from(e.code, body, final, True, req_url=url, headers=e.headers,
                                        operation=operation, stage=stage, method=method, link=link)
        except Exception as e:
            return None, _gd_network_error(e, url, operation, stage, method, link)
        try:
            status = getattr(raw, 'status', None) or raw.getcode()
            final = raw.geturl() if hasattr(raw, 'geturl') else url
            headers = raw.headers
            ctype = str(headers.get('Content-Type') or '').lower()
            first = raw.read(512) or b''
            if 'text/html' in ctype or first.lstrip()[:1] == b'<':
                body = first
                try:
                    while len(body) < 2000000:
                        chunk = raw.read(65536)
                        if not chunk:
                            break
                        body += chunk
                except Exception:
                    pass
                try:
                    raw.close()
                except Exception:
                    pass
                last = (status, body, final, url, headers, method)
                err = _gd_error_from(status, body, final, False, req_url=url, headers=headers,
                                     operation=operation, stage=stage, method=method, link=link)
                if err:
                    return None, err
                confirm = _gd_confirm_request(body, url)
                if confirm:
                    new_url = confirm['url']
                    if rk and 'resourcekey=' not in new_url:
                        btxt = _gd_text(confirm.get('data') or b'')
                        if 'resourcekey=' not in btxt:
                            new_url += ('&' if '?' in new_url else '?') + urlencode({'resourcekey': rk})
                    url = new_url
                    pending_method = confirm['method']
                    pending_data = confirm['data']
                    continue
                return None, _gd_error_from(status, body, final, True, req_url=url, headers=headers,
                                            operation=operation, stage=stage, method=method, link=link)
            if 'accounts.google.com' in str(final or '').lower():
                try:
                    raw.close()
                except Exception:
                    pass
                diag = _gd_make_diag('private', 'LOGIN_REQUIRED', 'login', status=status, url=url, final_url=final,
                                     content_type=ctype, headers=headers, body=_gd_text(first), method=method,
                                     operation=operation, stage=stage, link=link)
                return None, _gd_err('private', 'Google Drive yêu cầu đăng nhập để tải tệp này', diag)
            return _PReader(raw, first, final), None
        except Exception as e:
            try:
                raw.close()
            except Exception:
                pass
            return None, _gd_network_error(e, url, operation, stage, method, link)
    if last:
        status, body, final, req_url, headers, method = last
        kind = _gd_detect_kind(status, body, final)
        if kind:
            code, category, reason_key = kind
        else:
            code, category, reason_key = 'html', 'HTML_RESPONSE', 'html'
        if category in ('VIRUS_SCAN_CONFIRM', 'VIRUS_SCAN_CONFIRM_FAILED'):
            category = 'VIRUS_SCAN_CONFIRM_FAILED'
            reason_key = 'virus_confirm_failed'
        diag = _gd_make_diag('html', category, reason_key, status=status, url=req_url, final_url=final,
                             content_type=_gd_headers_content_type(headers), headers=headers, body=body,
                             method=method, operation=operation, stage=stage, link=link)
        return None, _gd_err('html', 'Google Drive yêu cầu xác nhận quá nhiều lần', diag)
    diag = _gd_make_diag('html', 'HTML_RESPONSE', 'html', url=url, operation=operation, stage=stage, link=link)
    return None, _gd_err('html', 'Google Drive yêu cầu xác nhận quá nhiều lần', diag)

def _gd_embedded_text(fid, rk='', operation='gdlist', stage='folder'):
    q = [('id', fid)]
    if rk:
        q.append(('resourcekey', rk))
    url = GD_EMBEDDED_BASE + '?' + urlencode(q)
    link = _gd_link_for(fid, rk)
    req = urllib.request.Request(url, headers=_gd_headers(fid, rk))
    jar = http.cookiejar.CookieJar()
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
    try:
        with opener.open(req, timeout=25) as r:
            status = getattr(r, 'status', None) or r.getcode()
            final = r.geturl() if hasattr(r, 'geturl') else url
            headers = r.headers
            raw = r.read(3000000) or b''
    except urllib.error.HTTPError as e:
        body = b''
        try:
            body = e.read(200000) or b''
        except Exception:
            pass
        final = e.geturl() if hasattr(e, 'geturl') else url
        return None, _gd_error_from(e.code, body, final, True, req_url=url, headers=e.headers,
                                    operation=operation, stage=stage, link=link)
    except Exception as e:
        return None, _gd_network_error(e, url, operation, stage, 'GET', link)
    if status >= 400 or 'accounts.google.com' in str(final or '').lower():
        err = _gd_error_from(status, raw, final, True, req_url=url, headers=headers,
                             operation=operation, stage=stage, link=link)
        if err:
            return None, err
    text = _decode_text(raw, '')
    kind = _gd_detect_kind(status, raw, final)
    if kind:
        code, category, reason_key = kind
        if category == 'VIRUS_SCAN_CONFIRM':
            diag = _gd_make_diag(code, category, reason_key, status=status, url=url, final_url=final,
                                 content_type=_gd_headers_content_type(headers), headers=headers, body=_gd_text(raw),
                                 operation=operation, stage=stage, link=link)
            return None, _gd_err(code, _gd_err_message(code, category, reason_key, status), diag)
        if category != 'HTML_RESPONSE':
            err = _gd_error_from(status, raw, final, True, req_url=url, headers=headers,
                                 operation=operation, stage=stage, link=link)
            if err:
                return None, err
    return text, None

def _gd_title_from_html(text):
    m = re.search(r'<title[^>]*>(.*?)</title>', text or '', re.S | re.I)
    if not m:
        return ''
    return html.unescape(re.sub(r'<[^>]+>', '', m.group(1))).strip()

def _gd_title(fid, rk=''):
    text, err = _gd_embedded_text(fid, rk)
    if err:
        return None, err
    return _gd_title_from_html(text), None

def _gd_parse_folder(text):
    title = _gd_title_from_html(text)
    entries = []
    starts = list(re.finditer(r'<div\b[^>]*\bclass=["\'][^"\']*\bflip-entry\b(?![-\w])[^"\']*["\'][^>]*>', text or '', re.I))
    for i, m in enumerate(starts):
        chunk = text[m.end():starts[i + 1].start() if i + 1 < len(starts) else len(text)]
        eid = _gd_attr(m.group(0), 'id')
        if eid.startswith('entry-'):
            eid = eid[6:]
        hm = re.search(r'<a\b[^>]*\bhref\s*=\s*"([^"]*)"', chunk, re.I)
        if not hm:
            continue
        href = html.unescape(hm.group(1))
        tm = re.search(r'<div\b[^>]*class=["\'][^"\']*flip-entry-title[^"\']*["\'][^>]*>(.*?)</div>', chunk, re.S | re.I)
        name = ''
        if tm:
            name = html.unescape(re.sub(r'<[^>]+>', '', tm.group(1))).strip()
        typ = 'file'
        fid = ''
        if '/folders/' in href:
            m2 = re.search(r'/folders/([A-Za-z0-9_-]{10,})', href)
            if m2:
                typ = 'folder'
                fid = m2.group(1)
        elif '/file/d/' in href:
            m2 = re.search(r'/file/d/([A-Za-z0-9_-]{10,})', href)
            if m2:
                fid = m2.group(1)
        if not fid and eid:
            fid = eid
        if not fid:
            continue
        rk = ''
        try:
            q = parse_qs(urlsplit(href).query or '')
            rk = (q.get('resourcekey') or [''])[0]
        except Exception:
            pass
        entries.append({'id': fid, 'name': name or fid, 'type': typ, 'resourceKey': rk})
    return title, entries

def _gd_list_folder(fid, rk=''):
    # Shallow listing: one embeddedfolderview request for this level only.
    # Subfolder entries are returned alongside direct supported files so the
    # UI can browse folder-by-folder without a recursive crawl.
    text, err = _gd_embedded_text(fid, rk)
    if err:
        return None, None, err
    title, entries = _gd_parse_folder(text)
    out = []
    for e in entries:
        name = str(e.get('name') or '').strip() or e['id']
        er_k = e.get('resourceKey') or ''
        if e.get('type') == 'folder':
            out.append({
                't': 3, 'kind': 'folder', 'type': 'folder', 'isFolder': True,
                'h': 'f-' + e['id'], 'id': e['id'], 'name': name, 'path': name,
                'size': 0, 'ext': '', 'resourceKey': er_k,
                'gdrive': {'mode': 'folder', 'id': e['id'], 'resourceKey': er_k},
            })
            continue
        ext = _gd_ext(name)
        if ext not in GD_AUDIO_EXT and ext not in GD_IMG_EXT and ext not in GD_ARCHIVE_EXT:
            continue
        if ext in GD_ARCHIVE_EXT:
            out.append({
                't': 2, 'h': 'z-' + e['id'], 'id': e['id'], 'name': name, 'path': name,
                'size': 0, 'ext': ext, 'resourceKey': er_k,
                'gdrive': {'mode': 'archive', 'id': e['id'], 'resourceKey': er_k},
            })
            continue
        out.append({
            't': 0, 'h': e['id'], 'id': e['id'], 'name': name, 'path': name,
            'size': 0, 'ext': ext, 'resourceKey': er_k,
            'gdrive': {'mode': 'file', 'id': e['id'], 'resourceKey': er_k},
        })
    out.sort(key=lambda n: _gd_nat_key(n.get('name') or ''))
    return title or 'Google Drive', out, None

def _gd_probe(fid, rk='', title=''):
    size = 0
    filename = ''
    head_ok = False
    url = _gd_download_url(fid, rk)
    link = _gd_link_for(fid, rk)
    req = urllib.request.Request(url, headers=_gd_headers(fid, rk), method='HEAD')
    try:
        with urllib.request.urlopen(req, timeout=25) as r:
            ctype = str(r.headers.get('Content-Type') or '').lower()
            if 'text/html' not in ctype:
                head_ok = True
                cl = r.headers.get('Content-Length')
                if cl and str(cl).isdigit():
                    size = int(cl)
                filename = _gd_cd_filename(r.headers.get('Content-Disposition') or '')
    except urllib.error.HTTPError as e:
        if e.code in (401, 403, 404, 429) or e.code >= 500:
            body = b''
            try:
                body = e.read(200000) or b''
            except Exception:
                pass
            final = e.geturl() if hasattr(e, 'geturl') else ''
            return None, _gd_error_from(e.code, body, final, True, req_url=url, headers=e.headers,
                                        operation='gdlist', stage='probe', method='HEAD', link=link)
    except Exception:
        pass
    if not head_ok or not size:
        reader, err = _gd_open(fid, rk, range_header='bytes=0-0', operation='gdlist', stage='probe', link=link)
        if err:
            return None, err
        try:
            cr = str(reader.headers.get('Content-Range') or '')
            m = re.search(r'/(\d+)\s*$', cr)
            if m:
                size = int(m.group(1))
            else:
                cl = reader.headers.get('Content-Length')
                if cl and str(cl).isdigit() and reader.status == 200:
                    size = int(cl)
            filename = filename or _gd_cd_filename(reader.headers.get('Content-Disposition') or '')
        finally:
            reader.close()
    return {'size': size, 'filename': filename or title}, None

def _gd_range_read(fid, rk, start, end, timeout=35, operation='', stage='', link=''):
    if start < 0:
        header = 'bytes=-' + str(-start)
        want = -start
    else:
        header = 'bytes=' + str(start) + '-' + str(end)
        want = end - start + 1
    reader, err = _gd_open(fid, rk, range_header=header, timeout=timeout, operation=operation, stage=stage, link=link)
    if err:
        return None, 0, err
    try:
        status = reader.status
        cl = reader.headers.get('Content-Length')
        cl_int = int(cl) if cl and str(cl).isdigit() else 0
        if status == 200 and start > 0 and cl_int > want:
            reader.close()
            diag = _gd_make_diag('range', 'RANGE_UNSUPPORTED', 'range', status=status,
                                 url=_gd_download_url(fid, rk), final_url=getattr(reader, 'url', ''),
                                 content_type=_gd_headers_content_type(reader.headers), headers=reader.headers,
                                 operation=operation, stage=stage, link=link or _gd_link_for(fid, rk))
            return None, status, _gd_err('range', 'Google Drive không hỗ trợ tải theo khoảng', diag)
        try:
            data = reader.read()
        except Exception as e:
            diag = _gd_make_diag('network', 'NETWORK_ERROR', 'network', status=status,
                                 url=_gd_download_url(fid, rk), final_url=getattr(reader, 'url', ''),
                                 content_type=_gd_headers_content_type(reader.headers), headers=reader.headers,
                                 operation=operation, stage=stage, link=link or _gd_link_for(fid, rk),
                                 extra={'networkError': str(e)[:300]})
            return None, status, _gd_err('network', 'Lỗi đọc dữ liệu từ Google Drive', diag)
        return data, status, None
    finally:
        reader.close()

def _zip_decode_name(raw, flags):
    if flags & 0x800:
        return raw.decode('utf-8', 'replace')
    try:
        return raw.decode('cp437')
    except Exception:
        return raw.decode('utf-8', 'replace')

def _gd_zip_aes_extra(extra):
    p = 0
    while p + 4 <= len(extra or b''):
        eid, esz = struct.unpack('<HH', extra[p:p + 4])
        if eid == 0x9901:
            return True
        p += 4 + esz
    return False

def _gd_zip64_values(extra, need_uncomp, need_comp, need_off, need_disk):
    p = 0
    while p + 4 <= len(extra):
        eid, esz = struct.unpack('<HH', extra[p:p + 4])
        data = extra[p + 4:p + 4 + esz]
        if eid == 0x0001:
            q = 0
            vals = []
            for need, fmt, width in ((need_uncomp, '<Q', 8), (need_comp, '<Q', 8), (need_off, '<Q', 8), (need_disk, '<I', 4)):
                if need:
                    if q + width > len(data):
                        return None
                    vals.append(struct.unpack(fmt, data[q:q + width])[0])
                    q += width
                else:
                    vals.append(None)
            return vals
        p += 4 + esz
    return None

def _gd_build_zip_list(fid, rk, archive_size, base_title):
    archive_size = int(archive_size or 0)
    if archive_size <= 0:
        return _gd_err('zip', 'Không xác định được dung lượng file ZIP')
    tail_n = min(archive_size, 65536)
    tail, st, err = _gd_range_read(fid, rk, -tail_n, None, operation='gdlist', stage='zip-tail', link=_gd_link_for(fid, rk))
    if err:
        return err
    if tail is None:
        return _gd_err('zip', 'Không đọc được cuối file ZIP')
    eocd = tail.rfind(b'PK\x05\x06')
    if eocd < 0 or len(tail) - eocd < 22:
        tail_n = min(archive_size, 1048576)
        tail, st, err = _gd_range_read(fid, rk, -tail_n, None, operation='gdlist', stage='zip-tail', link=_gd_link_for(fid, rk))
        if err:
            return err
        eocd = tail.rfind(b'PK\x05\x06')
    if eocd < 0 or len(tail) - eocd < 22:
        return _gd_err('zip', 'Không đọc được cấu trúc file ZIP')
    disk, cd_disk, n_disk, n_total, cd_size, cd_off, clen = struct.unpack('<HHHHIIH', tail[eocd + 4:eocd + 22])
    if n_total == 0xFFFF or n_disk == 0xFFFF or cd_size == 0xFFFFFFFF or cd_off == 0xFFFFFFFF or disk == 0xFFFF:
        loc = tail.rfind(b'PK\x06\x07', 0, eocd)
        if loc < 0 and eocd >= 20:
            loc = eocd - 20 if tail[eocd - 20:eocd - 16] == b'PK\x06\x07' else -1
        if loc < 0:
            return _gd_err('zip', 'Không đọc được ZIP64 locator')
        e64_off = struct.unpack('<Q', tail[loc + 8:loc + 16])[0]
        e64, st, err = _gd_range_read(fid, rk, e64_off, e64_off + 55, operation='gdlist', stage='zip64', link=_gd_link_for(fid, rk))
        if err:
            return err
        if not e64 or len(e64) < 56 or e64[:4] != b'PK\x06\x06':
            return _gd_err('zip', 'Không đọc được ZIP64 EOCD')
        n_total = struct.unpack('<Q', e64[32:40])[0]
        cd_size = struct.unpack('<Q', e64[40:48])[0]
        cd_off = struct.unpack('<Q', e64[48:56])[0]
    if cd_size <= 0 or cd_size > 200 * 1024 * 1024:
        return _gd_err('zip', 'Central directory ZIP không hợp lệ')
    cd, st, err = _gd_range_read(fid, rk, cd_off, cd_off + cd_size - 1, timeout=45, operation='gdlist', stage='zip-cd', link=_gd_link_for(fid, rk))
    if err:
        return err
    if cd is None or len(cd) < 46:
        return _gd_err('zip', 'Không đọc được central directory ZIP')
    p = 0
    audio = []
    images = []
    encrypted = False
    while p + 46 <= len(cd):
        if cd[p:p + 4] != b'PK\x01\x02':
            break
        (sig, vm, vn, flags, method, mt, md, crc, cs, us, nl, el, cl, disk_start, iattr, eattr, off) = struct.unpack('<IHHHHHHIIIHHHHHII', cd[p:p + 46])
        raw_name = cd[p + 46:p + 46 + nl]
        extra = cd[p + 46 + nl:p + 46 + nl + el]
        p += 46 + nl + el + cl
        if (flags & 0x1) or method == 99 or _gd_zip_aes_extra(extra):
            encrypted = True
        if us == 0xFFFFFFFF or cs == 0xFFFFFFFF or off == 0xFFFFFFFF or disk_start == 0xFFFF:
            need_u = us == 0xFFFFFFFF
            need_c = cs == 0xFFFFFFFF
            need_o = off == 0xFFFFFFFF
            need_d = disk_start == 0xFFFF
            vals = _gd_zip64_values(extra, need_u, need_c, need_o, need_d)
            if not vals:
                continue
            if need_u:
                us = vals[0]
            if need_c:
                cs = vals[1]
            if need_o:
                off = vals[2]
        name = _zip_decode_name(raw_name, flags).replace('\\', '/')
        if not name or name.endswith('/'):
            continue
        parts = [x for x in name.split('/') if x]
        if not parts or '__MACOSX' in parts:
            continue
        base = parts[-1]
        if base.startswith('._') or base.lower() == '.ds_store' or base.startswith('.'):
            continue
        ext = _gd_ext(base)
        if ext not in GD_AUDIO_EXT and ext not in GD_IMG_EXT:
            continue
        item = {'path': name, 'name': base, 'size': int(us), 'offset': int(off), 'compSize': int(cs), 'method': int(method), 'crc': int(crc)}
        if ext in GD_AUDIO_EXT:
            audio.append(item)
        else:
            images.append(item)
    audio.sort(key=lambda n: _gd_nat_key(n['path']))
    images.sort(key=lambda n: _gd_nat_key(n['path']))
    if encrypted:
        return {'ok': True, 'encrypted': True}
    nodes = []
    idx = 0
    for it in audio:
        nodes.append({
            't': 0, 'h': 'z' + str(idx), 'name': it['name'], 'path': it['path'], 'size': it['size'],
            'gdrive': {'mode': 'zip', 'offset': it['offset'], 'compSize': it['compSize'], 'method': it['method'], 'crc': it['crc']},
        })
        idx += 1
    for it in images:
        nodes.append({
            't': 0, 'h': 'z' + str(idx), 'name': it['name'], 'path': it['path'], 'size': it['size'],
            'gdrive': {'mode': 'zip', 'offset': it['offset'], 'compSize': it['compSize'], 'method': it['method'], 'crc': it['crc']},
        })
        idx += 1
    total = sum(it['size'] for it in audio)
    return {
        'ok': True, 'kind': 'gdrive', 'gdriveType': 'file', 'gdriveId': fid, 'resourceKey': rk,
        'format': 'zip', 'title': base_title or 'Google Drive', 'total': total,
        'archiveSize': archive_size, 'cacheKey': 'gdrive-' + fid, 'nodes': nodes,
    }

def _gd_find_tool(ext):
    import shutil as _sh
    ext = str(ext or '').lower()
    if ext == 'zip':
        names = ['7zz', '7z', '7za', '7z.exe', '7za.exe', '7zz.exe']
    elif ext == 'rar':
        names = ['unar', 'unrar', '7zz', '7z', '7za', 'UnRAR.exe', '7z.exe', '7za.exe', '7zz.exe', 'WinRAR.exe', 'Rar.exe']
        if os.name != 'nt':
            names.append('bsdtar')
    else:
        names = ['7zz', '7z', '7za', 'unar', '7z.exe', '7za.exe', '7zz.exe']
        if os.name != 'nt':
            names.append('bsdtar')
    dirs = ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin']
    if os.name == 'nt':
        pf = os.environ.get('ProgramFiles', 'C:\\Program Files')
        pf86 = os.environ.get('ProgramFiles(x86)', 'C:\\Program Files (x86)')
        dirs = [
            os.path.join(pf, '7-Zip'), os.path.join(pf86, '7-Zip'), os.path.join(pf, 'NanaZip'),
            os.path.join(pf, 'WinRAR'), os.path.join(pf86, 'WinRAR'),
        ]
    for nm in names:
        w = _sh.which(nm)
        if w and os.path.isfile(w):
            return w
    for d in dirs:
        for nm in names:
            p = os.path.join(d, nm)
            if os.path.isfile(p) and os.access(p, os.X_OK):
                return p
    return ''

def _gd_tool_kind(tool):
    base = os.path.basename(str(tool or '')).lower()
    if base.endswith('.exe'):
        base = base[:-4]
    if base == 'unar':
        return 'unar'
    if base in ('unrar', 'winrar', 'rar'):
        return 'unrar'
    if base == 'bsdtar':
        return 'bsdtar'
    return '7z'

def _gd_missing_tool_msg(ext='rar'):
    if os.name == 'nt':
        return 'Cần cài 7-Zip hoặc WinRAR để giải nén .rar/.7z'
    return 'Cần cài unar hoặc 7-Zip để giải nén .rar/.7z (chạy: brew install unar)'

def _gd_need_password_tool_msg(ext='rar'):
    if os.name == 'nt':
        return 'File nén được bảo vệ bằng mật khẩu. Cần cài 7-Zip hoặc WinRAR để giải nén .rar/.7z có mật khẩu.'
    return 'File nén được bảo vệ bằng mật khẩu. Cần cài unar hoặc 7-Zip (công cụ hỗ trợ mật khẩu) để giải nén .rar/.7z có mật khẩu.'

def _gd_list_extracted(extract_dir):
    found = []
    if not os.path.isdir(extract_dir):
        return found
    try:
        base_real = os.path.realpath(extract_dir)
    except Exception:
        base_real = extract_dir
    for root, dirs, files in os.walk(extract_dir):
        dirs[:] = [d for d in dirs if d.lower() != '__macosx' and not d.startswith('.') and not os.path.islink(os.path.join(root, d))]
        for fn in files:
            if fn.startswith('.') or fn.startswith('._'):
                continue
            full = os.path.join(root, fn)
            if os.path.islink(full):
                continue
            rel = os.path.relpath(full, extract_dir).replace(os.sep, '/')
            parts = [p for p in rel.split('/') if p]
            if not parts or any(p == '..' for p in parts) or any(p.lower() == '__macosx' for p in parts):
                continue
            try:
                real_full = os.path.realpath(full)
                if os.path.commonpath([base_real, real_full]) != base_real:
                    continue
            except Exception:
                continue
            ext = _gd_ext(fn)
            if ext not in GD_AUDIO_EXT and ext not in GD_IMG_EXT:
                continue
            try:
                sz = os.path.getsize(full)
            except Exception:
                sz = 0
            found.append({'name': fn, 'path': rel, 'size': sz, 'localPath': full})
    found.sort(key=lambda n: _gd_nat_key(n['path']))
    out = []
    for i, it in enumerate(found):
        out.append({
            't': 0, 'h': 'x' + str(i), 'name': it['name'], 'path': it['path'], 'size': it['size'],
            'localPath': it['localPath'], 'gdrive': {'mode': 'local'},
        })
    return out

def _gd_archive_ext(filename):
    low = str(filename or '').lower()
    if low.endswith('.tar.gz'):
        return 'tar.gz'
    if low.endswith('.tgz'):
        return 'tar.gz'
    if low.endswith('.tar'):
        return 'tar'
    if low.endswith('.zip'):
        return 'zip'
    if low.endswith('.rar'):
        return 'rar'
    if low.endswith('.7z'):
        return '7z'
    return _gd_ext(filename)

def _gd_pending_archive(fid, rk, base_title, ext, size):
    cache_dir = GD_CACHE + '/gdrive-' + fid
    extract_dir = cache_dir + '/extracted'
    archive_path = cache_dir + '/archive.' + ext
    marker = extract_dir + '/.amv-gd-complete'
    if os.path.isfile(marker):
        nodes = _gd_list_extracted(extract_dir)
        total = sum(n['size'] for n in nodes if _gd_ext(n['name']) in GD_AUDIO_EXT)
        return {
            'ok': True, 'kind': 'gdrive', 'gdriveType': 'file', 'gdriveId': fid, 'resourceKey': rk,
            'format': 'archive', 'title': base_title, 'total': total, 'archiveSize': size,
            'cacheKey': 'gdrive-' + fid, 'nodes': nodes,
        }
    return {
        'ok': True, 'kind': 'gdrive', 'pending': True, 'gdriveType': 'file', 'gdriveId': fid,
        'resourceKey': rk, 'format': 'archive', 'title': base_title, 'archiveExt': ext,
        'archiveSize': size, 'cacheKey': 'gdrive-' + fid, 'archivePath': archive_path,
        'extractDir': extract_dir,
    }

def _gd_list_file(fid, rk):
    title, err = _gd_title(fid, rk)
    if err:
        return err
    probe, err = _gd_probe(fid, rk, title or '')
    if err:
        return err
    filename = title or probe.get('filename') or (fid + '.bin')
    size = int(probe.get('size') or 0)
    ext = _gd_archive_ext(filename)
    base_title = _gd_strip_ext(filename) or 'Google Drive'
    if ext == 'zip':
        marker = GD_CACHE + '/gdrive-' + fid + '/extracted/.amv-gd-complete'
        if os.path.isfile(marker):
            return _gd_pending_archive(fid, rk, base_title, 'zip', size)
        zres = _gd_build_zip_list(fid, rk, size, base_title)
        if zres.get('ok') and zres.get('encrypted'):
            return _gd_pending_archive(fid, rk, base_title, 'zip', size)
        return zres
    if ext in GD_AUDIO_EXT:
        nodes = [{
            't': 0, 'h': fid, 'id': fid, 'name': filename, 'path': filename, 'size': size,
            'resourceKey': rk,
            'gdrive': {'mode': 'file', 'id': fid, 'resourceKey': rk},
        }]
        return {
            'ok': True, 'kind': 'gdrive', 'gdriveType': 'file', 'gdriveId': fid, 'resourceKey': rk,
            'format': 'file', 'title': base_title, 'total': size, 'archiveSize': size,
            'cacheKey': 'gdrive-' + fid, 'nodes': nodes,
        }
    if ext in ('rar', '7z', 'tar', 'tar.gz'):
        return _gd_pending_archive(fid, rk, base_title, ext, size)
    if ext:
        msg = 'Định dạng file .' + ext + ' chưa được hỗ trợ. Bạn có thể mở link để tải thủ công.'
    else:
        msg = 'Định dạng file này chưa được hỗ trợ. Bạn có thể mở link để tải thủ công.'
    return _gd_err('unsupported', msg)

def _gd_is_generic_html_err(err):
    if not isinstance(err, dict) or err.get('ok'):
        return False
    diag = err.get('diag') if isinstance(err.get('diag'), dict) else {}
    cat = str(diag.get('category') or '').upper()
    reason = str(diag.get('reasonKey') or '').lower()
    if cat == 'HTML_RESPONSE' or reason == 'html':
        return True
    return err.get('code') == 'html' and not cat

def cmd_gdlist(fid, typ, rk):
    fid = str(fid or '').strip()
    typ = str(typ or 'file').strip().lower()
    rk = _gd_norm_rk(rk)
    if not re.match(r'^[A-Za-z0-9_-]{10,}$', fid):
        return _gd_err('invalid', 'Link Google Drive không hợp lệ')
    if typ == 'folder':
        title, entries, err = _gd_list_folder(fid, rk)
        if err:
            if _gd_is_generic_html_err(err):
                fres = _gd_list_file(fid, rk)
                if fres.get('ok') or not _gd_is_generic_html_err(fres):
                    return fres
            return err
        entries = entries or []
        folders = [n for n in entries if n.get('kind') == 'folder']
        nodes = [n for n in entries if n.get('kind') != 'folder']
        if not folders and not nodes:
            fres = _gd_list_file(fid, rk)
            if fres.get('ok'):
                return fres
        return {
            'ok': True, 'kind': 'gdrive', 'gdriveType': 'folder', 'gdriveId': fid, 'resourceKey': rk,
            'format': 'folder', 'title': title or 'Google Drive', 'total': 0,
            'cacheKey': 'gdrive-folder-' + fid, 'nodes': nodes, 'folders': folders,
        }
    return _gd_list_file(fid, rk)

def _gd_check_abort(abort_path):
    return bool(abort_path and os.path.exists(abort_path))

def _gd_pause_path(status_path):
    return (status_path + '.pause') if status_path else ''

def _gd_check_pause(status_path):
    return bool(status_path and os.path.exists(status_path + '.pause'))

def _gd_get_zip(fid, rk, archive_size, offset, comp_size, uncomp_size, method, crc_expected, outpath, status_path):
    rk = _gd_norm_rk(rk)
    try:
        archive_size = int(archive_size or 0)
        offset = int(offset or 0)
        comp_size = int(comp_size or 0)
        uncomp_size = int(uncomp_size or 0)
        method = int(method or 0)
        crc_expected = int(crc_expected or 0)
    except Exception:
        return _gd_err('invalid', 'Yêu cầu tải không hợp lệ')
    abort_path = status_path + '.abort' if status_path else ''
    _status(status_path, {'state': 'running', 'got': 0, 'total': comp_size})
    part = outpath + '.part'
    reader = None
    out_f = None
    dec = None
    try:
        if not re.match(r'^[A-Za-z0-9_-]{10,}$', fid) or not outpath:
            raise ValueError('invalid')
        if offset < 0 or comp_size < 0 or uncomp_size < 0:
            raise ValueError('invalid')
        if method not in (0, 8):
            err = _gd_err('zip', 'Phương pháp nén ZIP chưa được hỗ trợ (' + str(method) + ')')
            _gd_status_err(status_path, 'zip', err['error'], err, fid, rk, 'gdget', 'zip')
            return err
        os.makedirs(os.path.dirname(outpath) or '.', exist_ok=True)
        if os.path.isfile(outpath) and os.path.getsize(outpath) > 0:
            sz = os.path.getsize(outpath)
            if uncomp_size <= 0 or sz == uncomp_size:
                _status(status_path, {'state': 'done', 'size': sz})
                return {'ok': True, 'out': outpath, 'size': sz, 'cached': True}
        if _gd_check_abort(abort_path):
            _status(status_path, {'state': 'cancelled'})
            return {'ok': False, 'code': 'cancelled', 'error': 'Đã hủy tải'}
        try:
            if os.path.exists(part):
                os.remove(part)
        except Exception:
            pass
        hdr, st, err = _gd_range_read(fid, rk, offset, offset + 29, operation='gdget', stage='zip-header', link=_gd_link_for(fid, rk))
        if err:
            _gd_status_err(status_path, err.get('code', 'network'), err.get('error', 'Không đọc được header ZIP'), err)
            return err
        if not hdr or len(hdr) < 30 or hdr[:4] != b'PK\x03\x04':
            err = _gd_err('zip', 'Không đọc được header file trong ZIP')
            _gd_status_err(status_path, 'zip', err['error'], err, fid, rk, 'gdget', 'zip')
            return err
        nl, el = struct.unpack('<HH', hdr[26:30])
        data_start = offset + 30 + nl + el
        if comp_size == 0:
            data = b''
            reader = None
        else:
            reader, err = _gd_open(fid, rk, range_header='bytes=' + str(data_start) + '-' + str(data_start + comp_size - 1), timeout=45, operation='gdget', stage='zip-data', link=_gd_link_for(fid, rk))
            if err:
                _gd_status_err(status_path, err.get('code', 'network'), err.get('error', 'Tải file thất bại'), err)
                return err
            cl = reader.headers.get('Content-Length')
            cl_i = int(cl) if cl and str(cl).isdigit() else 0
            if reader.status != 206 and archive_size > comp_size and cl_i > comp_size:
                rstatus = reader.status
                rheaders = reader.headers
                rurl = getattr(reader, 'url', '')
                reader.close()
                reader = None
                diag = _gd_make_diag('range', 'RANGE_UNSUPPORTED', 'range', status=rstatus,
                                     url=_gd_download_url(fid, rk), final_url=rurl,
                                     content_type=_gd_headers_content_type(rheaders), headers=rheaders,
                                     operation='gdget', stage='zip-data', link=_gd_link_for(fid, rk))
                err = _gd_err('range', 'Google Drive không hỗ trợ tải theo khoảng', diag)
                _gd_status_err(status_path, 'range', err['error'], err)
                return err
        out_f = open(part, 'wb')
        if method == 8:
            dec = zlib.decompressobj(-15)
        got = 0
        written = 0
        crc = 0
        last_report = 0.0
        while True:
            if _gd_check_abort(abort_path):
                raise InterruptedError('cancelled')
            if _gd_check_pause(status_path):
                raise InterruptedError('paused')
            if reader is not None:
                chunk = reader.read(262144)
            else:
                chunk = b''
            if not chunk:
                break
            got += len(chunk)
            if method == 8:
                data = dec.decompress(chunk)
            else:
                data = chunk
            if data:
                out_f.write(data)
                written += len(data)
                crc = zlib.crc32(data, crc) & 0xffffffff
            now = time.time()
            if now - last_report >= 0.35:
                last_report = now
                _status(status_path, {'state': 'running', 'got': got, 'total': comp_size or 1})
        if dec is not None:
            tail = dec.flush()
            if tail:
                out_f.write(tail)
                written += len(tail)
                crc = zlib.crc32(tail, crc) & 0xffffffff
            if not dec.eof:
                raise RuntimeError('deflate')
        out_f.close()
        out_f = None
        if reader is not None:
            reader.close()
            reader = None
        if comp_size > 0 and got != comp_size:
            err = _gd_err('size', 'File tải về không đủ dung lượng')
            _gd_status_err(status_path, 'size', err['error'], err, fid, rk, 'gdget', 'download')
            try: os.remove(part)
            except Exception: pass
            return err
        if uncomp_size > 0 and written != uncomp_size:
            err = _gd_err('size', 'File giải nén không đúng dung lượng')
            _gd_status_err(status_path, 'size', err['error'], err, fid, rk, 'gdget', 'download')
            try: os.remove(part)
            except Exception: pass
            return err
        if (crc & 0xffffffff) != (crc_expected & 0xffffffff):
            err = _gd_err('crc', 'CRC file tải về không khớp')
            _gd_status_err(status_path, 'crc', err['error'], err, fid, rk, 'gdget', 'zip')
            try: os.remove(part)
            except Exception: pass
            return err
        os.replace(part, outpath)
        _status(status_path, {'state': 'done', 'size': written})
        return {'ok': True, 'out': outpath, 'size': written}
    except InterruptedError:
        if reader is not None:
            try: reader.close()
            except Exception: pass
        if out_f is not None:
            try: out_f.close()
            except Exception: pass
        if _gd_check_pause(status_path):
            _status(status_path, {'state': 'paused'})
            return {'ok': False, 'code': 'paused', 'error': 'Đã tạm dừng tải'}
        try:
            if os.path.exists(part): os.remove(part)
        except Exception: pass
        _status(status_path, {'state': 'cancelled'})
        return {'ok': False, 'code': 'cancelled', 'error': 'Đã hủy tải'}
    except Exception as e:
        if reader is not None:
            try: reader.close()
            except Exception: pass
        if out_f is not None:
            try: out_f.close()
            except Exception: pass
        try:
            if os.path.exists(part): os.remove(part)
        except Exception: pass
        msg = 'Tải file thất bại'
        if str(e) == 'invalid':
            msg = 'Yêu cầu tải không hợp lệ'
        elif str(e) == 'deflate':
            msg = 'Giải nén file trong ZIP thất bại'
        code2 = 'zip' if str(e) == 'deflate' else ('invalid' if str(e) == 'invalid' else 'network')
        diag = _gd_local_diag(code2, msg, operation='gdget', stage='zip-data', link=_gd_link_for(fid, rk))
        err = _gd_err(code2, msg, diag)
        _gd_status_err(status_path, code2, msg, err)
        return err

def _gd_get_file(fid, rk, outpath, status_path, expected_size):
    rk = _gd_norm_rk(rk)
    try:
        expected = int(expected_size or 0)
    except Exception:
        expected = 0
    abort_path = status_path + '.abort' if status_path else ''
    _status(status_path, {'state': 'running', 'got': 0, 'total': expected})
    part = outpath + '.part'
    reader = None
    out_f = None
    try:
        if not re.match(r'^[A-Za-z0-9_-]{10,}$', fid) or not outpath:
            raise ValueError('invalid')
        os.makedirs(os.path.dirname(outpath) or '.', exist_ok=True)
        if os.path.isfile(outpath) and os.path.getsize(outpath) > 0:
            sz = os.path.getsize(outpath)
            if expected <= 0 or sz == expected:
                _status(status_path, {'state': 'done', 'size': sz})
                return {'ok': True, 'out': outpath, 'size': sz, 'cached': True}
        if _gd_check_abort(abort_path):
            _status(status_path, {'state': 'cancelled'})
            return {'ok': False, 'code': 'cancelled', 'error': 'Đã hủy tải'}
        try:
            if os.path.exists(part):
                os.remove(part)
        except Exception:
            pass
        reader, err = _gd_open(fid, rk, timeout=45, operation='gdget', stage='download', link=_gd_link_for(fid, rk))
        if err:
            _gd_ensure_diag(err, fid, rk, 'gdget', 'download')
            _gd_status_err(status_path, err.get('code', 'network'), err.get('error', 'Tải file thất bại'), err)
            return err
        cl = reader.headers.get('Content-Length')
        if cl and str(cl).isdigit() and int(cl) > 0:
            expected = int(cl)
        out_f = open(part, 'wb')
        got = 0
        last_report = 0.0
        while True:
            if _gd_check_abort(abort_path):
                raise InterruptedError('cancelled')
            if _gd_check_pause(status_path):
                raise InterruptedError('paused')
            chunk = reader.read(262144)
            if not chunk:
                break
            out_f.write(chunk)
            got += len(chunk)
            now = time.time()
            if now - last_report >= 0.35:
                last_report = now
                _status(status_path, {'state': 'running', 'got': got, 'total': expected or got})
        out_f.close()
        out_f = None
        reader.close()
        reader = None
        if got <= 0:
            raise RuntimeError('empty')
        if expected > 0 and got != expected:
            err = _gd_err('size', 'File tải về không đủ dung lượng')
            _gd_status_err(status_path, 'size', err['error'], err, fid, rk, 'gdget', 'download')
            try: os.remove(part)
            except Exception: pass
            return err
        os.replace(part, outpath)
        _status(status_path, {'state': 'done', 'size': got})
        return {'ok': True, 'out': outpath, 'size': got}
    except InterruptedError:
        if reader is not None:
            try: reader.close()
            except Exception: pass
        if out_f is not None:
            try: out_f.close()
            except Exception: pass
        if _gd_check_pause(status_path):
            _status(status_path, {'state': 'paused'})
            return {'ok': False, 'code': 'paused', 'error': 'Đã tạm dừng tải'}
        try:
            if os.path.exists(part): os.remove(part)
        except Exception: pass
        _status(status_path, {'state': 'cancelled'})
        return {'ok': False, 'code': 'cancelled', 'error': 'Đã hủy tải'}
    except Exception as e:
        if reader is not None:
            try: reader.close()
            except Exception: pass
        if out_f is not None:
            try: out_f.close()
            except Exception: pass
        try:
            if os.path.exists(part): os.remove(part)
        except Exception: pass
        msg = 'Tải file thất bại'
        if str(e) == 'empty':
            msg = 'File tải về rỗng'
        elif str(e) == 'invalid':
            msg = 'Yêu cầu tải không hợp lệ'
        code2 = 'empty' if str(e) == 'empty' else ('invalid' if str(e) == 'invalid' else 'network')
        diag = _gd_local_diag(code2, msg, operation='gdget', stage='download', link=_gd_link_for(fid, rk))
        err = _gd_err(code2, msg, diag)
        _gd_status_err(status_path, code2, msg, err)
        return err

def _gd_zip_safe_parts(name):
    raw = str(name or '').replace('\\', '/')
    if not raw or raw.endswith('/'):
        return None
    if raw.startswith('/') or re.match(r'^[A-Za-z]:', raw):
        return None
    parts = []
    for seg in raw.split('/'):
        if seg in ('', '.'):
            continue
        if seg == '..':
            return None
        parts.append(seg)
    if not parts or '__MACOSX' in parts:
        return None
    base = parts[-1]
    if base.startswith('.') or base.startswith('._'):
        return None
    return parts

def _gd_zip_bad_password(exc):
    if isinstance(exc, RuntimeError):
        if 'password' in str(exc).lower():
            return True
    if isinstance(exc, (zipfile.BadZipFile, zlib.error)):
        msg = str(exc).lower()
        if 'bad password' in msg or 'crc' in msg or 'decompress' in msg or 'invalid' in msg:
            return True
    return False

def _gd_zip_dest(extract_dir, parts):
    root_abs = os.path.abspath(extract_dir)
    dest = os.path.abspath(os.path.join(root_abs, *parts))
    if dest != root_abs and not dest.startswith(root_abs + os.sep):
        return ''
    return dest

def _gd_zip_open_entry(zf, info, pwd_bytes):
    if pwd_bytes is None:
        return zf.open(info, 'r')
    try:
        return zf.open(info, 'r', pwd=pwd_bytes)
    except TypeError:
        return zf.open(info, 'r')

def _gd_zip_extract_entries(zf, entries, extract_dir, abort_path, pwd_bytes, status_path=None):
    total_m = len(entries)
    if status_path:
        _status_job(status_path, {'state': 'running', 'phase': 'extract', 'stage': 'extracting', 'got': 0, 'total': max(1, total_m)})
    for idx, (info, parts) in enumerate(entries):
        if _gd_check_abort(abort_path):
            return {'ok': False, 'code': 'cancelled', 'error': 'Đã hủy giải nén'}
        dest = _gd_zip_dest(extract_dir, parts)
        if not dest:
            continue
        os.makedirs(os.path.dirname(dest) or extract_dir, exist_ok=True)
        src = _gd_zip_open_entry(zf, info, pwd_bytes)
        with src, open(dest, 'wb') as out:
            while True:
                if _gd_check_abort(abort_path):
                    return {'ok': False, 'code': 'cancelled', 'error': 'Đã hủy giải nén'}
                buf = src.read(262144)
                if not buf:
                    break
                out.write(buf)
        if status_path and (idx == 0 or idx == total_m - 1 or idx % 4 == 0):
            _status_job(status_path, {'state': 'running', 'phase': 'extract', 'stage': 'extracting', 'got': idx + 1, 'total': max(1, total_m)})
    return {'ok': True}

def _gd_zip_prune_extracted(extract_dir):
    if not os.path.isdir(extract_dir):
        return
    for root, dirs, files in os.walk(extract_dir, topdown=False):
        rel_parts = os.path.relpath(root, extract_dir).replace(os.sep, '/').split('/')
        if '__MACOSX' in rel_parts or any(p.startswith('.') for p in rel_parts if p not in ('', '.')):
            try:
                shutil.rmtree(root, ignore_errors=True)
            except Exception:
                pass
            continue
        for fn in files:
            ext = _gd_ext(fn)
            if fn.startswith('.') or fn.startswith('._') or (ext not in GD_AUDIO_EXT and ext not in GD_IMG_EXT):
                try:
                    os.remove(os.path.join(root, fn))
                except Exception:
                    pass
        if root != extract_dir:
            try:
                if not os.listdir(root):
                    os.rmdir(root)
            except Exception:
                pass

_AES_T0 = None
_AES_T1 = None
_AES_T2 = None
_AES_T3 = None
_AES_KEY_CACHE = {}
_AES_BACKEND_VERIFIED = {}
_AES_CTR_STRUCT = struct.Struct('<QQ')
_CC_LIB = 'unset'
_BCRYPT_LIB = 'unset'
_BCRYPT_ALG = None
_BCRYPT_KEYS = {}

def _aes_tables():
    global _AES_T0, _AES_T1, _AES_T2, _AES_T3
    if _AES_T0 is not None:
        return _AES_T0, _AES_T1, _AES_T2, _AES_T3
    t0 = [0] * 256
    t1 = [0] * 256
    t2 = [0] * 256
    t3 = [0] * 256
    for i in range(256):
        s = s_box[i]
        s2 = ((s << 1) ^ 0x1B) & 0xFF if (s & 0x80) else (s << 1)
        s3 = s2 ^ s
        t0[i] = (s2 << 24) | (s << 16) | (s << 8) | s3
        t1[i] = (s3 << 24) | (s2 << 16) | (s << 8) | s
        t2[i] = (s << 24) | (s3 << 16) | (s2 << 8) | s
        t3[i] = (s << 24) | (s << 16) | (s3 << 8) | s2
    _AES_T0, _AES_T1, _AES_T2, _AES_T3 = t0, t1, t2, t3
    return _AES_T0, _AES_T1, _AES_T2, _AES_T3

def _aes_expand_key(key):
    nk = len(key) // 4
    if nk == 4:
        nr = 10
    elif nk == 6:
        nr = 12
    elif nk == 8:
        nr = 14
    else:
        raise ValueError('bad aes key length')
    w = list(struct.unpack('>' + str(nk) + 'I', key))
    rcon = 1
    total = 4 * (nr + 1)
    sb = s_box
    for i in range(nk, total):
        temp = w[i - 1]
        if i % nk == 0:
            temp = ((temp << 8) & 0xFFFFFFFF) | (temp >> 24)
            temp = ((sb[(temp >> 24) & 255] << 24) | (sb[(temp >> 16) & 255] << 16) | (sb[(temp >> 8) & 255] << 8) | sb[temp & 255])
            temp ^= (rcon << 24)
            rcon = ((rcon << 1) ^ 0x1B) & 0xFF if (rcon & 0x80) else (rcon << 1)
        elif nk > 6 and i % nk == 4:
            temp = ((sb[(temp >> 24) & 255] << 24) | (sb[(temp >> 16) & 255] << 16) | (sb[(temp >> 8) & 255] << 8) | sb[temp & 255])
        w.append(w[i - nk] ^ temp)
    return nr, w

def _aes_encrypt_block_sched(sched, block):
    nr, w = sched
    t0, t1, t2, t3 = _aes_tables()
    s0, s1, s2, s3 = struct.unpack('>4I', block)
    s0 ^= w[0]
    s1 ^= w[1]
    s2 ^= w[2]
    s3 ^= w[3]
    for r in range(1, nr):
        b = 4 * r
        n0 = t0[(s0 >> 24) & 255] ^ t1[(s1 >> 16) & 255] ^ t2[(s2 >> 8) & 255] ^ t3[s3 & 255] ^ w[b]
        n1 = t0[(s1 >> 24) & 255] ^ t1[(s2 >> 16) & 255] ^ t2[(s3 >> 8) & 255] ^ t3[s0 & 255] ^ w[b + 1]
        n2 = t0[(s2 >> 24) & 255] ^ t1[(s3 >> 16) & 255] ^ t2[(s0 >> 8) & 255] ^ t3[s1 & 255] ^ w[b + 2]
        n3 = t0[(s3 >> 24) & 255] ^ t1[(s0 >> 16) & 255] ^ t2[(s1 >> 8) & 255] ^ t3[s2 & 255] ^ w[b + 3]
        s0, s1, s2, s3 = n0, n1, n2, n3
    sb = s_box
    b = 4 * nr
    o0 = ((sb[(s0 >> 24) & 255] << 24) | (sb[(s1 >> 16) & 255] << 16) | (sb[(s2 >> 8) & 255] << 8) | sb[s3 & 255]) ^ w[b]
    o1 = ((sb[(s1 >> 24) & 255] << 24) | (sb[(s2 >> 16) & 255] << 16) | (sb[(s3 >> 8) & 255] << 8) | sb[s0 & 255]) ^ w[b + 1]
    o2 = ((sb[(s2 >> 24) & 255] << 24) | (sb[(s3 >> 16) & 255] << 16) | (sb[(s0 >> 8) & 255] << 8) | sb[s1 & 255]) ^ w[b + 2]
    o3 = ((sb[(s3 >> 24) & 255] << 24) | (sb[(s0 >> 16) & 255] << 16) | (sb[(s1 >> 8) & 255] << 8) | sb[s2 & 255]) ^ w[b + 3]
    return struct.pack('>4I', o0, o1, o2, o3)

def _aes_pure_encrypt_blocks(key, data):
    if not data:
        return b''
    if len(data) % 16:
        raise ValueError('aes blocks not aligned')
    sched = _AES_KEY_CACHE.get(key)
    if sched is None:
        sched = _aes_expand_key(key)
        _AES_KEY_CACHE[key] = sched
    out = bytearray(len(data))
    for off in range(0, len(data), 16):
        out[off:off + 16] = _aes_encrypt_block_sched(sched, data[off:off + 16])
    return bytes(out)

def _cc_lib():
    global _CC_LIB
    if _CC_LIB != 'unset':
        return _CC_LIB
    try:
        lib = ctypes.CDLL('/usr/lib/libSystem.B.dylib')
        lib.CCCrypt.argtypes = [ctypes.c_uint32, ctypes.c_uint32, ctypes.c_uint32, ctypes.c_void_p, ctypes.c_size_t, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_size_t, ctypes.c_void_p, ctypes.c_size_t, ctypes.POINTER(ctypes.c_size_t)]
        lib.CCCrypt.restype = ctypes.c_int32
        _CC_LIB = lib
    except Exception:
        _CC_LIB = None
    return _CC_LIB

def _aes_cc_encrypt_blocks(key, data):
    lib = _cc_lib()
    if lib is None:
        raise RuntimeError('commoncrypto unavailable')
    n = len(data)
    src = (ctypes.c_char * n).from_buffer_copy(data)
    dst = ctypes.create_string_buffer(n)
    key_buf = (ctypes.c_char * len(key)).from_buffer_copy(key)
    moved = ctypes.c_size_t(0)
    rc = lib.CCCrypt(0, 0, 2, ctypes.cast(key_buf, ctypes.c_void_p), len(key), None, ctypes.cast(src, ctypes.c_void_p), n, ctypes.cast(dst, ctypes.c_void_p), n, ctypes.byref(moved))
    if rc != 0 or moved.value != n:
        raise RuntimeError('commoncrypto failed')
    return dst.raw

def _bcrypt_lib():
    global _BCRYPT_LIB
    if _BCRYPT_LIB != 'unset':
        return _BCRYPT_LIB
    if os.name != 'nt':
        _BCRYPT_LIB = None
        return None
    try:
        lib = ctypes.WinDLL('bcrypt.dll')
        c_ulong = ctypes.c_ulong
        lib.BCryptOpenAlgorithmProvider.argtypes = [ctypes.POINTER(ctypes.c_void_p), ctypes.c_wchar_p, ctypes.c_wchar_p, c_ulong]
        lib.BCryptOpenAlgorithmProvider.restype = ctypes.c_long
        lib.BCryptSetProperty.argtypes = [ctypes.c_void_p, ctypes.c_wchar_p, ctypes.c_void_p, c_ulong, c_ulong]
        lib.BCryptSetProperty.restype = ctypes.c_long
        lib.BCryptGetProperty.argtypes = [ctypes.c_void_p, ctypes.c_wchar_p, ctypes.c_void_p, c_ulong, ctypes.POINTER(c_ulong), c_ulong]
        lib.BCryptGetProperty.restype = ctypes.c_long
        lib.BCryptGenerateSymmetricKey.argtypes = [ctypes.c_void_p, ctypes.POINTER(ctypes.c_void_p), ctypes.c_void_p, c_ulong, ctypes.c_void_p, c_ulong, c_ulong]
        lib.BCryptGenerateSymmetricKey.restype = ctypes.c_long
        lib.BCryptEncrypt.argtypes = [ctypes.c_void_p, ctypes.c_void_p, c_ulong, ctypes.c_void_p, ctypes.c_void_p, c_ulong, ctypes.c_void_p, c_ulong, ctypes.POINTER(c_ulong), c_ulong]
        lib.BCryptEncrypt.restype = ctypes.c_long
        _BCRYPT_LIB = lib
    except Exception:
        _BCRYPT_LIB = None
    return _BCRYPT_LIB

def _bcrypt_key_handle(key):
    lib = _bcrypt_lib()
    if lib is None:
        raise RuntimeError('bcrypt unavailable')
    global _BCRYPT_ALG
    if _BCRYPT_ALG is None:
        h = ctypes.c_void_p()
        if lib.BCryptOpenAlgorithmProvider(ctypes.byref(h), 'AES', None, 0) != 0:
            raise RuntimeError('bcrypt open failed')
        mode = ctypes.create_unicode_buffer('ChainingModeECB')
        if lib.BCryptSetProperty(h, 'ChainingMode', ctypes.cast(mode, ctypes.c_void_p), ctypes.sizeof(mode), 0) != 0:
            raise RuntimeError('bcrypt chaining failed')
        _BCRYPT_ALG = h
    hit = _BCRYPT_KEYS.get(key)
    if hit is not None:
        return hit
    obj_len = ctypes.c_ulong(0)
    prop_result = ctypes.c_ulong(0)
    if lib.BCryptGetProperty(_BCRYPT_ALG, 'ObjectLength', ctypes.byref(obj_len), ctypes.sizeof(obj_len), ctypes.byref(prop_result), 0) != 0:
        raise RuntimeError('bcrypt object length failed')
    obj_buf = ctypes.create_string_buffer(int(obj_len.value))
    sec_buf = (ctypes.c_char * len(key)).from_buffer_copy(key)
    hkey = ctypes.c_void_p()
    if lib.BCryptGenerateSymmetricKey(_BCRYPT_ALG, ctypes.byref(hkey), ctypes.cast(obj_buf, ctypes.c_void_p), int(obj_len.value), ctypes.cast(sec_buf, ctypes.c_void_p), len(key), 0) != 0:
        raise RuntimeError('bcrypt key failed')
    hit = (hkey, obj_buf)
    _BCRYPT_KEYS[key] = hit
    return hit

def _aes_bcrypt_encrypt_blocks(key, data):
    lib = _bcrypt_lib()
    if lib is None:
        raise RuntimeError('bcrypt unavailable')
    hkey, _obj = _bcrypt_key_handle(key)
    n = len(data)
    src = (ctypes.c_char * n).from_buffer_copy(data)
    dst = ctypes.create_string_buffer(n)
    result = ctypes.c_ulong(0)
    rc = lib.BCryptEncrypt(hkey, ctypes.cast(src, ctypes.c_void_p), n, None, None, 0, ctypes.cast(dst, ctypes.c_void_p), n, ctypes.byref(result), 0)
    if rc != 0 or result.value != n:
        raise RuntimeError('bcrypt encrypt failed')
    return dst.raw

def _aes_native_encrypt_blocks(name, key, data):
    if name == 'commoncrypto':
        return _aes_cc_encrypt_blocks(key, data)
    if name == 'bcrypt':
        return _aes_bcrypt_encrypt_blocks(key, data)
    raise RuntimeError('unknown aes backend')

def _aes_backend_name():
    force = str(os.environ.get('AMV_DC_AES_BACKEND') or '').strip().lower()
    if force in ('pure', 'python'):
        return 'pure'
    if force in ('commoncrypto', 'cc', 'native'):
        return 'commoncrypto' if sys.platform == 'darwin' else ('bcrypt' if os.name == 'nt' else 'pure')
    if force == 'bcrypt':
        return 'bcrypt' if os.name == 'nt' else 'pure'
    if sys.platform == 'darwin':
        return 'commoncrypto'
    if os.name == 'nt':
        return 'bcrypt'
    return 'pure'

def _aes_verify_backend(name, key):
    if name == 'pure':
        return True
    ck = (name, len(key))
    if ck in _AES_BACKEND_VERIFIED:
        return _AES_BACKEND_VERIFIED[ck]
    ok = False
    try:
        tk = bytes(((i * 29 + len(key) * 3 + 7) & 0xFF) for i in range(len(key)))
        td = b''.join(struct.pack('<QQ', i, 0) for i in range(1, 5))
        exp = _aes_pure_encrypt_blocks(tk, td)
        got = _aes_native_encrypt_blocks(name, tk, td)
        ok = (len(got) == len(exp) and got == exp)
    except Exception:
        ok = False
    _AES_BACKEND_VERIFIED[ck] = ok
    return ok

def _aes_encrypt_blocks(key, data):
    if not data:
        return b''
    name = _aes_backend_name()
    if name != 'pure' and _aes_verify_backend(name, key):
        try:
            return _aes_native_encrypt_blocks(name, key, data)
        except Exception:
            _AES_BACKEND_VERIFIED[(name, len(key))] = False
    return _aes_pure_encrypt_blocks(key, data)

def _winzip_aes_ctr_blocks(start_ctr, count):
    buf = bytearray(count * 16)
    if sys.byteorder == 'little':
        mv = memoryview(buf).cast('Q')
        mv[0::2] = array.array('Q', range(start_ctr, start_ctr + count))
        return buf
    pack_into = _AES_CTR_STRUCT.pack_into
    for i in range(count):
        pack_into(buf, i * 16, start_ctr + i, 0)
    return buf

def _winzip_aes_ctr_xor(cipher, key, ctr):
    n = len(cipher)
    if n == 0:
        return b'', ctr
    blocks = (n + 15) // 16
    ctr_buf = _winzip_aes_ctr_blocks(ctr, blocks)
    keystream = _aes_encrypt_blocks(key, ctr_buf)
    if n % 16:
        keystream = keystream[:n]
    plain = (int.from_bytes(cipher, 'big') ^ int.from_bytes(keystream, 'big')).to_bytes(n, 'big')
    return plain, ctr + blocks

def _gd_zip_aes_info(extra):
    p = 0
    n = len(extra or b'')
    while p + 4 <= n:
        eid, esz = struct.unpack('<HH', extra[p:p + 4])
        if eid == 0x9901:
            data = extra[p + 4:p + 4 + esz]
            if len(data) < 7:
                return None
            ver, vendor, strength, method = struct.unpack('<H2sBH', data[:7])
            return {'version': int(ver), 'vendor': vendor, 'strength': int(strength), 'method': int(method)}
        p += 4 + esz
    return None

def _gd_zip_local_entry(raw_f, info):
    try:
        off = int(info.header_offset)
        raw_f.seek(off)
        lh = raw_f.read(30)
        if len(lh) < 30 or lh[:4] != b'PK\x03\x04':
            return None
        nl, el = struct.unpack('<HH', lh[26:30])
        raw_f.seek(off + 30)
        raw_f.read(nl)
        extra = raw_f.read(el)
        return {'extra': extra, 'data_offset': off + 30 + nl + el}
    except Exception:
        return None

def _gd_winzip_aes_keys(password, salt, pw_verify, key_len):
    cands = []
    try:
        cands.append(password.encode('utf-8'))
    except Exception:
        pass
    try:
        alt = password.encode('cp437')
        if alt not in cands:
            cands.append(alt)
    except Exception:
        pass
    for pb in cands:
        dk = hashlib.pbkdf2_hmac('sha1', pb, salt, 1000, dklen=2 * key_len + 2)
        if dk[2 * key_len:2 * key_len + 2] == pw_verify:
            return dk[:key_len], dk[key_len:2 * key_len]
    return None, None

def _gd_zip_aes_unsupported():
    return {'ok': False, 'code': 'zip_aes_unsupported', 'error': 'File ZIP dùng định dạng AES không được hỗ trợ.'}

def _gd_zip_aes_extract_entry(raw_f, local, info, parts, extract_dir, abort_path, password, fname, ae):
    if ae is None:
        return _gd_zip_aes_unsupported()
    ver = ae.get('version')
    vendor = ae.get('vendor')
    strength = ae.get('strength')
    method = ae.get('method')
    if ver not in (1, 2) or vendor != b'AE' or strength not in (1, 2, 3) or method not in (0, 8):
        return _gd_zip_aes_unsupported()
    if strength == 1:
        key_len = 16
    elif strength == 2:
        key_len = 24
    else:
        key_len = 32
    salt_len = key_len // 2
    comp_size = int(info.compress_size or 0)
    if comp_size < salt_len + 2 + 10:
        return _gd_err('extract', 'File AES trong ZIP không hợp lệ')
    data_offset = int(local.get('data_offset') or 0)
    try:
        raw_f.seek(data_offset)
        head = raw_f.read(salt_len + 2)
        if len(head) < salt_len + 2:
            return _gd_err('extract', 'File AES trong ZIP không hợp lệ')
        salt = head[:salt_len]
        pw_verify = head[salt_len:salt_len + 2]
        enc_key, hmac_key = _gd_winzip_aes_keys(password, salt, pw_verify, key_len)
        if enc_key is None:
            return {'ok': False, 'needPassword': True, 'badPassword': True, 'encrypted': True, 'fileName': fname}
        ct_len = comp_size - salt_len - 2 - 10
        ct_off = data_offset + salt_len + 2
        raw_f.seek(ct_off + ct_len)
        auth_code = raw_f.read(10)
        if len(auth_code) < 10:
            return _gd_err('extract', 'File AES trong ZIP không hợp lệ')
        raw_f.seek(ct_off)
        h = hmac.new(hmac_key, digestmod=hashlib.sha1)
        remaining = ct_len
        while remaining > 0:
            if _gd_check_abort(abort_path):
                return {'ok': False, 'code': 'cancelled', 'error': 'Đã hủy giải nén'}
            chunk = raw_f.read(min(262144, remaining))
            if not chunk:
                return _gd_err('extract', 'File AES trong ZIP không hợp lệ')
            remaining -= len(chunk)
            h.update(chunk)
        if h.digest()[:10] != auth_code:
            return {'ok': False, 'needPassword': True, 'badPassword': True, 'encrypted': True, 'fileName': fname}
        dest = _gd_zip_dest(extract_dir, parts)
        if not dest:
            return {'ok': True}
        os.makedirs(os.path.dirname(dest) or extract_dir, exist_ok=True)
        raw_f.seek(ct_off)
        remaining = ct_len
        ctr = 1
        crc = 0
        dec = zlib.decompressobj(-15) if method == 8 else None
        with open(dest, 'wb') as out:
            while remaining > 0:
                if _gd_check_abort(abort_path):
                    return {'ok': False, 'code': 'cancelled', 'error': 'Đã hủy giải nén'}
                chunk = raw_f.read(min(262144, remaining))
                if not chunk:
                    return _gd_err('extract', 'File AES trong ZIP không hợp lệ')
                remaining -= len(chunk)
                plain, ctr = _winzip_aes_ctr_xor(chunk, enc_key, ctr)
                if dec is not None:
                    data = dec.decompress(plain)
                else:
                    data = plain
                if data:
                    if ver == 1:
                        crc = zlib.crc32(data, crc) & 0xFFFFFFFF
                    out.write(data)
            if dec is not None:
                tail = dec.flush()
                if tail:
                    if ver == 1:
                        crc = zlib.crc32(tail, crc) & 0xFFFFFFFF
                    out.write(tail)
                if not dec.eof:
                    return _gd_err('extract', 'Giải nén file trong ZIP thất bại')
        if ver == 1 and (crc & 0xFFFFFFFF) != (int(info.CRC) & 0xFFFFFFFF):
            try:
                os.remove(dest)
            except Exception:
                pass
            return _gd_err('extract', 'CRC file trong ZIP không khớp')
        return {'ok': True}
    except Exception:
        return _gd_err('extract', 'Giải nén file trong ZIP thất bại')

def _gd_extract_zip_aes(archive_path, extract_dir, abort_path, password, entries, fname, status_path=None):
    if not password:
        return {'ok': False, 'needPassword': True, 'encrypted': True, 'fileName': fname}
    os.makedirs(extract_dir, exist_ok=True)
    non_aes = []
    total_m = len(entries)
    try:
        with open(archive_path, 'rb') as raw_f:
            for idx, (info, parts) in enumerate(entries):
                if status_path and (idx == 0 or idx == total_m - 1 or idx % 4 == 0):
                    _status_job(status_path, {'state': 'running', 'phase': 'extract', 'stage': 'extracting', 'got': idx, 'total': max(1, total_m)})
                if _gd_check_abort(abort_path):
                    return {'ok': False, 'code': 'cancelled', 'error': 'Đã hủy giải nén'}
                local = _gd_zip_local_entry(raw_f, info)
                if not local:
                    return _gd_err('extract', 'Không đọc được header ZIP')
                ae = _gd_zip_aes_info(info.extra)
                if ae is None:
                    ae = _gd_zip_aes_info(local.get('extra') or b'')
                if ae is None and int(info.compress_type or 0) != 99:
                    non_aes.append((info, parts))
                    continue
                r = _gd_zip_aes_extract_entry(raw_f, local, info, parts, extract_dir, abort_path, password, fname, ae)
                if not r.get('ok'):
                    if r.get('badPassword'):
                        shutil.rmtree(extract_dir, ignore_errors=True)
                        os.makedirs(extract_dir, exist_ok=True)
                    return r
        if non_aes:
            with zipfile.ZipFile(archive_path, 'r') as zf:
                pwd_bytes = password.encode('utf-8') if password else None
                r = _gd_zip_extract_entries(zf, non_aes, extract_dir, abort_path, pwd_bytes, status_path)
                if not r.get('ok'):
                    return r
    except Exception:
        return _gd_err('extract', 'Giải nén file zip thất bại')
    try:
        _gd_zip_prune_extracted(extract_dir)
    except Exception:
        pass
    return {'ok': True}

def _gd_extract_zip(archive_path, extract_dir, abort_path, password=None, status_path=None):
    os.makedirs(extract_dir, exist_ok=True)
    fname = os.path.basename(archive_path or '')
    try:
        with zipfile.ZipFile(archive_path, 'r') as zf:
            entries = []
            encrypted = False
            aes = False
            for info in zf.infolist():
                parts = _gd_zip_safe_parts(info.filename)
                if not parts:
                    continue
                ext = _gd_ext(info.filename)
                if ext not in GD_AUDIO_EXT and ext not in GD_IMG_EXT:
                    continue
                if (int(info.flag_bits or 0) & 0x1) or int(info.compress_type or 0) == 99 or _gd_zip_aes_extra(info.extra):
                    encrypted = True
                if int(info.compress_type or 0) == 99 or _gd_zip_aes_extra(info.extra):
                    aes = True
                entries.append((info, parts))
            if encrypted and not password:
                return {'ok': False, 'needPassword': True, 'encrypted': True, 'fileName': fname}
            if aes:
                return _gd_extract_zip_aes(archive_path, extract_dir, abort_path, password, entries, fname, status_path)
            pwd_bytes = password.encode('utf-8') if password else None
            try:
                r = _gd_zip_extract_entries(zf, entries, extract_dir, abort_path, pwd_bytes, status_path)
                if not r.get('ok'):
                    return r
                return {'ok': True}
            except Exception as e:
                if encrypted and _gd_zip_bad_password(e):
                    shutil.rmtree(extract_dir, ignore_errors=True)
                    os.makedirs(extract_dir, exist_ok=True)
                    return {'ok': False, 'needPassword': True, 'badPassword': True, 'encrypted': True, 'fileName': fname}
                raise
    except Exception:
        return _gd_err('extract', 'Giải nén file zip thất bại')

def _gd_read_password_file(pass_path):
    if not pass_path:
        return None
    pw = ''
    try:
        with open(pass_path, 'r', encoding='utf-8') as f:
            pw = f.read()
    except Exception:
        pw = ''
    try:
        os.remove(pass_path)
    except Exception:
        pass
    return pw if pw != '' else None

def _gd_extract_tar(archive_path, extract_dir, abort_path, status_path):
    os.makedirs(extract_dir, exist_ok=True)
    try:
        tf = tarfile.open(archive_path, 'r:*')
    except Exception:
        return _gd_err('extract', 'Không mở được file nén')
    try:
        members = [m for m in tf.getmembers() if m.isfile()]
        total_m = len(members)
        if status_path:
            _status_job(status_path, {'state': 'running', 'phase': 'extract', 'stage': 'extracting', 'got': 0, 'total': max(1, total_m)})
        for idx, m in enumerate(members):
            if _gd_check_abort(abort_path):
                return {'ok': False, 'code': 'cancelled', 'error': 'Đã hủy giải nén'}
            name = str(m.name or '').replace('\\', '/')
            parts = [x for x in name.split('/') if x and x not in ('.', '..')]
            if not parts:
                continue
            dest = os.path.join(extract_dir, *parts)
            os.makedirs(os.path.dirname(dest) or extract_dir, exist_ok=True)
            src = tf.extractfile(m)
            if not src:
                continue
            with open(dest, 'wb') as w:
                while True:
                    if _gd_check_abort(abort_path):
                        return {'ok': False, 'code': 'cancelled', 'error': 'Đã hủy giải nén'}
                    buf = src.read(262144)
                    if not buf:
                        break
                    w.write(buf)
            if status_path and (idx == 0 or idx == total_m - 1 or idx % 4 == 0):
                _status_job(status_path, {'state': 'running', 'phase': 'extract', 'stage': 'extracting', 'got': idx + 1, 'total': max(1, total_m)})
        return {'ok': True}
    except Exception:
        return _gd_err('extract', 'Giải nén file thất bại')
    finally:
        try:
            tf.close()
        except Exception:
            pass

def _gd_extract_tool(ext, archive_path, extract_dir, abort_path, password=None, status_path=None):
    ext = str(ext or '').lower()
    fname = os.path.basename(archive_path or '')
    tool = _gd_find_tool(ext)
    if not tool:
        return _gd_err('missing_tool', _gd_missing_tool_msg(ext))
    kind = _gd_tool_kind(tool)
    if kind == 'bsdtar' and password:
        return _gd_err('archive_tool_password_required', _gd_need_password_tool_msg(ext))
    if kind == 'unar':
        cmd = [tool, '-f', '-q', '-p', password if password else '', '-o', extract_dir, archive_path]
    elif kind == 'unrar':
        cmd = [tool, 'x', '-y', '-o+', ('-p' + password) if password else '-p-', archive_path, extract_dir + os.sep]
    elif kind == 'bsdtar':
        cmd = [tool, '-x', '-f', archive_path, '-C', extract_dir]
    else:
        cmd = [tool, 'x', '-y', '-bd', '-p' + (password if password else ''), '-o' + extract_dir, archive_path]
    os.makedirs(extract_dir, exist_ok=True)
    if status_path:
        _status_job(status_path, {'state': 'running', 'phase': 'extract', 'stage': 'extracting', 'got': 0, 'total': 1})
    try:
        timeout_sec = float(os.environ.get('AMV_DC_EXTRACT_TIMEOUT') or 3600)
    except Exception:
        timeout_sec = 3600.0
    out_f = None
    try:
        out_f = tempfile.TemporaryFile()
        p = subprocess.Popen(cmd, stdin=subprocess.DEVNULL, stdout=out_f, stderr=subprocess.STDOUT)
    except Exception:
        try:
            if out_f is not None:
                out_f.close()
        except Exception:
            pass
        return _gd_err('extract', 'Không chạy được công cụ giải nén')
    started = time.time()
    cancelled = False
    timed_out = False
    try:
        while p.poll() is None:
            if _gd_check_abort(abort_path):
                cancelled = True
                break
            if timeout_sec > 0 and (time.time() - started) > timeout_sec:
                timed_out = True
                break
            time.sleep(0.1)
        if cancelled or timed_out:
            try:
                p.terminate()
            except Exception:
                pass
            try:
                p.wait(timeout=5)
            except Exception:
                try:
                    p.kill()
                except Exception:
                    pass
                try:
                    p.wait(timeout=5)
                except Exception:
                    pass
    finally:
        try:
            out_f.seek(0)
            out_text = out_f.read().decode('utf-8', 'replace')
        except Exception:
            out_text = ''
        try:
            out_f.close()
        except Exception:
            pass
    if cancelled:
        return {'ok': False, 'code': 'cancelled', 'error': 'Đã hủy giải nén'}
    if timed_out:
        return _gd_err('timeout', 'Giải nén quá lâu, đã dừng công cụ giải nén')
    rc = p.returncode
    if rc == 0:
        return {'ok': True}
    low = str(out_text or '').lower()
    enc_pat = re.compile(r'wrong password|password|encrypted|decrypt|enter password|requires a password|cannot open encrypted|data error in encrypted|passphrase', re.I)
    enc_hit = bool(enc_pat.search(low))
    if kind == 'bsdtar':
        return _gd_err('archive_tool_password_required', _gd_need_password_tool_msg(ext))
    if enc_hit or (kind == 'unar' and rc == 2):
        res = {'ok': False, 'needPassword': True, 'encrypted': True, 'fileName': fname}
        if password:
            res['badPassword'] = True
        return res
    return _gd_err('extract', 'Giải nén file thất bại (mã ' + str(rc) + ')')

def cmd_gdprepare(fid, rk, archive_path, extract_dir, ext, archive_size, status_path, pass_path=''):
    rk = _gd_norm_rk(rk)
    ext = str(ext or 'zip').lower()
    password = _gd_read_password_file(pass_path)
    abort_path = status_path + '.abort' if status_path else ''
    marker = os.path.join(extract_dir, '.amv-gd-complete')
    try:
        expected = int(archive_size or 0)
    except Exception:
        expected = 0
    _status_job(status_path, {'state': 'running', 'phase': 'download', 'stage': 'connecting', 'got': 0, 'total': expected})
    part = archive_path + '.part'
    try:
        if not re.match(r'^[A-Za-z0-9_-]{10,}$', fid) or not archive_path or not extract_dir:
            raise ValueError('invalid')
        if os.path.isfile(marker):
            _status_job(status_path, {'state': 'done', 'size': 0})
            return {'ok': True, 'cached': True}
        if _gd_check_abort(abort_path):
            _status_job(status_path, {'state': 'cancelled'})
            return {'ok': False, 'code': 'cancelled', 'error': 'Đã hủy tải'}
        if ext in ('rar', '7z') and not _gd_find_tool(ext):
            err = _gd_err('missing_tool', _gd_missing_tool_msg(ext), _gd_local_diag('missing_tool', ext, operation='gdprepare', stage='extract', link=_gd_link_for(fid, rk)))
            _gd_status_err(status_path, 'missing_tool', err['error'], err)
            return err
        os.makedirs(os.path.dirname(archive_path) or '.', exist_ok=True)
        need_dl = True
        if os.path.isfile(archive_path) and os.path.getsize(archive_path) > 0:
            sz0 = os.path.getsize(archive_path)
            if expected <= 0 or sz0 == expected:
                need_dl = False
        if need_dl:
            dl = _gd_download_to_part(fid, rk, part, expected, status_path, abort_path)
            if not dl.get('ok'):
                _gd_ensure_diag(dl, fid, rk, 'gdprepare', 'download')
                _gd_status_err(status_path, dl.get('code', 'network'), dl.get('error', 'Tải file thất bại'), dl)
                try:
                    if os.path.exists(part):
                        os.remove(part)
                except Exception:
                    pass
                return dl
            if dl.get('size') and int(dl.get('size') or 0) > 0 and expected <= 0:
                expected = int(dl.get('size') or 0)
            try:
                os.replace(part, archive_path)
            except Exception:
                err = _gd_err('io', 'Không lưu được file nén', _gd_local_diag('io', 'lưu file nén', operation='gdprepare', stage='download', link=_gd_link_for(fid, rk)))
                _gd_status_err(status_path, 'io', err['error'], err)
                return err
        if _gd_check_abort(abort_path):
            _status_job(status_path, {'state': 'cancelled'})
            return {'ok': False, 'code': 'cancelled', 'error': 'Đã hủy tải'}
        _status_job(status_path, {'state': 'running', 'phase': 'extract', 'stage': 'inspecting', 'got': 0, 'total': 1})
        if os.path.isdir(extract_dir):
            try:
                shutil.rmtree(extract_dir)
            except Exception:
                pass
        os.makedirs(extract_dir, exist_ok=True)
        if ext in ('tar', 'tar.gz'):
            r = _gd_extract_tar(archive_path, extract_dir, abort_path, status_path)
        elif ext == 'zip':
            r = _gd_extract_zip(archive_path, extract_dir, abort_path, password, status_path)
        elif ext in ('rar', '7z'):
            r = _gd_extract_tool(ext, archive_path, extract_dir, abort_path, password, status_path)
        else:
            r = _gd_err('unsupported', 'Định dạng file nén chưa được hỗ trợ')
        if not r.get('ok'):
            if r.get('code') == 'cancelled':
                _status_job(status_path, {'state': 'cancelled'})
            elif r.get('needPassword'):
                st = {'state': 'needs_password', 'ok': False, 'needPassword': True, 'encrypted': True,
                      'fileName': r.get('fileName') or os.path.basename(archive_path or '')}
                if r.get('badPassword'):
                    st['badPassword'] = True
                _status_job(status_path, st)
            else:
                _gd_ensure_diag(r, fid, rk, 'gdprepare', 'extract')
                _gd_status_err(status_path, r.get('code', 'extract'), r.get('error', 'Giải nén file thất bại'), r)
            return r
        with open(marker, 'w', encoding='utf-8') as w:
            w.write(str(ext or ''))
        _status_job(status_path, {'state': 'done', 'size': os.path.getsize(archive_path) if os.path.isfile(archive_path) else 0})
        return {'ok': True}
    except InterruptedError:
        if _gd_check_pause(status_path):
            _status_job(status_path, {'state': 'paused'})
            return {'ok': False, 'code': 'paused', 'error': 'Đã tạm dừng tải'}
        try:
            if os.path.exists(part):
                os.remove(part)
        except Exception:
            pass
        _status_job(status_path, {'state': 'cancelled'})
        return {'ok': False, 'code': 'cancelled', 'error': 'Đã hủy tải'}
    except Exception as e:
        try:
            if os.path.exists(part):
                os.remove(part)
        except Exception:
            pass
        msg = 'Tải file nén thất bại'
        if str(e) == 'empty':
            msg = 'File nén tải về rỗng'
        elif str(e) == 'invalid':
            msg = 'Yêu cầu tải không hợp lệ'
        _status_job(status_path, {'state': 'error', 'code': 'network', 'error': msg})
        return {'ok': False, 'code': 'network', 'error': msg}

def cmd_tiprepare(xh, handle, key_b64, archive_path, extract_dir, ext, archive_size, status_path, pass_path='', multi_flag=''):
    ext = str(ext or 'zip').lower()
    password = _gd_read_password_file(pass_path)
    abort_path = status_path + '.abort' if status_path else ''
    marker = os.path.join(extract_dir, '.amv-gd-complete')
    multi = _ti_truthy(multi_flag)
    try:
        expected = int(archive_size or 0)
    except Exception:
        expected = 0
    _status_job(status_path, {'state': 'running', 'phase': 'download', 'stage': 'connecting', 'got': 0, 'total': expected})
    part = archive_path + '.part'
    xh = str(xh or '').strip()
    handle = str(handle or '').strip()
    try:
        if not re.match(r'^[A-Za-z0-9_-]{4,32}$', xh) or not handle or not archive_path or not extract_dir:
            raise ValueError('invalid')
        if os.path.isfile(marker):
            _status_job(status_path, {'state': 'done', 'size': 0})
            return {'ok': True, 'cached': True}
        if _gd_check_abort(abort_path):
            _status_job(status_path, {'state': 'cancelled'})
            return {'ok': False, 'code': 'cancelled', 'error': 'Đã hủy tải'}
        if ext in ('rar', '7z') and not _gd_find_tool(ext):
            err = _gd_err('missing_tool', _gd_missing_tool_msg(ext))
            _status_job(status_path, {'state': 'error', 'code': 'missing_tool', 'error': err['error']})
            return err
        os.makedirs(os.path.dirname(archive_path) or '.', exist_ok=True)
        need_dl = True
        if os.path.isfile(archive_path) and os.path.getsize(archive_path) > 0:
            sz0 = os.path.getsize(archive_path)
            if expected <= 0 or sz0 == expected:
                need_dl = False
        if need_dl:
            dl = cmd_get(xh, handle, key_b64, archive_path, status_path, expected)
            if not dl.get('ok'):
                code = dl.get('code', 'network')
                err = dl.get('error', 'Tải file thất bại')
                if code == 'cancelled':
                    _status_job(status_path, {'state': 'cancelled'})
                elif code == 'paused':
                    _status_job(status_path, {'state': 'paused'})
                else:
                    _status_job(status_path, {'state': 'error', 'code': code, 'error': err})
                return dl
            if dl.get('size') and int(dl.get('size') or 0) > 0 and expected <= 0:
                expected = int(dl.get('size') or 0)
        if _gd_check_abort(abort_path):
            _status_job(status_path, {'state': 'cancelled'})
            return {'ok': False, 'code': 'cancelled', 'error': 'Đã hủy tải'}
        _status_job(status_path, {'state': 'running', 'phase': 'extract', 'stage': 'inspecting', 'got': 0, 'total': 1})
        if os.path.isdir(extract_dir):
            try:
                shutil.rmtree(extract_dir)
            except Exception:
                pass
        os.makedirs(extract_dir, exist_ok=True)
        if ext in ('tar', 'tar.gz'):
            r = _gd_extract_tar(archive_path, extract_dir, abort_path, status_path)
        elif ext == 'zip':
            r = _gd_extract_zip(archive_path, extract_dir, abort_path, password, status_path)
        elif ext in ('rar', '7z'):
            r = _gd_extract_tool(ext, archive_path, extract_dir, abort_path, password, status_path)
        else:
            r = _gd_err('unsupported', 'Định dạng file nén chưa được hỗ trợ')
        if not r.get('ok'):
            if r.get('code') == 'cancelled':
                _status_job(status_path, {'state': 'cancelled'})
            elif r.get('needPassword'):
                st = {'state': 'needs_password', 'ok': False, 'needPassword': True, 'encrypted': True,
                      'fileName': r.get('fileName') or os.path.basename(archive_path or '')}
                if r.get('badPassword'):
                    st['badPassword'] = True
                _status_job(status_path, st)
            else:
                _status_job(status_path, {'state': 'error', 'code': r.get('code', 'extract'), 'error': r.get('error', 'Giải nén file thất bại')})
            return r
        with open(marker, 'w', encoding='utf-8') as w:
            w.write(str(ext or ''))
        _status_job(status_path, {'state': 'done', 'size': os.path.getsize(archive_path) if os.path.isfile(archive_path) else 0})
        return {'ok': True}
    except InterruptedError:
        if _gd_check_pause(status_path):
            _status_job(status_path, {'state': 'paused'})
            return {'ok': False, 'code': 'paused', 'error': 'Đã tạm dừng tải'}
        try:
            if os.path.exists(part):
                os.remove(part)
        except Exception:
            pass
        _status_job(status_path, {'state': 'cancelled'})
        return {'ok': False, 'code': 'cancelled', 'error': 'Đã hủy tải'}
    except Exception as e:
        try:
            if os.path.exists(part):
                os.remove(part)
        except Exception:
            pass
        msg = 'Tải file nén thất bại'
        if str(e) == 'empty':
            msg = 'File nén tải về rỗng'
        elif str(e) == 'invalid':
            msg = 'Yêu cầu tải không hợp lệ'
        _status_job(status_path, {'state': 'error', 'code': 'network', 'error': msg})
        return {'ok': False, 'code': 'network', 'error': msg}

def _dc_url_candidate(s):
    s = str(s or '').strip()
    if not s:
        return ''
    if re.match(r'^https?://', s, re.I):
        return s
    if re.match(r'^(?:www\.)?(?:drive\.google\.com|docs\.google\.com|transfer\.it|(?:[a-z0-9-]+\.)*archive\.org)(?:[/?#:]|$)', s, re.I):
        return 'https://' + s
    return ''

def cmd_resolve_input(raw):
    s = str(raw or '').strip()
    bad = {'ok': False, 'code': 'invalid', 'error': 'Mã code hoặc link không hợp lệ'}
    if not s:
        return bad
    url = _dc_url_candidate(s)
    if url:
        try:
            u = urlsplit(url)
            host = (u.hostname or '').lower()
        except Exception:
            return bad
        host_badge = host[4:] if host.startswith('www.') else host
        res = {'ok': True, 'norm': s, 'kind': 'other', 'type': 0, 'link': url, 'host': host_badge, 'note': host_badge}
        if host_badge == 'drive.google.com' or host_badge == 'docs.google.com':
            gd = _gd_parse_link(url)
            if gd:
                res['kind'] = 'gdrive'
                res['gdriveType'] = gd.get('type', 'file')
                res['gdriveId'] = gd.get('id', '')
                res['resourceKey'] = gd.get('resourceKey', '')
                res['host'] = host_badge
                return res
            return bad
        if host_badge == 'transfer.it' or host_badge.endswith('.transfer.it'):
            mm = re.match(r'^/t/([A-Za-z0-9_-]+)', u.path or '')
            if mm:
                tid = mm.group(1)
                canon = 'https://transfer.it/t/' + tid
                res['kind'] = 'transfer'
                res['xh'] = tid
                res['host'] = 'transfer.it'
                res['link'] = canon
                res['norm'] = canon
                return res
            return bad
        if host_badge == 'archive.org' or host_badge.endswith('.archive.org'):
            res['kind'] = 'archive'
            res['host'] = 'archive.org'
            return res
        return bad
    if re.match(r'^[\d\s-]+$', s):
        if len(re.sub(r'\D', '', s)) == 8:
            return cmd_resolve(s)
        return bad
    return bad

def cmd_resolve(code):
    raw = str(code or '').strip()
    if _dc_url_candidate(raw):
        return cmd_resolve_input(raw)
    digits = re.sub(r'\D', '', raw)
    if len(digits) != 8:
        return {'ok': False, 'code': 'invalid', 'error': 'Mã code không hợp lệ'}
    norm = digits[:4] + '-' + digits[4:8]
    body = json.dumps({'code': norm}).encode('utf-8')
    req = urllib.request.Request(
        'https://downcode.org/api/decode', data=body, method='POST',
        headers={
            'User-Agent': 'Mozilla/5.0',
            'Content-Type': 'application/json',
            'Origin': 'https://downcode.org',
            'Referer': 'https://downcode.org/',
        })
    try:
        with urllib.request.urlopen(req, timeout=25) as r:
            status, raw_data = r.getcode(), r.read()
    except urllib.error.HTTPError as e:
        try: raw_data = e.read()
        except Exception: raw_data = b''
        status = e.code
    except Exception:
        return {'ok': False, 'code': 'network', 'error': 'Không kết nối được downcode.org'}
    try:
        data = json.loads(raw_data.decode('utf-8', 'replace'))
    except Exception:
        return {'ok': False, 'code': 'network', 'error': 'Downcode trả về dữ liệu không hợp lệ (' + str(status) + ')'}
    if status != 200:
        msg = data.get('error') if isinstance(data, dict) else ''
        return {'ok': False, 'code': 'network', 'error': msg or ('Downcode trả về mã ' + str(status))}
    if isinstance(data, dict) and data.get('error'):
        msg = str(data.get('error'))
        lc = msg.lower()
        c = 'not_found' if ('không tồn tại' in lc or 'not exist' in lc or 'not found' in lc) else ('invalid' if 'hợp lệ' in lc else 'api')
        return {'ok': False, 'code': c, 'error': msg, 'norm': norm}
    if not isinstance(data, dict) or 'success' not in data:
        return {'ok': False, 'code': 'api', 'error': 'Downcode trả về dữ liệu không hợp lệ', 'norm': norm}
    success = data.get('success')
    typ = data.get('type', 0)
    note = data.get('text_note') or ''
    if typ != 0:
        return {'ok': True, 'norm': norm, 'kind': 'text', 'type': typ, 'text': str(success or ''), 'note': str(note), 'link': ''}
    link = str(success or '').strip()
    if not re.match(r'^https?://', link, re.I):
        return {'ok': True, 'norm': norm, 'kind': 'text', 'type': typ, 'text': link, 'note': str(note), 'link': ''}
    m = re.match(r'^https?://([^/]+)(/.*)?$', link, re.I)
    host = (m.group(1) if m else '').lower()
    if host.startswith('www.'):
        host_badge = host[4:]
    else:
        host_badge = host
    path = m.group(2) if m else ''
    res = {'ok': True, 'norm': norm, 'kind': 'other', 'type': typ, 'link': link, 'host': host_badge, 'note': str(note)}
    if host_badge == 'drive.google.com' or host_badge == 'docs.google.com':
        gd = _gd_parse_link(link)
        if gd:
            res['kind'] = 'gdrive'
            res['gdriveType'] = gd.get('type', 'file')
            res['gdriveId'] = gd.get('id', '')
            res['resourceKey'] = gd.get('resourceKey', '')
            res['host'] = host_badge
            return res
    if host == 'transfer.it' or host.endswith('.transfer.it'):
        mm = re.match(r'^/t/([A-Za-z0-9_-]+)', path or '')
        if mm:
            tid = mm.group(1)
            canon = 'https://transfer.it/t/' + tid
            res['kind'] = 'transfer'
            res['xh'] = tid
            res['host'] = 'transfer.it'
            res['link'] = canon
            res['norm'] = canon
            return res
    if host == 'archive.org' or host.endswith('.archive.org'):
        res['kind'] = 'archive'
        res['host'] = 'archive.org'
        return res
    return res

def _decrypt_attr(a, key16):
    ct = _b64u(a)
    try:
        pt = _aes_cbc_nopad(ct, key16)
    except Exception:
        return ''
    pt = pt.rstrip(b'\x00')
    if not pt.startswith(b'MEGA'):
        return ''
    try:
        obj = json.loads(pt[4:].decode('utf-8', 'replace'))
        return str(obj.get('n') or '')
    except Exception:
        return ''

def _ti_cache_dir(xh, handle='', multi=False):
    base = os.path.join(GD_CACHE, str(xh or '').strip())
    if multi and handle:
        return os.path.join(base, 'zip-' + str(handle))
    return base

def _ti_truthy(v):
    return str(v or '').strip().lower() in ('1', 'true', 'yes', 'multi')

def _ti_pending_archive(xh, handle, key_b64, base_title, ext, size, multi=False):
    cache_dir = _ti_cache_dir(xh, handle, multi)
    extract_dir = os.path.join(cache_dir, 'extracted')
    archive_path = os.path.join(cache_dir, 'archive.' + str(ext or 'zip'))
    marker = os.path.join(extract_dir, '.amv-gd-complete')
    if os.path.isfile(marker):
        nodes = _gd_list_extracted(extract_dir)
        tot = sum(int(n.get('size') or 0) for n in nodes if _gd_ext(n.get('name')) in GD_AUDIO_EXT)
        return {
            'ok': True, 'kind': 'transfer', 'xh': xh, 'format': 'archive', 'title': base_title or 'Transfer',
            'total': tot, 'archiveSize': int(size or 0), 'cacheKey': xh,
            'transferHandle': str(handle or ''), 'transferKey': str(key_b64 or ''),
            'nodes': nodes,
        }
    return {
        'ok': True, 'kind': 'transfer', 'pending': True, 'xh': xh, 'format': 'archive',
        'title': base_title or 'Transfer', 'archiveExt': str(ext or 'zip'), 'archiveSize': int(size or 0),
        'cacheKey': xh, 'archivePath': archive_path, 'extractDir': extract_dir,
        'transferHandle': str(handle or ''), 'transferKey': str(key_b64 or ''), 'transferMulti': bool(multi),
    }

def _ti_shape_nodes(nodes):
    file_nodes = [n for n in nodes if int(n.get('t') or 0) == 0]
    audio = [n for n in file_nodes if _gd_ext(n.get('name')) in GD_AUDIO_EXT and not re.match(r'^thumbs\\.db$', str(n.get('name') or ''), re.I)]
    imgs = [n for n in file_nodes if _gd_ext(n.get('name')) in GD_IMG_EXT]
    zips = [n for n in file_nodes if _gd_ext(n.get('name')) in TI_ARCHIVE_EXT]
    other = [n for n in file_nodes if n not in audio and n not in imgs and n not in zips]
    out = []
    out.extend(audio)
    out.extend(imgs)
    for zn in zips:
        zext = _gd_ext(zn.get('name')) or str(zn.get('ext') or 'zip').lower()
        out.append({
            't': 2, 'h': zn['h'], 'name': zn['name'], 'path': zn['path'], 'size': int(zn.get('size') or 0),
            'key': str(zn.get('key') or ''), 'ext': zext,
            'transfer': {'mode': 'archive', 'h': zn['h'], 'key': str(zn.get('key') or '')},
        })
    return out, audio, imgs, zips, other

def _ti_finalize_list(xh, title, total, files, folders, nodes):
    cache_dir = _ti_cache_dir(xh, '', False)
    marker = os.path.join(cache_dir, 'extracted', '.amv-gd-complete')
    if os.path.isfile(marker):
        extracted = _gd_list_extracted(os.path.join(cache_dir, 'extracted'))
        tot = sum(int(n.get('size') or 0) for n in extracted if _gd_ext(n.get('name')) in GD_AUDIO_EXT)
        return {
            'ok': True, 'kind': 'transfer', 'xh': xh, 'title': title, 'total': tot or total,
            'files': files, 'folders': folders, 'nodes': extracted, 'format': 'archive',
        }
    shaped, audio, _imgs, zips, other = _ti_shape_nodes(nodes)
    if len(zips) == 1 and len(audio) == 0 and len(other) == 0:
        zn = zips[0]
        zext = _gd_ext(zn.get('name')) or str(zn.get('ext') or 'zip').lower()
        if zext not in TI_ARCHIVE_EXT:
            zext = 'zip'
        base = _gd_strip_ext(zn.get('name')) or title or 'Transfer'
        return _ti_pending_archive(xh, zn.get('h') or '', zn.get('key') or '', base, zext, zn.get('size') or 0, False)
    return {
        'ok': True, 'kind': 'transfer', 'xh': xh, 'title': title, 'total': total,
        'files': files, 'folders': folders, 'nodes': shaped,
    }

def cmd_tilist(xh, handle, key_b64, size, name, multi_flag=''):
    xh = str(xh or '').strip()
    handle = str(handle or '').strip()
    if not re.match(r'^[A-Za-z0-9_-]{4,32}$', xh) or not handle:
        return {'ok': False, 'code': 'invalid', 'error': 'Mã transfer không hợp lệ'}
    multi = _ti_truthy(multi_flag)
    try:
        sz = int(size or 0)
    except Exception:
        sz = 0
    nm = str(name or 'archive.zip')
    aext = _gd_archive_ext(nm)
    if aext not in TI_ARCHIVE_EXT:
        aext = 'zip'
    base = _gd_strip_ext(nm) or 'ZIP'
    return _ti_pending_archive(xh, handle, str(key_b64 or ''), base, aext, sz, multi)

def cmd_list(xh):
    xh = str(xh or '').strip()
    if not re.match(r'^[A-Za-z0-9_-]{4,32}$', xh):
        return {'ok': False, 'code': 'api', 'error': 'Mã transfer không hợp lệ'}
    info = _cs(xh, 1, [{'a': 'xi', 'xh': xh}], False)
    if not info.get('ok'):
        return info
    d = info.get('data') or {}
    if d.get('pw') in (1, True):
        return {'ok': False, 'code': 'password', 'error': 'Link có mật khẩu, chưa hỗ trợ'}
    title = _decode_text(_b64u(d.get('t') or ''), '').strip('\x00 ')
    if not title:
        title = 'Transfer'
    size = d.get('size') if isinstance(d.get('size'), list) else []
    total = int(size[0] or 0) if len(size) > 0 else 0
    files = int(size[1] or 0) if len(size) > 1 else 0
    folders = int(size[2] or 0) if len(size) > 2 else 0
    lst = _cs(xh, 2, [{'a': 'f', 'c': 1, 'r': 1}], True)
    if not lst.get('ok'):
        return lst
    ld = lst.get('data') or {}
    raw_nodes = ld.get('f') if isinstance(ld, dict) else None
    if not isinstance(raw_nodes, list):
        return {'ok': False, 'code': 'api', 'error': 'Không đọc được danh sách file'}
    nodes = []
    by_h = {}
    for n in raw_nodes:
        if not isinstance(n, dict) or not n.get('h'):
            continue
        h = str(n.get('h'))
        t = int(n.get('t') or 0)
        try:
            k = _b64u(n.get('k') or '')
            if len(k) < 16:
                name = ''
            elif t == 1:
                name = _decrypt_attr(n.get('a') or '', k[:16])
            else:
                key16 = bytes(a ^ b for a, b in zip(k[:16], k[16:32]))
                name = _decrypt_attr(n.get('a') or '', key16)
        except Exception:
            name = ''
        if not name:
            name = h
        node = {
            'h': h, 'p': str(n.get('p') or ''), 't': t, 'name': name,
            'size': int(n.get('s') or 0), 'key': str(n.get('k') or ''),
            'ts': int(n.get('ts') or 0), 'path': ''
        }
        nodes.append(node)
        by_h[h] = node
    for node in nodes:
        parts = []
        cur = node
        seen = set()
        while cur and cur['h'] not in seen:
            seen.add(cur['h'])
            parts.append(cur['name'])
            p = cur.get('p') or ''
            cur = by_h.get(p) if p else None
        parts.reverse()
        node['path'] = '/'.join(parts)
    return _ti_finalize_list(xh, title, total, files, folders, nodes)

def _status(path, obj):
    if not path:
        return
    try:
        d = os.path.dirname(path)
        if d:
            os.makedirs(d, exist_ok=True)
        tmp = path + '.tmp'
        with open(tmp, 'w', encoding='utf-8') as w:
            w.write(json.dumps(obj, ensure_ascii=True))
        os.replace(tmp, path)
    except Exception:
        pass

def _status_job(path, obj):
    if not path or not obj:
        _status(path, obj)
        return
    data = dict(obj)
    phase = str(data.get('phase') or '')
    stage = str(data.get('stage') or '')
    if not stage:
        if phase == 'extract':
            stage = 'extracting'
        elif phase == 'download':
            stage = 'downloading'
        elif data.get('state') == 'error':
            stage = 'error'
        elif data.get('state') == 'done':
            stage = 'done'
        elif data.get('state') == 'cancelled':
            stage = 'cancelled'
        elif data.get('state') == 'running':
            stage = 'connecting'
        else:
            stage = phase or 'connecting'
        data['stage'] = stage
    if 'loaded' not in data and 'got' in data:
        data['loaded'] = data['got']
    if 'got' not in data and 'loaded' in data:
        data['got'] = data['loaded']
    try:
        got_i = int(data.get('got') or 0)
        total_i = int(data.get('total') or 0)
    except Exception:
        got_i, total_i = 0, 0
    if total_i > 0 and 'pct' not in data and stage in ('downloading', 'extracting', 'inspecting'):
        data['pct'] = min(99, int(round(got_i * 100.0 / total_i)))
    if data.get('state') == 'done':
        data['done'] = True
        data['pct'] = 100
    if data.get('state') == 'error':
        data['done'] = False
    _status(path, data)

_GD_READ_TIMEOUT = 40
_GD_RESUME_MAX = 3

def _gd_set_read_timeout(reader, seconds):
    try:
        resp = getattr(reader, '_resp', None)
        fp = None
        if resp is not None:
            fp = getattr(resp, 'fp', None)
            if fp is None:
                raw = getattr(resp, 'raw', None)
                if raw is not None:
                    fp = getattr(raw, '_fp', None) or getattr(raw, 'fp', None)
        if fp is not None and hasattr(fp, 'settimeout'):
            fp.settimeout(seconds)
    except Exception:
        pass

def _gd_read_chunk(reader, size, timeout=_GD_READ_TIMEOUT):
    _gd_set_read_timeout(reader, timeout)
    try:
        return reader.read(size), None
    except Exception as e:
        return None, str(e) or 'read'

def _gd_download_to_part(fid, rk, part_path, expected, status_path, abort_path):
    got = 0
    try:
        if os.path.isfile(part_path):
            got = os.path.getsize(part_path)
            if got < 0:
                got = 0
    except Exception:
        got = 0
    total = int(expected or 0)
    reader = None
    out_f = None
    resume_attempts = 0
    last_report = 0.0
    speed_ema = 0.0
    t_prev = time.time()
    try:
        out_f = open(part_path, 'ab' if got > 0 else 'wb')
    except Exception:
        return _gd_err('io', 'Không ghi được file tải về')
    try:
        while True:
            if _gd_check_abort(abort_path):
                raise InterruptedError('cancelled')
            if _gd_check_pause(status_path):
                raise InterruptedError('paused')
            if reader is None:
                rh = ('bytes=%d-' % got) if got > 0 else None
                reader, err = _gd_open(fid, rk, range_header=rh, timeout=45, operation='gdprepare', stage='download', link=_gd_link_for(fid, rk))
                if err:
                    resume_attempts += 1
                    if got > 0 and resume_attempts <= _GD_RESUME_MAX:
                        time.sleep(0.6)
                        continue
                    return err
                resume_attempts = 0
                if got == 0:
                    cl = reader.headers.get('Content-Length')
                    if cl and str(cl).isdigit():
                        cl_i = int(cl)
                        if cl_i > 0 and total <= 0:
                            total = cl_i
                    cr = str(reader.headers.get('Content-Range') or '')
                    if cr:
                        m = re.search(r'/(\d+)\s*$', cr)
                        if m:
                            total = int(m.group(1))
            chunk, rd_err = _gd_read_chunk(reader, 262144)
            now = time.time()
            if rd_err is not None:
                try:
                    reader.close()
                except Exception:
                    pass
                reader = None
                resume_attempts += 1
                if resume_attempts > _GD_RESUME_MAX:
                    return _gd_err('network', 'Kết nối tải file bị gián đoạn, thử lại sau')
                time.sleep(0.5)
                continue
            if not chunk:
                if total > 0 and got < total:
                    try:
                        reader.close()
                    except Exception:
                        pass
                    reader = None
                    resume_attempts += 1
                    if resume_attempts > _GD_RESUME_MAX:
                        return _gd_err('size', 'File nén tải về không đủ dung lượng')
                    time.sleep(0.4)
                    continue
                break
            out_f.write(chunk)
            got += len(chunk)
            dt = max(0.001, now - t_prev)
            inst = float(len(chunk)) / dt
            speed_ema = inst if speed_ema <= 0 else (speed_ema * 0.72 + inst * 0.28)
            t_prev = now
            if now - last_report >= 0.35:
                last_report = now
                _status_job(status_path, {
                    'state': 'running', 'phase': 'download', 'stage': 'downloading',
                    'got': got, 'loaded': got, 'total': total or got, 'speed': int(speed_ema),
                })
        try:
            out_f.close()
        except Exception:
            pass
        out_f = None
        if reader is not None:
            try:
                reader.close()
            except Exception:
                pass
            reader = None
        if got <= 0:
            return _gd_err('empty', 'File nén tải về rỗng')
        if total > 0 and got != total:
            return _gd_err('size', 'File nén tải về không đủ dung lượng')
        return {'ok': True, 'size': got}
    except InterruptedError:
        if reader is not None:
            try:
                reader.close()
            except Exception:
                pass
        if out_f is not None:
            try:
                out_f.close()
            except Exception:
                pass
        raise
    except Exception:
        if reader is not None:
            try:
                reader.close()
            except Exception:
                pass
        if out_f is not None:
            try:
                out_f.close()
            except Exception:
                pass
        return _gd_err('network', 'Tải file nén thất bại')

def _audio_magic_ok(path):
    try:
        with open(path, 'rb') as f:
            head = f.read(16)
    except Exception:
        return False
    base = str(path or '')
    if base.lower().endswith('.part'):
        base = base[:-5]
    ext = _gd_ext(base)
    if len(head) < 2:
        return False
    if head.lstrip()[:1] in (b'<', b'{', b'[') or b'<html' in head.lower():
        return False
    if head[:4] == b'DSD ':
        return True
    if head[:4] == b'FRM8':
        return len(head) < 16 or head[12:16] == b'DSD '
    if len(head) >= 12 and head[:4] in (b'RIFF', b'RF64') and head[8:12] == b'WAVE':
        return True
    if head[:4] == b'fLaC':
        return True
    if head[:3] == b'ID3':
        return True
    if len(head) >= 2 and head[0] == 0xFF and (head[1] & 0xE0) == 0xE0 and (head[1] & 0x06) != 0:
        return True
    if head[:4] == b'OggS':
        return True
    if len(head) >= 8 and head[4:8] == b'ftyp':
        return True
    if head[:4] == b'FORM':
        return len(head) < 12 or head[8:12] in (b'AIFF', b'AIFC')
    if ext in ('dsd', 'iso'):
        return True
    return False

class _RetryableCdnError(Exception):
    pass

def cmd_get(xh, handle, key_b64, outpath, status_path, expected_size):
    xh = str(xh or '').strip()
    handle = str(handle or '').strip()
    outpath = str(outpath or '').strip()
    expected = int(expected_size or 0)
    pause_path = ''
    _status(status_path, {'state': 'running', 'got': 0, 'total': expected})
    try:
        if not re.match(r'^[A-Za-z0-9_-]{4,32}$', xh) or not re.match(r'^[A-Za-z0-9_-]{4,32}$', handle):
            raise ValueError('invalid')
        k = _b64u(key_b64)
        if len(k) < 32:
            raise ValueError('invalid')
        if not outpath:
            raise ValueError('invalid')
        os.makedirs(os.path.dirname(outpath), exist_ok=True)
        try:
            if os.path.isfile(outpath) and os.path.getsize(outpath) > 0:
                sz = os.path.getsize(outpath)
                _status(status_path, {'state': 'done', 'size': sz})
                return {'ok': True, 'out': outpath, 'size': sz, 'cached': True}
        except Exception:
            pass
        key16 = bytes(a ^ b for a, b in zip(k[:16], k[16:32]))
        iv = k[16:24].hex() + '00' * 8
        part = outpath + '.part'
        abort_path = status_path + '.abort' if status_path else ''
        pause_path = _gd_pause_path(status_path)
        req_headers = {'User-Agent': 'Mozilla/5.0', 'Accept': '*/*'}
        got = 0
        last_report = 0.0
        cancelled = False
        url = ''
        def _report(force=False):
            nonlocal got, last_report
            now = time.time()
            if force or now - last_report >= 0.35:
                last_report = now
                _status(status_path, {'state': 'running', 'got': got, 'total': expected})
        def _open_resp():
            req = urllib.request.Request(url, headers=req_headers)
            try:
                return urllib.request.urlopen(req, timeout=35)
            except urllib.error.HTTPError as e:
                if e.code in (403, 429, 500, 502, 503, 504):
                    raise _RetryableCdnError('Máy chủ tải trả về mã ' + str(e.code))
                raise
            except urllib.error.URLError:
                raise _RetryableCdnError('Tải file thất bại')
            except Exception:
                raise _RetryableCdnError('Tải file thất bại')
        def _try_openssl(ob):
            nonlocal got, cancelled, expected
            out_f = open(part, 'wb')
            proc = None
            try:
                proc = subprocess.Popen([ob, 'enc', '-aes-128-ctr', '-d', '-nopad', '-K', key16.hex(), '-iv', iv], stdin=subprocess.PIPE, stdout=out_f, stderr=subprocess.DEVNULL)
            except Exception:
                try: out_f.close()
                except Exception: pass
                try: os.remove(part)
                except Exception: pass
                return False, False
            try:
                with _open_resp() as resp:
                    cl = resp.headers.get('Content-Length') if hasattr(resp, 'headers') else None
                    if cl and cl.isdigit() and int(cl) > 0:
                        expected = int(cl)
                    while True:
                        if (abort_path and os.path.exists(abort_path)) or (pause_path and os.path.exists(pause_path)):
                            cancelled = True
                            break
                        chunk = resp.read(262144)
                        if not chunk:
                            break
                        try:
                            proc.stdin.write(chunk)
                            proc.stdin.flush()
                        except Exception:
                            break
                        got += len(chunk)
                        _report()
                try:
                    proc.stdin.close()
                except Exception:
                    pass
                if cancelled:
                    if proc.poll() is None:
                        try:
                            proc.terminate()
                            proc.wait(timeout=5)
                        except Exception:
                            pass
                    return False, True
                try:
                    rc = proc.wait(timeout=120)
                except Exception:
                    try: proc.kill()
                    except Exception: pass
                    rc = -1
                if rc != 0:
                    return False, False
                return True, False
            finally:
                if proc and proc.poll() is None:
                    try: proc.terminate()
                    except Exception: pass
                try: out_f.close()
                except Exception: pass
        def _try_pure():
            nonlocal got, cancelled, expected
            with _open_resp() as resp:
                cl = resp.headers.get('Content-Length') if hasattr(resp, 'headers') else None
                if cl and cl.isdigit() and int(cl) > 0:
                    expected = int(cl)
                out_f = open(part, 'wb')
                dec = _MegaCtrDecryptor(key16, bytes.fromhex(iv))
                try:
                    while True:
                        if (abort_path and os.path.exists(abort_path)) or (pause_path and os.path.exists(pause_path)):
                            cancelled = True
                            break
                        chunk = resp.read(262144)
                        if not chunk:
                            break
                        try:
                            out_f.write(dec.feed(chunk))
                        except Exception:
                            break
                        got += len(chunk)
                        _report()
                finally:
                    try: out_f.close()
                    except Exception: pass
        def _cleanup_part():
            if pause_path and os.path.exists(pause_path):
                return
            try:
                if os.path.exists(part):
                    os.remove(part)
            except Exception:
                pass
        def _sleep_backoff(sec):
            end = time.time() + sec
            while time.time() < end:
                if abort_path and os.path.exists(abort_path):
                    return False
                if pause_path and os.path.exists(pause_path):
                    return False
                time.sleep(min(0.1, max(0.0, end - time.time())))
            return True
        delays = (1.0, 2.0, 4.0)
        for attempt in range(4):
            if pause_path and os.path.exists(pause_path):
                _status(status_path, {'state': 'paused'})
                return {'ok': False, 'code': 'paused', 'error': 'Đã tạm dừng tải'}
            g = _cs(xh, 3, [{'a': 'g', 'n': handle, 'g': 1, 'ssl': 1}], True)
            if not g.get('ok'):
                _status(status_path, {'state': 'error', 'code': g.get('code', 'api'), 'error': g.get('error', 'Lỗi tải file')})
                return g
            gd = g.get('data') or {}
            url = str(gd.get('g') or '')
            if url.startswith('//'):
                url = 'https:' + url
            if not url:
                _status(status_path, {'state': 'error', 'code': 'api', 'error': 'Không lấy được link tải'})
                return {'ok': False, 'code': 'api', 'error': 'Không lấy được link tải'}
            if not expected:
                try: expected = int(gd.get('s') or 0)
                except Exception: expected = 0
            _cleanup_part()
            got = 0
            last_report = 0.0
            cancelled = False
            kind = 'network'
            msg = 'Tải file thất bại'
            try:
                ok = False
                ob = _openssl_bin()
                if ob:
                    ok, cancelled = _try_openssl(ob)
                    if not ok and not cancelled:
                        _cleanup_part()
                        got = 0
                        last_report = 0.0
                if not ok and not cancelled:
                    _try_pure()
                    ok = True
                if cancelled:
                    if pause_path and os.path.exists(pause_path):
                        _status(status_path, {'state': 'paused'})
                        return {'ok': False, 'code': 'paused', 'error': 'Đã tạm dừng tải'}
                    _cleanup_part()
                    _status(status_path, {'state': 'cancelled'})
                    return {'ok': False, 'code': 'cancelled', 'error': 'Đã hủy tải'}
                if not os.path.isfile(part) or os.path.getsize(part) <= 0:
                    kind = 'size'
                    msg = 'File tải về không đủ dung lượng'
                    raise _RetryableCdnError(msg)
                if expected > 0 and os.path.getsize(part) != expected:
                    kind = 'size'
                    msg = 'File tải về không đủ dung lượng'
                    raise _RetryableCdnError(msg)
                arch_ext = _gd_archive_ext(os.path.basename(outpath))
                if arch_ext not in ('zip', 'rar', '7z', 'tar', 'tar.gz') and not _audio_magic_ok(part):
                    _cleanup_part()
                    _status(status_path, {'state': 'error', 'code': 'format', 'error': 'Tệp tải về không phải tệp âm thanh'})
                    return {'ok': False, 'code': 'format', 'error': 'Tệp tải về không phải tệp âm thanh'}
                os.replace(part, outpath)
                sz = os.path.getsize(outpath)
                _status(status_path, {'state': 'done', 'size': sz})
                return {'ok': True, 'out': outpath, 'size': sz}
            except urllib.error.HTTPError as e:
                _cleanup_part()
                msg = 'Máy chủ tải trả về mã ' + str(e.code)
                _status(status_path, {'state': 'error', 'code': 'network', 'error': msg})
                return {'ok': False, 'code': 'network', 'error': msg}
            except Exception as e:
                if isinstance(e, _RetryableCdnError):
                    if str(e):
                        msg = str(e)
                elif isinstance(e, urllib.error.HTTPError):
                    msg = 'Máy chủ tải trả về mã ' + str(e.code)
                else:
                    msg = 'Tải file thất bại'
                _cleanup_part()
                got = 0
                last_report = 0.0
                if attempt < 3:
                    if not _sleep_backoff(delays[attempt]):
                        if pause_path and os.path.exists(pause_path):
                            _status(status_path, {'state': 'paused'})
                            return {'ok': False, 'code': 'paused', 'error': 'Đã tạm dừng tải'}
                        _cleanup_part()
                        _status(status_path, {'state': 'cancelled'})
                        return {'ok': False, 'code': 'cancelled', 'error': 'Đã hủy tải'}
                    continue
                code = 'size' if kind == 'size' and msg == 'File tải về không đủ dung lượng' else 'network'
                _status(status_path, {'state': 'error', 'code': code, 'error': msg})
                return {'ok': False, 'code': code, 'error': msg}
        _status(status_path, {'state': 'error', 'code': 'network', 'error': 'Tải file thất bại'})
        return {'ok': False, 'code': 'network', 'error': 'Tải file thất bại'}
    except Exception as e:
        if pause_path and os.path.exists(pause_path):
            _status(status_path, {'state': 'paused'})
            return {'ok': False, 'code': 'paused', 'error': 'Đã tạm dừng tải'}
        try:
            if 'part' in locals() and os.path.exists(part):
                os.remove(part)
        except Exception:
            pass
        msg = 'Tải file thất bại'
        if isinstance(e, urllib.error.HTTPError):
            msg = 'Máy chủ tải trả về mã ' + str(e.code)
        _status(status_path, {'state': 'error', 'code': 'network', 'error': msg})
        return {'ok': False, 'code': 'network', 'error': msg}

def main():
    args = sys.argv[1:]
    if not args:
        print(json.dumps({'ok': False, 'code': 'usage', 'error': 'Thiếu tham số'}))
        return
    cmd = args[0]
    if cmd == 'resolve':
        out = cmd_resolve(args[1] if len(args) > 1 else '')
        _json_write(out, args[2] if len(args) > 2 else '')
        return
    if cmd == 'resolve_input':
        out = cmd_resolve_input(args[1] if len(args) > 1 else '')
        _json_write(out, args[2] if len(args) > 2 else '')
        return
    if cmd == 'list':
        out = cmd_list(args[1] if len(args) > 1 else '')
        _json_write(out, args[2] if len(args) > 2 else '')
        return
    if cmd == 'tilist':
        out = cmd_tilist(
            args[1] if len(args) > 1 else '',
            args[2] if len(args) > 2 else '',
            args[3] if len(args) > 3 else '',
            args[4] if len(args) > 4 else '0',
            args[5] if len(args) > 5 else '',
            args[6] if len(args) > 6 else '')
        _json_write(out, args[7] if len(args) > 7 else '')
        return
    if cmd == 'get':
        out = cmd_get(
            args[1] if len(args) > 1 else '',
            args[2] if len(args) > 2 else '',
            args[3] if len(args) > 3 else '',
            args[4] if len(args) > 4 else '',
            args[5] if len(args) > 5 else '',
            args[6] if len(args) > 6 else '')
        print(json.dumps(out))
        return
    if cmd == 'gdlist':
        out = cmd_gdlist(args[1] if len(args) > 1 else '', args[2] if len(args) > 2 else 'file', args[3] if len(args) > 3 else '')
        _gd_ensure_diag(out, args[1] if len(args) > 1 else '', _gd_norm_rk(args[3] if len(args) > 3 else ''), 'gdlist', 'list')
        _json_write(out, args[4] if len(args) > 4 else '')
        return
    if cmd == 'gdget':
        mode = args[1] if len(args) > 1 else ''
        if mode == 'zip':
            out = _gd_get_zip(
                args[2] if len(args) > 2 else '', args[3] if len(args) > 3 else '',
                args[4] if len(args) > 4 else '0', args[5] if len(args) > 5 else '0',
                args[6] if len(args) > 6 else '0', args[7] if len(args) > 7 else '0',
                args[8] if len(args) > 8 else '0', args[9] if len(args) > 9 else '0',
                args[10] if len(args) > 10 else '', args[11] if len(args) > 11 else '')
        elif mode == 'file':
            out = _gd_get_file(
                args[2] if len(args) > 2 else '', args[3] if len(args) > 3 else '',
                args[4] if len(args) > 4 else '', args[5] if len(args) > 5 else '',
                args[6] if len(args) > 6 else '0')
        else:
            out = _gd_err('invalid', 'Lệnh tải không hợp lệ')
        print(json.dumps(out))
        return
    if cmd == 'gdprepare':
        st_path = args[7] if len(args) > 7 else ''
        try:
            out = cmd_gdprepare(
                args[1] if len(args) > 1 else '', args[2] if len(args) > 2 else '',
                args[3] if len(args) > 3 else '', args[4] if len(args) > 4 else '',
                args[5] if len(args) > 5 else '', args[6] if len(args) > 6 else '0',
                st_path, args[8] if len(args) > 8 else '')
        except Exception as e:
            out = {'ok': False, 'code': 'api', 'error': 'Lỗi xử lý tải file nén'}
            _status_job(st_path, {'state': 'error', 'code': 'api', 'error': str(e) or 'Lỗi xử lý tải file nén'})
        if st_path and isinstance(out, dict) and not out.get('ok') and not out.get('needPassword') and out.get('code') not in ('cancelled',):
            try:
                cur = {}
                if os.path.isfile(st_path):
                    with open(st_path, 'r', encoding='utf-8') as rf:
                        cur = json.loads(rf.read() or '{}')
                if cur.get('state') not in ('error', 'cancelled', 'done', 'needs_password'):
                    _gd_ensure_diag(out, args[1] if len(args) > 1 else '', _gd_norm_rk(args[2] if len(args) > 2 else ''), 'gdprepare', 'prepare')
                    st_obj = {'state': 'error', 'code': out.get('code', 'error'), 'error': out.get('error', 'Lỗi tải file nén')}
                    if out.get('diag'):
                        st_obj['diag'] = out.get('diag')
                    _status_job(st_path, st_obj)
            except Exception:
                pass
        print(json.dumps(out))
        return
    if cmd == 'tiprepare':
        st_path = args[8] if len(args) > 8 else ''
        try:
            out = cmd_tiprepare(
                args[1] if len(args) > 1 else '', args[2] if len(args) > 2 else '',
                args[3] if len(args) > 3 else '', args[4] if len(args) > 4 else '',
                args[5] if len(args) > 5 else '', args[6] if len(args) > 6 else '',
                args[7] if len(args) > 7 else '0',
                st_path, args[9] if len(args) > 9 else '', args[10] if len(args) > 10 else '')
        except Exception as e:
            out = {'ok': False, 'code': 'api', 'error': 'Lỗi xử lý tải file nén'}
            _status_job(st_path, {'state': 'error', 'code': 'api', 'error': str(e) or 'Lỗi xử lý tải file nén'})
        if st_path and isinstance(out, dict) and not out.get('ok') and not out.get('needPassword') and out.get('code') not in ('cancelled',):
            try:
                cur = {}
                if os.path.isfile(st_path):
                    with open(st_path, 'r', encoding='utf-8') as rf:
                        cur = json.loads(rf.read() or '{}')
                if cur.get('state') not in ('error', 'cancelled', 'done', 'needs_password'):
                    _status_job(st_path, {'state': 'error', 'code': out.get('code', 'error'), 'error': out.get('error', 'Lỗi tải file nén')})
            except Exception:
                pass
        print(json.dumps(out))
        return
    print(json.dumps({'ok': False, 'code': 'usage', 'error': 'Lệnh không hợp lệ'}))

if __name__ == '__main__':
    try:
        main()
    except Exception:
        print(json.dumps({'ok': False, 'code': 'api', 'error': 'Lỗi xử lý'}))`;
  const dcPanel = $('dcPanel'), dcCode = $('dcCode'), dcClear = $('dcClear'), dcSubmit = $('dcSubmit'), dcHint = $('dcHint');
  const dcRecent = $('dcRecent'), dcHomeView = $('dcHomeView'), dcMsgView = $('dcMsgView'), dcMsg = $('dcMsg');
  const dcItemView = $('dcItemView'), dcLinkCard = $('dcLinkCard'), dcCover = $('dcCover');
  const dcFolderNav = $('dcFolderNav'), dcFolderBack = $('dcFolderBack'), dcFolderCrumbs = $('dcFolderCrumbs');
  const dcFolderTools = $('dcFolderTools'), dcFolderSearch = $('dcFolderSearch'), dcFolderSearchClear = $('dcFolderSearchClear');
  const dcFolders = $('dcFolders');
  const dcTitle = $('dcTitle'), dcSub = $('dcSub'), dcNote = $('dcNote');
  const dcPlayAll = $('dcPlayAll'), dcAddAll = $('dcAddAll'), dcSaveAll = $('dcSaveAll');
  const dcTracks = $('dcTracks'), dcArchives = $('dcArchives'), dcFootMsg = $('dcFootMsg'), dcFootR = $('dcFootR');
  const dcPassBox = $('dcPassBox'), dcPassInput = $('dcPassInput'), dcPassEye = $('dcPassEye');
  const dcPassSubmit = $('dcPassSubmit'), dcPassCancel = $('dcPassCancel'), dcPassFile = $('dcPassFile'), dcPassErr = $('dcPassErr');
  const dcPassTitle = $('dcPassTitle');
  function dcLooksLikeUrlInput(raw) {
    const s = String(raw || '').trim();
    if (!s) return false;
    if (/^https?:\/\//i.test(s)) return true;
    return /^(?:www\.)?(?:drive\.google\.com|docs\.google\.com|transfer\.it|(?:[a-z0-9-]+\.)*archive\.org)(?:[/?#:]|$)/i.test(s);
  }
  function dcIsRecentValue(raw) {
    const s = String(raw || '').trim();
    return /^\d{4}-\d{4}$/.test(s) || dcLooksLikeUrlInput(s);
  }
  const dc = {
    view: 'home', seq: 0, code: '', savedCode: '', res: null, album: null,
    folders: null, folderQuery: '',
    jobs: new Map(), playReq: 0, queue: null, autoCache: false, busy: false, jobSeq: 0, runSeq: 0, poolDepth: 0, slotWait: new Map(), recent: [], recentMeta: {}, prepare: null, pending: new Map(),
    linkJobs: new Map(), linkSeq: 0, focusJobId: '',
    pass: null, passBusy: false,
    streamWatch: new Map(), transferQueue: new Map(), transferWait: new Map(), transferPending: new Set(),
  };
  try {
    const v = JSON.parse(localStorage.getItem(DC_RECENT_KEY) || '[]');
    if (Array.isArray(v)) {
      dc.recent = v.map((x) => (typeof x === 'string' ? x.trim() : (x && typeof x.v === 'string' ? x.v.trim() : '')))
        .filter(dcIsRecentValue).slice(0, 6);
    }
  } catch (e) {}
  try {
    const m = JSON.parse(localStorage.getItem(DC_RECENT_LABEL_KEY) || '{}');
    if (m && typeof m === 'object' && !Array.isArray(m)) dc.recentMeta = m;
  } catch (e) {}

  function dcSetFoot(msg, err) {
    dcFootMsg.textContent = msg || '';
    dcFootMsg.classList.toggle('err', !!err);
  }
  function dcSetHint(msg) { dcHint.textContent = msg || ''; }
  function showDcView(v) {
    dc.view = v;
    if (dcHomeView) dcHomeView.classList.toggle('show', v === 'home');
    if (dcMsgView) dcMsgView.classList.toggle('show', v === 'msg');
    if (dcItemView) dcItemView.classList.toggle('show', v === 'item');
    if (v !== 'msg') {
      if (dcMsg) dcMsg.innerHTML = '';
      dcArchiveCardHide();
      dcZipClearPrompt();
    }
    if (typeof syncStatusHydrate === 'function') syncStatusHydrate();
  }
  function dcOnShow() {
    if (dc.view === 'item' && dc.album) {
      dcUpdatePlayingMarks();
      dcUpdateButtons();
    } else if (dc.view === 'home' || (dc.view === 'item' && !dc.album)) {
      showDcView('home');
    }
  }
  function dcSaveRecent() {
    try {
      localStorage.setItem(DC_RECENT_KEY, JSON.stringify(dc.recent));
      localStorage.setItem(DC_RECENT_LABEL_KEY, JSON.stringify(dc.recentMeta || {}));
    } catch (e) {}
  }
  function dcAddRecent(code) {
    const val = String(code || '').trim();
    if (!dcIsRecentValue(val)) return;
    dc.recent = [val].concat(dc.recent.filter((x) => x !== val)).slice(0, 6);
    dcSaveRecent();
    dcRenderRecent();
  }
  function dcShortChipLabel(s, max) {
    let t = String(s || '').replace(/\s+/g, ' ').trim();
    if (!t) return '';
    if (t.length > max) t = t.slice(0, max - 1).trimEnd() + '…';
    return t;
  }
  function dcRecentLabelFor(value) {
    const s = String(value || '').trim();
    if (/^\d{4}-\d{4}$/.test(s)) return s;
    const meta = dc.recentMeta && dc.recentMeta[s];
    if (meta) return dcShortChipLabel(meta, 30);
    let m = /drive\.google\.com\/(?:file\/d|drive\/(?:u\/\d+\/)?folders|open|uc)[^A-Za-z0-9_-]*([A-Za-z0-9_-]{6,})/i.exec(s);
    if (m) return 'Drive · ' + m[1].slice(0, 6);
    m = /docs\.google\.com\/[^/]+\/d\/([A-Za-z0-9_-]{6,})/i.exec(s);
    if (m) return 'Drive · ' + m[1].slice(0, 6);
    m = /transfer\.it\/t\/([A-Za-z0-9_-]+)/i.exec(s);
    if (m) return 'transfer.it · ' + m[1];
    if (/(?:^|\/\/|\.)archive\.org(?:\/|$)/i.test(s)) return 'Archive.org';
    return dcShortChipLabel(s, 24);
  }
  function dcDriveIdFromText(s) {
    const m = /drive\.google\.com\/(?:file\/d|drive\/(?:u\/\d+\/)?folders|folders|open|uc)[^A-Za-z0-9_-]*([A-Za-z0-9_-]{10,})/i.exec(String(s || ''));
    return m ? m[1] : '';
  }
  function dcSetRecentMeta(value, label) {
    const s = String(value || '').trim();
    const l = String(label || '').trim();
    if (!s || !l || /^\d{4}-\d{4}$/.test(s)) return;
    let key = s;
    if (!dc.recent.includes(key)) {
      const fid = dcDriveIdFromText(s);
      if (fid) {
        const hit = dc.recent.find((r) => {
          const v = typeof r === 'string' ? r : (r && (r.v || r.url || r.input)) || '';
          return String(v).indexOf(fid) >= 0;
        });
        if (hit) key = typeof hit === 'string' ? hit : String(hit.v || hit.url || hit.input || '');
      }
    }
    if (dc.recentMeta[key] === l) return;
    dc.recentMeta[key] = l;
    try { localStorage.setItem(DC_RECENT_LABEL_KEY, JSON.stringify(dc.recentMeta)); } catch (e) {}
    dcRenderRecent();
  }
  function dcRenderRecent() {
    if (!dcRecent) return;
    dcRecent.innerHTML = '';
    for (const c of dc.recent) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'iaChip';
      b.textContent = dcRecentLabelFor(c);
      b.title = c;
      b.addEventListener('click', () => { dcCode.value = c; dcClear.classList.toggle('show', true); dcSubmitCode(); });
      dcRecent.appendChild(b);
    }
  }
  function dcGdriveFolderUrlFor(text, fid) {
    const s = String(text || '');
    if (!fid || s.indexOf(fid) < 0) return false;
    const esc = String(fid).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp('/folders/' + esc + '(?:[/?#]|$)', 'i').test(s);
  }
  function dcSetGdriveFileMeta(fid, link) {
    const id = String(fid || '').trim();
    if (!id) return;
    const fileKey = 'gdrive-' + id;
    let recentChanged = false;
    const nextRecent = [];
    for (const item of dc.recent) {
      if (typeof item === 'string') {
        let v = item;
        if (v && link && dcGdriveFolderUrlFor(v, id)) { v = link; recentChanged = true; }
        if (v && !nextRecent.includes(v)) nextRecent.push(v);
      } else if (item && typeof item === 'object') {
        const o = Object.assign({}, item);
        const v = String(o.v || o.url || o.input || '');
        if (v && link && dcGdriveFolderUrlFor(v, id)) {
          if (o.v != null) o.v = link;
          if (o.url != null) o.url = link;
          if (o.input != null) o.input = link;
          recentChanged = true;
        }
        for (const k of ['gdriveType', 'type']) {
          if (k in o && String(o[k] || '').toLowerCase() !== 'file') { o[k] = 'file'; recentChanged = true; }
        }
        if ('cacheKey' in o && /^gdrive-folder-/.test(String(o.cacheKey || ''))) { o.cacheKey = fileKey; recentChanged = true; }
        nextRecent.push(o);
      }
    }
    if (recentChanged) dc.recent = nextRecent.slice(0, 6);
    let metaChanged = false;
    if (dc.recentMeta && typeof dc.recentMeta === 'object') {
      for (const k of Object.keys(dc.recentMeta)) {
        const val = dc.recentMeta[k];
        if (k && link && k !== link && dcGdriveFolderUrlFor(k, id)) {
          dc.recentMeta[link] = val;
          delete dc.recentMeta[k];
          metaChanged = true;
          continue;
        }
        if (val && typeof val === 'object') {
          let vchg = false;
          for (const kk of ['gdriveType', 'type']) {
            if (kk in val && String(val[kk] || '').toLowerCase() !== 'file') { val[kk] = 'file'; vchg = true; }
          }
          if ('cacheKey' in val && /^gdrive-folder-/.test(String(val.cacheKey || ''))) { val.cacheKey = fileKey; vchg = true; }
          if (vchg) metaChanged = true;
        }
      }
    }
    if (recentChanged || metaChanged) { dcSaveRecent(); dcRenderRecent(); }
    if (typeof histSetGdriveFile === 'function') histSetGdriveFile(id, link);
    if (dcRecoverAlbums && typeof dcRecoverAlbums.delete === 'function') {
      for (const k of Array.from(dcRecoverAlbums.keys())) {
        if (String(k) === 'gdrive-folder-' + id) dcRecoverAlbums.delete(k);
      }
    }
  }
  function dcAdoptGdriveListingType(res, lx, norm) {
    if (!res || !lx) return;
    const lxType = String(lx.gdriveType || '').toLowerCase();
    const resType = String(res.gdriveType || '').toLowerCase();
    if (lxType !== 'file' || resType === 'file') return;
    const id = String(lx.gdriveId || res.gdriveId || '').trim();
    res.gdriveType = 'file';
    if (String(lx.gdriveType || '').toLowerCase() !== 'file') lx.gdriveType = 'file';
    if (!id) return;
    const fileKey = 'gdrive-' + id;
    if (!res.cacheKey || /^gdrive-folder-/.test(String(res.cacheKey))) res.cacheKey = fileKey;
    if (!lx.cacheKey || /^gdrive-folder-/.test(String(lx.cacheKey))) lx.cacheKey = fileKey;
    let fileUrl = '';
    if (/\/folders\//i.test(String(res.link || ''))) {
      fileUrl = 'https://drive.google.com/file/d/' + id + '/view';
      if (res.resourceKey) fileUrl += '?resourcekey=' + encodeURIComponent(res.resourceKey);
      res.link = fileUrl;
    }
    dcSetGdriveFileMeta(id, fileUrl);
  }
  function dcNormalizeCode(raw) {
    const s = String(raw || '').trim();
    if (!s) return null;
    if (dcLooksLikeUrlInput(s)) return s;
    if (/^[\d\s-]+$/.test(s)) {
      const digits = s.replace(/\D/g, '');
      if (digits.length !== 8) return null;
      return digits.slice(0, 4) + '-' + digits.slice(4);
    }
    return null;
  }
  function dcFormatInput() {
    const raw = String(dcCode.value || '');
    if (/^[\d\s-]*$/.test(raw)) {
      const digits = raw.replace(/\D/g, '').slice(0, 8);
      dcCode.value = digits.length > 4 ? (digits.slice(0, 4) + '-' + digits.slice(4)) : digits;
    }
    dcClear.classList.toggle('show', !!String(dcCode.value || '').trim());
  }
  const DC_DIAG_BODY_MAX = 65536;
  const DC_DIAG_REASONS = {
    quota: 1, login: 1, permission: 1, not_found: 1, virus_scan: 1, virus_confirm_failed: 1,
    html: 1, network: 1, ssl_cert: 1, http_error: 1, range: 1, zip: 1, download_failed: 1,
    extract: 1, empty: 1, size: 1, crc: 1, io: 1, unsupported: 1, invalid: 1,
  };
  const DC_CODE_CATEGORY = {
    quota: 'QUOTA_EXCEEDED', private: 'PERMISSION_DENIED', not_found: 'NOT_FOUND',
    html: 'HTML_RESPONSE', network: 'NETWORK_ERROR', range: 'RANGE_UNSUPPORTED',
    zip: 'ZIP_ERROR', extract: 'EXTRACT_FAILED', empty: 'EMPTY_RESPONSE',
    size: 'SIZE_MISMATCH', crc: 'CRC_MISMATCH', io: 'IO_ERROR', unsupported: 'UNSUPPORTED',
    invalid: 'INVALID_REQUEST', missing_tool: 'EXTRACT_TOOL_MISSING',
    archive_tool_password_required: 'EXTRACT_PASSWORD_TOOL_MISSING',
    zip_aes: 'UNSUPPORTED_ZIP_AES', zip_aes_unsupported: 'UNSUPPORTED_ZIP_AES',
    timeout: 'EXTRACT_TIMEOUT', spawn: 'DOWNLOAD_FAILED', status: 'DOWNLOAD_FAILED',
    paused: 'PAUSED', cancelled: 'CANCELLED',
  };
  const DC_CODE_REASON = {
    quota: 'quota', private: 'permission', not_found: 'not_found', html: 'html',
    network: 'network', range: 'range', zip: 'zip', extract: 'extract',
    empty: 'empty', size: 'size', crc: 'crc', io: 'io', unsupported: 'unsupported',
    invalid: 'invalid', missing_tool: 'extract', archive_tool_password_required: 'extract',
    zip_aes: 'extract', zip_aes_unsupported: 'extract', timeout: 'extract',
    spawn: 'download_failed', status: 'download_failed', paused: 'download_failed', cancelled: 'download_failed',
  };
  function dcClipDiagText(s, max) {
    s = String(s == null ? '' : s);
    return s.length > max ? s.slice(0, max) : s;
  }
  function dcDiagSafeHeaders(headers) {
    const out = {};
    if (!headers || typeof headers !== 'object') return out;
    const allow = /^(content-|location$|date$|server$|cache-control$|expires$|accept-ranges$|retry-after$|x-goog-)/i;
    for (const k of Object.keys(headers)) {
      if (Object.keys(out).length >= 16) break;
      const lk = String(k || '').toLowerCase();
      if (!lk || /cookie|authorization|auth|token|secret|password|key|session/i.test(lk)) continue;
      if (!allow.test(lk)) continue;
      out[String(k)] = dcClipDiagText(headers[k], 512);
    }
    return out;
  }
  function dcCategoryForCode(code) {
    return DC_CODE_CATEGORY[String(code || '').toLowerCase()] || 'DOWNLOAD_FAILED';
  }
  function dcReasonKeyFromCode(code, category) {
    const c = String(code || '').toLowerCase();
    const cat = String(category || '').toUpperCase();
    if (cat === 'LIMIT_EXCEEDED' || cat === 'QUOTA_EXCEEDED') return 'quota';
    if (cat === 'LOGIN_REQUIRED') return 'login';
    if (cat === 'PERMISSION_DENIED') return 'permission';
    if (cat === 'NOT_FOUND') return 'not_found';
    if (cat === 'VIRUS_SCAN_CONFIRM_FAILED') return 'virus_confirm_failed';
    if (cat === 'VIRUS_SCAN_CONFIRM') return 'virus_scan';
    if (cat === 'HTML_RESPONSE') return 'html';
    if (cat === 'NETWORK_ERROR') return 'network';
    if (cat === 'SSL_CERT_ERROR') return 'ssl_cert';
    if (cat === 'RANGE_UNSUPPORTED') return 'range';
    if (cat === 'ZIP_ERROR') return 'zip';
    if (cat === 'EXTRACT_FAILED' || cat === 'EXTRACT_TIMEOUT' || cat === 'EXTRACT_TOOL_MISSING' || cat === 'UNSUPPORTED_ZIP_AES') return 'extract';
    if (cat === 'EMPTY_RESPONSE') return 'empty';
    if (cat === 'SIZE_MISMATCH') return 'size';
    if (cat === 'CRC_MISMATCH') return 'crc';
    if (cat === 'IO_ERROR') return 'io';
    if (cat === 'UNSUPPORTED') return 'unsupported';
    if (cat === 'INVALID_REQUEST') return 'invalid';
    if (/^HTTP_\d+$/.test(cat)) return 'http_error';
    return DC_CODE_REASON[c] || 'download_failed';
  }
  function dcNormalizeDiag(raw, fallback) {
    fallback = fallback || {};
    let src = raw && typeof raw === 'object' ? raw : {};
    if (typeof raw === 'string' && raw) src = { error: raw };
    const code = String(src.code || fallback.code || 'error');
    let category = String(src.category || fallback.category || '').toUpperCase();
    if (!category) category = dcCategoryForCode(code);
    let reasonKey = String(src.reasonKey || fallback.reasonKey || '').toLowerCase();
    if (!reasonKey || !DC_DIAG_REASONS[reasonKey]) reasonKey = dcReasonKeyFromCode(code, category);
    const rawBody = src.body == null ? '' : String(src.body);
    const body = dcClipDiagText(rawBody, DC_DIAG_BODY_MAX);
    const headers = dcDiagSafeHeaders(src.headers);
    const httpStatus = Number(src.httpStatus != null ? src.httpStatus : fallback.httpStatus) || 0;
    const d = {
      source: String(src.source || fallback.source || 'gdrive'),
      operation: String(src.operation || fallback.operation || ''),
      stage: String(src.stage || fallback.stage || ''),
      code,
      category,
      reasonKey,
      reasonVi: String(src.reasonVi || fallback.reasonVi || ''),
      reasonEn: String(src.reasonEn || fallback.reasonEn || ''),
      httpStatus,
      method: String(src.method || fallback.method || 'GET').toUpperCase(),
      url: String(src.url || fallback.url || ''),
      finalUrl: String(src.finalUrl || fallback.finalUrl || ''),
      contentType: String(src.contentType || fallback.contentType || headers['Content-Type'] || headers['content-type'] || ''),
      headers,
      body,
      bodyBytes: Number(src.bodyBytes != null ? src.bodyBytes : rawBody.length) || 0,
      bodyTruncated: !!(src.bodyTruncated || rawBody.length > DC_DIAG_BODY_MAX),
      link: String(src.link || fallback.link || ''),
    };
    const errText = src.error || src.message || fallback.error || '';
    if (errText) d.error = String(errText).slice(0, 500);
    if (src.networkError) d.networkError = String(src.networkError).slice(0, 300);
    return d;
  }
  function dcDriveLinkFor(id, type, rk) {
    const fid = String(id || '').trim();
    if (!fid) return '';
    let u = String(type || '').toLowerCase() === 'folder'
      ? 'https://drive.google.com/drive/folders/' + fid
      : 'https://drive.google.com/file/d/' + fid + '/view';
    if (rk) u += (u.indexOf('?') >= 0 ? '&' : '?') + 'resourcekey=' + encodeURIComponent(rk);
    return u;
  }
  function dcFallbackDiag(code, errorText, opts) {
    opts = opts || {};
    const c = String(code || 'network');
    const category = opts.category || dcCategoryForCode(c);
    const reasonKey = dcReasonKeyFromCode(c, category);
    const link = opts.link || dcDriveLinkFor(opts.id, opts.type, opts.resourceKey);
    return dcNormalizeDiag({
      source: opts.source || 'gdrive', operation: opts.operation || '', stage: opts.stage || '',
      code: c, category, reasonKey, error: errorText || '', link,
    }, { link });
  }
  function dcDetailReasonText(diag) {
    const key = 'dc.reason.' + String((diag && diag.reasonKey) || 'download_failed');
    const tr = T(key);
    if (tr && tr !== key) return tr;
    let lang = 'vi';
    try { if (window.__amvLang && typeof window.__amvLang.get === 'function') lang = window.__amvLang.get(); } catch (e) {}
    return (lang === 'en' ? (diag.reasonEn || diag.reasonVi) : (diag.reasonVi || diag.reasonEn))
      || (diag && diag.error) || T('dc.unknownErr');
  }
  function dcDetailEscapeHtml(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function dcDetailFrameHtml(diag) {
    const raw = String((diag && diag.body) || '');
    const style = 'html,body{margin:0;padding:0}body{padding:14px;font:13px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#222;background:#fff;word-break:break-word}pre{margin:0;white-space:pre-wrap;font:12px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace}';
    if (!raw.trim()) {
      const msg = (diag && (diag.error || T('dc.detailNoBody'))) || T('dc.detailNoBody');
      return '<!DOCTYPE html><html><head><meta charset="utf-8"><style>' + style + '</style></head><body><pre>' + dcDetailEscapeHtml(msg) + '</pre></body></html>';
    }
    if (/^\s*</.test(raw) || /<(?:html|head|body|div|p|form|title|table)\b/i.test(raw) || /text\/html/i.test(String(diag.contentType || ''))) return raw;
    return '<!DOCTYPE html><html><head><meta charset="utf-8"><style>' + style + '</style></head><body><pre>' + dcDetailEscapeHtml(raw) + '</pre></body></html>';
  }
  function dcDetailBlankFrameHtml() {
    const style = 'html,body{margin:0;padding:0}body{padding:14px;font:13px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#444;background:#fff;word-break:break-word}pre{margin:0;white-space:pre-wrap;font:13px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}';
    return '<!DOCTYPE html><html><head><meta charset="utf-8"><style>' + style + '</style></head><body><pre>' + dcDetailEscapeHtml(T('dc.detailBlankHtml')) + '</pre></body></html>';
  }
  function dcDetailBodyIsHtml(diag, raw) {
    return /^\s*</.test(raw) || /<(?:html|head|body|div|p|form|title|table|script|style)\b/i.test(raw) || /text\/html/i.test(String((diag && diag.contentType) || ''));
  }
  function dcDetailHtmlHasVisibleText(raw) {
    const src = String(raw || '');
    if (!src.trim()) return false;
    try {
      const doc = new DOMParser().parseFromString(src, 'text/html');
      doc.querySelectorAll('script,style,noscript,template,head').forEach((n) => { try { n.remove(); } catch (e) {} });
      const body = doc.body || doc.documentElement;
      const txt = String((body && body.textContent) || '').replace(/\s+/g, ' ').trim();
      return txt.length > 0;
    } catch (e) {
      const stripped = src.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
        .replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/\s+/g, ' ').trim();
      return stripped.length > 0;
    }
  }
  function dcDetailBodyBlank(diag) {
    const raw = String((diag && diag.body) || '');
    if (!raw.trim()) return false;
    if (!dcDetailBodyIsHtml(diag, raw)) return false;
    const bodyMatch = /<body\b[^>]*>([\s\S]*?)<\/body\s*>/i.exec(raw);
    if (bodyMatch) return !dcDetailHtmlHasVisibleText(bodyMatch[1]);
    return !dcDetailHtmlHasVisibleText(raw);
  }
  const dcDetailUI = { open: false, diag: null, tab: 'frame' };
  function dcDetailEls() {
    return {
      modal: $('dcDetailModal'), backdrop: $('dcDetailBackdrop'), close: $('dcDetailClose'),
      title: $('dcDetailTitle'), reason: $('dcDetailReason'), meta: $('dcDetailMeta'),
      openBtn: $('dcDetailOpenBrowser'), frame: $('dcDetailFrame'), raw: $('dcDetailRaw'),
      headers: $('dcDetailHeaders'), note: $('dcDetailNote'),
    };
  }
  function dcDetailSetTab(tab) {
    const els = dcDetailEls();
    const want = tab === 'raw' || tab === 'headers' ? tab : 'frame';
    dcDetailUI.tab = want;
    const modal = els.modal;
    if (!modal) return;
    modal.querySelectorAll('[data-dc-detail-tab]').forEach((b) => {
      const on = b.getAttribute('data-dc-detail-tab') === want;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    if (els.frame) els.frame.hidden = want !== 'frame';
    if (els.raw) els.raw.hidden = want !== 'raw';
    if (els.headers) els.headers.hidden = want !== 'headers';
  }
  function dcRenderDetails() {
    const els = dcDetailEls();
    if (!els.modal) return;
    const diag = dcDetailUI.diag || dcNormalizeDiag({});
    if (els.title) {
      els.title.setAttribute('data-i18n', 'dc.detailTitle');
      els.title.textContent = T('dc.detailTitle');
    }
    if (els.reason) els.reason.textContent = dcDetailReasonText(diag);
    let frame = els.frame;
    if (!frame) {
      const host = $('dcDetailBody');
      const tpl = $('dcDetailFrameTpl');
      if (host && tpl && tpl.content) {
        const frag = tpl.content.cloneNode(true);
        const node = frag.querySelector('iframe');
        if (node) {
          host.insertBefore(frag, (els.note && els.note.parentNode === host) ? els.note.nextSibling : host.firstChild);
          frame = node;
          els.frame = frame;
        }
      }
    }
    if (els.meta) {
      els.meta.innerHTML = '';
      const stageTxt = [diag.operation, diag.stage].filter(Boolean).join(' / ') || '—';
      const codeTxt = diag.code || '—';
      const catTxt = diag.category || '—';
      const bodyInfo = diag.body
        ? ((diag.bodyBytes || diag.body.length) + (diag.bodyTruncated ? ' (' + T('dc.detailTruncated') + ')' : ''))
        : T('dc.detailEmpty');
      const rows = [
        [T('dc.detailErrorCode'), codeTxt],
        [T('dc.detailCategory'), catTxt],
        [T('dc.detailHttpStatus'), diag.httpStatus ? String(diag.httpStatus) : '—'],
        [T('dc.detailContentType'), diag.contentType || '—'],
        [T('dc.detailUrl'), diag.url || '—'],
        [T('dc.detailFinalUrl'), diag.finalUrl || diag.url || '—'],
        [T('dc.detailStage'), stageTxt],
        [T('dc.detailBodySize'), bodyInfo],
      ];
      for (const row of rows) {
        const r = document.createElement('div');
        r.className = 'dcDetailMetaRow';
        const k = document.createElement('span');
        k.className = 'dcDetailMetaKey'; k.textContent = row[0];
        const v = document.createElement('span');
        v.className = 'dcDetailMetaVal'; v.textContent = row[1]; v.title = row[1];
        r.appendChild(k); r.appendChild(v); els.meta.appendChild(r);
      }
    }
    const blank = dcDetailBodyBlank(diag);
    if (frame) {
      frame.setAttribute('sandbox', '');
      frame.setAttribute('referrerpolicy', 'no-referrer');
      try { frame.title = T('dc.detailFrameTitle'); } catch (e) {}
      frame.srcdoc = blank ? dcDetailBlankFrameHtml() : dcDetailFrameHtml(diag);
    }
    if (els.note) {
      els.note.hidden = !blank;
      els.note.textContent = blank ? T('dc.detailBlankHtml') : '';
    }
    if (els.raw) els.raw.textContent = diag.body || diag.error || T('dc.detailNoBody');
    if (els.headers) {
      const keys = Object.keys(diag.headers || {});
      els.headers.textContent = keys.length ? JSON.stringify(diag.headers, null, 2) : T('dc.detailNoHeaders');
    }
    if (els.openBtn) {
      els.openBtn.disabled = !diag.link;
      els.openBtn.setAttribute('data-i18n', 'dc.detailOpenBrowser');
      els.openBtn.textContent = T('dc.detailOpenBrowser');
    }
    if (els.close) {
      els.close.setAttribute('title', T('dc.detailClose'));
      els.close.setAttribute('aria-label', T('dc.detailClose'));
    }
    dcDetailSetTab(dcDetailUI.tab);
  }
  function dcCloseDetails() {
    const els = dcDetailEls();
    dcDetailUI.open = false;
    if (els.modal) {
      els.modal.classList.remove('open');
      els.modal.setAttribute('aria-hidden', 'true');
    }
  }
  function dcOpenDetails(raw, opts) {
    opts = opts || {};
    let diag = dcNormalizeDiag(raw, { link: opts.link || (raw && raw.link) || '' });
    if (!diag.link && opts.link) diag.link = String(opts.link);
    dcDetailUI.diag = diag;
    dcDetailUI.tab = dcDetailBodyBlank(diag) ? 'raw' : 'frame';
    dcDetailUI.open = true;
    const els = dcDetailEls();
    if (!els.modal) return diag;
    dcRenderDetails();
    els.modal.classList.add('open');
    els.modal.setAttribute('aria-hidden', 'false');
    setTimeout(() => { try { if (els.close) els.close.focus(); } catch (e) {} }, 0);
    return diag;
  }
  function dcMakeDetailsBtn(diag, opts) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'dcDetailsBtn';
    btn.dataset.dcDetails = '1';
    btn.setAttribute('data-i18n', 'dc.detailsBtn');
    btn.setAttribute('data-i18n-title', 'dc.detailsBtn');
    btn.textContent = T('dc.detailsBtn');
    btn.title = T('dc.detailsBtn');
    const d = dcNormalizeDiag(diag, opts && opts.fallback);
    btn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      dcOpenDetails(d, opts);
    });
    return btn;
  }
  (function dcDetailInit() {
    const els = dcDetailEls();
    if (!els.modal) return;
    if (els.backdrop) els.backdrop.addEventListener('click', (ev) => { ev.preventDefault(); dcCloseDetails(); });
    if (els.close) els.close.addEventListener('click', (ev) => { ev.preventDefault(); dcCloseDetails(); });
    els.modal.addEventListener('click', (ev) => { if (ev.target === els.modal) dcCloseDetails(); });
    els.modal.querySelectorAll('[data-dc-detail-tab]').forEach((b) => {
      b.addEventListener('click', (ev) => {
        ev.preventDefault();
        dcDetailSetTab(b.getAttribute('data-dc-detail-tab'));
      });
    });
    if (els.openBtn) els.openBtn.addEventListener('click', (ev) => {
      ev.preventDefault();
      const url = dcDetailUI.diag && dcDetailUI.diag.link;
      if (url) { try { call('shell.openExternal', { url }); } catch (e) {} }
    });
    document.addEventListener('keydown', (ev) => {
      if (!dcDetailUI.open) return;
      if (ev.key === 'Escape' || ev.key === 'Esc') {
        ev.preventDefault();
        ev.stopPropagation();
        try { ev.stopImmediatePropagation(); } catch (e) {}
        dcCloseDetails();
      }
    }, true);
    document.addEventListener('amv-lang-change', () => {
      if (dcDetailUI.open) dcRenderDetails();
    });
    window.__amvDriveDetails = {
      open: dcOpenDetails,
      close: dcCloseDetails,
      isOpen: () => dcDetailUI.open,
      current: () => dcDetailUI.diag,
      normalize: dcNormalizeDiag,
      reasonText: dcDetailReasonText,
      setTab: dcDetailSetTab,
    };
  })();
  function dcMakeLinkCard(res) {
    const card = document.createElement('div');
    card.className = 'dcLinkCard';
    const host = document.createElement('span');
    host.className = 'dcHost'; host.textContent = res.host || 'link';
    const meta = document.createElement('div');
    meta.className = 'dcLinkMeta';
    const a = document.createElement('a');
    a.className = 'dcLink'; a.textContent = res.link || ''; a.href = res.link || '#'; a.title = res.link || '';
    a.addEventListener('click', (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      if (res.link) call('shell.openExternal', { url: res.link });
    });
    meta.appendChild(a);
    const noteText = res.note && res.note !== res.host ? res.note : '';
    if (noteText) {
      const note = document.createElement('div');
      note.className = 'dcNote'; note.textContent = noteText; note.title = noteText;
      meta.appendChild(note);
    }
    card.appendChild(host); card.appendChild(meta);
    return card;
  }
  function dcShowMsg(text, opts) {
    opts = opts || {};
    showDcView('msg');
    dcMsg.innerHTML = '';
    if (opts.card) dcMsg.appendChild(dcMakeLinkCard(opts.card));
    const box = document.createElement('div');
    box.className = 'iaMsg';
    if (opts.spin) {
      const s = document.createElement('span'); s.className = 'iaSpin'; box.appendChild(s);
    }
    const t = document.createElement('span'); t.textContent = text || ''; box.appendChild(t);
    const rawDiag = opts.diag || (opts.card && opts.card.diag) || null;
    if (rawDiag) {
      const d = dcNormalizeDiag(rawDiag, { link: opts.link || (opts.card && opts.card.link) || '' });
      if (!d.link && opts.link) d.link = String(opts.link);
      box.appendChild(dcMakeDetailsBtn(d, { link: d.link }));
      box.classList.add('hasDetails');
    }
    if (opts.back) {
      const back = document.createElement('button');
      back.type = 'button';
      back.className = 'iaBtn glass dcFolderMsgBack';
      back.textContent = T('dc.folderBack');
      back.addEventListener('click', (ev) => { ev.preventDefault(); dcFolderBackNav(); });
      box.appendChild(back);
    }
    dcMsg.appendChild(box);
    dcArchiveCardHide();
  }
  const DC_ARCH_STALL_MS = (typeof window.__AMV_DC_ARCH_STALL_MS === 'number' && window.__AMV_DC_ARCH_STALL_MS > 500)
    ? window.__AMV_DC_ARCH_STALL_MS : 35000;
  function dcFmtSpeedBps(bps) {
    const v = Number(bps) || 0;
    if (v <= 0) return '';
    if (v >= 1048576) return (v / 1048576).toFixed(v >= 10485760 ? 0 : 1) + ' MB/s';
    if (v >= 1024) return Math.round(v / 1024) + ' KB/s';
    return Math.round(v) + ' B/s';
  }
  function dcFmtEtaSec(sec) {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    if (!s) return '';
    if (s < 60) return s + 's';
    const m = Math.floor(s / 60);
    const r = s % 60;
    return m + ':' + String(r).padStart(2, '0');
  }
  function dcArchiveBaseName(res, lx) {
    const p = (lx && lx.archivePath) ? String(lx.archivePath).split('/').pop() : '';
    if (p) return p.replace(/\.part$/i, '');
    const t = (lx && lx.title) || (res && res.note) || '';
    if (t) return String(t).trim();
    return T('dc.archDefaultName');
  }
  function dcArchiveBadge(res) {
    const h = String((res && res.host) || '').toLowerCase();
    if (h.includes('drive') || (res && res.kind === 'gdrive')) return T('dc.archBadgeGdrive');
    if (h.includes('transfer') || (res && res.kind === 'transfer')) return T('dc.archBadgeTransfer');
    if (h.includes('archive')) return T('dc.archBadgeArchive');
    return T('dc.archBadgeArchive');
  }
  function dcArchiveCardHide() {
    const card = $('dcArchiveCard');
    if (card && card.parentNode) card.parentNode.removeChild(card);
    dc.archiveCard = null;
  }
  function dcArchiveCardEnsure(res, lx) {
    showDcView('msg');
    let linkEl = dcMsg.querySelector('.dcLinkCard');
    if (!linkEl && res) {
      dcMsg.innerHTML = '';
      dcMsg.appendChild(dcMakeLinkCard(res));
    } else if (!linkEl) {
      dcMsg.innerHTML = '';
    }
    let card = $('dcArchiveCard');
    if (!card) {
      card = document.createElement('div');
      card.id = 'dcArchiveCard';
      card.className = 'dcArchCard';
      card.innerHTML =
        '<div class="dcArchIcon" aria-hidden="true">📦</div>'
        + '<div class="dcArchBody">'
        + '<div class="dcArchTop"><span class="dcArchBadge"></span><span class="dcArchName"></span></div>'
        + '<div class="dcArchStage"></div>'
        + '<div class="dcArchBarTrack"><span class="dcArchBarFill"></span><span class="dcArchBarShim" aria-hidden="true"></span></div>'
        + '<div class="dcArchPctRow"><span class="dcArchPct"></span></div>'
        + '<div class="dcArchMeta"></div>'
        + '<div class="dcArchWarn"></div>'
        + '<div class="dcArchActs"><button type="button" class="dcArchBtn dcArchDetails" data-i18n="dc.detailsBtn"></button><button type="button" class="dcArchBtn dcArchCancel"></button><button type="button" class="dcArchBtn dcArchRetry"></button></div>'
        + '</div>';
      dcMsg.appendChild(card);
      const cancelBtn = card.querySelector('.dcArchCancel');
      const retryBtn = card.querySelector('.dcArchRetry');
      const detailsBtn = card.querySelector('.dcArchDetails');
      if (detailsBtn) {
        detailsBtn.textContent = T('dc.detailsBtn');
        detailsBtn.title = T('dc.detailsBtn');
        detailsBtn.style.display = 'none';
        detailsBtn.addEventListener('click', (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          if (card._dcDiag) dcOpenDetails(card._dcDiag, { link: card._dcLink || '' });
        });
      }
      if (cancelBtn) {
        cancelBtn.textContent = T('dc.archCancel');
        cancelBtn.addEventListener('click', (ev) => {
          ev.preventDefault();
          dcArchiveCancelActive();
        });
      }
      if (retryBtn) {
        retryBtn.textContent = T('dc.archRetry');
        retryBtn.style.display = 'none';
        retryBtn.addEventListener('click', (ev) => {
          ev.preventDefault();
          dcArchiveRetryActive();
        });
      }
    }
    const badge = card.querySelector('.dcArchBadge');
    const name = card.querySelector('.dcArchName');
    if (badge) badge.textContent = dcArchiveBadge(res);
    if (name) name.textContent = dcArchiveBaseName(res, lx);
    dc.archiveCard = card;
    return card;
  }
  function dcArchiveStageLabel(data, opts) {
    opts = opts || {};
    const stage = String((data && (data.stage || data.phase)) || 'downloading');
    if (opts.stalled) return T('dc.archStageStalled');
    if (opts.error) return T('dc.archStageError');
    if (opts.cancelled) return T('dc.archStageCancelled');
    if (stage === 'extracting' || stage === 'extract' || (data && data.phase === 'extract')) return T('dc.archStageExtracting');
    if (stage === 'inspecting') return T('dc.archStageInspecting');
    if (stage === 'connecting') return T('dc.archStageConnecting');
    return T('dc.archStageDownloading');
  }
  function dcArchiveCardUpdate(data, res, lx, opts) {
    opts = opts || {};
    const card = dcArchiveCardEnsure(res, lx);
    const stageEl = card.querySelector('.dcArchStage');
    const fill = card.querySelector('.dcArchBarFill');
    const shim = card.querySelector('.dcArchBarShim');
    const pctEl = card.querySelector('.dcArchPct');
    const meta = card.querySelector('.dcArchMeta');
    const warn = card.querySelector('.dcArchWarn');
    const cancelBtn = card.querySelector('.dcArchCancel');
    const retryBtn = card.querySelector('.dcArchRetry');
    const detailsBtn = card.querySelector('.dcArchDetails');
    const loaded = Number((data && (data.loaded != null ? data.loaded : data.got)) || 0);
    const total = Number((data && data.total) || (lx && lx.archiveSize) || 0);
    let pct = Number((data && data.pct) || 0);
    if (!pct && total > 0) pct = Math.min(99, Math.round((loaded / total) * 100));
    const stage = String((data && (data.stage || data.phase)) || 'downloading');
    const indeterminate = opts.stalled || opts.error || opts.cancelled
      || stage === 'connecting' || stage === 'inspecting'
      || ((stage === 'extracting' || stage === 'extract') && total <= 1);
    if (stageEl) stageEl.textContent = dcArchiveStageLabel(data, opts);
    if (fill) fill.style.width = indeterminate ? '38%' : Math.max(0, Math.min(100, pct)) + '%';
    if (shim) shim.classList.toggle('on', !!indeterminate);
    if (pctEl) pctEl.textContent = indeterminate && !opts.error && !opts.stalled ? '…' : (pct > 0 ? pct + '%' : '…');
    const parts = [];
    if (loaded > 0 || total > 0) {
      const loadedTxt = loaded > 0 ? fmtSize(loaded) : '0 KB';
      const totalTxt = total > 0 ? fmtSize(total) : '…';
      parts.push(loadedTxt + ' / ' + totalTxt);
    }
    const speed = Number((data && data.speed) || 0);
    const spdTxt = dcFmtSpeedBps(speed);
    if (spdTxt) parts.push(spdTxt);
    if (speed > 0 && total > loaded) {
      const eta = dcFmtEtaSec((total - loaded) / speed);
      if (eta) parts.push(T('dc.archEta', { eta: eta }));
    }
    if (meta) meta.textContent = parts.join(' · ');
    if (warn) {
      let w = '';
      if (opts.stalled) w = T('dc.archStalledMsg');
      else if (opts.error) w = String(opts.errorText || opts.error || (data && data.error) || T('dc.unzipFail'));
      warn.textContent = w;
      warn.classList.toggle('show', !!w);
    }
    const active = !(opts.done || opts.cancelled);
    if (cancelBtn) cancelBtn.style.display = active && !opts.error ? '' : 'none';
    if (retryBtn) retryBtn.style.display = (opts.stalled || opts.error) ? '' : 'none';
    const rawDiag = opts.diag || (data && data.diag) || null;
    if (rawDiag) {
      const d = dcNormalizeDiag(rawDiag, { link: opts.link || '' });
      if (!d.link && opts.link) d.link = String(opts.link);
      card._dcDiag = d;
      card._dcLink = d.link || opts.link || '';
    } else {
      card._dcDiag = null;
      card._dcLink = '';
    }
    if (detailsBtn) {
      const showDetails = !!opts.error && !!card._dcDiag;
      detailsBtn.style.display = showDetails ? '' : 'none';
      if (showDetails) {
        detailsBtn.textContent = T('dc.detailsBtn');
        detailsBtn.title = T('dc.detailsBtn');
      }
    }
    card.classList.toggle('stalled', !!opts.stalled);
    card.classList.toggle('error', !!opts.error);
    card.classList.toggle('done', !!opts.done);
  }
  function dcArchiveCancelActive() {
    const job = dcLinkJobByFocus();
    if (job) { dcLinkJobCancel(job); return; }
    const prep = dc.prepare;
    if (prep) {
      prep.cancelled = true;
      try { dcTouchAbort(prep.abortPath).catch(() => {}); } catch (e) {}
      dc.prepare = null;
    }
    const ctx = dc.archivePrepCtx || {};
    dcArchiveCardUpdate({ stage: 'cancelled' }, ctx.res, ctx.lx, { cancelled: true });
    dcSetFoot(T('dc.archStageCancelled'));
    dcSetHint(T('dc.archStageCancelled'));
  }
  async function dcArchiveRetryActive() {
    const job = dcLinkJobByFocus();
    if (job) dcLinkJobRetry(job);
  }
  function dcShowTextResult(res) {
    showDcView('msg');
    dcMsg.innerHTML = '';
    const card = document.createElement('div');
    card.className = 'dcTextCard';
    card.textContent = res.text || '';
    dcMsg.appendChild(card);
    if (res.note) {
      const n = document.createElement('div');
      n.className = 'iaMsg'; n.style.paddingTop = '4px'; n.textContent = res.note;
      dcMsg.appendChild(n);
    }
    dcSetFoot(T('dc.textContent'));
    dcFootR.textContent = 'Downcode';
  }
  function dcSafeName(name, fallback) {
    const base = String(name || '').split('/').pop() || '';
    const s = safeFsName(base, fallback || 'file');
    return s || fallback || 'file';
  }
  function dcExt(name) {
    const m = /\.([a-z0-9]{2,5})$/i.exec(String(name || '').split(/[?#]/)[0]);
    return m ? m[1].toLowerCase() : '';
  }
  function dcFmtFromExt(ext) {
    const e = String(ext || '').toLowerCase().replace(/^\./, '');
    if (!e) return '';
    const known = { flac: 'FLAC', wav: 'WAV', wave: 'WAV', aif: 'AIFF', aiff: 'AIFF', aifc: 'AIFF', alac: 'ALAC', ape: 'APE', wv: 'WV', shn: 'SHN', m4a: 'AAC', mp4: 'AAC', mp3: 'MP3', opus: 'OPUS', ogg: 'OGG', oga: 'OGG', wma: 'WMA', dsf: 'DSF', dff: 'DFF', dsd: 'DSD', iso: 'ISO' };
    if (known[e]) return known[e];
    if (typeof iaFmtLabel === 'function') {
      const l = String(iaFmtLabel({ name: 'x.' + e }) || '').trim();
      if (l) return l.toUpperCase();
    }
    return e.toUpperCase();
  }
  function dcTrackFmt(t) {
    if (!t) return '';
    const raw = String(t.fmt || '').trim();
    if (raw && /^[A-Za-z0-9]{2,8}$/.test(raw)) return raw.toUpperCase();
    const ext = String(t.ext || '').trim().replace(/^\./, '').toLowerCase() || dcExt(t.name) || dcExt(t.path);
    if (ext) {
      const l = dcFmtFromExt(ext);
      if (l) return l;
    }
    if (typeof iaFmtLabel === 'function') {
      for (const nm of [t.name, t.path, t.title]) {
        if (!nm) continue;
        const l = String(iaFmtLabel({ name: String(nm), format: t.format || t.mimeType || '' }) || '').trim();
        if (l) return l.toUpperCase();
      }
    }
    for (const u of [t.localPath, t.url, t.key]) {
      const e = dcExt(u);
      if (e) {
        const l = dcFmtFromExt(e);
        if (l) return l;
      }
    }
    return '';
  }
  function dcParent(path) {
    const s = String(path || ''); const i = s.lastIndexOf('/');
    return i >= 0 ? s.slice(0, i) : '';
  }
  function dcIsGenericName(s) {
    const t = String(s || '').trim().toLowerCase();
    return !t || /^(multiple files|files|transfer|download|downloads|music|audio|media|unknown|folder)$/.test(t);
  }
  function dcCommonDir(dirs) {
    if (!dirs.length) return '';
    let parts = String(dirs[0] || '').split('/').filter(Boolean);
    for (const d of dirs.slice(1)) {
      const p = String(d || '').split('/').filter(Boolean);
      let i = 0;
      while (i < parts.length && i < p.length && parts[i] === p[i]) i++;
      parts = parts.slice(0, i);
    }
    return parts.join('/');
  }
  function dcAlbumTitle(transferTitle, dirs) {
    const common = dcCommonDir(dirs);
    const segs = common ? common.split('/') : [];
    let base = segs.length ? segs[segs.length - 1] : '';
    if (dcIsGenericName(base)) {
      const tt = String(transferTitle || '').trim();
      if (!dcIsGenericName(tt)) return tt;
      for (let i = segs.length - 1; i >= 0; i--) if (!dcIsGenericName(segs[i])) return segs[i];
      return tt || 'Downcode';
    }
    return base || 'Downcode';
  }
  function dcFolderKey(id, rk) {
    return String(id || '') + '|' + String(rk || '');
  }
  function dcFolderUrl(id, rk) {
    let u = 'https://drive.google.com/drive/folders/' + String(id || '');
    if (rk) u += '?resourcekey=' + encodeURIComponent(rk);
    return u;
  }
  function dcFoldersFromListing(lx) {
    const raw = Array.isArray(lx && lx.folders) ? lx.folders
      : (Array.isArray(lx && lx.nodes) ? lx.nodes.filter((n) => n && (n.kind === 'folder' || n.type === 'folder' || n.isFolder || (n.gdrive && n.gdrive.mode === 'folder'))) : []);
    const seen = new Set();
    const out = [];
    for (const f of raw) {
      const id = String((f && (f.id || (f.gdrive && f.gdrive.id))) || '').trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const rk = String((f && (f.resourceKey || (f.gdrive && f.gdrive.resourceKey))) || '');
      out.push({
        id,
        name: String((f && f.name) || id),
        resourceKey: rk,
        count: (f && typeof f.count === 'number' && isFinite(f.count)) ? f.count : null,
      });
    }
    out.sort((a, b) => iaNatCmp(a.name, b.name));
    return out;
  }
  function dcFolderResFor(st, id, rk, name) {
    const root = (st && st.res) || {};
    return {
      ok: true, kind: 'gdrive', type: 0,
      norm: root.norm || dc.code,
      link: dcFolderUrl(id, rk),
      host: root.host || 'drive.google.com',
      gdriveType: 'folder', gdriveId: String(id || ''), resourceKey: String(rk || ''),
      note: name || root.note || '',
      cacheKey: 'gdrive-folder-' + String(id || ''),
    };
  }
  function dcFolderNavPrepare() {
    if (dc.album) dcCancelAlbumDownloads(dc.album);
    dcZipClearPrompt(true);
    dc.album = null; dc.autoCache = false; dc.busy = false; dc.playReq++;
    dc.folderQuery = '';
    if (dcFolderSearch) dcFolderSearch.value = '';
    if (dcFolderSearchClear) dcFolderSearchClear.classList.remove('show');
  }
  function dcBuildAlbum(res, lx) {
    const isGd = res.kind === 'gdrive' || lx.kind === 'gdrive';
    const lxType = String((lx && lx.gdriveType) || '').toLowerCase();
    const resType = String((res && res.gdriveType) || '').toLowerCase();
    const gdType = (lxType === 'file' || resType === 'file') ? 'file' : (resType || lxType);
    const gdId = String((res && res.gdriveId) || (lx && lx.gdriveId) || '');
    const xh = isGd
      ? ((gdType === 'file' && gdId)
        ? ('gdrive-' + gdId)
        : String(lx.cacheKey || ((res.gdriveType === 'folder') ? ('gdrive-folder-' + res.gdriveId) : ('gdrive-' + res.gdriveId))))
      : String(res.xh || lx.xh || '');
    const nodes = Array.isArray(lx.nodes) ? lx.nodes : [];
    const audio = nodes.filter((n) => n && n.t === 0 && DC_AUDIO_EXT.includes(dcExt(n.name)) && !/^thumbs\.db$/i.test(n.name));
    audio.sort((a, b) => iaNatCmp(a.path || a.name, b.path || b.name));
    const dirs = audio.map((n) => dcParent(n.path || n.name));
    const multiDir = new Set(dirs.filter(Boolean)).size > 1;
    let title;
    if (isGd) {
      const tt = String(lx.title || '').trim();
      title = !dcIsGenericName(tt) ? tt : dcAlbumTitle(lx.title, dirs);
    } else {
      title = dcAlbumTitle(lx.title, dirs);
    }
    title = decodeDisplayText(title);
    const used = new Set();
    const tracks = audio.map((n) => {
      let nm = dcSafeName(n.name, 'track');
      if (used.has(nm.toLowerCase())) {
        const e = dcExt(nm), stem = e ? nm.slice(0, -(e.length + 1)) : nm;
        nm = stem + ' (' + n.h + ')' + (e ? '.' + e : '');
      }
      used.add(nm.toLowerCase());
      const gdMode = n.gdrive ? n.gdrive.mode : '';
      const isLocal = gdMode === 'local' && !!n.localPath;
      const gd = isGd ? (n.gdrive || { mode: 'file', id: n.id || res.gdriveId || '', resourceKey: n.resourceKey || '' }) : null;
      let trackTitle = iaCleanTrackTitle(n.name).replace(/\u00ad/g, '');
      if (multiDir) {
        const seg = decodeDisplayText(dcParent(n.path || '').split('/').filter(Boolean).pop() || '');
        if (seg) trackTitle = seg + ' · ' + trackTitle;
      }
      trackTitle = decodeDisplayText(trackTitle);
      const tExt = dcExt(n.name) || dcExt(n.path) || String(n.ext || '').replace(/^\./, '').toLowerCase();
      const tFmt = dcTrackFmt({
        fmt: '', ext: tExt, name: n.name, path: n.path, format: n.format || n.mimeType || '',
        localPath: isLocal ? String(n.localPath) : '',
      });
      return {
        kind: 'track', h: n.h || n.id || n.path, key: n.key || '', id: n.id || '', dcXh: xh,
        name: n.name, path: n.path || n.name,
        title: trackTitle, size: n.size || 0,
        ext: tExt, fmt: tFmt,
        gdrive: gd, source: isGd ? 'gdrive' : 'transfer',
        localPath: isLocal ? String(n.localPath) : amvJoinPath(amvDcCacheRoot(), xh, nm),
        state: isLocal ? 'ready' : 'idle', progress: isLocal ? 1 : 0, err: '', el: null, fmEl: null, lnEl: null,
      };
    });
    const imgs = nodes.filter((n) => n && n.t === 0 && DC_IMG_EXT.includes(dcExt(n.name)));
    const archives = nodes.filter((n) => n && (n.t === 2 || (n.gdrive && n.gdrive.mode === 'archive') || (n.transfer && n.transfer.mode === 'archive')))
      .map((n) => ({
        id: (n.gdrive && n.gdrive.id) || n.h || n.id || '',
        handle: n.h || n.id || '',
        key: n.key || (n.transfer && n.transfer.key) || '',
        resourceKey: (n.gdrive && n.gdrive.resourceKey !== undefined) ? (n.gdrive.resourceKey || '') : (n.resourceKey || ''),
        name: n.name || 'archive.zip',
        path: n.path || n.name || 'archive.zip',
        size: n.size || 0,
        ext: dcExt(n.name || n.path) || String(n.ext || '').replace(/^\./, '').toLowerCase() || 'zip',
        transfer: n.transfer || null,
      }))
      .filter((a) => !!a.id || !!a.handle);
    const audioParents = new Set(dirs);
    let pool = imgs.filter((n) => audioParents.has(dcParent(n.path || n.name)));
    if (!pool.length) pool = imgs.slice();
    const rank = (n) => {
      const base = String(n.name || '').split('/').pop() || '';
      if (/^(folder|cover|front|album|artwork)\.(jpe?g|png|webp)$/i.test(base)) return 0;
      if (/(front|cover|folder|album|artwork)/i.test(base)) return 1;
      return 2;
    };
    pool.sort((a, b) => (rank(a) - rank(b)) || ((b.size || 0) - (a.size || 0)));
    let cover = null;
    if (pool.length) {
      const cn = pool[0];
      const cgMode = cn.gdrive ? cn.gdrive.mode : '';
      const cLocal = cgMode === 'local' && !!cn.localPath;
      cover = {
        kind: 'cover', h: cn.h || cn.id || cn.path, key: cn.key || '', id: cn.id || '', dcXh: xh,
        name: cn.name, path: cn.path || cn.name, size: cn.size || 0,
        gdrive: isGd ? (cn.gdrive || { mode: 'file', id: cn.id || res.gdriveId || '', resourceKey: cn.resourceKey || '' }) : null,
        localPath: cLocal ? String(cn.localPath) : amvJoinPath(amvDcCacheRoot(), xh, dcSafeName(cn.name, 'cover.jpg')),
        state: cLocal ? 'ready' : 'idle', progress: cLocal ? 1 : 0, err: '',
      };
    }
    return {
      xh, code: res.norm || dc.code, link: res.link, host: res.host || (isGd ? 'drive.google.com' : 'transfer.it'),
      note: res.note || '', transferTitle: decodeDisplayText(lx.title || ''), title, tracks, cover, archives,
      folders: isGd ? dcFoldersFromListing(lx) : [],
      total: lx.total || 0,
      source: isGd ? 'gdrive' : 'transfer',
      gdriveId: gdId,
      gdriveType: gdType || res.gdriveType || lx.gdriveType || '',
      resourceKey: res.resourceKey || lx.resourceKey || '',
      archiveSize: lx.archiveSize || 0,
      format: lx.format || '',
    };
  }
  function dcErrDetail(e) {
    if (!e) return 'lỗi không rõ';
    if (typeof e === 'string') return e;
    const parts = [];
    if (e.code) parts.push(String(e.code));
    if (e.message) parts.push(String(e.message));
    if (!parts.length && e.error) parts.push(String(e.error));
    return parts.join(': ') || String(e);
  }
  function dcSpawnDiag(r) {
    if (!r) return '';
    if (r.success === false) {
      return 'spawn lỗi' + (r.code ? ' ' + r.code : '') + (r.error ? ': ' + r.error : '');
    }
    const d = r.data || r;
    const msg = d.message || d.error || '';
    const ec = [d.exitCode, d.exit, d.status, d.code].find((v) => typeof v === 'number' && v !== 0);
    if (typeof ec === 'number') return 'exit ' + ec + (msg ? ': ' + msg : '');
    if (d.timedOut === true || d.timeout === true) return 'hết thời gian chờ';
    return '';
  }
  async function dcRunJson(cmd, rest, opts) {
    await amvWinResolveTempStatusRoot();
    const statusRoot = amvDcStatusRoot();
    const out = amvJoinPath(statusRoot, 'r' + Date.now().toString(36) + '-' + (++dc.runSeq) + '.json');
    const waitMs = Math.max(1000, Number(opts && opts.waitMs) || 30000);
    try {
      try { await call('file.mkdir', { path: statusRoot }); } catch (e) {}
      let built;
      try {
        built = await dcBuildPyArgs(cmd, rest, out);
      } catch (e) {
        if (e && e.code === 'NO_PYTHON') return { ok: false, code: 'python', error: amvPythonMissingText() };
        throw e;
      }
      let spawnNote = '';
      let spawnSettled = false;
      // Fire detached (waitForExitMs: 0) and poll the atomic result file; never block the UI thread.
      callResult('shell.spawn', { executable: built.py.exe, args: built.args, waitForExitMs: 0 }).then((sr) => {
        spawnSettled = true;
        if (!sr || !sr.ok) spawnNote = 'spawn lỗi' + ((sr && sr.code) ? ' ' + sr.code : '') + ((sr && sr.error) ? ': ' + sr.error : '');
        else spawnNote = dcSpawnDiag(sr.data);
      }).catch((e) => {
        spawnSettled = true;
        spawnNote = 'spawn lỗi: ' + dcErrDetail(e);
      });
      const started = Date.now();
      let txt = '';
      let readDetail = '';
      while (true) {
        const rr = await callResult('file.read', { path: out });
        if (rr.ok) {
          const data = rr.data;
          txt = data && typeof data.content === 'string' ? data.content.trim() : '';
          if (txt) break;
        } else {
          readDetail = (rr.code || 'READ_ERROR') + (rr.error ? ': ' + rr.error : '');
        }
        if (spawnSettled && spawnNote) {
          // Give the process a last chance to flush its result file before reporting a spawn error.
          await new Promise((r) => setTimeout(r, 80));
          const rr2 = await callResult('file.read', { path: out });
          if (rr2.ok && rr2.data && typeof rr2.data.content === 'string') txt = rr2.data.content.trim();
          if (!txt) break;
        }
        if (Date.now() - started > waitMs) break;
        await new Promise((r) => setTimeout(r, 80));
      }
      if (!txt) {
        let detail = readDetail || 'file kết quả trống';
        if (spawnNote) detail += '; ' + spawnNote;
        return { ok: false, code: 'network', error: T('dc.readResultFail', { detail: detail }) };
      }
      try { return JSON.parse(txt); } catch (e) { return { ok: false, code: 'api', error: T('dc.invalidResponse', { detail: dcErrDetail(e) }) }; }
    } catch (e) {
      return { ok: false, code: 'network', error: T('dc.readResultFail', { detail: dcErrDetail(e) }) };
    } finally {
      try { await call('file.delete', { path: out, moveToTrash: false }); } catch (e) {}
    }
  }
  function dcArchiveMissingToolKey() {
    const win = typeof amvIsWindowsPlatform === 'function' ? amvIsWindowsPlatform() : false;
    return win ? 'dc.archiveMissingToolWin' : 'dc.archiveMissingToolMac';
  }
  function dcArchiveNeedPasswordToolKey() {
    const win = typeof amvIsWindowsPlatform === 'function' ? amvIsWindowsPlatform() : false;
    return win ? 'dc.archiveNeedPasswordToolWin' : 'dc.archiveNeedPasswordToolMac';
  }
  function dcErrorText(res, fallback) {
    if (!res) return fallback || T('dc.unknownErr');
    if (res.code === 'missing_tool') return T(dcArchiveMissingToolKey());
    if (res.code === 'archive_tool_password_required') return T(dcArchiveNeedPasswordToolKey());
    if (res.error) return res.error;
    if (res.code === 'invalid') return T('dc.codeInvalid');
    if (res.code === 'not_found') return T('dc.linkExpired');
    if (res.code === 'password') return T('dc.linkPassword');
    if (res.code === 'zip_aes' || res.code === 'zip_aes_unsupported') return T('dc.zipAesUnsupported');
    return fallback || T('dc.unknownErr');
  }
  function dcLinkJobByFocus() {
    if (!dc.focusJobId) return null;
    return dc.linkJobs.get(dc.focusJobId) || null;
  }
  function dcLinkJobFocused(job) { return !!(job && !job.hidden && dc.focusJobId === job.id); }
  function dcLinkJobSourceForText(s) {
    const v = String(s || '');
    if (/drive\.google\.com|docs\.google\.com/i.test(v)) return 'gdrive';
    if (/transfer\.it/i.test(v)) return 'transfer';
    if (/archive\.org/i.test(v)) return 'archive';
    return 'downcode';
  }
  function dcLinkJobSourceForRes(res) {
    if (!res) return 'downcode';
    if (res.kind === 'gdrive') return 'gdrive';
    if (res.kind === 'transfer') return 'transfer';
    if (res.kind === 'archive') return 'archive';
    const host = String(res.host || '');
    if (/drive\.google\.com|docs\.google\.com/i.test(host)) return 'gdrive';
    if (/transfer\.it/i.test(host)) return 'transfer';
    if (/archive\.org/i.test(host)) return 'archive';
    return 'downcode';
  }
  function dcLinkJobInitTitle(norm) {
    const s = String(norm || '').trim();
    if (!s) return 'Link';
    if (/^\d{4}-\d{4}$/.test(s)) return s;
    try { return dcRecentLabelFor(s) || dcShortChipLabel(s, 32) || s; } catch (e) { return dcShortChipLabel(s, 32) || s; }
  }
  function dcLinkJobUrlForInput(norm) {
    const s = String(norm || '').trim();
    if (/^https?:\/\//i.test(s)) return s;
    if (dcLooksLikeUrlInput(s)) return 'https://' + s.replace(/^\/+/, '');
    return '';
  }
  function dcDowncodeTabActive() {
    try { if (typeof ia !== 'undefined' && ia && ia.tab === 'dc') return true; } catch (e) {}
    try {
      const side = document.getElementById('side');
      if (side && side.classList.contains('dcMode')) return true;
    } catch (e) {}
    return false;
  }
  function dcLinkJobRegisterDm(job) {
    if (!job || job.hidden || job.dm === false || typeof dlMgrRegister !== 'function') return;
    try {
      dlMgrRegister({
        id: job.id, key: job.id,
        title: job.title || dcLinkJobInitTitle(job.norm),
        source: 'downcode',
        format: job.format || '',
        state: job.state || 'resolving', phase: job.phase || 'resolving',
        loaded: Number(job.loaded) || 0, total: Number(job.total) || 0, pct: Number(job.pct) || 0,
        error: job.error || '', url: job.url || dcLinkJobUrlForInput(job.norm),
        diag: job.diag || null,
        jobKind: 'linkjob', _kind: 'linkjob',
        cancel: () => dcLinkJobCancel(job),
        retry: () => dcLinkJobRetry(job),
      });
    } catch (e) {}
  }
  function dcLinkJobUpdate(job, patch) {
    if (!job) return;
    patch = patch || {};
    const p = Object.assign({}, patch);
    if (p.source !== undefined) p.source = 'downcode';
    if (p.phase && p.state === undefined) {
      const ph = String(p.phase);
      p.state = ph === 'ready' ? 'cached'
        : ph === 'resolving' ? 'resolving'
          : ph === 'error' ? 'error'
            : ph === 'cancelled' ? 'cancelled'
              : ph === 'downloading' || ph === 'extracting' ? (job.state === 'queued' ? 'queued' : 'downloading')
                : job.state;
    }
    if (p.phase === 'ready' && p.pct === undefined) p.pct = 100;
    for (const k of Object.keys(p)) if (p[k] !== undefined) job[k] = p[k];
    if (job.hidden || job.dm === false) return;
    try {
      const patchDm = {};
      for (const k of ['title', 'source', 'format', 'state', 'phase', 'loaded', 'total', 'pct', 'error', 'diag', 'url']) {
        if (p[k] !== undefined) patchDm[k] = p[k];
      }
      if (p.state !== undefined || p.phase !== undefined) patchDm.jobKind = 'linkjob';
      if (typeof dlMgrUpdate === 'function') dlMgrUpdate(job.id, patchDm);
      else dcLinkJobRegisterDm(job);
    } catch (e) {}
  }
  function dcLinkJobNew(norm, opts) {
    const id = 'link:' + (++dc.linkSeq);
    const job = {
      id, norm, input: norm, isLink: dcLooksLikeUrlInput(norm),
      fromRestore: !!(opts && opts.restore),
      attempt: 1, cancelled: false, hidden: false, dm: true,
      state: 'resolving', phase: 'resolving',
      title: dcLinkJobInitTitle(norm), source: 'downcode',
      format: '', loaded: 0, total: 0, pct: 0, error: '', diag: null,
      url: dcLinkJobUrlForInput(norm),
      res: null, lx: null, album: null, textResult: null, archiveAction: null, folders: null,
      prepare: null, prepareEverShown: false, waitingPassword: false, pendingPassword: null,
      password: '', presetZip: null,
    };
    dc.linkJobs.set(job.id, job);
    dcLinkJobRegisterDm(job);
    return job;
  }
  function dcLinkJobFail(job, errMsg, opts) {
    if (!job) return;
    opts = opts || {};
    if (job.cancelled) return;
    const res = opts.res || job.res || null;
    const code = String(opts.code || (res && res.code) || 'error');
    const msg = String(errMsg || T('dc.unknownErr'));
    const link = (res && res.link) || job.url || dcLinkJobUrlForInput(job.norm) || '';
    let rawDiag = opts.rawDiag || opts.diag || null;
    if (!rawDiag) {
      rawDiag = dcFallbackDiag(code, opts.errorText || msg, {
        source: dcLinkJobSourceForRes(res),
        operation: opts.operation || 'gdlist', stage: opts.stage || 'list',
        link,
        id: (res && res.gdriveId) || '', resourceKey: (res && res.resourceKey) || '', type: (res && res.gdriveType) || 'file',
      });
    }
    const diag = dcNormalizeDiag(rawDiag, { link });
    dcEnsureDetailsLink(diag, link);
    job.error = msg;
    job.diag = diag;
    job.waitingPassword = false;
    job.pendingPassword = null;
    dcLinkJobUpdate(job, { state: 'error', phase: 'error', error: msg, diag });
  }
  function dcLinkJobCancel(job, opts) {
    if (!job) return true;
    opts = opts || {};
    if (job.hidden) { job.cancelled = true; if (job.prepare) job.prepare.cancelled = true; return true; }
    if (job.state === 'cancelled' && job.cancelled) return true;
    if (job.state === 'cached' && !job.prepare) return false;
    job.cancelled = true;
    const prep = job.prepare;
    if (prep) {
      prep.cancelled = true;
      try { dcTouchAbort(prep.abortPath).catch(() => {}); } catch (e) {}
      if (job.prepare === prep) job.prepare = null;
    }
    try {
      if (typeof dlSchedCancelWait === 'function') dlSchedCancelWait('linkjob:' + job.id);
      if (typeof dlSchedCancelWait === 'function' && job._schedId) dlSchedCancelWait(job._schedId);
    } catch (e) {}
    const wasWaitingPass = job.waitingPassword || !!(dc.pass && dc.pass.job === job);
    job.waitingPassword = false;
    job.pendingPassword = null;
    job.password = '';
    job.state = 'cancelled';
    job.phase = 'cancelled';
    job.error = '';
    job.diag = null;
    try { if (typeof dlMgrUpdate === 'function') dlMgrUpdate(job.id, { state: 'cancelled', phase: 'cancelled', error: '', diag: null }); } catch (e) {}
    if (dcLinkJobFocused(job)) {
      if (wasWaitingPass || opts.uiMsg === 'zip') {
        if (dc.pass && dc.pass.job === job) dcZipClearPrompt();
        showDcView('msg');
        dcShowMsg(T('dc.zipCancelled'));
        dcSetFoot(T('dc.zipCancelled'));
        dcSetHint(T('dc.zipCancelled'));
        dcUpdateButtons();
      } else if ($('dcArchiveCard') && job.prepareEverShown) {
        dcArchiveCardUpdate({ stage: 'cancelled' }, job.res, job.lx, { cancelled: true });
        dcSetFoot(T('dc.archStageCancelled'));
        dcSetHint(T('dc.archStageCancelled'));
      } else {
        dcSetFoot(T('dc.archStageCancelled'));
        dcSetHint(T('dc.archStageCancelled'));
        if (dc.view === 'msg') dcShowMsg(T('dc.archStageCancelled'), job.res ? { card: job.res } : {});
      }
    }
    return true;
  }
  function dcLinkJobRetry(job) {
    if (!job || job.hidden) return false;
    if (job.state !== 'error' && job.state !== 'cancelled') return false;
    const oldPrep = job.prepare;
    if (oldPrep) {
      oldPrep.cancelled = true;
      try { dcTouchAbort(oldPrep.abortPath).catch(() => {}); } catch (e) {}
      job.prepare = null;
    }
    try {
      if (typeof dlSchedCancelWait === 'function') dlSchedCancelWait('linkjob:' + job.id);
      if (typeof dlSchedCancelWait === 'function' && job._schedId) dlSchedCancelWait(job._schedId);
    } catch (e) {}
    job.cancelled = false;
    job.attempt = (job.attempt || 0) + 1;
    job.error = '';
    job.diag = null;
    job.loaded = 0;
    job.total = 0;
    job.pct = 0;
    job.waitingPassword = false;
    job.pendingPassword = null;
    job.res = null;
    job.lx = null;
    job.album = null;
    job.textResult = null;
    job.archiveAction = null;
    job.folders = null;
    job.prepareEverShown = false;
    job.title = dcLinkJobInitTitle(job.norm);
    job.source = 'downcode';
    job.url = dcLinkJobUrlForInput(job.norm);
    job.format = '';
    job.state = 'resolving';
    job.phase = 'resolving';
    try {
      if (typeof dlMgrUpdate === 'function') dlMgrUpdate(job.id, {
        title: job.title, source: job.source, format: '',
        state: 'resolving', phase: 'resolving', loaded: 0, total: 0, pct: 0, error: '', diag: null, url: job.url,
      });
    } catch (e) {}
    if (dcLinkJobFocused(job)) {
      dcZipClearPrompt();
      dc.album = null;
      dc.res = null;
      dc.folders = null;
      dc.folderQuery = '';
      if (dcFolderSearch) dcFolderSearch.value = '';
      if (dcFolderSearchClear) dcFolderSearchClear.classList.remove('show');
      dc.autoCache = false;
      showDcView('msg');
      const isLink = job.isLink;
      dcShowMsg(isLink ? T('dc.processing') : T('dc.decoding'), { spin: true });
      dcSetFoot(isLink ? T('dc.processing') : T('dc.decodingCode', { code: job.norm }));
      dcSetHint(isLink ? T('dc.processing') : T('dc.decodingCode', { code: job.norm }));
      dcFootR.textContent = isLink ? 'Link' : 'Downcode';
    }
    const p = dcLinkJobRun(job);
    job.runPromise = p;
    return true;
  }
  function dcLinkJobMarkReady(job, extra) {
    if (!job) return;
    const patch = { state: 'cached', phase: 'ready', pct: 100, error: '', diag: null };
    if (extra && typeof extra === 'object') Object.assign(patch, extra);
    if (job.total > 0 && patch.loaded === undefined) patch.loaded = job.total;
    job.waitingPassword = false;
    job.pendingPassword = null;
    dcLinkJobUpdate(job, patch);
  }
  function dcLinkJobStart(raw, opts) {
    const norm = dcNormalizeCode(String(raw || '').trim());
    if (!norm) {
      showDcView('msg'); dcSetFoot(T('dc.codeInvalid'), true); dcShowMsg(T('dc.codeInvalid'));
      return null;
    }
    const isLink = dcLooksLikeUrlInput(norm);
    const fromRestore = !!(opts && opts.restore);
    if (dc.album) dcCancelAlbumDownloads(dc.album);
    dcZipClearPrompt();
    dc.album = null; dc.res = null; dc.folders = null; dc.autoCache = false; dc.busy = false; dc.playReq++;
    dc.folderQuery = '';
    if (dcFolderSearch) dcFolderSearch.value = '';
    if (dcFolderSearchClear) dcFolderSearchClear.classList.remove('show');
    dc.code = norm;
    dcCode.value = norm;
    dcClear.classList.toggle('show', true);
    dc.seq++;
    const job = dcLinkJobNew(norm, { restore: fromRestore });
    job.isLink = isLink;
    dc.focusJobId = job.id;
    showDcView('msg');
    dcShowMsg(isLink ? T('dc.processing') : T('dc.decoding'), { spin: true });
    dcSetFoot(isLink ? T('dc.processing') : T('dc.decodingCode', { code: norm }));
    dcFootR.textContent = isLink ? 'Link' : 'Downcode';
    dcSetHint(isLink ? T('dc.processing') : T('dc.decodingCode', { code: norm }));
    job.runPromise = dcLinkJobRun(job).catch((e) => {
      if (job.cancelled || !dcLinkJobFocused(job)) return;
      const msg = dcErrDetail(e) || T('dc.unknownErr');
      dcLinkJobFail(job, msg, { code: 'network', operation: 'linkjob', stage: job.phase || 'resolve' });
      dcSetFoot(msg, true); dcSetHint(msg);
      dcShowMsg(msg, job.res ? { card: job.res, diag: job.diag } : { diag: job.diag });
    });
    return job;
  }
  function dcLinkJobRenderAlbum(job, opts) {
    if (!job || !job.album) return;
    opts = opts || {};
    const album = job.album;
    const res = job.res || {};
    if (album && !album.norm) album.norm = job.norm;
    const nextFolders = job.folders || null;
    if (dc.folders !== nextFolders) {
      dc.folderQuery = '';
      if (dcFolderSearch) dcFolderSearch.value = '';
      if (dcFolderSearchClear) dcFolderSearchClear.classList.remove('show');
    }
    if (nextFolders && Array.isArray(nextFolders.stack) && nextFolders.stack.length
      && album && String(album.gdriveType || '').toLowerCase() === 'folder' && album.gdriveId) {
      const idx = nextFolders.stack.findIndex((it) => String((it && it.id) || '') === String(album.gdriveId));
      if (idx >= 0 && idx < nextFolders.stack.length - 1) nextFolders.stack = nextFolders.stack.slice(0, idx + 1);
    }
    dc.folders = nextFolders;
    dc.album = album;
    dc.res = res;
    dc.code = job.norm;
    dcCode.value = job.norm;
    dcClear.classList.toggle('show', true);
    album.code = job.norm;
    if (dc.pass && dc.pass.job === job) dcZipClearPrompt();
    dcRenderAlbum();
    dcSetRecentMeta(job.norm, album.title);
    if (res.gdriveType === 'folder') {
      dc.autoCache = true;
      dcPump();
    }
    if (album.tracks.length) dcSetFoot(T('dc.selectTrack', { n: album.tracks.length }));
    else if (album.folders && album.folders.length) dcSetFoot(T('dc.folderCount', { n: album.folders.length }));
    else dcSetFoot((album.archives || []).every((a) => String(a.ext || '').toLowerCase() === 'zip') ? T('dc.zipOpenHint') : T('dc.archiveOpenHint'));
    dcSetHint(album.title);
    dcFootR.textContent = res.host || 'drive.google.com';
    dcUpdateButtons();
    if (album.cover) {
      if (album.cover.state === 'ready') dcRenderCover();
      else dcDownloadFile(album, album.cover).catch(() => {});
    }
  }
  function dcLinkJobBuildZipRes(job) {
    const preset = job.presetZip || {};
    const archive = preset.archive || {};
    const baseRes = preset.baseRes || {};
    const norm = preset.norm || job.norm || '';
    const isTransfer = baseRes.kind === 'transfer' || !!(archive.key || archive.transfer);
    return isTransfer ? {
      ok: true, kind: 'transfer', type: 0, norm,
      link: baseRes.link || ('https://transfer.it/t/' + (baseRes.xh || '')),
      host: baseRes.host || 'transfer.it',
      xh: baseRes.xh || '',
      note: archive.path || archive.name || ('archive.' + (archive.ext || 'zip')),
    } : {
      ok: true, kind: 'gdrive', type: 0, norm,
      link: 'https://drive.google.com/file/d/' + archive.id + '/view',
      host: baseRes.host || 'drive.google.com',
      gdriveType: 'file', gdriveId: archive.id,
      resourceKey: archive.resourceKey || '',
      note: archive.path || archive.name || ('archive.' + (archive.ext || 'zip')),
    };
  }
  async function dcLinkJobRunZipJob(job, token) {
    const stale = () => job.cancelled || token !== job.attempt;
    const preset = job.presetZip || {};
    const archive = preset.archive || {};
    const baseRes = preset.baseRes || {};
    const norm = preset.norm || job.norm || '';
    const isTransfer = baseRes.kind === 'transfer' || !!(archive.key || archive.transfer);
    const zipRes = dcLinkJobBuildZipRes(job);
    job.res = zipRes;
    if (dcLinkJobFocused(job)) {
      dc.res = zipRes;
      dcShowMsg(T('dc.readingList'), { spin: true, card: zipRes });
      dcSetFoot(T('dc.readingList'));
      dcFootR.textContent = zipRes.host;
    }
    let lx = isTransfer
      ? await dcRunJson('tilist', [zipRes.xh, archive.handle || archive.id, archive.key || '', String(archive.size || 0), archive.path || archive.name || 'archive.zip', 'multi'])
      : await dcRunJson('gdlist', [zipRes.gdriveId, 'file', zipRes.resourceKey || '-']);
    if (stale()) return null;
    if (lx && lx.ok) dcAdoptGdriveListingType(zipRes, lx, norm);
    if (stale()) return null;
    return await dcLinkJobHandleListing(job, token, zipRes, lx, norm, { fromRestore: !!job.fromRestore, isLink: true, autoArchive: false });
  }
  async function dcLinkJobRun(job) {
    const token = job.attempt;
    const stale = () => job.cancelled || token !== job.attempt;
    const focused = () => dcLinkJobFocused(job);
    if (job.presetZip) return await dcLinkJobRunZipJob(job, token);
    const norm = job.norm;
    const isLink = job.isLink;
    try {
      dcLinkJobUpdate(job, {
        state: 'resolving', phase: 'resolving', error: '', diag: null,
        loaded: 0, total: 0, pct: 0,
        title: job.title || dcLinkJobInitTitle(norm),
        source: dcLinkJobSourceForText(norm),
        url: dcLinkJobUrlForInput(norm) || job.url,
      });
      const res = await dcRunJson('resolve_input', [norm]);
      if (stale()) return null;
      if (!res || !res.ok) {
        const fallbackErr = isLink ? T('dc.processFail') : T('dc.decodeFail');
        const errText = dcErrorText(res, fallbackErr);
        const rawDiag = res && res.diag ? res.diag : null;
        const link = (res && res.link) || dcLinkJobUrlForInput(norm) || '';
        let diag = rawDiag ? dcNormalizeDiag(rawDiag, { link }) : null;
        if (!diag && (isLink || (res && res.kind === 'gdrive'))) {
          diag = dcFallbackDiag((res && res.code) || 'network', errText, {
            operation: 'resolve_input', stage: 'resolve', link,
            id: (res && res.gdriveId) || '', resourceKey: (res && res.resourceKey) || '', type: (res && res.gdriveType) || 'file',
          });
        }
        if (diag) dcEnsureDetailsLink(diag, link);
        dcLinkJobFail(job, errText, { res: res && res.kind ? res : null, code: res && res.code, errorText: errText, operation: 'resolve_input', stage: 'resolve', rawDiag: diag });
        if (focused()) {
          dcSetFoot(errText, true);
          dcSetHint(errText);
          dcFootR.textContent = isLink ? 'Link' : 'Downcode';
          dcShowMsg(errText, res && res.kind ? { card: res, diag: job.diag, link } : { diag: job.diag, link });
        }
        return null;
      }
      job.res = res;
      if (focused()) dc.res = res;
      const source = dcLinkJobSourceForRes(res);
      const displayTitle = res.note || dcLinkJobInitTitle(norm);
      dcLinkJobUpdate(job, { title: displayTitle, source, url: res.link || job.url });
      dc.savedCode = norm;
      dcAddRecent(norm);
      if (!job.fromRestore && (res.kind === 'gdrive' || res.kind === 'transfer' || res.kind === 'archive') && typeof histRecordDc === 'function') {
        histRecordDc(norm, {
          url: res.link || (isLink ? norm : ''),
          source: histSourceLabel(res, isLink, norm),
          title: '',
          trackCount: 0,
          cover: '',
          gdriveType: res.gdriveType || '',
          gdriveId: res.gdriveId || '',
          cacheKey: res.cacheKey || ((res.gdriveType === 'folder') ? ('gdrive-folder-' + (res.gdriveId || '')) : ('gdrive-' + (res.gdriveId || ''))),
        });
      }
      if (focused()) dcSetHint(isLink ? T('dc.processed') : T('dc.decodedCode', { code: norm }));
      if (res.kind === 'text') {
        job.textResult = res;
        dcLinkJobMarkReady(job, { title: res.note || norm, source: 'downcode' });
        if (focused()) dcShowTextResult(res);
        return null;
      }
      if (res.kind === 'archive') {
        const p = parseArchiveInput(res.link || '');
        if (p && p.type === 'item') job.archiveAction = { kind: 'item', id: p.id, file: p.file || '' };
        else job.archiveAction = { kind: 'search', link: res.link || norm };
        const onDc = focused() && dcDowncodeTabActive();
        let archTitle = '';
        if (onDc) {
          try {
            if (job.archiveAction.kind === 'item') {
              setSideTab('ia');
              await openIaItem(p.id, p.file || '', { restore: job.fromRestore });
              if (stale()) return null;
              if (typeof ia !== 'undefined' && ia && ia.item && ia.item.title) archTitle = ia.item.title;
              if (typeof showToast === 'function') showToast(T('dc.openedArchive'), { ms: 2600 });
            } else {
              iaSearch.value = res.link || '';
              iaClear.classList.add('show');
              setSideTab('ia');
              submitIaSearch();
            }
            if (archTitle) dcSetRecentMeta(norm, archTitle);
            if (!job.fromRestore && typeof histRecordDc === 'function') {
              const it = (typeof ia !== 'undefined' && ia && ia.item) ? ia.item : null;
              histRecordDc(norm, {
                title: archTitle || '',
                url: res.link || (isLink ? norm : ''),
                source: 'Archive.org',
                trackCount: it && Array.isArray(it.tracks) ? it.tracks.length : 0,
                cover: it ? (it.coverUrl || '') : '',
              });
            }
            dcSetFoot(T('dc.openedArchiveLink'));
            dcFootR.textContent = 'archive.org';
            dcSetRecentMeta(norm, archTitle || norm);
          } catch (e) {}
        }
        dcLinkJobMarkReady(job, { title: archTitle || res.note || res.host || norm, source: 'archive' });
        return null;
      }
      if (res.kind !== 'gdrive' && res.kind !== 'transfer') {
        const host = res.host || T('dc.thisHost');
        const errText = T('dc.unsupportedFoot', { host });
        dcLinkJobFail(job, errText, { res, code: 'unsupported', errorText: errText, operation: 'resolve_input', stage: 'resolve' });
        if (focused()) {
          dcShowMsg(T('dc.unsupportedHost', { host }), { card: res, diag: job.diag, link: res.link || '' });
          dcSetFoot(errText, true);
          dcFootR.textContent = res.host || 'Downcode';
        }
        return null;
      }
      if (focused()) {
        showDcView('msg');
        dcShowMsg(T('dc.readingList'), { spin: true, card: res });
        dcSetFoot(T('dc.readingList'));
        dcFootR.textContent = res.host || (res.kind === 'gdrive' ? 'drive.google.com' : 'transfer.it');
      }
      let lx = res.kind === 'gdrive'
        ? await dcRunJson('gdlist', [res.gdriveId, res.gdriveType || 'file', res.resourceKey || '-'])
        : await dcRunJson('list', [res.xh]);
      if (stale()) return null;
      if (lx && lx.ok) dcAdoptGdriveListingType(res, lx, norm);
      if (stale()) return null;
      return await dcLinkJobHandleListing(job, token, res, lx, norm, { fromRestore: job.fromRestore, isLink: job.isLink });
    } catch (e) {
      if (stale()) return null;
      const msg = dcErrDetail(e) || T('dc.unknownErr');
      dcLinkJobFail(job, msg, { code: 'network', operation: 'linkjob', stage: job.phase || 'resolve' });
      if (focused()) {
        dcSetFoot(msg, true); dcSetHint(msg);
        dcShowMsg(msg, job.res ? { card: job.res, diag: job.diag, link: job.res.link || '' } : { diag: job.diag });
      }
      return null;
    }
  }
  async function dcLinkJobStartArchiveForJob(job, token, res, lx, norm, opts, archive) {
    if (!archive || (!archive.id && !archive.handle)) return null;
    const stale = () => job.cancelled || token !== job.attempt;
    const focused = () => dcLinkJobFocused(job);
    const baseRes = res || {};
    const isTransfer = baseRes.kind === 'transfer' || (lx && lx.kind === 'transfer') || !!(archive.key || archive.transfer);
    const zipRes = isTransfer ? {
      ok: true, kind: 'transfer', type: 0, norm,
      link: baseRes.link || ('https://transfer.it/t/' + (baseRes.xh || '')),
      host: baseRes.host || 'transfer.it',
      xh: baseRes.xh || '',
      note: archive.path || archive.name || ('archive.' + (archive.ext || 'zip')),
    } : {
      ok: true, kind: 'gdrive', type: 0, norm,
      link: 'https://drive.google.com/file/d/' + archive.id + '/view',
      host: baseRes.host || 'drive.google.com',
      gdriveType: 'file', gdriveId: archive.id,
      resourceKey: archive.resourceKey || '',
      note: archive.path || archive.name || ('archive.' + (archive.ext || 'zip')),
    };
    job.res = zipRes;
    if (focused()) dc.res = zipRes;
    dcLinkJobUpdate(job, { title: zipRes.note || job.title, source: dcLinkJobSourceForRes(zipRes), url: zipRes.link });
    let zlx = isTransfer
      ? await dcRunJson('tilist', [zipRes.xh, archive.handle || archive.id, archive.key || '', String(archive.size || 0), archive.path || archive.name || 'archive.zip', 'multi'])
      : await dcRunJson('gdlist', [zipRes.gdriveId, 'file', zipRes.resourceKey || '-']);
    if (stale()) return null;
    if (zlx && zlx.ok) dcAdoptGdriveListingType(zipRes, zlx, norm);
    if (stale()) return null;
    return await dcLinkJobHandleListing(job, token, zipRes, zlx, norm, { fromRestore: !!opts.fromRestore, isLink: true, autoArchive: false });
  }
  async function dcLinkJobHandleListing(job, token, res, lx, norm, opts) {
    opts = opts || {};
    const stale = () => job.cancelled || token !== job.attempt;
    const focused = () => dcLinkJobFocused(job);
    if (stale()) return null;
    if (res && !res.norm) res.norm = norm;
    if (lx && lx.ok) dcAdoptGdriveListingType(res, lx, norm);
    if (stale()) return null;
    if (lx && lx.ok && lx.pending) {
      const pendingInfo = { job, res, lx, norm, fromRestore: !!opts.fromRestore, isLink: !!opts.isLink, badPassword: false, fileName: '' };
      job.waitingPassword = false;
      job.pendingPassword = null;
      const r = await dcLinkJobRunPrepare(job, token, res, lx, Object.assign({}, opts, { pendingInfo }));
      if (stale()) return null;
      if (!r) return null;
      if (r.needPassword) {
        job.waitingPassword = true;
        const info = Object.assign({}, pendingInfo, { badPassword: !!r.badPassword, fileName: r.fileName || '' });
        job.pendingPassword = info;
        if (focused() && !opts.fromSubmitPassword) dcShowZipPrompt(info);
        return null;
      }
      if (!r.ok) return null;
      lx = r;
      if (stale()) return null;
      res = job.res || res;
      norm = job.norm || norm;
    }
    if (stale()) return null;
    if (!lx || !lx.ok) {
      if (lx && lx.code === 'cancelled') {
        if (!job.cancelled) dcLinkJobCancel(job);
        return null;
      }
      const msg = dcErrorText(lx, T('dc.readListFail'));
      const isGdRes = !!(res && (res.kind === 'gdrive' || res.gdriveId));
      let rawDiag = lx && lx.diag ? lx.diag : null;
      if (!rawDiag && isGdRes) {
        rawDiag = dcFallbackDiag((lx && lx.code) || 'network', msg, {
          operation: 'gdlist', stage: 'list', link: res.link || '',
          id: res.gdriveId || '', resourceKey: res.resourceKey || '', type: res.gdriveType || 'file',
        });
      }
      dcLinkJobFail(job, msg, { res, rawDiag, code: lx && lx.code, operation: (res && res.kind === 'transfer') ? 'list' : 'gdlist', stage: 'list' });
      if (focused()) {
        if ($('dcArchiveCard')) {
          dcArchiveCardUpdate({ stage: 'error', error: msg, diag: job.diag }, res, job.lx || (job.pendingPassword && job.pendingPassword.lx), {
            error: true, errorText: msg, diag: job.diag, link: (res && res.link) || (job.diag && job.diag.link) || '',
          });
        } else {
          dcShowMsg(msg, { card: res, diag: job.diag, link: (res && res.link) || (job.diag && job.diag.link) || '' });
        }
        dcSetFoot(msg, true);
        dcSetHint(msg);
      }
      return null;
    }
    if (focused()) dcArchiveCardHide();
    await amvWinResolveTempStatusRoot();
    if (stale()) return null;
    const album = dcBuildAlbum(res, lx);
    const hasFolders = !!(album.folders && album.folders.length);
    if (!album.tracks.length && !hasFolders && album.archives && album.archives.length === 1 && opts.autoArchive !== false) {
      return await dcLinkJobStartArchiveForJob(job, token, res, lx, norm, opts, album.archives[0]);
    }
    if (!album.tracks.length && !hasFolders && !(album.archives && album.archives.length)) {
      const foot = T('dc.noPlayable');
      const msg = T('dc.noPlayableInLink');
      dcLinkJobFail(job, foot, { res, code: 'no_playable', errorText: msg, operation: res.kind === 'gdrive' ? 'gdlist' : 'list', stage: 'list' });
      if (focused()) {
        dcSetFoot(foot, true);
        dcSetHint(foot);
        dcShowMsg(msg, { card: res, diag: job.diag, link: (res && res.link) || '' });
      }
      return null;
    }
    job.album = album;
    job.lx = lx;
    job.res = res;
    if (res && String(res.gdriveType || '').toLowerCase() === 'folder' && lx && lx.ok) {
      const rootId = String(res.gdriveId || lx.gdriveId || '');
      const rootRk = String(res.resourceKey || lx.resourceKey || '');
      const rootName = String(lx.title || res.note || '').trim() || 'Google Drive';
      job.folders = {
        res, norm, restore: !!opts.fromRestore, ownerJobId: job.id,
        stack: [{ id: rootId, rk: rootRk, name: rootName }],
        cache: new Map([[dcFolderKey(rootId, rootRk), lx]]),
      };
    }
    if (!job.fromRestore && typeof histRecordDc === 'function') {
      histRecordDc(norm, {
        title: album.title,
        url: res.link || album.link || (job.isLink ? norm : ''),
        source: histSourceLabel(res, job.isLink, norm),
        trackCount: album.tracks.length,
        cover: histDcCover(album),
        gdriveType: album.gdriveType || '',
        gdriveId: album.gdriveId || '',
        cacheKey: album.xh || '',
      });
    }
    const trackFmt = (album.tracks[0] && album.tracks[0].fmt) || '';
    const archiveFmt = (album.archives && album.archives[0] && album.archives[0].ext) ? String(album.archives[0].ext).toUpperCase() : '';
    dcLinkJobMarkReady(job, {
      title: album.title || job.title,
      source: dcLinkJobSourceForRes(res),
      format: (album.format && album.format !== 'folder' ? String(album.format).toUpperCase() : '') || trackFmt || archiveFmt || job.format || '',
    });
    if (focused()) dcLinkJobRenderAlbum(job, { fromRestore: !!job.fromRestore, isLink: !!opts.isLink });
    return album;
  }
  async function dcRelistAfterArchiveForJob(job, res, lx, token) {
    const isTransfer = res.kind === 'transfer' || (lx && lx.kind === 'transfer');
    if (isTransfer) {
      if (lx.transferMulti && lx.transferHandle) {
        const aext = String(lx.archiveExt || lx.ext || 'zip').replace(/^\./, '').toLowerCase() || 'zip';
        const zipName = (lx.title || 'archive') + '.' + aext;
        return await dcRunJson('tilist', [res.xh || lx.xh || '', lx.transferHandle, lx.transferKey || '', String(lx.archiveSize || 0), zipName, 'multi']);
      }
      return await dcRunJson('list', [res.xh || lx.xh || '']);
    }
    return await dcRunJson('gdlist', [res.gdriveId, res.gdriveType || 'file', res.resourceKey || '-']);
  }
  async function dcLinkJobRunPrepare(job, token, res, lx, opts) {
    opts = opts || {};
    const stale = () => job.cancelled || token !== job.attempt;
    const focused = () => dcLinkJobFocused(job);
    const password = opts.password || '';
    await amvWinResolveTempStatusRoot();
    if (stale()) return null;
    const statusRoot = amvDcStatusRoot();
    const isTransfer = res.kind === 'transfer' || (lx && lx.kind === 'transfer');
    const statusPath = amvJoinPath(statusRoot, 'gp' + Date.now().toString(36) + '-' + (++dc.jobSeq) + '.status');
    const abortPath = statusPath + '.abort';
    const passPath = password ? (statusPath + '.pass') : '';
    const dropPass = async () => {
      if (!passPath) return;
      try { await call('file.delete', { path: passPath, moveToTrash: false }); } catch (e) {}
    };
    const prep = { statusPath, abortPath, passPath, cancelled: false, job };
    job.prepare = prep;
    job.prepareEverShown = false;
    job.waitingPassword = false;
    if (!job.hidden) {
      job.res = res;
      const archiveTitle = dcArchiveBaseName(res, lx) || job.title;
      const aext = String(lx.archiveExt || dcExt(lx.title || lx.archivePath || '') || '').replace(/^\./, '').toUpperCase();
      dcLinkJobUpdate(job, {
        state: 'queued', phase: 'downloading', loaded: 0,
        total: Number(lx.archiveSize || job.total || 0), pct: 0,
        title: archiveTitle || job.title,
        source: dcLinkJobSourceForRes(res),
        format: aext || job.format || '',
      });
    }
    const schedId = 'linkjob:' + job.id + ':' + (++dc.jobSeq);
    job._schedId = schedId;
    let schedRelease = null;
    if (typeof dlSchedAcquire === 'function') {
      try { schedRelease = await dlSchedAcquire(schedId, { kind: 'downcode' }); } catch (e) { schedRelease = null; }
      if (stale()) {
        try { if (typeof dlSchedCancelWait === 'function') dlSchedCancelWait(schedId); } catch (e) {}
        try { if (schedRelease) schedRelease(); } catch (e) {}
        if (job.prepare === prep) job.prepare = null;
        await dcCleanupStatus(statusPath, abortPath);
        await dropPass();
        return null;
      }
      if (!schedRelease) {
        if (job.prepare === prep) job.prepare = null;
        await dcCleanupStatus(statusPath, abortPath);
        await dropPass();
        return null;
      }
    }
    let slotReleased = false;
    const relSlot = () => {
      if (slotReleased) return;
      slotReleased = true;
      try { if (schedRelease) schedRelease(); } catch (e) {}
    };
    try {
      try { await call('file.mkdir', { path: statusRoot }); } catch (e) {}
      if (passPath) {
        try { await callResult('file.write', { path: passPath, content: password }); } catch (e) {}
      }
      try { await call('file.mkdir', { path: lx.extractDir }); } catch (e) {}
      if (stale()) {
        await dcCleanupStatus(statusPath, abortPath);
        await dropPass();
        return null;
      }
      if (!job.hidden) dcLinkJobUpdate(job, { state: 'downloading', phase: 'downloading' });
      if (focused() && !job.hidden) {
        job.prepareEverShown = true;
        showDcView('msg');
        dcArchiveCardEnsure(res, lx);
        dcArchiveCardUpdate({ stage: 'connecting', got: 0, total: lx.archiveSize || 0 }, res, lx);
        dcSetFoot(T('dc.archStageDownloading'));
      }
      let spawnDiag = '';
      const prepCmd = isTransfer ? 'tiprepare' : 'gdprepare';
      const prepArgs = isTransfer
        ? [res.xh || lx.xh || '', lx.transferHandle || '', lx.transferKey || '', lx.archivePath, lx.extractDir, lx.archiveExt || 'zip', String(lx.archiveSize || 0), statusPath]
        : [lx.gdriveId || res.gdriveId || '', lx.resourceKey || res.resourceKey || '-', lx.archivePath, lx.extractDir, lx.archiveExt || '', String(lx.archiveSize || 0), statusPath];
      if (passPath) prepArgs.push(passPath);
      if (isTransfer && lx.transferMulti) prepArgs.push('multi');
      dcBuildPyArgs(prepCmd, prepArgs).then((built) => {
        return dcSpawnPython(built.args.slice((built.py.args || []).length));
      }).then((sr) => {
        if (!sr.ok) spawnDiag = 'Không khởi động được tiến trình tải: spawn lỗi' + (sr.code ? ' ' + sr.code : '') + (sr.error ? ': ' + sr.error : '');
        else {
          const note = dcSpawnDiag(sr.data);
          if (note) spawnDiag = 'Tiến trình tải lỗi: ' + note;
        }
      }).catch((e) => { spawnDiag = 'Không khởi động được tiến trình tải: ' + dcErrDetail(e); });
      const started = Date.now();
      let seen = false;
      let lastLoaded = -1;
      let lastLoadedAt = Date.now();
      let stalled = false;
      let lastData = null;
      let lastDiag = null;
      while (true) {
        if (stale() || prep.cancelled || job.prepare !== prep) {
          try { await dcTouchAbort(abortPath); } catch (e) {}
          if (job.prepare === prep) job.prepare = null;
          await dcCleanupStatus(statusPath, abortPath);
          await dropPass();
          if (focused() && !job.hidden && job.prepareEverShown && token === job.attempt && job.cancelled) {
            dcArchiveCardUpdate(lastData || { stage: 'cancelled' }, res, lx, { cancelled: true });
          }
          return null;
        }
        if (!seen && spawnDiag) {
          if (job.prepare === prep) job.prepare = null;
          await dcCleanupStatus(statusPath, abortPath);
          await dropPass();
          dcLinkJobFail(job, spawnDiag, { res, code: 'spawn', errorText: spawnDiag, operation: prepCmd, stage: 'download' });
          if (focused() && !job.hidden) {
            dcArchiveCardUpdate({ stage: 'error', error: spawnDiag, diag: job.diag }, res, lx, { error: true, errorText: spawnDiag, diag: job.diag, link: (res && res.link) || '' });
            dcSetFoot(spawnDiag, true);
          }
          return { ok: false, code: 'spawn', error: spawnDiag, diag: job.diag };
        }
        const rr = await call('file.read', { path: statusPath });
        if (stale() || job.prepare !== prep) continue;
        const txt = rr && typeof rr.content === 'string' ? rr.content.trim() : '';
        if (txt) {
          seen = true;
          let data = null;
          try { data = JSON.parse(txt); } catch (e) {}
          if (data) {
            lastData = data;
            if (data.diag) lastDiag = data.diag;
            const stage = String(data.stage || data.phase || 'downloading');
            const loaded = Number(data.loaded != null ? data.loaded : data.got || 0);
            const total = Number(data.total || 0);
            const pct = Number(data.pct || 0);
            if (stage === 'downloading' || stage === 'download' || (!data.phase && data.state === 'running')) {
              if (loaded !== lastLoaded) {
                lastLoaded = loaded;
                lastLoadedAt = Date.now();
                if (stalled) stalled = false;
              } else if (loaded > 0 && Date.now() - lastLoadedAt > DC_ARCH_STALL_MS) {
                stalled = true;
              }
            } else {
              stalled = false;
              lastLoadedAt = Date.now();
            }
            if (data.state === 'needs_password' || (data.needPassword && data.state !== 'running')) {
              if (job.prepare === prep) job.prepare = null;
              await dcCleanupStatus(statusPath, abortPath);
              await dropPass();
              relSlot();
              if (stale()) return null;
              if (!job.hidden) {
                job.waitingPassword = true;
                dcLinkJobUpdate(job, {
                  state: 'queued', phase: 'extracting',
                  loaded: Math.max(0, loaded), total: Math.max(0, total), pct,
                });
              }
              if (focused() && !job.hidden) dcArchiveCardHide();
              return { ok: false, needPassword: true, badPassword: !!data.badPassword, fileName: data.fileName || '' };
            } else if (data.state === 'running') {
              if (!job.hidden) {
                const phase = (stage === 'extracting' || stage === 'extract' || data.phase === 'extract') ? 'extracting' : 'downloading';
                dcLinkJobUpdate(job, {
                  state: 'downloading', phase,
                  loaded: Math.max(0, loaded), total: Math.max(0, total), pct,
                });
              }
              if (focused() && !job.hidden) {
                dcArchiveCardUpdate(data, res, lx, { stalled: stalled });
                const footStage = dcArchiveStageLabel(data, { stalled: stalled });
                dcSetFoot(footStage);
                dcSetHint(footStage);
              }
            } else if (data.state === 'done') {
              if (job.prepare === prep) job.prepare = null;
              await dcCleanupStatus(statusPath, abortPath);
              await dropPass();
              relSlot();
              if (stale()) return null;
              if (focused() && !job.hidden) {
                dcArchiveCardUpdate(Object.assign({}, data, { pct: 100 }), res, lx, { done: true });
                dcSetFoot(T('dc.readingList'));
              }
              if (!job.hidden) {
                dcLinkJobUpdate(job, {
                  state: 'resolving', phase: 'extracting',
                  loaded: Number(data.size || loaded || 0),
                  total: Number(data.size || total || lx.archiveSize || 0),
                  pct: 100,
                });
              }
              return await dcRelistAfterArchiveForJob(job, res, lx, token);
            } else if (data.state === 'error') {
              if (job.prepare === prep) job.prepare = null;
              await dcCleanupStatus(statusPath, abortPath);
              await dropPass();
              relSlot();
              if (stale()) return null;
              let errMsg = data.error || T('dc.unzipFail');
              if (data.code === 'missing_tool') errMsg = T(dcArchiveMissingToolKey());
              else if (data.code === 'archive_tool_password_required') errMsg = T(dcArchiveNeedPasswordToolKey());
              else if (data.code === 'zip_aes' || data.code === 'zip_aes_unsupported') errMsg = T('dc.zipAesUnsupported');
              errMsg = errMsg + (spawnDiag ? '; ' + spawnDiag : '');
              const isGdRes = !!(res && (res.kind === 'gdrive' || res.gdriveId));
              const rawDiag = data.diag || lastDiag || (isGdRes
                ? dcFallbackDiag(data.code || 'error', errMsg, {
                  operation: prepCmd, stage: data.stage || data.phase || 'download',
                  link: (res && res.link) || '', id: lx.gdriveId || res.gdriveId || '',
                  resourceKey: lx.resourceKey || res.resourceKey || '', type: 'file',
                })
                : null);
              dcLinkJobFail(job, errMsg, {
                res, rawDiag, code: data.code || 'error',
                operation: prepCmd, stage: data.stage || data.phase || 'download',
              });
              if (focused() && !job.hidden) {
                if ($('dcArchiveCard')) {
                  dcArchiveCardUpdate(data, res, lx, { error: true, errorText: errMsg, diag: job.diag, link: (res && res.link) || (job.diag && job.diag.link) || '' });
                  dcSetFoot(errMsg, true);
                } else {
                  dcShowMsg(errMsg, { card: res, diag: job.diag, link: (res && res.link) || (job.diag && job.diag.link) || '' });
                  dcSetFoot(errMsg, true);
                  dcSetHint(errMsg);
                }
              }
              return { ok: false, code: data.code || 'error', error: errMsg, diag: job.diag };
            } else if (data.state === 'cancelled') {
              if (job.prepare === prep) job.prepare = null;
              await dcCleanupStatus(statusPath, abortPath);
              await dropPass();
              relSlot();
              if (!job.cancelled) {
                job.cancelled = true;
                job.state = 'cancelled';
                job.phase = 'cancelled';
                job.error = '';
                job.diag = null;
                try { if (typeof dlMgrUpdate === 'function') dlMgrUpdate(job.id, { state: 'cancelled', phase: 'cancelled', error: '', diag: null }); } catch (e) {}
              }
              if (focused() && !job.hidden) {
                dcArchiveCardUpdate(data, res, lx, { cancelled: true });
                dcSetFoot(T('dc.archStageCancelled'));
                dcSetHint(T('dc.archStageCancelled'));
              }
              return null;
            }
          }
        } else if (seen && lastData && String(lastData.stage || lastData.phase) === 'downloading') {
          const loaded = Number(lastData.loaded != null ? lastData.loaded : lastData.got || 0);
          if (loaded > 0 && Date.now() - lastLoadedAt > DC_ARCH_STALL_MS) {
            stalled = true;
            if (focused() && !job.hidden) {
              dcArchiveCardUpdate(lastData, res, lx, { stalled: true });
              dcSetFoot(T('dc.archStageStalled'), true);
            }
          }
        }
        if (!seen && Date.now() - started > 15000) {
          if (job.prepare === prep) job.prepare = null;
          await dcCleanupStatus(statusPath, abortPath);
          await dropPass();
          relSlot();
          const errMsg = spawnDiag || T('dc.statusMissing');
          dcLinkJobFail(job, errMsg, { res, code: 'status', errorText: errMsg, operation: prepCmd, stage: 'download' });
          if (focused() && !job.hidden) {
            if ($('dcArchiveCard')) {
              dcArchiveCardUpdate({ stage: 'error', error: errMsg, diag: job.diag }, res, lx, { error: true, errorText: errMsg, diag: job.diag, link: (res && res.link) || '' });
              dcSetFoot(errMsg, true);
            } else {
              dcShowMsg(errMsg, { card: res, diag: job.diag, link: (res && res.link) || '' });
              dcSetFoot(errMsg, true);
            }
          }
          return { ok: false, code: 'status', error: errMsg, diag: job.diag };
        }
        await new Promise((r) => setTimeout(r, 450));
      }
    } finally {
      relSlot();
      if (job.prepare === prep) job.prepare = null;
    }
  }
  async function dcLinkJobOpenArchiveAction(job) {
    const act = job && job.archiveAction;
    if (!act) return false;
    try {
      if (act.kind === 'item') {
        setSideTab('ia');
        if (typeof openIaItem === 'function') await openIaItem(act.id, act.file || '', { restore: true });
        return true;
      }
      if (act.kind === 'search') {
        if (typeof iaSearch !== 'undefined' && iaSearch) {
          iaSearch.value = act.link || '';
          if (typeof iaClear !== 'undefined' && iaClear) iaClear.classList.add('show');
        }
        setSideTab('ia');
        if (typeof submitIaSearch === 'function') submitIaSearch();
        return true;
      }
    } catch (e) {}
    return false;
  }
  function dcLinkJobOpen(id) {
    const job = dc.linkJobs.get(String(id || ''));
    if (!job || job.hidden) return false;
    try { if (typeof setSideTab === 'function') setSideTab('dc'); } catch (e) {}
    dc.focusJobId = job.id;
    dc.seq++;
    if (job.state === 'cached' || job.phase === 'ready') {
      if (job.archiveAction) { dcLinkJobOpenArchiveAction(job); return true; }
      if (job.textResult) { dcZipClearPrompt(); dcShowTextResult(job.textResult); return true; }
      if (job.album) {
        if (dc.album && dc.album !== job.album) dcCancelAlbumDownloads(dc.album);
        dcLinkJobRenderAlbum(job, { fromRestore: true, isLink: job.isLink });
        return true;
      }
    }
    if (job.pendingPassword) {
      dcZipClearPrompt();
      if (job.res) dc.res = job.res;
      dcShowZipPrompt(job.pendingPassword);
      return true;
    }
    if (job.state === 'error' && job.diag) {
      dcShowMsg(job.error || T('dc.unknownErr'), job.res ? { card: job.res, diag: job.diag, link: (job.res && job.res.link) || '' } : { diag: job.diag });
      dcSetFoot(job.error || T('dc.unknownErr'), true);
      dcSetHint(job.error || T('dc.unknownErr'));
      return true;
    }
    return false;
  }
  window.__amvDowncodeJobs = {
    list: () => [...dc.linkJobs.values()].map((j) => ({
      id: j.id, norm: j.norm, title: j.title, source: j.source, state: j.state, phase: j.phase,
      error: j.error || '', loaded: Number(j.loaded) || 0, total: Number(j.total) || 0, pct: Number(j.pct) || 0,
    })),
    get: (id) => {
      const j = dc.linkJobs.get(String(id || ''));
      if (!j) return null;
      return { id: j.id, norm: j.norm, title: j.title, source: j.source, state: j.state, phase: j.phase, error: j.error || '' };
    },
    open: dcLinkJobOpen,
    openTask: dcLinkJobOpen,
    cancel: (id) => {
      const j = dc.linkJobs.get(String(id || ''));
      return j ? dcLinkJobCancel(j) : false;
    },
    retry: (id) => {
      const j = dc.linkJobs.get(String(id || ''));
      return j ? dcLinkJobRetry(j) : false;
    },
  };
  function dcSubmitCode() {
    const raw = String(dcCode.value || '').trim();
    const norm = dcNormalizeCode(raw);
    if (!norm) {
      dc.code = '';
      showDcView('msg');
      dcSetFoot(T('dc.codeInvalid'), true);
      dcFootR.textContent = 'Downcode';
      dcShowMsg(T('dc.codeInvalid'));
      return;
    }
    dcCode.value = norm;
    dcClear.classList.toggle('show', true);
    dcOpenCode(norm);
  }
  async function dcOpenCode(raw, opts) {
    const norm = dcNormalizeCode(String(raw || '').trim());
    if (!norm) {
      showDcView('msg'); dcSetFoot(T('dc.codeInvalid'), true); dcShowMsg(T('dc.codeInvalid'));
      return null;
    }
    return dcLinkJobStart(norm, opts || {});
  }
  async function dcRestore(code) {
    const norm = dcNormalizeCode(code);
    if (!norm) return;
    dcCode.value = norm;
    dcClear.classList.toggle('show', true);
    await dcOpenCode(norm, { restore: true });
  }
  function dcZipSetBusy(busy) {
    dc.passBusy = !!busy;
    if (dcPassInput) dcPassInput.disabled = !!busy;
    if (dcPassSubmit) dcPassSubmit.disabled = !!busy;
    if (dcPassCancel) dcPassCancel.disabled = !!busy;
    if (dcPassEye) dcPassEye.disabled = !!busy;
  }
  function dcZipEyeReset() {
    if (dcPassInput) dcPassInput.type = 'password';
    if (dcPassEye) {
      dcPassEye.classList.remove('on');
      dcPassEye.title = T('dc.zipShowPassword');
      dcPassEye.setAttribute('aria-label', T('dc.zipShowPassword'));
    }
  }
  function dcZipClearPrompt() {
    dc.pass = null;
    dc.passBusy = false;
    if (dcPassBox) dcPassBox.hidden = true;
    if (dcPassInput) { dcPassInput.disabled = false; dcPassInput.value = ''; }
    if (dcPassSubmit) dcPassSubmit.disabled = false;
    if (dcPassCancel) dcPassCancel.disabled = false;
    if (dcPassEye) dcPassEye.disabled = false;
    dcZipEyeReset();
    if (dcPassErr) dcPassErr.textContent = '';
    if (dcPassFile) dcPassFile.textContent = '';
  }
  function dcArchiveExtOf(info) {
    const lx = (info && info.lx) || {};
    let e = String((lx && lx.archiveExt) || (info && info.archiveExt) || '').replace(/^\./, '').toLowerCase();
    if (e) return e;
    const nm = String((info && info.fileName) || (lx && lx.title) || '').toLowerCase();
    const m = /\.([a-z0-9]+)\s*$/.exec(nm);
    if (m) return m[1];
    return '';
  }
  function dcArchiveIsZip(info) {
    const e = dcArchiveExtOf(info);
    return !e || e === 'zip';
  }
  function dcZipNeedPasswordText(info) {
    return T(dcArchiveIsZip(info) ? 'dc.zipNeedPassword' : 'dc.archiveNeedPassword');
  }
  function dcZipWrongPasswordText(info) {
    return T(dcArchiveIsZip(info) ? 'dc.zipWrongPassword' : 'dc.archiveWrongPassword');
  }
  function dcZipPasswordRequiredText(info) {
    return T(dcArchiveIsZip(info) ? 'dc.zipPasswordRequired' : 'dc.archivePasswordRequired');
  }
  function dcZipApplyPromptLabels(info) {
    const isZip = dcArchiveIsZip(info);
    const titleKey = isZip ? 'dc.zipPasswordTitle' : 'dc.archivePasswordTitle';
    const phKey = isZip ? 'dc.zipPasswordPlaceholder' : 'dc.archivePasswordPlaceholder';
    if (dcPassTitle) {
      dcPassTitle.setAttribute('data-i18n', titleKey);
      dcPassTitle.textContent = T(titleKey);
    }
    if (dcPassInput) {
      dcPassInput.setAttribute('data-i18n-placeholder', phKey);
      dcPassInput.placeholder = T(phKey);
    }
  }
  function dcZipPromptFileName(info) {
    const lx = (info && info.lx) || {};
    let nm = String((info && info.fileName) || '').trim();
    const aext = dcArchiveExtOf(info);
    if (lx.title) {
      nm = String(lx.title).trim();
      const ext = '.' + (aext || 'zip');
      if (ext && !nm.toLowerCase().endsWith(ext)) nm += ext;
      return nm;
    }
    if (nm && aext && !nm.toLowerCase().endsWith('.' + aext)) nm += '.' + aext;
    return nm || (dcArchiveIsZip(info) ? 'ZIP' : 'Archive');
  }
  function dcShowZipPrompt(info) {
    if (!dcPassBox || !dcPassInput) return;
    dc.pass = info;
    dcZipSetBusy(false);
    dcPassInput.value = '';
    dcZipEyeReset();
    dcZipApplyPromptLabels(info);
    if (dcPassFile) dcPassFile.textContent = dcZipPromptFileName(info);
    if (dcPassErr) dcPassErr.textContent = info.badPassword ? dcZipWrongPasswordText(info) : '';
    dcPassBox.hidden = false;
    showDcView('msg');
    dcShowMsg(dcZipNeedPasswordText(info), { card: info.res });
    dcSetFoot(dcZipNeedPasswordText(info));
    dcFootR.textContent = (info.res && info.res.host) || 'drive.google.com';
    setTimeout(() => {
      try {
        if (dc.pass === info && dcPassInput) {
          dcPassInput.focus();
          if (info.badPassword) dcPassInput.select();
        }
      } catch (e) {}
    }, 30);
  }
  function dcRefreshZipPromptLang() {
    if (!dcPassInput || !dcPassEye) return;
    const showing = dcPassInput.type === 'text';
    const key = showing ? 'dc.zipHidePassword' : 'dc.zipShowPassword';
    dcPassEye.title = T(key);
    dcPassEye.setAttribute('aria-label', T(key));
    if (dc.pass) {
      dcZipApplyPromptLabels(dc.pass);
      if (dcPassErr && dc.pass.badPassword) dcPassErr.textContent = dcZipWrongPasswordText(dc.pass);
      if (dc.view === 'msg') {
        dcShowMsg(dcZipNeedPasswordText(dc.pass), { card: dc.pass.res });
        dcSetFoot(dc.pass.badPassword ? dcZipWrongPasswordText(dc.pass) : dcZipNeedPasswordText(dc.pass), !!dc.pass.badPassword);
        dcFootR.textContent = (dc.pass.res && dc.pass.res.host) || 'drive.google.com';
      }
    }
  }
  function dcCancelGdrivePrepare() {
    const job = dcLinkJobByFocus();
    if (!job || !job.prepare) return;
    job.prepare.cancelled = true;
    try { dcTouchAbort(job.prepare.abortPath).catch(() => {}); } catch (e) {}
  }
  async function dcPrepGdriveArchive(seq, res, lx, password) {
    const j = {
      id: 'recover-' + Date.now().toString(36) + '-' + (++dc.jobSeq),
      norm: dc.code || '', attempt: 1, cancelled: false, hidden: true, dm: false,
      isLink: true, fromRestore: true, state: 'resolving', phase: 'resolving',
      res, lx, album: null, prepare: null, prepareEverShown: false,
    };
    return await dcLinkJobRunPrepare(j, j.attempt, res, lx, { password: password || '' });
  }
  function dcFolderOwnerJobFor(st) {
    if (st && st.ownerJobId) {
      const j = dc.linkJobs.get(String(st.ownerJobId));
      if (j) return j;
    }
    const j = dcLinkJobByFocus();
    if (j && j.folders && j.folders === st) return j;
    return j || null;
  }
  function dcFolderActivateOwner(st) {
    let job = (st && st.ownerJobId) ? dc.linkJobs.get(String(st.ownerJobId)) : null;
    if (!job) job = dcLinkJobByFocus();
    if (job && dc.focusJobId !== job.id) {
      dc.focusJobId = job.id;
      dc.seq++;
      try { if (typeof setSideTab === 'function') setSideTab('dc'); } catch (e) {}
    }
    if (job && st && !job.folders) job.folders = st;
    return job;
  }
  async function dcApplyFolderListing(seq, st, target, res, lx, opts) {
    if (seq !== dc.seq) return;
    opts = opts || {};
    const job = dcFolderOwnerJobFor(st);
    if (lx && lx.ok) dcAdoptGdriveListingType(res, lx, st.norm || dc.code);
    if (res && res.ok) dc.res = res;
    if (!lx || !lx.ok) {
      const msg = dcErrorText(lx, T('dc.readListFail'));
      const isGdRes = !!(res && (res.kind === 'gdrive' || res.gdriveId));
      let rawDiag = lx && lx.diag ? lx.diag : null;
      if (!rawDiag && isGdRes) {
        rawDiag = dcFallbackDiag((lx && lx.code) || 'network', msg, {
          operation: 'gdlist', stage: 'list', link: res.link || '',
          id: res.gdriveId || '', resourceKey: res.resourceKey || '', type: res.gdriveType || 'folder',
        });
      }
      const errDiag = rawDiag ? dcNormalizeDiag(rawDiag, { link: (res && res.link) || '' }) : null;
      dcEnsureDetailsLink(errDiag, res && res.link);
      dcShowMsg(msg, {
        card: res, diag: errDiag, link: (res && res.link) || (errDiag && errDiag.link) || '',
        back: !!(st && Array.isArray(st.stack) && st.stack.length > 1),
      });
      dcSetFoot(msg, true);
      dcSetHint(msg);
      return;
    }
    dcArchiveCardHide();
    await amvWinResolveTempStatusRoot();
    if (seq !== dc.seq) return;
    const album = dcBuildAlbum(res, lx);
    album.code = st.norm || dc.code;
    dc.album = album;
    dc.res = res;
    dc.folders = st;
    dc.code = st.norm || dc.code;
    if (job) {
      job.album = album;
      job.lx = lx;
      job.res = res;
      job.folders = st;
      if ((job.state === 'cached' || job.phase === 'ready') && album.title && job.title !== album.title) {
        job.title = album.title;
        try { if (typeof dlMgrUpdate === 'function') dlMgrUpdate(job.id, { title: album.title }); } catch (e) {}
      }
    }
    dcRenderAlbum();
    if (res.gdriveType === 'folder') {
      dc.autoCache = true;
      dcPump();
    }
    if (album.tracks.length) dcSetFoot(T('dc.selectTrack', { n: album.tracks.length }));
    else if (album.folders && album.folders.length) dcSetFoot(T('dc.folderCount', { n: album.folders.length }));
    else dcSetFoot((album.archives || []).every((a) => String(a.ext || '').toLowerCase() === 'zip') ? T('dc.zipOpenHint') : T('dc.archiveOpenHint'));
    dcSetHint(album.title);
    dcFootR.textContent = res.host || 'drive.google.com';
    dcUpdateButtons();
    if (album.cover) {
      if (album.cover.state === 'ready') dcRenderCover();
      else dcDownloadFile(album, album.cover).catch(() => {});
    }
  }
  async function dcFolderGo(seq, st, target, opts) {
    if (!st || !target) return;
    opts = opts || {};
    const key = dcFolderKey(target.id, target.rk);
    const res = dcFolderResFor(st, target.id, target.rk, target.name);
    const ctx = { fromRestore: !!st.restore, isLink: true, folderNav: true };
    const cached = st.cache && st.cache.get(key);
    if (cached) {
      await dcApplyFolderListing(seq, st, target, res, cached, ctx);
      return;
    }
    showDcView('msg');
    dcShowMsg(T('dc.readingList'), { spin: true, card: res });
    dcSetFoot(T('dc.readingList'));
    dcFootR.textContent = res.host || 'drive.google.com';
    let lx = await dcRunJson('gdlist', [target.id, 'folder', target.rk || '-']);
    if (seq !== dc.seq) return;
    if (lx && lx.ok) {
      if (!st.cache) st.cache = new Map();
      st.cache.set(key, lx);
      const title = String(lx.title || '').trim();
      if (title && !/^google drive$/i.test(title)) target.name = title;
    }
    await dcApplyFolderListing(seq, st, target, res, lx, ctx);
  }
  function dcFolderOpenChild(folder) {
    const st = dc.folders;
    if (!st || !Array.isArray(st.stack) || !st.stack.length || !folder || !folder.id) return;
    dcFolderActivateOwner(st);
    const seq = ++dc.seq;
    dcFolderNavPrepare();
    st.stack.push({ id: String(folder.id), rk: String(folder.resourceKey || ''), name: String(folder.name || folder.id) });
    dcFolderGo(seq, st, st.stack[st.stack.length - 1], { fromChild: true });
  }
  function dcFolderBackNav() {
    const st = dc.folders;
    if (!st || !Array.isArray(st.stack) || st.stack.length <= 1) return;
    dcFolderActivateOwner(st);
    const seq = ++dc.seq;
    dcFolderNavPrepare();
    st.stack.pop();
    dcFolderGo(seq, st, st.stack[st.stack.length - 1], {});
  }
  function dcFolderGoTo(index) {
    const st = dc.folders;
    if (!st || !Array.isArray(st.stack) || index < 0 || index >= st.stack.length - 1) return;
    dcFolderActivateOwner(st);
    const seq = ++dc.seq;
    dcFolderNavPrepare();
    st.stack = st.stack.slice(0, index + 1);
    dcFolderGo(seq, st, st.stack[st.stack.length - 1], {});
  }
  function dcFolderReloadCurrent() {
    const st = dc.folders;
    if (!st || !Array.isArray(st.stack) || !st.stack.length) return;
    dcFolderActivateOwner(st);
    const seq = ++dc.seq;
    dcFolderNavPrepare();
    dcFolderGo(seq, st, st.stack[st.stack.length - 1], {});
  }
  function dcOpenGdriveZip(archive, ctx) {
    if (!archive || (!archive.id && !archive.handle)) return null;
    ctx = ctx || {};
    const norm = ctx.norm || dc.code || '';
    const baseRes = ctx.res || dc.res || {};
    const fromRestore = !!ctx.fromRestore;
    const parentFolders = (dc.folders && Array.isArray(dc.folders.stack) && dc.folders.stack.length) ? dc.folders : null;
    const isTransfer = baseRes.kind === 'transfer' || (dc.album && dc.album.source === 'transfer') || !!(archive.key || archive.transfer);
    if (dc.album) dcCancelAlbumDownloads(dc.album);
    dcZipClearPrompt();
    dc.album = null; dc.res = null; dc.autoCache = false; dc.busy = false; dc.playReq++;
    dc.seq++;
    const job = dcLinkJobNew(norm, { restore: fromRestore });
    job.isLink = true;
    job.folders = parentFolders;
    job.presetZip = { archive, baseRes, norm, fromRestore };
    job.title = archive.path || archive.name || job.title;
    job.source = isTransfer ? 'transfer' : 'gdrive';
    job.url = baseRes.link || job.url;
    job.format = (archive.ext ? String(archive.ext).toUpperCase() : '') || job.format;
    dc.focusJobId = job.id;
    dcLinkJobUpdate(job, {
      title: job.title, source: job.source, url: job.url, format: job.format,
      state: 'resolving', phase: 'resolving', error: '', diag: null, loaded: 0, total: 0, pct: 0,
    });
    const zipRes = dcLinkJobBuildZipRes(job);
    job.res = zipRes;
    dc.res = zipRes;
    showDcView('msg');
    dcShowMsg(T('dc.readingList'), { spin: true, card: zipRes });
    dcSetFoot(T('dc.readingList'));
    dcFootR.textContent = zipRes.host;
    job.runPromise = dcLinkJobRun(job).catch((e) => {
      if (job.cancelled || !dcLinkJobFocused(job)) return;
      const msg = dcErrDetail(e) || T('dc.unknownErr');
      dcLinkJobFail(job, msg, { res: zipRes, code: 'network', operation: 'linkjob', stage: job.phase || 'resolve' });
      dcSetFoot(msg, true); dcSetHint(msg);
      dcShowMsg(msg, { card: zipRes, diag: job.diag, link: zipRes.link || '' });
    });
    return job;
  }
  async function dcSubmitZipPassword() {
    const info = dc.pass;
    if (!info || dc.passBusy) return;
    const job = info.job;
    if (!job) { dcZipClearPrompt(); return; }
    const pwd = dcPassInput ? String(dcPassInput.value || '') : '';
    if (!pwd) {
      if (dcPassErr) dcPassErr.textContent = dcZipPasswordRequiredText(info);
      if (dcPassInput) dcPassInput.focus();
      return;
    }
    if (dcPassErr) dcPassErr.textContent = '';
    dcZipSetBusy(true);
    const token = job.attempt;
    job.password = pwd;
    job.waitingPassword = false;
    job.pendingPassword = null;
    let r = null;
    try {
      r = await dcLinkJobRunPrepare(job, token, info.res, info.lx, Object.assign({}, info, { password: pwd, fromSubmitPassword: true }));
    } catch (e) {
      r = { ok: false, code: 'network', error: dcErrDetail(e) };
    }
    job.password = '';
    if (dcPassInput) dcPassInput.value = '';
    if (job.cancelled || token !== job.attempt) { dcZipSetBusy(false); return; }
    dcZipSetBusy(false);
    if (!r) {
      if (!job.cancelled) {
        dcZipClearPrompt();
        showDcView('msg');
        dcShowMsg(T('dc.zipCancelled'));
        dcSetFoot(T('dc.zipCancelled'));
        dcUpdateButtons();
      }
      return;
    }
    if (r.needPassword) {
      job.waitingPassword = true;
      const info2 = Object.assign({}, info, { badPassword: !!r.badPassword, fileName: r.fileName || info.fileName || '' });
      job.pendingPassword = info2;
      if (dcLinkJobFocused(job)) {
        if (r.badPassword) {
          dc.pass = info2;
          if (dcPassErr) dcPassErr.textContent = dcZipWrongPasswordText(info2);
          showDcView('msg');
          dcShowMsg(dcZipNeedPasswordText(info2), { card: info2.res });
          dcSetFoot(dcZipWrongPasswordText(info2), true);
          setTimeout(() => {
            try {
              if (dc.pass === info2 && dcPassInput) {
                dcPassInput.focus();
                dcPassInput.select();
              }
            } catch (e) {}
          }, 30);
        } else {
          dcShowZipPrompt(info2);
        }
      }
      return;
    }
    if (!r.ok) {
      dcZipClearPrompt();
      if (dcLinkJobFocused(job)) {
        const msg = job.error || dcErrorText(r, T('dc.unzipFail'));
        showDcView('msg');
        dcShowMsg(msg, { card: info.res, diag: job.diag, link: (info.res && info.res.link) || (job.diag && job.diag.link) || '' });
        dcSetFoot(msg, true);
        dcSetHint(msg);
      }
      return;
    }
    const norm = info.norm || job.norm || dc.code;
    if (dcLinkJobFocused(job)) dcZipClearPrompt();
    await dcLinkJobHandleListing(job, token, info.res, r, norm, {
      fromRestore: !!info.fromRestore, isLink: !!info.isLink,
      autoArchive: false, fromSubmitPassword: true,
    });
  }
  function dcCancelZipPassword() {
    if (dc.passBusy) return;
    const had = !!dc.pass;
    const job = dc.pass && dc.pass.job;
    if (job) {
      dcLinkJobCancel(job, { uiMsg: 'zip' });
      return;
    }
    dcCancelGdrivePrepare();
    dcZipClearPrompt();
    if (had) {
      showDcView('msg');
      dcShowMsg(T('dc.zipCancelled'));
      dcSetFoot(T('dc.zipCancelled'));
      dcUpdateButtons();
    }
  }
  function dcFileUrl(path) {
    return 'file://' + String(path || '').split('/').map((s, i) => (i === 0 ? '' : encodeURIComponent(s))).join('/');
  }
  function dcRenderCover() {
    const album = dc.album;
    if (!album || !dcCover) return;
    dcCover.innerHTML = '';
    const ph = document.createElement('span'); ph.className = 'ph'; ph.innerHTML = '&#9835;'; dcCover.appendChild(ph);
    const c = album.cover;
    if (!c) return;
    if (c.state === 'downloading') {
      const s = document.createElement('span'); s.className = 'iaSpin'; s.style.cssText = 'position:absolute;left:50%;top:50%;margin:-7px'; dcCover.appendChild(s);
      return;
    }
    if (c.state !== 'ready') return;
    const img = document.createElement('img');
    img.alt = ''; img.decoding = 'async';
    img.onload = () => { if (ph.parentNode) ph.remove(); };
    img.onerror = () => {
      if (img.dataset.tried) { img.remove(); return; }
      img.dataset.tried = '1';
      const ready = album.tracks.find((t) => t.state === 'ready' && t.localPath);
      if (ready) img.src = '/~art/track?path=' + encodeURIComponent(ready.localPath) + '&type=front&maxSize=200';
      else { c._fallbackWait = true; img.remove(); }
    };
    img.src = dcFileUrl(c.localPath);
    dcCover.appendChild(img);
  }
  function dcUpdateButtons() {
    const has = !!(dc.album && dc.album.tracks.length);
    if (dcPlayAll) dcPlayAll.disabled = !has || dc.busy;
    if (dcAddAll) dcAddAll.disabled = !has || dc.busy;
    if (dcSaveAll) dcSaveAll.disabled = !has || dc.busy;
  }
  function dcFindAlbumForTrack(t) {
    if (!t) return null;
    if (dc.album && dc.album.tracks && dc.album.tracks.includes(t)) return dc.album;
    if (dc.queue && dc.queue.album && dc.queue.album.tracks && dc.queue.album.tracks.includes(t)) return dc.queue.album;
    for (const j of dc.jobs.values()) {
      if (j && j.item === t && j.album) return j.album;
    }
    return null;
  }
  function dcReportTrackStatus(t) {
    if (!t || t.kind === 'cover' || typeof syncStatusReportDowncodeTrack !== 'function') return;
    const alb = dcFindAlbumForTrack(t);
    if (!alb) return;
    if (t._dmPaused) { syncStatusReportDowncodeTrack(alb, Object.assign({}, t, { state: 'paused' })); return; }
    if (t._dmCancelled) { syncStatusReportDowncodeTrack(alb, Object.assign({}, t, { state: 'cancelled' })); return; }
    if (!t.state || t.state === 'idle') {
      const waiting = (alb === dc.album && dc.autoCache)
        || (dc.queue && dc.queue.album === alb)
        || dc.jobs.has(String(alb.xh || '') + ':' + String(t.h || ''));
      if (waiting) syncStatusReportDowncodeTrack(alb, Object.assign({}, t, { state: 'queued' }));
      else syncStatusReportDowncodeTrack(alb, t);
      return;
    }
    syncStatusReportDowncodeTrack(alb, t);
  }
  function dcPublishAlbumQueueStatus(album) {
    if (!album || !album.tracks) return;
    for (const t of album.tracks) dcReportTrackStatus(t);
  }
  function dcCachePathKey(path) {
    const raw = typeof dcNormCachePath === 'function' ? dcNormCachePath(path) : String(path || '');
    return raw.replace(/\|subsong:\d+$/i, '').replace(/\\/g, '/').toLowerCase();
  }
  function dcCachePathPending(path) {
    if (!path || !dcIsDowncodeCachePath(path)) return false;
    const want = dcCachePathKey(path);
    if (!want) return false;
    const albums = [];
    if (dc.album) albums.push(dc.album);
    if (dc.queue && dc.queue.album && dc.queue.album !== dc.album) albums.push(dc.queue.album);
    for (const j of dc.jobs.values()) {
      if (j && j.album && albums.indexOf(j.album) < 0) albums.push(j.album);
    }
    for (const album of albums) {
      for (const t of (album && album.tracks) || []) {
        if (!t || t.kind === 'cover') continue;
        if (dcCachePathKey(t.localPath) !== want) continue;
        const st = t.state || 'idle';
        if (st === 'error' || st === 'ready') return false;
        if (st === 'downloading' || st === 'queued') return true;
        if (dc.jobs.has(String(album.xh || '') + ':' + String(t.h || ''))) return true;
        if (album === dc.album && dc.autoCache) return true;
        if (dc.queue && dc.queue.album === album) return true;
        return false;
      }
    }
    return false;
  }
  function dcPaintTrackPill(t) {
    if (!t || !t.fmEl) return;
    const album = dcFindAlbumForTrack(t);
    const fmtLabel = dcTrackFmt(t) || t.fmt || '';
    if (fmtLabel && t.fmt !== fmtLabel) t.fmt = fmtLabel;
    const subject = Object.assign({}, t, {
      dcXh: t.dcXh != null ? t.dcXh : (album && album.xh != null ? album.xh : undefined),
      dcH: t.h,
      dcKey: t.key || '',
      localPath: t.localPath || '',
      url: t.url || '',
      path: t.name || t.title || t.path || '',
      name: t.name || '',
      format: fmtLabel,
    });
    if (window.__amvSongRow && typeof window.__amvSongRow.paintStatus === 'function') {
      window.__amvSongRow.paintStatus(t.fmEl, subject);
    } else if (typeof syncStatusPaintPill === 'function') {
      syncStatusPaintPill(t.fmEl, subject);
    }
  }
  function dcEnsureDetailsLink(diag, link) {
    if (!diag) return diag;
    if (link) diag.link = String(link);
    return diag;
  }
  function dcSetItemDiag(album, item, rawDiag, code, stage) {
    if (!item) return null;
    const isGd = !!(item.gdrive || (album && (album.source === 'gdrive' || album.gdriveId)));
    if (!isGd && !rawDiag) { item.diag = null; return null; }
    let d = rawDiag ? dcNormalizeDiag(rawDiag, { link: (album && album.link) || '' }) : null;
    if (!d) {
      const id = (item.gdrive && item.gdrive.id) || item.id || (album && album.gdriveId) || '';
      const rk = (item.gdrive && item.gdrive.resourceKey) || (album && album.resourceKey) || '';
      const link = (album && album.link) || dcDriveLinkFor(id, 'file', rk);
      d = dcFallbackDiag(code || 'network', item.err || '', {
        operation: 'gdget', stage: stage || 'download', link, id, resourceKey: rk, type: 'file',
      });
    }
    if (d && !d.link) {
      const id = (item.gdrive && item.gdrive.id) || item.id || (album && album.gdriveId) || '';
      const rk = (item.gdrive && item.gdrive.resourceKey) || (album && album.resourceKey) || '';
      d.link = (album && album.link) || dcDriveLinkFor(id, 'file', rk);
    }
    item.diag = d;
    return d;
  }
  function dcTrackDiagFor(album, t, fallback) {
    if (!t) return null;
    if (t.diag) {
      const d = dcNormalizeDiag(t.diag, { link: (album && album.link) || '' });
      if (!d.link && album && album.link) d.link = String(album.link);
      if (!d.link) {
        const id = (t.gdrive && t.gdrive.id) || t.id || '';
        d.link = dcDriveLinkFor(id, 'file', (t.gdrive && t.gdrive.resourceKey) || '');
      }
      return d;
    }
    if (!fallback) return null;
    const isGd = !!(t.gdrive || (album && (album.source === 'gdrive' || album.gdriveId)));
    if (!isGd) return null;
    const id = (t.gdrive && t.gdrive.id) || t.id || (album && album.gdriveId) || '';
    const rk = (t.gdrive && t.gdrive.resourceKey) || (album && album.resourceKey) || '';
    const link = (album && album.link) || dcDriveLinkFor(id, 'file', rk);
    return dcFallbackDiag('network', t.err || T('dc.dlErrFail'), {
      operation: 'gdget', stage: 'download', link, id, resourceKey: rk, type: 'file',
    });
  }
  function dcUpdateTrackRow(t) {
    if (!t) return;
    dcReportTrackStatus(t);
    if (!t.el) return;
    const el = t.el, fm = t.fmEl, ln = t.lnEl;
    const loading = (t.state === 'downloading' || t.state === 'queued') && !t._dmPaused && !t._dmCancelled;
    el.classList.toggle('aqLoading', loading);
    if (fm) dcPaintTrackPill(t);
    if (ln) {
      ln.textContent = t._dmPaused ? '⏸' : t._dmCancelled ? '✕' : t.state === 'ready' ? '✓' : t.state === 'error' ? '!' : t.state === 'downloading' ? (Math.round((t.progress || 0) * 100) + '%') : t.state === 'queued' ? '…' : '';
    }
    const det = t._detailsBtn;
    if (det) {
      const album = dcFindAlbumForTrack(t) || dc.album;
      let diag = null;
      if (t.state === 'error' && !t._dmPaused && !t._dmCancelled) {
        diag = dcTrackDiagFor(album, t, true);
        if (diag) t.diag = diag;
      }
      det.hidden = !diag;
      det.style.display = diag ? '' : 'none';
      det.classList.toggle('show', !!diag);
    }
  }
  function dcUpdatePlayingMarks() {
    const album = dc.album;
    if (!album) return;
    const cur = (track && state !== 'stopped') ? bufNormPath(String(track.absolutePath || track.path || track.handle || '')) : '';
    for (const t of album.tracks) {
      if (!t.el) continue;
      t.el.classList.toggle('playing', !!cur && bufNormPath(t.localPath) === cur);
    }
  }
  function dcUpdateFootProgress() {
    const q = dc.queue;
    if (!q || q.album !== dc.album) return;
    const t = q.tracks[q.index];
    if (t && t.state === 'downloading') {
      dcSetFoot(T('dc.downloadingPct', { pct: Math.round((t.progress || 0) * 100), title: t.title }));
    }
  }
  function dcPlaylistItem(album, t) {
    if (!album || !t) return null;
    const fmt = dcTrackFmt(t) || '';
    return {
      path: t.localPath || '',
      _displayPath: t.localPath || '',
      _statusUrl: t.localPath || '',
      _remoteUrl: t.key || '',
      title: t.title || t.name || '',
      artist: t.artist || '',
      album: album.title || '',
      duration: t.duration || 0,
      size: t.size || 0,
      format: fmt,
      _source: 'downcode',
      _dcAlbum: album,
      _dcTrack: t,
      _initialReady: t.state === 'ready' && !!t.localPath,
      _downloadLocal: async () => {
        if (t.state === 'ready' && t.localPath) return bufNormPath(t.localPath);
        if (album === dc.album) dc.autoCache = true;
        try { dcReportTrackStatus(t); } catch (e) {}
        const cp = await dcDownloadFile(album, t);
        if (!cp) {
          if (t._dmCancelled) return '';
          if (t._dmPaused) throw new Error('paused');
          throw new Error(t.err || T('dc.dlTrackFail'));
        }
        return bufNormPath(cp);
      },
    };
  }
  function dcFolderBadgeFor(folder, st) {
    if (!folder) return '';
    let n = (typeof folder.count === 'number' && isFinite(folder.count)) ? folder.count : null;
    if (n == null && st && st.cache) {
      const sub = st.cache.get(dcFolderKey(folder.id, folder.resourceKey || ''));
      if (sub && sub.ok) {
        n = dcFoldersFromListing(sub).length + (Array.isArray(sub.nodes) ? sub.nodes.length : 0);
      }
    }
    return n == null ? '' : T('common.items', { n });
  }
  function dcRenderFolderRows(album) {
    if (!dcFolders) return;
    const folders = (album && Array.isArray(album.folders)) ? album.folders : [];
    if (!folders.length) {
      dcFolders.innerHTML = '';
      dcFolders.hidden = true;
      return;
    }
    const q = String(dc.folderQuery || '').trim().toLowerCase();
    const list = q ? folders.filter((f) => String(f.name || '').toLowerCase().indexOf(q) >= 0) : folders;
    dcFolders.hidden = false;
    dcFolders.innerHTML = '';
    if (!list.length) {
      const empty = document.createElement('div');
      empty.className = 'dcFolderEmpty';
      empty.textContent = T('dc.folderSearchEmpty');
      dcFolders.appendChild(empty);
      return;
    }
    const st = dc.folders;
    list.forEach((f) => {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'iaTrk dcTrk dcFolderRow';
      row.dataset.folderId = f.id;
      row.dataset.folderRk = f.resourceKey || '';
      row.title = f.name || f.id;
      row.setAttribute('aria-label', T('dc.folderOpen', { name: f.name || f.id }));
      const idx = document.createElement('span');
      idx.className = 'idx';
      idx.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.8 4.2c0-.7.6-1.2 1.2-1.2h3l1.3 1.5h5.7c.7 0 1.2.6 1.2 1.2v6.1c0 .7-.6 1.2-1.2 1.2H3c-.7 0-1.2-.6-1.2-1.2z" fill="currentColor"/></svg>';
      const tt = document.createElement('div');
      tt.className = 'tt';
      tt.textContent = decodeDisplayText(f.name || f.id);
      const ln = document.createElement('div');
      ln.className = 'ln';
      ln.textContent = '›';
      row.appendChild(idx); row.appendChild(tt);
      const badgeText = dcFolderBadgeFor(f, st);
      if (badgeText) {
        const badge = document.createElement('span');
        badge.className = 'dcFolderBadge';
        badge.textContent = badgeText;
        row.appendChild(badge);
      }
      row.appendChild(ln);
      row.addEventListener('click', (ev) => {
        ev.preventDefault();
        dcFolderOpenChild(f);
      });
      row.addEventListener('dblclick', (ev) => ev.preventDefault());
      dcFolders.appendChild(row);
    });
  }
  function dcRenderFolders(album) {
    const folders = (album && Array.isArray(album.folders)) ? album.folders : [];
    const st = dc.folders;
    const hasNav = !!(st && Array.isArray(st.stack) && st.stack.length);
    if (dcFolderNav) dcFolderNav.hidden = !hasNav;
    if (!hasNav) {
      if (dcFolderTools) dcFolderTools.hidden = true;
      if (dcFolders) { dcFolders.innerHTML = ''; dcFolders.hidden = true; }
      return;
    }
    const cur = st.stack[st.stack.length - 1];
    if (cur && album && album.title && (!cur.name || /^google drive$/i.test(String(cur.name)))) {
      cur.name = String(album.title || '').trim() || cur.name;
    }
    if (dcFolderBack) dcFolderBack.disabled = st.stack.length <= 1;
    if (dcFolderCrumbs) {
      dcFolderCrumbs.innerHTML = '';
      st.stack.forEach((item, i) => {
        if (i > 0) {
          const sep = document.createElement('span');
          sep.className = 'dcFolderCrumbSep';
          sep.textContent = '›';
          sep.setAttribute('aria-hidden', 'true');
          dcFolderCrumbs.appendChild(sep);
        }
        const b = document.createElement('button');
        b.type = 'button';
        const isCur = i === st.stack.length - 1;
        b.className = 'dcFolderCrumb' + (isCur ? ' cur' : '');
        b.dataset.folderIndex = String(i);
        const nm = decodeDisplayText(String(item.name || '').trim() || 'Google Drive');
        b.textContent = nm;
        b.title = nm;
        if (isCur) b.setAttribute('aria-current', 'page');
        else b.addEventListener('click', (ev) => { ev.preventDefault(); dcFolderGoTo(i); });
        if (isCur) {
          const sameFolder = !!(album && String(album.gdriveType || '').toLowerCase() === 'folder'
            && String(album.gdriveId || '') === String(st.stack[i].id || ''));
          if (!sameFolder) {
            b.classList.add('reload');
            b.title = T('dc.folderOpen', { name: nm });
            b.addEventListener('click', (ev) => { ev.preventDefault(); dcFolderReloadCurrent(); });
          }
        }
        dcFolderCrumbs.appendChild(b);
      });
    }
    if (dcFolderTools) dcFolderTools.hidden = !folders.length;
    if (dcFolderSearch) dcFolderSearch.value = dc.folderQuery || '';
    if (dcFolderSearchClear) dcFolderSearchClear.classList.toggle('show', !!String(dc.folderQuery || ''));
    dcRenderFolderRows(album);
  }
  function dcRenderAlbum() {
    const album = dc.album;
    if (!album) return;
    showDcView('item');
    dcLinkCard.innerHTML = '';
    if (dc.res) dcLinkCard.appendChild(dcMakeLinkCard(dc.res));
    dcTitle.textContent = decodeDisplayText(album.title);
    dcTitle.title = decodeDisplayText(album.title);
    const albumFolders = Array.isArray(album.folders) ? album.folders : [];
    const subParts = [];
    if (albumFolders.length) subParts.push(T('dc.folderCount', { n: albumFolders.length }));
    if (album.tracks.length || !albumFolders.length) subParts.push(T('common.tracks', { n: album.tracks.length }));
    if (album.total) subParts.push(fmtSize(album.total));
    const transferTitle = decodeDisplayText(album.transferTitle || '');
    if (transferTitle && transferTitle !== decodeDisplayText(album.title)) subParts.push(transferTitle);
    dcSub.textContent = subParts.filter(Boolean).join(' · ');
    const notes = [album.host, album.note && album.note !== album.host ? album.note : ''].filter(Boolean).join(' · ');
    dcNote.textContent = notes;
    dcNote.title = notes;
    if (dcItemView) {
      dcItemView.classList.toggle('hasTracks', album.tracks.length > 0);
      dcItemView.classList.toggle('hasFolders', albumFolders.length > 0);
    }
    dcRenderCover();
    dcRenderFolders(album);
    if (dcArchives) {
      dcArchives.innerHTML = '';
      const zips = Array.isArray(album.archives) ? album.archives : [];
      dcArchives.hidden = !zips.length;
      zips.forEach((a) => {
        const aext = String(a.ext || dcExt(a.name) || 'zip').replace(/^\./, '').toLowerCase() || 'zip';
        const aextUp = aext.toUpperCase();
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'iaTrk dcTrk dcZipRow';
        row.dataset.zipId = a.id;
        row.dataset.zipExt = aext;
        row.title = aext === 'zip' ? T('dc.zipOpenHint') : T('dc.archiveOpenHint');
        const idx = document.createElement('div'); idx.className = 'idx';
        idx.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 2.5h10v11H3z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M8 2.5v11M5.5 5.5h2M8.5 8h2" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>';
        const tt = document.createElement('div'); tt.className = 'tt';
        tt.textContent = decodeDisplayText(a.path || a.name);
        const fm = document.createElement('span'); fm.className = 'iaFmt';
        const fmLbl = document.createElement('span'); fmLbl.className = 'iaFmtLbl'; fmLbl.textContent = aextUp; fm.appendChild(fmLbl);
        const sz = document.createElement('div'); sz.className = 'sz';
        sz.textContent = a.size ? fmtSize(a.size) : aextUp;
        const ln = document.createElement('div'); ln.className = 'ln'; ln.textContent = '›';
        row.appendChild(idx); row.appendChild(tt); row.appendChild(fm); row.appendChild(sz); row.appendChild(ln);
        row.addEventListener('click', (ev) => {
          ev.preventDefault();
          dcOpenGdriveZip(a);
        });
        row.addEventListener('dblclick', (ev) => ev.preventDefault());
        dcArchives.appendChild(row);
      });
    }
    dcTracks.innerHTML = '';
    dcTracks.hidden = !album.tracks.length;
    album.tracks.forEach((t, i) => {
      const el = document.createElement('div');
      el.className = 'iaTrk dcTrk';
      el.dataset.i = String(i);
      const idx = document.createElement('div'); idx.className = 'idx';
      idx.innerHTML = '<span class="num"></span><span class="playMini"><svg viewBox="0 0 12 12"><path d="M3 1.8v8.4c0 .5.6.8 1 .5l6-4.2a.6.6 0 0 0 0-1L4 1.3c-.4-.3-1 0-1 .5z" fill="currentColor"/></svg></span>';
      idx.querySelector('.num').textContent = String(i + 1);
      const tt = document.createElement('div'); tt.className = 'tt'; tt.textContent = decodeDisplayText(t.title);
      const fmtLabel = dcTrackFmt(t) || '';
      if (fmtLabel) t.fmt = fmtLabel;
      const fm = document.createElement('span'); fm.className = 'iaFmt';
      fm._bufLabel = fmtLabel; fm.dataset.bufLabel = fmtLabel;
      const fill = document.createElement('i'); fill.className = 'bufFill'; fm.appendChild(fill);
      const lbl = document.createElement('span'); lbl.className = 'iaFmtLbl'; lbl.textContent = fmtLabel; fm.appendChild(lbl);
      const sz = document.createElement('div'); sz.className = 'sz'; sz.textContent = fmtSize(t.size);
      const ln = document.createElement('div'); ln.className = 'ln';
      const addb = makeAddBtn();
      addb._onAdd = () => {
        const item = dcPlaylistItem(album, t);
        if (!item) { showToast(T('pl.toast.noItems'), { err: true, ms: 2400 }); return null; }
        return openAddToPlaylist([item], addb);
      };
      const favb = makeFavBtn();
      const favEntry = favEntryFromDcTrack(album, t);
      favb._entry = favEntry;
      paintFavBtn(favb, favEntry.key);
      el._favBtn = favb;
      const detb = document.createElement('button');
      detb.type = 'button';
      detb.className = 'dcRowDetailsBtn';
      detb.dataset.dcDetails = '1';
      detb.setAttribute('data-i18n', 'dc.detailsBtn');
      detb.setAttribute('data-i18n-title', 'dc.detailsBtn');
      detb.textContent = T('dc.detailsBtn');
      detb.title = T('dc.detailsBtn');
      detb.hidden = true;
      detb.style.display = 'none';
      detb.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const diag = dcTrackDiagFor(album, t, true);
        if (!diag) return;
        t.diag = diag;
        dcOpenDetails(diag, { link: diag.link || (album && album.link) || '' });
      });
      t._detailsBtn = detb;
      el.appendChild(idx); el.appendChild(tt); el.appendChild(fm); el.appendChild(sz); el.appendChild(ln); el.appendChild(detb); el.appendChild(addb); el.appendChild(favb);
      t.el = el; t.fmEl = fm; t.lnEl = ln;
      el.title = decodeDisplayText(t.path);
      el.addEventListener('click', (ev) => {
        ev.preventDefault();
        if (ev.target.closest('.playMini')) return;
        dcPlayAlbumIndex(album, i);
      });
      idx.querySelector('.playMini').addEventListener('click', (ev) => { ev.stopPropagation(); dcPlayAlbumIndex(album, i); });
      idx.querySelector('.playMini').addEventListener('dblclick', (ev) => ev.stopPropagation());
      el.addEventListener('dblclick', (ev) => ev.preventDefault());
      dcTracks.appendChild(el);
      dcUpdateTrackRow(t);
    });
    dcUpdatePlayingMarks();
    dcUpdateButtons();
    updateDcFavMarks();
    if (typeof localMatchHydrateDowncodeAlbum === 'function') {
      try { localMatchHydrateDowncodeAlbum(album).catch(() => {}); } catch (e) {}
    }
  }
  async function dcFileReady(path) {
    if (!path) return false;
    try {
      const r = await call('file.getInfo', { path });
      return !!(r && r.exists && r.size > 0);
    } catch (e) { return false; }
  }
  async function dcCleanupStatus(statusPath, abortPath) {
    try { await call('file.delete', { path: statusPath, moveToTrash: false }); } catch (e) {}
    try { await call('file.delete', { path: statusPath + '.tmp', moveToTrash: false }); } catch (e) {}
    try { await call('file.delete', { path: statusPath + '.pass', moveToTrash: false }); } catch (e) {}
    try { await call('file.delete', { path: statusPath + '.pause', moveToTrash: false }); } catch (e) {}
    try { await call('file.delete', { path: abortPath, moveToTrash: false }); } catch (e) {}
  }
  function dcAfterItemReady(album, item) {
    if (item && item.state === 'ready' && item.localPath && !item._localMatch && typeof localMatchRecordDowncodeSource === 'function') {
      try { Promise.resolve(localMatchRecordDowncodeSource(album, item, item.localPath)).catch(() => {}); } catch (e) {}
    }
    if (item && item.kind === 'cover') {
      if (album === dc.album) dcRenderCover();
      return;
    }
    if (album === dc.album) {
      dcUpdateTrackRow(item);
      dcUpdatePlayingMarks();
      dcUpdateFootProgress();
      if (album.cover && album.cover._fallbackWait) {
        album.cover._fallbackWait = false;
        dcRenderCover();
      }
    }
    dcPump();
  }
  function dcTransferXh(album) { return String((album && album.xh) || ''); }
  function dcTransferStreamActive(album) {
    const xh = dcTransferXh(album);
    if (!xh || !dc.streamWatch) return false;
    for (const w of dc.streamWatch.values()) {
      if (w && !w.stopped && w.album && dcTransferXh(w.album) === xh) return true;
    }
    return false;
  }
  function dcTransferQ(album) {
    const xh = dcTransferXh(album);
    let q = dc.transferQueue.get(xh);
    if (!q) { q = { active: false, owner: null, waiters: [] }; dc.transferQueue.set(xh, q); }
    return q;
  }
  function dcTransferPause(album) {
    dc.transferPending.add(dcTransferXh(album));
  }
  function dcTransferEndPending(album) {
    if (!album) return;
    dc.transferPending.delete(dcTransferXh(album));
    dcTransferDrain(album);
  }
  function dcTransferDrain(album) {
    if (!album) return;
    const xh = dcTransferXh(album);
    const q = dc.transferQueue.get(xh);
    if (!q) return;
    while (!q.active && !dc.transferPending.has(xh) && !dcTransferStreamActive(album) && q.waiters.length) {
      const w = q.waiters.shift();
      if (!w || w.cancelled) continue;
      if (dc.transferWait.get(w.key) !== w) continue;
      dc.transferWait.delete(w.key);
      q.active = true;
      q.owner = w;
      w.resolve(() => {
        if (!q.active || q.owner !== w) return;
        q.active = false;
        q.owner = null;
        dcTransferDrain(album);
      });
    }
  }
  function dcTransferCancelWaiters(album) {
    if (!album) return;
    const xh = dcTransferXh(album);
    const q = dc.transferQueue.get(xh);
    if (!q) return;
    const keep = [];
    for (const w of q.waiters) {
      if (w && w.album === album && !w.cancelled) {
        w.cancelled = true;
        if (dc.transferWait.get(w.key) === w) dc.transferWait.delete(w.key);
        if (w.item && w.item.state === 'queued') w.item.state = 'idle';
        w.resolve(null);
      } else if (w) keep.push(w);
    }
    q.waiters = keep;
  }
  function dcTransferAcquire(album, item, opts) {
    const key = dcTransferXh(album) + ':' + item.h;
    const had = dc.transferWait.get(key);
    if (had) return had;
    const q = dcTransferQ(album);
    const entry = { album, item, key, opts: opts || null, cancelled: false };
    entry.gate = new Promise((resolve) => { entry.resolve = resolve; });
    entry.promise = entry.gate;
    dc.transferWait.set(key, entry);
    q.waiters.push(entry);
    if (item.state !== 'downloading' && item.state !== 'ready') {
      item.state = 'queued';
      if (album === dc.album) {
        dcUpdateTrackRow(item);
        if (item.kind === 'cover') dcRenderCover();
      }
    }
    dcTransferDrain(album);
    return entry;
  }
  function dcWaitItemResume(item) {
    return new Promise((resolve) => {
      const tick = () => {
        if (!item || !item._dmPaused || item._dmCancelled) { resolve(); return; }
        setTimeout(tick, 80);
      };
      setTimeout(tick, 80);
    });
  }
  function dcDownloadFile(album, item, opts) {
    if (!album || !item || !item.h || !item.localPath) return Promise.resolve(null);
    if (item.state === 'ready') return Promise.resolve(item.localPath);
    const jk = String(album.xh || '') + ':' + String(item.h || '');
    if (!dc.pending) dc.pending = new Map();
    const ex = dc.pending.get(jk);
    if (ex) {
      if (opts && opts.priority) {
        ex.priority = true;
        if (ex.opts) ex.opts.priority = true;
        if (typeof dlSchedBoostPriority === 'function') { try { dlSchedBoostPriority('dc:' + jk); } catch (e) {} }
      }
      return ex.promise;
    }
    const task = { album, item, key: jk, priority: !!(opts && opts.priority), opts: Object.assign({}, opts || {}) };
    if (task.priority) task.opts.priority = true;
    task.promise = (async () => {
      while (true) {
        if (item.state === 'ready') return item.localPath;
        if (item._dmCancelled) return null;
        if (item._dmPaused) {
          if (item.state === 'downloading' || item.state === 'queued') item.state = 'idle';
          try { dcReportTrackStatus(item); } catch (e) {}
          await dcWaitItemResume(item);
          if (item._dmCancelled) return null;
          continue;
        }
        let cp = null;
        try {
          cp = await dcDownloadFileOnce(album, item, Object.assign({}, task.opts, { priority: task.priority }));
        } catch (e) {
          cp = null;
          if (item.state !== 'error') { item.state = 'error'; item.err = T('dc.dlErrDetail', { err: dcErrDetail(e) }); dcSetItemDiag(album, item, null, 'network', 'download'); }
        }
        if (cp) return cp;
        if (item.state === 'ready') return item.localPath;
        if (item._dmPaused) continue;
        if (item._dmCancelled) return null;
        return null;
      }
    })().finally(() => {
      if (dc.pending && dc.pending.get(jk) === task) dc.pending.delete(jk);
    });
    dc.pending.set(jk, task);
    return task.promise;
  }
  async function dcDownloadFileOnce(album, item, opts) {
    await amvWinResolveTempStatusRoot();
    if (!album || !item || !item.h || !item.localPath) return null;
    if (item.state === 'ready') return Promise.resolve(item.localPath);
    if ((item._dmPaused || item._dmCancelled) && !(opts && opts.dmForce)) return Promise.resolve(null);
    if (await dcFileReady(item.localPath)) {
      item.state = 'ready';
      item.progress = 1;
      item.err = '';
      item.diag = null;
      dcReportTrackStatus(item);
      dcAfterItemReady(album, item);
      return item.localPath;
    }
    if (item.kind !== 'cover' && typeof localMatchResolveDowncode === 'function') {
      try {
        const lmHit = await localMatchResolveDowncode(album, item);
        if (lmHit && lmHit.path) {
          if (typeof localMatchApplyDowncodeHit === 'function') localMatchApplyDowncodeHit(album, item, lmHit);
          else { item.localPath = lmHit.path; item.state = 'ready'; item.progress = 1; item.err = ''; item._localMatch = true; }
          dcAfterItemReady(album, item);
          return item.localPath;
        }
      } catch (e) {}
    }
    if (typeof dlMgrRegisterDc === 'function') { try { dlMgrRegisterDc(album, item, item._dmJob || null); } catch (e) {} }
    if (album.source !== 'transfer') return dcDownloadFileDirect(album, item, opts);
    if (!item.gdrive && !item.key) return Promise.resolve(null);
    const jk = dcTransferXh(album) + ':' + item.h;
    const ex = dc.jobs.get(jk);
    if (ex && !ex.cancelled) return ex.promise;
    const waitHit = dc.transferWait.get(jk);
    if (waitHit) return waitHit.promise;
    const gen = album._dcCancelGen || 0;
    const entry = dcTransferAcquire(album, item, opts);
    const finalP = entry.gate.then((release) => {
      if (!release) return null;
      if ((album._dcCancelGen || 0) !== gen) { release(); return null; }
      let job = null;
      let p;
      try {
        p = dcDownloadFileDirect(album, item, opts);
        job = dc.jobs.get(jk) || null;
      } catch (e) {
        release();
        throw e;
      }
      return Promise.resolve(p).then((cp) => {
        release();
        if (cp === null && job && job.preempted && !(opts && opts.cancel) && (album._dcCancelGen || 0) === gen) {
          return dcDownloadFileOnce(album, item, opts);
        }
        return cp;
      }, (e) => {
        release();
        throw e;
      });
    });
    entry.promise = finalP;
    return finalP;
  }
  async function dcDownloadFileDirect(album, item, opts, rootTried) {
    if (!album || !item || !item.h || !item.localPath) return Promise.resolve(null);
    if ((item._dmPaused || item._dmCancelled) && !(opts && opts.dmForce)) return Promise.resolve(null);
    if (typeof dlMgrRegisterDc === 'function') { try { dlMgrRegisterDc(album, item, item._dmJob || null); } catch (e) {} }
    if (typeof amvMusicCacheIsPaused === 'function' && amvMusicCacheIsPaused()) {
      return new Promise((resolve) => {
        const iv = setInterval(() => {
          if (typeof amvMusicCacheIsPaused === 'function' && amvMusicCacheIsPaused()) return;
          clearInterval(iv);
          resolve(dcDownloadFileDirect(album, item, opts, rootTried));
        }, 120);
      });
    }
    if (amvIsWindowsPlatform() && !_amvWinStatusRoot && !rootTried) {
      return amvWinResolveTempStatusRoot().then(() => dcDownloadFileDirect(album, item, opts, true));
    }
    if (item.state === 'ready') return Promise.resolve(item.localPath);
    try { if (typeof amvMusicCacheReady !== 'undefined') await amvMusicCacheReady; } catch (e) {}
    if (/%[A-Za-z_]+%/.test(String(item.localPath || ''))) {
      const cacheRoot = amvDcCacheRoot();
      if (cacheRoot && !/%[A-Za-z_]+%/.test(cacheRoot)) {
        const norm = String(item.localPath).replace(/\\/g, '/');
        const cut = norm.toLowerCase().lastIndexOf('/downcode/');
        if (cut >= 0) item.localPath = amvJoinPath(cacheRoot, norm.slice(cut + '/downcode/'.length));
        else {
          const pm = norm.match(/^%(?:profile|TEMP)%\/amv-downcode-cache\/(.*)$/i);
          if (pm) item.localPath = amvJoinPath(cacheRoot, pm[1]);
        }
      }
    }
    const twKey = album.xh + ':' + item.h;
    const tw = dc.streamWatch && dc.streamWatch.get(twKey);
    if (tw && !tw.stopped) {
      return new Promise((resolve) => {
        const t0 = Date.now();
        const iv = setInterval(() => {
          if (tw.stopped) {
            clearInterval(iv);
            if (item.state === 'ready') resolve(item.localPath);
            else dcDownloadFile(album, item, opts).then(resolve).catch(() => resolve(null));
          } else if (Date.now() - t0 > 600000) {
            clearInterval(iv);
            resolve(null);
          }
        }, 300);
      });
    }
    if (item.gdrive) {
      if (item.gdrive.mode === 'zip') { /* range fetch from archive */ }
      else if (item.gdrive.mode === 'file') {
        if (!(item.gdrive.id || album.gdriveId)) return Promise.resolve(null);
      } else return Promise.resolve(null);
    } else if (!item.key) return Promise.resolve(null);
    const jk = album.xh + ':' + item.h;
    let existing = dc.jobs.get(jk);
    if (existing) {
      if (existing.cancelled || existing.paused) {
        return existing.promise.then(() => {
          if (item._dmPaused || item._dmCancelled) return null;
          if (item.state === 'ready') return item.localPath;
          return dcDownloadFileDirect(album, item, opts);
        });
      }
      return existing.promise;
    }
    if (item.state !== 'downloading' && item.state !== 'ready') {
      item.state = 'queued';
      if (typeof dlMgrRegisterDc === 'function') { try { dlMgrRegisterDc(album, item, null); } catch (e) {} }
      dcReportTrackStatus(item);
      if (album === dc.album) {
        dcUpdateTrackRow(item);
        if (item.kind === 'cover') dcRenderCover();
      }
    }
    let schedRelease = null;
    try {
      schedRelease = await dlSchedAcquire('dc:' + jk, { kind: 'downcode', priority: !!(opts && opts.priority) });
    } catch (e) { schedRelease = null; }
    if (!schedRelease) {
      if (item.state === 'queued') item.state = 'idle';
      try { dcReportTrackStatus(item); } catch (e) {}
      if (album === dc.album) { dcUpdateTrackRow(item); if (item.kind === 'cover') dcRenderCover(); }
      return null;
    }
    let slotReleased = false;
    const relSlot = () => { if (!slotReleased) { slotReleased = true; try { schedRelease(); } catch (e) {} } };
    if ((item._dmPaused || item._dmCancelled) && !(opts && opts.dmForce)) { relSlot(); return null; }
    if (item.state === 'ready') { relSlot(); return item.localPath; }
    existing = dc.jobs.get(jk);
    if (existing) { relSlot(); return existing.promise; }
    const tok = album.xh + '-' + item.h + '-' + (++dc.jobSeq) + '-' + Date.now().toString(36);
    const statusRoot = amvDcStatusRoot();
    const statusPath = amvJoinPath(statusRoot, tok + '.status');
    const abortPath = statusPath + '.abort';
    const job = { album, item, key: jk, statusPath, abortPath, outPath: item.localPath, cancelled: false, promise: null };
    item.state = 'downloading'; item.progress = 0; item.err = ''; item.diag = null;
    dcReportTrackStatus(item);
    if (album === dc.album) {
      dcUpdateTrackRow(item);
      if (item.kind === 'cover') dcRenderCover();
      dcUpdateFootProgress();
    }
    dc.jobs.set(jk, job);
    item._dmJob = job;
    if (typeof dlMgrRegisterDc === 'function') { try { dlMgrRegisterDc(album, item, job); } catch (e) {} }
    job.promise = (async () => {
      try {
      try {
        if (await dcFileReady(item.localPath)) {
          item.state = 'ready'; item.progress = 1; item.err = ''; item.diag = null;
          item._dmPaused = false; item._dmCancelled = false;
          if (dc.jobs.get(jk) === job) dc.jobs.delete(jk);
          await dcCleanupStatus(statusPath, abortPath);
          dcReportTrackStatus(item);
          if (typeof dlMgrMarkDcDone === 'function') { try { dlMgrMarkDcDone(album, item); } catch (e) {} }
          dcAfterItemReady(album, item);
          return item.localPath;
        }
        let jobArgs = null;
        if (item.gdrive) {
          if (item.gdrive.mode === 'zip') {
            jobArgs = ['gdget', 'zip', album.gdriveId, album.resourceKey || '-', String(album.archiveSize || 0), String(item.gdrive.offset || 0), String(item.gdrive.compSize || 0), String(item.size || 0), String(item.gdrive.method || 0), String(item.gdrive.crc || 0), item.localPath, statusPath];
          } else {
            const fid = item.gdrive.id || album.gdriveId;
            const rk = (item.gdrive.resourceKey !== undefined && item.gdrive.resourceKey !== null) ? item.gdrive.resourceKey : (album.resourceKey || '');
            jobArgs = ['gdget', 'file', fid, rk || '-', item.localPath, statusPath, String(item.size || 0)];
          }
        } else {
          jobArgs = ['get', album.xh, item.h, item.key, item.localPath, statusPath, String(item.size || '')];
        }
        try { await call('file.mkdir', { path: statusRoot }); } catch (e) {}
        let spawnDiag = '';
        dcBuildPyArgs(jobArgs[0], jobArgs.slice(1)).then((built) => dcSpawnPython(built.args.slice((built.py.args || []).length))).then((sr) => {
          if (!sr.ok) {
            spawnDiag = 'Không khởi động được tiến trình tải: spawn lỗi' + (sr.code ? ' ' + sr.code : '') + (sr.error ? ': ' + sr.error : '');
          } else {
            const note = dcSpawnDiag(sr.data);
            if (note) spawnDiag = 'Tiến trình tải lỗi: ' + note;
          }
        }).catch((e) => {
          spawnDiag = 'Không khởi động được tiến trình tải: ' + dcErrDetail(e);
        });
        const started = Date.now();
        let seen = false;
        while (true) {
          if (job.paused) {
            let sawPaused = false;
            try {
              await call('file.mkdir', { path: statusRoot });
              await call('file.write', { path: statusPath + '.pause', content: '' });
            } catch (e) {}
            for (let i = 0; i < 10; i++) {
              const rr = await call('file.read', { path: statusPath });
              const tt = rr && typeof rr.content === 'string' ? rr.content.trim() : '';
              if (tt) {
                try {
                  const pd = JSON.parse(tt);
                  if (pd && (pd.state === 'paused' || pd.state === 'cancelled' || pd.state === 'done' || pd.state === 'error')) { sawPaused = true; break; }
                } catch (e) {}
              }
              await new Promise((res) => setTimeout(res, 80));
            }
            if (dc.jobs.get(jk) === job) dc.jobs.delete(jk);
            if (sawPaused) {
              await dcCleanupStatus(statusPath, abortPath);
            } else {
              // Keep the .pause signal + also raise .abort so a slow/blocked Python child exits and keeps its .part.
              try { await dcTouchAbort(abortPath); } catch (e) {}
            }
            if (item.state === 'downloading') item.state = 'idle';
            if (album === dc.album) {
              dcUpdateTrackRow(item);
              if (item.kind === 'cover') dcRenderCover();
              dcUpdateFootProgress();
            }
            dcPump();
            return null;
          }
          if (job.cancelled) {
            let sawCancel = false;
            for (let i = 0; i < 8; i++) {
              const rr = await call('file.read', { path: statusPath });
              const tt = rr && typeof rr.content === 'string' ? rr.content.trim() : '';
              if (tt && tt.indexOf('cancelled') >= 0) { sawCancel = true; break; }
              await new Promise((res) => setTimeout(res, 100));
            }
            if (dc.jobs.get(jk) === job) dc.jobs.delete(jk);
            if (sawCancel || !item.gdrive) {
              await dcCleanupStatus(statusPath, abortPath);
            } else {
              try { await call('file.delete', { path: statusPath, moveToTrash: false }); } catch (e) {}
            }
            if (item.state === 'downloading') item.state = 'idle';
            if (album === dc.album) {
              dcUpdateTrackRow(item);
              if (item.kind === 'cover') dcRenderCover();
            }
            dcPump();
            return null;
          }
          if (!seen && spawnDiag) { item.state = 'error'; item.err = spawnDiag; break; }
          const r = await call('file.read', { path: statusPath });
          const txt = r && typeof r.content === 'string' ? r.content.trim() : '';
          if (txt) {
            seen = true;
            let data = null;
            try { data = JSON.parse(txt); } catch (e) {}
            if (data) {
              if (data.state === 'running') {
                const total = Number(data.total || item.size || 0);
                item.progress = total > 0 ? Math.min(0.99, Number(data.got || 0) / total) : 0;
                dcReportTrackStatus(item);
                if (album === dc.album) {
                  dcUpdateTrackRow(item);
                  if (item.kind === 'cover') dcRenderCover();
                  dcUpdateFootProgress();
                }
              } else if (data.state === 'done') {
                const sz = Number(data.size || 0);
                if (sz > 0 || await dcFileReady(item.localPath)) {
                  item.state = 'ready'; item.progress = 1; item.err = ''; item.diag = null;
                  item._dmPaused = false; item._dmCancelled = false;
                  if (dc.jobs.get(jk) === job) dc.jobs.delete(jk);
                  await dcCleanupStatus(statusPath, abortPath);
                  dcReportTrackStatus(item);
                  if (typeof dlMgrMarkDcDone === 'function') { try { dlMgrMarkDcDone(album, item); } catch (e) {} }
                  dcAfterItemReady(album, item);
                  return item.localPath;
                }
                item.state = 'error'; item.err = T('dc.dlErrEmpty');
                break;
              } else if (data.state === 'error') {
                item.state = 'error'; item.err = (data.error || T('dc.dlErrFail')) + (spawnDiag ? '; ' + spawnDiag : '');
                dcSetItemDiag(album, item, data.diag || null, data.code || 'network', data.stage || data.phase || 'download');
                break;
              } else if (data.state === 'paused') {
                if (dc.jobs.get(jk) === job) dc.jobs.delete(jk);
                await dcCleanupStatus(statusPath, abortPath);
                if (item.state === 'downloading') item.state = 'idle';
                if (album === dc.album) {
                  dcUpdateTrackRow(item);
                  if (item.kind === 'cover') dcRenderCover();
                }
                dcPump();
                return null;
              } else if (data.state === 'cancelled') {
                if (dc.jobs.get(jk) === job) dc.jobs.delete(jk);
                await dcCleanupStatus(statusPath, abortPath);
                if (item.state === 'downloading') item.state = 'idle';
                if (album === dc.album) {
                  dcUpdateTrackRow(item);
                  if (item.kind === 'cover') dcRenderCover();
                }
                dcPump();
                return null;
              }
            }
          }
          if (!seen && Date.now() - started > 15000) {
            item.state = 'error';
            item.err = spawnDiag || T('dc.statusMissing');
            break;
          }
          if (Date.now() - started > 1800000) { item.state = 'error'; item.err = T('dc.dlErrLong'); break; }
          await new Promise((res) => setTimeout(res, 150));
        }
      } catch (e) {
        item.state = 'error'; item.err = T('dc.dlErrDetail', { err: dcErrDetail(e) });
        dcSetItemDiag(album, item, null, 'network', 'download');
      }
      if (dc.jobs.get(jk) === job) dc.jobs.delete(jk);
      await dcCleanupStatus(statusPath, abortPath);
      dcReportTrackStatus(item);
      if (item.state === 'error' && typeof dlMgrMarkDcError === 'function') { try { dlMgrMarkDcError(album, item, item.err); } catch (e) {} }
      if (album === dc.album) {
        dcUpdateTrackRow(item);
        if (item.kind === 'cover') dcRenderCover();
        dcUpdateFootProgress();
      }
      dcPump();
      return null;
      } finally {
        relSlot();
      }
    })();
    return job.promise;
  }
  function dcCancelAlbumDownloads(album) {
    if (!album) return;
    album._dcCancelGen = (album._dcCancelGen || 0) + 1;
    dcTransferCancelWaiters(album);
    const keepPath = (track && state !== 'stopped') ? bufNormPath(String(track.absolutePath || track.path || track.handle || '')) : '';
    for (const job of [...dc.jobs.values()]) {
      if (!job || job.album !== album) continue;
      if (job.outPath && keepPath && bufNormPath(job.outPath) === keepPath) continue;
      job.cancelled = true;
      if (job.item && job.item.state === 'downloading') job.item.state = 'idle';
      dcTouchAbort(job.abortPath).catch(() => {});
    }
    if (album === dc.album) {
      for (const t of album.tracks) dcUpdateTrackRow(t);
      dcRenderCover();
    }
  }
  // NB-108: Download Manager pause/resume/cancel helpers for Downcode / G-Drive / transfer.it.
  function dcTouchPause(job) {
    if (!job || !job.statusPath) return Promise.resolve();
    return Promise.resolve(call('file.mkdir', { path: amvDcStatusRoot() })).then(() => call('file.write', { path: job.statusPath + '.pause', content: '' })).catch(() => {});
  }
  function dcFindDmItem(key) {
    const jk = String(key || '');
    try {
      if (dc._dmRefs && dc._dmRefs.has(jk)) {
        const ref = dc._dmRefs.get(jk);
        if (ref && ref.album && ref.item) return ref;
      }
    } catch (e) {}
    const parts = jk.split(':');
    const xh = parts[0] || '';
    const h = parts.slice(1).join(':');
    const albums = [];
    if (dc.album) albums.push(dc.album);
    if (dc.queue && dc.queue.album && dc.queue.album !== dc.album) albums.push(dc.queue.album);
    for (const alb of albums) {
      if (!alb || String(alb.xh || '') !== xh) continue;
      for (const t of alb.tracks || []) if (String(t.h || '') === h) return { album: alb, item: t };
    }
    for (const job of dc.jobs.values()) {
      if (job && job.album && job.item && (String(job.album.xh || '') + ':' + String(job.item.h || '')) === jk) return { album: job.album, item: job.item };
    }
    return null;
  }
  function dcPauseTask(album, item) {
    if (!album || !item) return false;
    item._dmPaused = true;
    item._dmCancelled = false;
    const jk = String(album.xh || '') + ':' + String(item.h || '');
    if (typeof dlSchedCancelWait === 'function') { try { dlSchedCancelWait('dc:' + jk); } catch (e) {} }
    for (const job of dc.jobs.values()) {
      if (!job || job.album !== album || job.item !== item) continue;
      job.paused = true;
      dcTouchPause(job).catch(() => {});
    }
    if (item.state === 'queued') item.state = 'idle';
    const tw = dc.streamWatch && dc.streamWatch.get(jk);
    if (tw && !tw.stopped) {
      tw.stopped = true;
      if (tw.timer) clearInterval(tw.timer);
      try { dc.streamWatch.delete(jk); } catch (e) {}
      if (tw.streamId && typeof strCancel === 'function') { try { strCancel(tw.streamId, true).catch(() => {}); } catch (e) {} }
      if (item.state === 'downloading') item.state = 'idle';
    }
    const waiter = dc.transferWait && dc.transferWait.get(jk);
    if (waiter && !waiter.cancelled) {
      waiter.cancelled = true;
      try { dc.transferWait.delete(jk); } catch (e) {}
      if (typeof waiter.resolve === 'function') { try { waiter.resolve(null); } catch (e) {} }
      if (item.state === 'queued') item.state = 'idle';
    }
    dcReportTrackStatus(item);
    if (album === dc.album) { dcUpdateTrackRow(item); dcUpdateFootProgress(); }
    dcPump();
    return true;
  }
  function dcResumeTask(album, item) {
    if (!album || !item) return false;
    item._dmPaused = false;
    item._dmCancelled = false;
    if (item.state !== 'ready') { item.state = 'queued'; item.err = ''; item.diag = null; }
    dcReportTrackStatus(item);
    if (album === dc.album) { dcUpdateTrackRow(item); dcUpdateFootProgress(); }
    try { dcDownloadFile(album, item, { dmForce: true }).catch(() => {}); } catch (e) {}
    dcPump();
    return true;
  }
  function dcCancelTask(album, item) {
    if (!album || !item) return false;
    item._dmPaused = false;
    item._dmCancelled = true;
    const jk = String(album.xh || '') + ':' + String(item.h || '');
    if (typeof dlSchedCancelWait === 'function') { try { dlSchedCancelWait('dc:' + jk); } catch (e) {} }
    for (const job of [...dc.jobs.values()]) {
      if (!job || job.album !== album || job.item !== item) continue;
      job.paused = false;
      job.cancelled = true;
      if (job.abortPath) { try { dcTouchAbort(job.abortPath).catch(() => {}); } catch (e) {} }
      if (dc.jobs.get(jk) === job) dc.jobs.delete(jk);
    }
    const tw = dc.streamWatch && dc.streamWatch.get(jk);
    if (tw && !tw.stopped) {
      tw.stopped = true;
      if (tw.timer) clearInterval(tw.timer);
      try { dc.streamWatch.delete(jk); } catch (e) {}
      if (tw.streamId && typeof strCancel === 'function') { try { strCancel(tw.streamId, true).catch(() => {}); } catch (e) {} }
    }
    const waiter = dc.transferWait && dc.transferWait.get(jk);
    if (waiter && !waiter.cancelled) {
      waiter.cancelled = true;
      try { dc.transferWait.delete(jk); } catch (e) {}
      if (typeof waiter.resolve === 'function') { try { waiter.resolve(null); } catch (e) {} }
    }
    if (item.state === 'downloading' || item.state === 'queued') item.state = 'idle';
    dcReportTrackStatus(item);
    if (album === dc.album) { dcUpdateTrackRow(item); dcUpdateFootProgress(); }
    dcPump();
    return true;
  }
  function dcRetryTask(album, item) {
    if (!album || !item) return false;
    item._dmPaused = false;
    item._dmCancelled = false;
    item.state = 'queued';
    item.progress = 0;
    item.err = '';
    item.diag = null;
    const jk = String(album.xh || '') + ':' + String(item.h || '');
    dcReportTrackStatus(item);
    if (album === dc.album) { dcUpdateTrackRow(item); dcUpdateFootProgress(); }
    const old = dc.pending && dc.pending.get(jk);
    const start = () => {
      if (item._dmPaused || item._dmCancelled || item.state === 'ready') return;
      dcDownloadFile(album, item, { dmForce: true }).catch(() => {});
    };
    if (old && old.promise && typeof old.promise.then === 'function') {
      old.promise.then(start, start);
    } else start();
    dcPump();
    return true;
  }
  function dcPauseByKey(key) { const hit = dcFindDmItem(key); return hit ? dcPauseTask(hit.album, hit.item) : false; }
  function dcResumeByKey(key) { const hit = dcFindDmItem(key); return hit ? dcResumeTask(hit.album, hit.item) : false; }
  function dcCancelByKey(key) { const hit = dcFindDmItem(key); return hit ? dcCancelTask(hit.album, hit.item) : false; }
  function dcRetryByKey(key) { const hit = dcFindDmItem(key); return hit ? dcRetryTask(hit.album, hit.item) : false; }
  function dcAbortByKey(key) { return dcCancelByKey(key); }
  function dcCacheOrder(album) {
    const n = album.tracks.length;
    const idx = (dc.queue && dc.queue.album === album) ? dc.queue.index : -1;
    const out = [];
    if (idx >= 0 && idx < n) {
      for (let k = 1; k < n; k++) out.push(album.tracks[(idx + k) % n]);
      out.push(album.tracks[idx]);
    } else {
      for (let i = 0; i < n; i++) out.push(album.tracks[i]);
    }
    return out;
  }
  function dcPump() {
    const album = dc.album;
    if (dc.poolDepth) return;
    if (!album || !dc.autoCache) return;
    for (const t of dcCacheOrder(album)) {
      if (!t || t.state === 'ready' || t.state === 'downloading' || t.state === 'queued' || t.state === 'error') continue;
      if (t._dmPaused || t._dmCancelled) continue;
      const _jk = String(album.xh || '') + ':' + String(t.h || '');
      if (typeof dlMgrIsDcPaused === 'function' && dlMgrIsDcPaused(_jk)) continue;
      if (dc.jobs.has(_jk)) continue;
      if (dc.pending && dc.pending.has(_jk)) continue;
      dcDownloadFile(album, t).catch(() => {});
    }
  }
  async function ensureDcPlaylist(name) {
    const all = await call('playlist.getAll');
    const lists = all && Array.isArray(all.playlists) ? all.playlists : [];
    const found = lists.find((x) => x && x.name === name && !x.isAutoplaylist && !x.isLocked);
    if (found) return found.guid;
    const c = await call('playlist.create', { name });
    return c && c.guid ? c.guid : '';
  }
  function dcAlbumSig(album) {
    return 'dc:' + String(album && (album.xh || album.gdriveId || album.title) || '');
  }
  async function dcResolveTrackPath(album, t, reqId, overridePath) {
    if (album && album.source === 'transfer' && amvTransferStreamProxyOn()) {
      if (overridePath) return overridePath;
      if (t.localPath && await bufValidateFile(t.localPath, t.size || 0, false)) return bufNormPath(t.localPath);
      if (t.localPath) return bufNormPath(t.localPath);
      return '';
    }
    if (!amvStreamBufferOn()) {
      // Direct Downcode download only: ready cache file, otherwise this track's own Downcode cache path
      // (never a proxy URL, never the Drive/album link).
      if (overridePath && !isStrPath(overridePath) && !isBufPath(overridePath)) return bufNormPath(overridePath);
      if (t.localPath && await dcFileReady(t.localPath)) return bufNormPath(t.localPath);
      // keep the row (album order / index) with the track's own Downcode cache path
      if (t.localPath) return bufNormPath(t.localPath);
      return '';
    }
    if (overridePath) return overridePath;
    if (t.state === 'ready' && t.localPath && await dcFileReady(t.localPath)) return bufNormPath(t.localPath);
    if (typeof strOpenStream === 'function' && typeof strBuildDescDc === 'function') {
      try {
        const hit = await strOpenStream(await strBuildDescDc(album, t), t.key || album.link || '', { title: t.title, artist: t.artist, album: album.title, size: t.size }, reqId);
        if (hit && hit.mode === 'cache') return bufNormPath(hit.path);
        if (hit && hit.mode === 'stream') return hit.url;
      } catch (e) {}
    }
    if (t.localPath) return bufNormPath(t.localPath);
    if (t.key && /^https?:\/\//i.test(String(t.key))) return String(t.key);
    return '';
  }
  async function dcBuildNowPlayingPaths(album, reqId, overrides) {
    const ov = overrides || {};
    const paths = [];
    for (let i = 0; i < (album.tracks || []).length; i++) {
      paths.push(await dcResolveTrackPath(album, album.tracks[i], reqId, ov[i]));
    }
    return paths;
  }
  async function dcPlayLocalFile(cp, album, playIndex) {
    const idx = typeof playIndex === 'number' ? playIndex : 0;
    if (album && album.tracks && album.tracks.length) {
      const overrides = {};
      overrides[idx] = bufNormPath(cp);
      const paths = await dcBuildNowPlayingPaths(album, dc.playReq, overrides);
      if (paths.filter(Boolean).length) return nowPlayingActivate(dcAlbumSig(album), paths, idx);
    }
    return nowPlayingActivate('dc:single:' + bufNormPath(cp), [bufNormPath(cp)], 0);
  }
  function dcQueueActive() {
    const q = dc.queue;
    if (!q || !q.album || !track) return false;
    const it = q.album.tracks[q.index];
    if (!it) return false;
    const cur = String(track.absolutePath || track.path || track.handle || '');
    if (!cur) return false;
    return bufNormPath(cur) === bufNormPath(it.localPath);
  }
  function dcTrackStreamWatch(album, item, stream) {
    const key = album.xh + ':' + item.h;
    const prev = dc.streamWatch.get(key);
    if (prev && prev.timer) clearInterval(prev.timer);
    item.state = 'downloading';
    if (!(item.progress > 0)) item.progress = 0;
    item.err = '';
    const watch = { album, item, streamId: stream.id, cachePath: stream.cachePath || item.localPath, timer: 0, stopped: false };
    if (typeof dlMgrRegisterDc === 'function') { try { dlMgrRegisterDc(album, item, null); } catch (e) {} }
    const tick = async () => {
      if (watch.stopped || item._dmPaused || item._dmCancelled) return;
      const st = await strStatus(stream.id, true);
      if (watch.stopped) return;
      if (!st || !st.ok) return;
      const total = Number(st.total || item.size || 0);
      if (total > 0) item.progress = st.complete ? 1 : Math.min(0.99, Number(st.buffered || 0) / total);
      if (typeof syncStatusReportDowncodeTrack === 'function') syncStatusReportDowncodeTrack(album, item);
      if (album === dc.album) { dcUpdateTrackRow(item); dcUpdateFootProgress(); }
      if (st.error && !st.complete) {
        watch.stopped = true; clearInterval(watch.timer); dc.streamWatch.delete(key);
        item.state = 'error'; item.err = T('dc.dlErrDetail', { err: st.error });
        if (typeof dlMgrMarkDcError === 'function') { try { dlMgrMarkDcError(album, item, item.err); } catch (e) {} }
        if (album === dc.album) { dcUpdateTrackRow(item); dcUpdateFootProgress(); }
        dcTransferEndPending(album);
        return;
      }
      if (st.complete) {
        watch.stopped = true; clearInterval(watch.timer); dc.streamWatch.delete(key);
        const cp = watch.cachePath || item.localPath;
        try {
          const gi = cp ? await call('file.getInfo', { path: cp }) : null;
          const exp = Number(item.size || 0);
          if (gi && gi.exists && gi.size > 0 && (!exp || gi.size === exp)) {
            item.state = 'ready'; item.progress = 1; item.err = ''; item.diag = null;
            if (typeof dlMgrMarkDcDone === 'function') { try { dlMgrMarkDcDone(album, item); } catch (e) {} }
            dcTransferEndPending(album);
            dcAfterItemReady(album, item);
            return;
          }
        } catch (e) {}
        item.state = 'error'; item.err = T('dc.dlErrEmpty');
        if (typeof dlMgrMarkDcError === 'function') { try { dlMgrMarkDcError(album, item, item.err); } catch (e) {} }
        if (album === dc.album) { dcUpdateTrackRow(item); dcUpdateFootProgress(); }
        dcTransferEndPending(album);
      }
    };
    watch.timer = setInterval(() => { tick().catch(() => {}); }, 500);
    dc.streamWatch.set(key, watch);
    if (album === dc.album) { dcUpdateTrackRow(item); dcUpdateFootProgress(); }
    tick().catch(() => {});
  }
  async function dcPlayAlbumIndex(album, index, opts) {
    if (typeof amvFadeBeforeManualChange === 'function') await amvFadeBeforeManualChange();
    if (!album || !album.tracks || !album.tracks[index]) return false;
    if (!opts || !opts.fromQueue) {
      if (album === dc.album) dc.autoCache = true;
    }
    if (!dc.queue || dc.queue.album !== album) dc.queue = { album, tracks: album.tracks, index };
    dc.queue.index = index;
    dcPublishAlbumQueueStatus(album);
    // NB-74: Downcode album becomes the Now Playing queue (panel only).
    try {
      if ((!opts || !opts.fromQueue) && window.__amvNowPlaying && typeof window.__amvNowPlaying.adoptQueue === 'function') {
        const npItems = (album.tracks || []).map((x) => ({
          path: x.localPath || x.path || '', local: x.localPath || '', localPath: x.localPath || '', url: '',
          title: x.title || x.name || '', artist: x.artist || album.artist || '', album: album.title || album.name || '',
          duration: x.duration || 0, format: x.fmt || dcTrackFmt(x) || '',
          dcXh: album.xh, dcH: x.h, dcKey: x.key || '',
        }));
        window.__amvNowPlaying.adoptQueue(npItems, index, { title: album.title || album.name || 'Downcode' });
      }
    } catch (e) {}
    const t = album.tracks[index];
    const req = ++dc.playReq;
    if (album === dc.album) {
      dcSetFoot(T('dc.preparing', { title: t.title }));
      dcUpdateTrackRow(t);
    }
    let localDirect = '';
    if (t && t.localPath) {
      let cacheReady = false;
      try { cacheReady = await dcFileReady(t.localPath); } catch (e) { cacheReady = false; }
      if (!cacheReady && t.kind !== 'cover' && typeof localMatchResolveDowncode === 'function') {
        try {
          const lmHit = await localMatchResolveDowncode(album, t);
          if (lmHit && lmHit.path) {
            if (typeof localMatchApplyDowncodeHit === 'function') localMatchApplyDowncodeHit(album, t, lmHit);
            else { t.localPath = lmHit.path; t.state = 'ready'; t.progress = 1; t.err = ''; }
            localDirect = lmHit.path;
          }
        } catch (e) {}
      }
    }
    if (req !== dc.playReq) return false;
    let transferGate = false;
    if (!localDirect && album && album.source === 'transfer' && amvTransferStreamProxyOn()) {
      transferGate = true;
      dcTransferPause(album);
      for (const [wk, w] of [...dc.streamWatch.entries()]) {
        if (!w || w.stopped || w.album !== album || w.item === t) continue;
        w.stopped = true;
        if (w.timer) clearInterval(w.timer);
        dc.streamWatch.delete(wk);
        if (w.streamId) { try { await strCancel(w.streamId, true); } catch (e) {} }
        if (w.item && w.item.state === 'downloading') w.item.state = 'idle';
        if (album === dc.album && w.item) dcUpdateTrackRow(w.item);
      }
      const pre = [];
      for (const j of [...dc.jobs.values()]) {
        if (!j || j.album !== album || j.cancelled) continue;
        j.preempted = true;
        j.cancelled = true;
        if (j.item && j.item.state === 'downloading') j.item.state = 'idle';
        try { await dcTouchAbort(j.abortPath); } catch (e) {}
        pre.push(j);
      }
      for (const j of pre) { try { await j.promise; } catch (e) {} }
      if (pre.length) await new Promise((res) => setTimeout(res, 80));
    }
    const endTransferGate = () => { if (transferGate) { transferGate = false; dcTransferEndPending(album); } };
    let cp = localDirect || null;
    let dcStream = null;
    if (!localDirect && typeof strOpenStream === 'function' && typeof strBuildDescDc === 'function') {
      try {
        dcStream = await strOpenStream(await strBuildDescDc(album, t), t.key || album.link || '', { title: t.title, artist: t.artist, album: album.title, size: t.size }, req);
      } catch (e) { dcStream = null; }
    }
    if (req !== dc.playReq) { endTransferGate(); return false; }
    if (dcStream && dcStream.mode === 'stream') {
      let okStream = false;
      try {
        const overrides = {};
        overrides[index] = dcStream.url;
        const paths = await dcBuildNowPlayingPaths(album, req, overrides);
        if (!paths[index]) paths[index] = dcStream.url;
        okStream = await nowPlayingActivate(dcAlbumSig(album), paths, index);
      } catch (e) { okStream = false; }
      if (req !== dc.playReq) { endTransferGate(); return false; }
      if (dcStream.transfer) {
        if (okStream) {
          dcTrackStreamWatch(album, t, dcStream);
          endTransferGate();
          if (album === dc.album) { dcSetFoot(T('dc.playingNow', { title: t.title })); dcPump(); }
          dcUpdatePlayingMarks();
          return true;
        }
        try { await strCancel(dcStream.id, true); } catch (e) {}
        t.state = 'idle'; t.progress = 0; t.err = '';
        dcStream = null;
        endTransferGate();
      } else {
        endTransferGate();
        if (!okStream) {
          if (album === dc.album) dcSetFoot(T('dc.streamFail'), true);
          return false;
        }
        if (album === dc.album) { dcSetFoot(T('dc.playingNow', { title: t.title })); dcPump(); }
        dcUpdatePlayingMarks();
        return true;
      }
    }
    endTransferGate();
    if (dcStream && dcStream.mode === 'cache') {
      cp = dcStream.path;
      if (t.state !== 'ready') { t.state = 'ready'; t.progress = 1; t.err = ''; if (album === dc.album) { dcUpdateTrackRow(t); dcUpdateFootProgress(); } }
    }
    if (!cp) cp = await dcDownloadFile(album, t, { priority: true });
    if (req !== dc.playReq) return false;
    if (!cp) {
      if (album === dc.album) {
        dcSetFoot(T('dc.dlFail', { what: (t.err || t.title) }), true);
        dcUpdateTrackRow(t);
      }
      if (typeof showToast === 'function') showToast(T('dc.dlFail', { what: (t.err || t.title) }), { err: true });
      return false;
    }
    if (dc.queue && dc.queue.album === album) dc.queue.index = index;
    const ok = await dcPlayLocalFile(cp, album, index);
    if (req !== dc.playReq) return false;
    if (!ok) {
      if (album === dc.album) dcSetFoot(T('dc.fileFail'), true);
      if (typeof showToast === 'function') showToast(T('dc.fileFail'), { err: true });
      return false;
    }
    if (album === dc.album) {
      dcSetFoot(T('dc.playingNow', { title: t.title }));
      dcPump();
    }
    dcUpdatePlayingMarks();
    return true;
  }
  async function dcStep(dir) {
    const q = dc.queue;
    if (!q) return false;
    const j = q.index + dir;
    if (j < 0 || j >= q.album.tracks.length) return false;
    return await dcPlayAlbumIndex(q.album, j, { fromQueue: true });
  }
  function dcPoolDownload(album, items, onProgress) {
    return new Promise((resolve) => {
      const list = (items || []).filter(Boolean);
      const results = new Map();
      const total = list.length;
      if (!total) { resolve(results); return; }
      dc.poolDepth = (dc.poolDepth || 0) + 1;
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        dc.poolDepth = Math.max(0, (dc.poolDepth || 1) - 1);
        if (!dc.poolDepth) { try { dcPump(); } catch (e) {} }
        resolve(results);
      };
      let done = 0;
      for (const item of list) {
        dcDownloadFile(album, item).then((cp) => {
          results.set(item, cp);
          done++;
          if (onProgress) { try { onProgress(done, total, item, cp); } catch (e) {} }
          if (done >= total) finish();
        }).catch(() => {
          results.set(item, null);
          done++;
          if (onProgress) { try { onProgress(done, total, item, null); } catch (e) {} }
          if (done >= total) finish();
        });
      }
    });
  }
  async function dcAddAllToPlaylist() {
    const album = dc.album;
    if (!album || dc.busy) return;
    dc.busy = true; dc.autoCache = true;
    dcUpdateButtons();
    dcAddAll.textContent = T('dc.adding');
    try {
      dcSetFoot(T('dc.addLoadingTracks', { n: album.tracks.length }));
      const res = await dcPoolDownload(album, album.tracks, (done, total) => {
        if (album !== dc.album) return;
        dcAddAll.textContent = T('dc.addProgress', { done: done, total: total });
        dcSetFoot(T('dc.addProgressFoot', { done: done, total: total }));
      });
      const paths = [];
      for (const t of album.tracks) {
        const cp = res.get(t) || (t.state === 'ready' ? t.localPath : null);
        if (cp) paths.push(bufNormPath(cp));
      }
      if (!paths.length) {
        dcSetFoot(T('dc.addNoTracks'), true);
        if (typeof showToast === 'function') showToast(T('dc.addNoTracks'), { err: true });
        return;
      }
      const guid = await ensureDcPlaylist(DC_ADD_PL_NAME);
      if (!guid) {
        dcSetFoot(T('dc.addCreateFail', { name: DC_ADD_PL_NAME }), true);
        if (typeof showToast === 'function') showToast(T('dc.addCreateFail', { name: DC_ADD_PL_NAME }), { err: true });
        return;
      }
      const before = (await readPlaylistPaths(guid)).length;
      const r = await call('playlist.addPaths', { playlistGuid: guid, paths });
      const after = (await readPlaylistPaths(guid)).length;
      const added = after > before ? after - before : (r && r.addedCount ? r.addedCount : 0);
      if (!added) {
        dcSetFoot(T('dc.addNone'), true);
        if (typeof showToast === 'function') showToast(T('dc.addNone'), { err: true });
        return;
      }
      const msg = T('dc.added', { n: added, name: DC_ADD_PL_NAME });
      dcSetFoot(msg);
      if (typeof showToast === 'function') showToast(msg, { ms: 2600 });
      dcAddAll.textContent = T('dc.addedDone');
    } catch (e) {
      dcSetFoot(T('dc.addError'), true);
      if (typeof showToast === 'function') showToast(T('dc.addError'), { err: true });
    } finally {
      dc.busy = false;
      dcUpdateButtons();
      setTimeout(() => {
        if (album === dc.album) dcAddAll.textContent = T('ia.addAll');
      }, 1500);
    }
  }
  async function dcSaveAllToDisk() {
    const album = dc.album;
    if (!album || dc.busy) return;
    dc.busy = true; dc.autoCache = true;
    dcUpdateButtons();
    dcSaveAll.textContent = T('dc.saveBusy');
    try {
      const items = [];
      if (album.cover) items.push(album.cover);
      for (const t of album.tracks) items.push(t);
      dcSetFoot(T('dc.savePreparing'));
      const res = await dcPoolDownload(album, items, (done, total) => {
        if (album !== dc.album) return;
        dcSaveAll.textContent = T('dc.saveProgress', { done: done, total: total });
        dcSetFoot(T('dc.saveProgressFoot', { done: done, total: total }));
      });
      const albumDir = safeFsName(album.title, 'Downcode');
      const pairs = [];
      const saveEntries = [];
      for (const t of album.tracks) {
        const cp = res.get(t) || (t.state === 'ready' ? t.localPath : null);
        if (cp) {
          const name = dcSafeName(t.name, 'track');
          pairs.push(bufNormPath(cp), name);
          saveEntries.push({ track: t, fileName: name });
        }
      }
      if (album.cover) {
        const cp = res.get(album.cover) || (album.cover.state === 'ready' ? album.cover.localPath : null);
        if (cp) pairs.push(bufNormPath(cp), dcSafeName(album.cover.name, 'cover.jpg'));
      }
      if (!pairs.length) {
        dcSetFoot(T('dc.saveNoFiles'), true);
        return;
      }
      dcSetFoot(T('dc.saveBusy'));
      if (amvIsWindowsPlatform()) {
        await dcSaveCopyPy(albumDir, pairs);
      } else {
        const script = [
          'album="$1"; shift',
          'base="$HOME/Music/Downcode"; dir="$base/$album"',
          'mkdir -p "$dir" || exit 1',
          'while [ "$#" -ge 2 ]; do',
          '  src="$1"; name="$2"; shift 2',
          '  cp -f "$src" "$dir/$name.part" && mv -f "$dir/$name.part" "$dir/$name" || exit 2',
          'done',
        ].join('\n');
        const spawnP = call('shell.spawn', { executable: '/bin/sh', args: ['-c', script, 'amvdcsave', albumDir].concat(pairs), waitForExitMs: 0 });
        let spawnFailed = false;
        spawnP.then((sr) => { if (!sr) spawnFailed = true; }, () => { spawnFailed = true; });
        const names = [];
        for (let i = 1; i < pairs.length; i += 2) names.push(String(pairs[i] || ''));
        const deadline = Date.now() + 120000;
        while (Date.now() < deadline) {
          if (spawnFailed) break;
          let allOk = true;
          for (const name of names) {
            try {
              const inf = await call('file.getInfo', { path: '~/Music/Downcode/' + albumDir + '/' + name });
              if (!inf || inf.exists === false || !(Number(inf.size) > 0)) { allOk = false; break; }
            } catch (e) { allOk = false; break; }
          }
          if (allOk) break;
          await new Promise((r) => setTimeout(r, 100));
        }
        try { await spawnP; } catch (e) {}
      }
      const first = pairs[1];
      const full = '~/Music/Downcode/' + albumDir + '/' + first;
      const info = await call('file.getInfo', { path: full });
      if (info && info.exists && info.size > 0) {
        if (typeof localMatchRecordDowncodeSaved === 'function') {
          try { await localMatchRecordDowncodeSaved(album, albumDir, saveEntries); } catch (e) {}
        }
        const msg = T('dc.savedTo', { dir: albumDir });
        dcSetFoot(msg);
        if (typeof showToast === 'function') {
          showToast(msg, { ms: 7000, actionLabel: T('dl.showInFinder'), action: () => { call('gf/shell.showFile', { path: full }); } });
        }
        dcSaveAll.textContent = T('dc.savedDone');
      } else {
        dcSetFoot(T('dc.saveFail'), true);
        if (typeof showToast === 'function') showToast(T('dc.saveFail'), { err: true });
      }
    } catch (e) {
      dcSetFoot(T('dc.saveError'), true);
      if (typeof showToast === 'function') showToast(T('dc.saveError'), { err: true });
    } finally {
      dc.busy = false;
      dcUpdateButtons();
      setTimeout(() => {
        if (album === dc.album) dcSaveAll.textContent = T('dc.downloadAll');
      }, 1500);
    }
  }

  dcCode.addEventListener('input', () => { dcFormatInput(); });
  dcCode.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') { ev.preventDefault(); dcSubmitCode(); dcCode.blur(); }
    else if (ev.key === 'Escape') { dcCode.value = ''; dcClear.classList.remove('show'); dcCode.blur(); }
    ev.stopPropagation();
  });
  dcCode.addEventListener('paste', () => setTimeout(dcFormatInput, 0));
  dcClear.addEventListener('click', () => { dcCode.value = ''; dcClear.classList.remove('show'); dcCode.focus(); });
  dcSubmit.addEventListener('click', () => dcSubmitCode());
  if (dcPassSubmit) dcPassSubmit.addEventListener('click', () => { dcSubmitZipPassword(); });
  if (dcPassCancel) dcPassCancel.addEventListener('click', () => { dcCancelZipPassword(); });
  if (dcPassEye) dcPassEye.addEventListener('click', () => {
    if (!dcPassInput || dc.passBusy) return;
    const show = dcPassInput.type === 'password';
    dcPassInput.type = show ? 'text' : 'password';
    dcPassEye.classList.toggle('on', show);
    const key = show ? 'dc.zipHidePassword' : 'dc.zipShowPassword';
    dcPassEye.title = T(key);
    dcPassEye.setAttribute('aria-label', T(key));
    try { dcPassInput.focus(); } catch (e) {}
  });
  if (dcPassInput) dcPassInput.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      ev.stopPropagation();
      dcSubmitZipPassword();
    } else if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      if (!dc.passBusy) dcCancelZipPassword();
    }
    ev.stopPropagation();
  });
  document.addEventListener('amv-lang-change', () => {
    try { dcRefreshZipPromptLang(); } catch (e) {}
    try { if (dc.view === 'item' && dc.album) dcRenderAlbum(); } catch (e) {}
  });
  if (dcFolderBack) dcFolderBack.addEventListener('click', (ev) => { ev.preventDefault(); dcFolderBackNav(); });
  if (dcFolderSearch) dcFolderSearch.addEventListener('input', () => {
    dc.folderQuery = String(dcFolderSearch.value || '');
    if (dcFolderSearchClear) dcFolderSearchClear.classList.toggle('show', !!dc.folderQuery);
    dcRenderFolderRows(dc.album);
  });
  if (dcFolderSearchClear) dcFolderSearchClear.addEventListener('click', (ev) => {
    ev.preventDefault();
    dc.folderQuery = '';
    if (dcFolderSearch) { dcFolderSearch.value = ''; dcFolderSearch.focus(); }
    dcFolderSearchClear.classList.remove('show');
    dcRenderFolderRows(dc.album);
  });
  dcPlayAll.addEventListener('click', () => { if (dc.album) dcPlayAlbumIndex(dc.album, 0); });
  dcAddAll.addEventListener('click', (ev) => {
    ev.preventDefault(); ev.stopPropagation();
    const album = dc.album;
    if (!album || dc.busy || !album.tracks.length) return;
    const items = album.tracks.slice().map((t) => dcPlaylistItem(album, t)).filter(Boolean);
    if (!items.length) { showToast(T('dc.dlNoTracks'), { err: true }); return; }
    openAddToPlaylist(items, dcAddAll);
  });
  dcSaveAll.addEventListener('click', () => { dcSaveAllToDisk(); });

  on('playback:trackChanged', () => setTimeout(() => { try { dcUpdatePlayingMarks(); } catch (e) {} }, 120));
  on('playback:stopped', (e) => {
    if (!e || e.reason !== 'eof') return;
    if (window.__amvUserQueue && window.__amvUserQueue.count() > 0) return;
    const q = dc.queue;
    if (!q || !dcQueueActive()) return;
    const qi = q.index;
    if (qi >= q.album.tracks.length - 1) return;
    setTimeout(() => {
      if (state !== 'stopped') return;
      if (dc.queue !== q || q.index !== qi) return;
      dcPlayAlbumIndex(q.album, qi + 1, { fromQueue: true });
    }, 60);
  });

  dcRenderRecent();
  dcUpdateButtons();
  if (ia.tab === 'dc') showDcView('home');


  // ==== Album images (Archive.org metadata.files) + slideshow modal ====
  const iaImgsBtn = $('iaImgsBtn'), iaImgsThumb = $('iaImgsThumb'), iaImgsLbl = $('iaImgsLbl');
  const iaGallery = $('iaGallery'), galCount = $('galCount'), galCap = $('galCap'), galStrip = $('galStrip');
  const galImgs = [$('galImgA'), $('galImgB')];
  const gal = { list: [], idx: 0, open: false, cur: 0, seq: 0, albumId: '' };
  const IA_IMG_EXT = /\.(jpe?g|png|webp|gif)$/i;
  const IA_PHOTO_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="9" cy="10" r="1.8" fill="currentColor"/><path d="M5 17l5-5 3.5 3.5 2.5-2.5L20 17" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';

  function iaIsThumbDup(f) {
    const base = String(f.name || '').split('/').pop();
    return /^__ia_thumb\./i.test(base) || /_thumb\.[a-z0-9]+$/i.test(base) || /_itemimage\.[a-z0-9]+$/i.test(base)
      || ['JPEG Thumb', 'Item Tile', 'Thumbnail'].includes(f.format) || /\.thumbs\//i.test(f.name || '');
  }
  function iaImageCaption(name) {
    let s = String(name || '').split('/').pop().replace(IA_IMG_EXT, '');
    s = s.replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
    return s || String(name || '');
  }
  function iaImageKindRank(name) {
    const b = String(name || '').split('/').pop().toLowerCase();
    if (/(^|[^a-z])(front|cover|folder|jacket|bia|bìa)([^a-z]|$)/.test(b) && !/back/.test(b)) return 0;
    if (/back|rear|tray/.test(b)) return 2;
    if (/(^|[^a-z])(cd|disc|disk|label)([^a-z]|$)/.test(b)) return 3;
    if (/booklet|book|inside|inlay|insert|scan|page/.test(b)) return 4;
    return 1;
  }
  function iaNatCmp(a, b) {
    return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
  }
  function iaCollectImages(id, files) {
    const all = (files || []).filter((f) => f && f.name && IA_IMG_EXT.test(f.name)
      && !/spectrogram/i.test(f.name) && f.format !== 'Spectrogram');
    let real = all.filter((f) => !iaIsThumbDup(f));
    // Archive.org generates a small waveform PNG (derivative) per audio track: not an album photo.
    const photos = real.filter((f) => !(f.source === 'derivative' && f.format === 'PNG'));
    if (photos.length) real = photos;
    else if (real.length && all.some((f) => /^__ia_thumb\.jpe?g$/i.test(String(f.name).split('/').pop()))) real = [];
    if (!real.length) {
      const tile = all.find((f) => /^__ia_thumb\.jpe?g$/i.test(String(f.name).split('/').pop()));
      if (tile) real = [tile];
    }
    const seen = new Set();
    const list = [];
    for (const f of real) {
      if (seen.has(f.name)) continue;
      seen.add(f.name);
      list.push({ name: f.name, url: iaFileUrl(id, f.name), caption: iaImageCaption(f.name), size: parseInt(f.size, 10) || 0, rank: iaImageKindRank(f.name) });
    }
    list.sort((a, b) => (a.rank - b.rank) || iaNatCmp(a.name, b.name));
    // No explicit front/cover name: lead with the largest image (usually the cover scan).
    if (list.length > 1 && !list.some((x) => x.rank === 0)) {
      let big = 0;
      for (let i = 1; i < list.length; i++) if (list[i].size > list[big].size) big = i;
      if (big > 0) list.unshift(list.splice(big, 1)[0]);
    }
    return list.map((x) => ({ name: x.name, url: x.url, caption: x.caption }));
  }

  async function galImageSrc(url) {
    try {
      const d = await iaCoverDataUrl(url);
      if (d) return d;
    } catch (e) {}
    return url; // last resort: let the <img> try the remote URL directly
  }
  function iaRenderImgsBtn(it) {
    const imgs = (it && it.images) || [];
    if (!imgs.length) { iaImgsBtn.classList.remove('show'); iaImgsThumb.innerHTML = ''; return; }
    iaImgsLbl.textContent = T('ia.photosCount', { n: imgs.length });
    iaImgsBtn.title = T('ia.photosTitleCount', { n: imgs.length });
    iaImgsBtn.classList.add('show');
    iaImgsThumb.innerHTML = IA_PHOTO_ICON;
    const albumId = it.id;
    const img = document.createElement('img');
    img.alt = ''; img.decoding = 'async';
    img.onload = () => { if (ia.item && ia.item.id === albumId) { iaImgsThumb.innerHTML = ''; iaImgsThumb.appendChild(img); } };
    img.onerror = () => { img.remove(); };
    galImageSrc(imgs[0].url).then((src) => { if (ia.item && ia.item.id === albumId) img.src = src; });
  }

  function galRenderStrip() {
    galStrip.innerHTML = '';
    gal.list.forEach((im, i) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'galTh' + (i === gal.idx ? ' on' : ''); b.title = im.caption;
      const img = document.createElement('img'); img.alt = ''; img.decoding = 'async'; img.loading = 'lazy';
      b.appendChild(img);
      galImageSrc(im.url).then((src) => { img.src = src; });
      b.addEventListener('click', (ev) => { ev.stopPropagation(); galGo(i, i >= gal.idx ? 1 : -1); });
      galStrip.appendChild(b);
    });
  }
  function galSyncStrip() {
    const ths = galStrip.children;
    for (let i = 0; i < ths.length; i++) ths[i].classList.toggle('on', i === gal.idx);
    const on = ths[gal.idx];
    if (on && on.scrollIntoView) { try { on.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }); } catch (e) {} }
  }
  async function galShow(i, dir) {
    const im = gal.list[i];
    if (!im) return;
    const seq = ++gal.seq;
    galCount.textContent = (i + 1) + ' / ' + gal.list.length;
    galCap.textContent = im.caption;
    galCap.title = im.name;
    iaGallery.classList.remove('err');
    const spinT = setTimeout(() => { if (seq === gal.seq) iaGallery.classList.add('loading'); }, 160);
    const src = await galImageSrc(im.url);
    const probe = new Image();
    await new Promise((res) => { probe.onload = res; probe.onerror = res; probe.src = src; });
    clearTimeout(spinT);
    if (seq !== gal.seq || !gal.open) return;
    iaGallery.classList.remove('loading');
    const ok = probe.naturalWidth > 0;
    if (!ok) { iaGallery.classList.add('err'); }
    const next = galImgs[1 - gal.cur], prev = galImgs[gal.cur];
    next.classList.remove('show', 'fromR', 'fromL', 'toL', 'toR');
    if (ok) next.src = src; else next.removeAttribute('src');
    if (dir) next.classList.add(dir > 0 ? 'fromR' : 'fromL');
    void next.offsetWidth;
    if (ok) next.classList.add('show');
    next.classList.remove('fromR', 'fromL');
    if (prev !== next && (prev.classList.contains('show') || prev.getAttribute('src'))) {
      prev.classList.remove('show');
      if (dir) prev.classList.add(dir > 0 ? 'toL' : 'toR');
    }
    gal.cur = 1 - gal.cur;
    // Preload neighbours
    const n = gal.list.length;
    if (n > 1) { galImageSrc(gal.list[(i + 1) % n].url); galImageSrc(gal.list[(i - 1 + n) % n].url); }
  }
  function galGo(i, dir) {
    const n = gal.list.length;
    if (!n) return;
    i = ((i % n) + n) % n;
    if (i === gal.idx && galImgs[gal.cur].classList.contains('show')) return;
    if (dir == null) dir = 1;
    gal.idx = i;
    galSyncStrip();
    galShow(i, n > 1 ? dir : 0);
  }
  function galStep(d) { galGo(gal.idx + d, d); }
  function openIaGallery(start) {
    const it = ia.item;
    if (!it || !it.images || !it.images.length) return;
    gal.list = it.images; gal.albumId = it.id;
    gal.idx = Math.max(0, Math.min(start || 0, gal.list.length - 1));
    gal.open = true;
    iaGallery.classList.toggle('single', gal.list.length <= 1);
    iaGallery.classList.remove('err', 'loading');
    for (const g of galImgs) { g.classList.remove('show', 'fromR', 'fromL', 'toL', 'toR'); g.removeAttribute('src'); }
    galRenderStrip();
    iaGallery.classList.add('open');
    iaGallery.setAttribute('aria-hidden', 'false');
    galShow(gal.idx, 0);
    galSyncStrip();
    try { $('galClose').focus({ preventScroll: true }); } catch (e) {}
  }
  function closeIaGallery() {
    if (!gal.open) return;
    gal.open = false; gal.seq++;
    iaGallery.classList.remove('open', 'loading');
    iaGallery.setAttribute('aria-hidden', 'true');
    try { if (document.activeElement && iaGallery.contains(document.activeElement)) document.activeElement.blur(); } catch (e) {}
  }
  iaImgsBtn.addEventListener('click', () => openIaGallery(0));
  $('galClose').addEventListener('click', (ev) => { ev.stopPropagation(); closeIaGallery(); });
  $('galPrev').addEventListener('click', (ev) => { ev.stopPropagation(); galStep(-1); });
  $('galNext').addEventListener('click', (ev) => { ev.stopPropagation(); galStep(1); });
  iaGallery.addEventListener('click', (ev) => { if (!ev.target.closest('.galCard')) closeIaGallery(); });
  iaGallery.addEventListener('dblclick', (ev) => ev.stopPropagation());
  // While the slideshow is open it owns the keyboard: arrows navigate, Esc closes, nothing reaches playback shortcuts.
  document.addEventListener('keydown', (ev) => {
    if (!gal.open) return;
    if (ev.key === 'Escape' || ev.key === 'Esc') closeIaGallery();
    else if (ev.key === 'ArrowLeft') galStep(-1);
    else if (ev.key === 'ArrowRight') galStep(1);
    else if (ev.key === 'Home') galGo(0, -1);
    else if (ev.key === 'End') galGo(gal.list.length - 1, 1);
    ev.preventDefault();
    ev.stopPropagation();
  }, true);

  // ---- stage integration: cover art + palette via native http.get (base64, no CORS) ----
  const iaArtCache = new Map(); // coverUrl -> dataURL | objectURL | null
  async function iaCoverDataUrl(url) {
    if (!url) return null;
    if (iaArtCache.has(url)) return iaArtCache.get(url);
    if (window.__amvArtCache && typeof window.__amvArtCache.resolve === 'function' &&
      window.__amvArtCache.isCacheable(url)) {
      try {
        const resolved = await window.__amvArtCache.resolve(url);
        if (resolved) {
          if (iaArtCache.size > 80) iaArtCache.clear();
          iaArtCache.set(url, resolved);
          return resolved;
        }
      } catch (e) {}
    }
    const r = await new Promise((resolve) => {
      let done = false;
      const finish = (v) => { if (done) return; done = true; resolve(v || null); };
      setTimeout(() => finish(null), 12000);
      Promise.resolve(call('http.get', { url, async: true, timeout: 12000, responseType: 'base64' })).then(finish, () => finish(null));
    });
    let out = null;
    if (r && r.status === 200 && r.body) {
      const ct = (r.headers && (r.headers['content-type'] || '')) || 'image/jpeg';
      const mime = /^image\//i.test(ct) ? ct.split(';')[0].trim() : 'image/jpeg';
      out = r.responseType === 'base64' ? ('data:' + mime + ';base64,' + r.body) : null;
    }
    if (iaArtCache.size > 40) iaArtCache.clear();
    iaArtCache.set(url, out);
    return out;
  }
  function iaApplyArt(key, src) {
    const img = new Image();
    img.onload = () => {
      if (key !== artKey) return;
      discArtSet(img.src);
      extractPalette(img);
    };
    img.onerror = () => { if (key === artKey) showFallback(); };
    img.src = src;
  }
  async function iaFallbackArt(key, am) {
    let data = await iaCoverDataUrl(am.coverUrl);
    if (!data && am.identifier && am.coverUrl !== iaThumbUrl(am.identifier)) data = await iaCoverDataUrl(iaThumbUrl(am.identifier));
    if (key !== artKey) return;
    if (data) iaApplyArt(key, data); else showFallback();
  }

  function iaLooksRaw(s, p) {
    s = decodeDisplayText(String(s || '').trim());
    if (!s) return true;
    if (/^https?:\/\//i.test(s)) return true;
    if (/^[0-9a-f]{16}(?:\.[a-z0-9]{2,5})?$/i.test(s) || /^[0-9a-f]{8}-[0-9a-f]{6,8}(?:\.[a-z0-9]{2,5})?$/i.test(s)) return true;
    if (typeof isBufPath === 'function' && isBufPath(p)) {
      const rawBase = bufBase(p).toLowerCase();
      const cb = iaStripExt(rawBase).toLowerCase();
      if (cb && (s.toLowerCase() === cb || s.toLowerCase() === rawBase || iaStripExt(s).toLowerCase() === cb)) return true;
    }
    const k = iaKey(p);
    if (k) {
      const base = iaStripExt(decodeDisplayText(k.split(/[?#]/)[0].split('/').pop() || '')).replace(/\s+/g, ' ').trim().toLowerCase();
      if (base && s.replace(/\s+/g, ' ').toLowerCase() === base) return true;
    }
    return false;
  }
  function bufMetaForPath(p) {
    try {
      const k = typeof iaKey === 'function' ? iaKey(p) : '';
      if (k && typeof bufMap === 'object' && bufMap.byUrl && bufMap.byUrl[k]) return bufMap.byUrl[k];
    } catch (e) {}
    return null;
  }
  function iaDisplayFor(p, title, artist, album) {
    const am = archiveMetaFor(p);
    const tag = typeof iaTagLookupForUrl === 'function' ? iaTagLookupForUrl(p) : null;
    const buf = bufMetaForPath(p);
    if (!am && !tag && !buf) {
      if (typeof ytDisplayFor === 'function') {
        const yd = ytDisplayFor(p);
        if (yd) return yd;
      }
      return null;
    }
    const t = decodeDisplayText(title);
    const rawArtist = decodeDisplayText(artist);
    let outTitle = t;
    if (iaLooksRaw(t, p)) {
      const picks = [tag && tag.title, am && am.title, buf && buf.title];
      for (let i = 0; i < picks.length; i++) {
        const cand = decodeDisplayText(picks[i] || '');
        if (cand && !iaLooksRaw(cand, p)) { outTitle = cand; break; }
      }
    }
    const pickArtist = (rawArtist && !/^https?:\/\//i.test(rawArtist) && !iaLooksRaw(rawArtist, p)) ? rawArtist : '';
    return {
      title: outTitle,
      artist: pickArtist || decodeDisplayText((tag && tag.artist) || (am && am.artist) || (buf && buf.artist) || ''),
      album: decodeDisplayText(album || (tag && tag.album) || (am && am.album) || (buf && buf.album) || ''),
      year: am ? decodeDisplayText(am.year || '') : '',
      meta: am || buf || null,
    };
  }
  function dcNormCachePath(path) {
    return typeof bufNormPath === 'function' ? bufNormPath(path) : String(path || '').replace(/^file:\/\//i, '');
  }
  function dcCacheRoot() { return amvDcCacheRoot(); }
  function dcIsDowncodeCachePath(path) {
    const p = String(path || '');
    if (/(?:^|[\\/])amv-downcode-cache[\\/]/i.test(p)) return true;
    try {
      const root = String(dcCacheRoot() || '').replace(/\\/g, '/').replace(/\/+$/, '');
      const n = p.replace(/\\/g, '/');
      return !!(root && (n === root || n.indexOf(root + '/') === 0));
    } catch (e) { return false; }
  }
  function dcCacheRef(path) {
    const p = dcNormCachePath(path).replace(/\\/g, '/');
    const m = /\/(?:amv-downcode-cache|amv-music-cache\/downcode)\/(gdrive-folder-|gdrive-)([^/]+)\/([^/]+)$/i.exec(p);
    if (!m) return null;
    let name = m[3];
    try { name = decodeURIComponent(name); } catch (e) {}
    return { key: m[1] + m[2], folder: /folder-/i.test(m[1]), id: m[2], name };
  }
  function dcSourceForCache(ref) {
    const hit = (blob) => String(blob || '').indexOf(ref.id) >= 0;
    try {
      const hist = JSON.parse(localStorage.getItem('amv.searchHistory.v1') || '[]');
      for (const h of hist || []) {
        if (hit([h && h.input, h && h.url, h && h.cover].join(' '))) return String((h && (h.input || h.url)) || '');
      }
    } catch (e) {}
    try {
      const labels = JSON.parse(localStorage.getItem(DC_RECENT_LABEL_KEY) || '{}');
      for (const k of Object.keys(labels || {})) if (hit(k)) return k;
    } catch (e) {}
    try {
      const recent = JSON.parse(localStorage.getItem(DC_RECENT_KEY) || '[]');
      for (const c of recent || []) if (hit(c)) return String(c);
    } catch (e) {}
    if (ref.folder) return 'https://drive.google.com/drive/folders/' + ref.id;
    return 'https://drive.google.com/file/d/' + ref.id + '/view';
  }
  const dcRecoverAlbums = new Map();
  async function dcAlbumForCache(ref) {
    if (dcRecoverAlbums.has(ref.key)) return dcRecoverAlbums.get(ref.key);
    const job = (async () => {
      const source = dcSourceForCache(ref);
      if (!source) return null;
      const res = await dcRunJson('resolve_input', [source]);
      if (!res || !res.ok || res.kind !== 'gdrive') return null;
      let lx = await dcRunJson('gdlist', [res.gdriveId || ref.id, res.gdriveType || (ref.folder ? 'folder' : 'file'), res.resourceKey || '-']);
      if (lx && lx.ok) dcAdoptGdriveListingType(res, lx, source);
      if (lx && lx.ok && lx.pending) lx = await dcPrepGdriveArchive(dc.seq, res, lx);
      if (!lx || !lx.ok) return null;
      const album = dcBuildAlbum(res, lx);
      album.code = source;
      return album;
    })();
    dcRecoverAlbums.set(ref.key, job);
    const album = await job;
    if (!album) dcRecoverAlbums.delete(ref.key);
    return album;
  }
  async function dcEnsurePlayablePath(path) {
    const lp = dcNormCachePath(path);
    if (!dcIsDowncodeCachePath(lp)) return lp;
    if (await dcFileReady(lp)) return lp;
    const ref = dcCacheRef(lp);
    if (!ref) return '';
    try {
      const album = await dcAlbumForCache(ref);
      if (!album) return '';
      const want = ref.name.toLowerCase();
      const track = (album.tracks || []).find((t) => {
        const base = String((t && t.localPath) || '').replace(/\\/g, '/').split('/').pop().toLowerCase();
        const name = String((t && t.name) || '').toLowerCase();
        return base === want || name === want;
      });
      if (!track) return '';
      if (track.localPath && await dcFileReady(track.localPath)) return dcNormCachePath(track.localPath);
      const cp = await dcDownloadFile(album, track, { priority: true });
      if (cp && await dcFileReady(cp)) return dcNormCachePath(cp);
      if (await dcFileReady(lp)) return lp;
    } catch (e) {}
    return '';
  }
  try { if (typeof dlSchedOnPump === 'function') dlSchedOnPump(dcPump); } catch (e) {}
