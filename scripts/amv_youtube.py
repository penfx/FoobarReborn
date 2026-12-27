#!/usr/bin/env python3
"""FoobarReborn YouTube / YouTube Music helper (yt-dlp backend).

Commands (all arguments are passed as argv, never through a shell):
  probe <out.json> [--tools-dir <dir>] [tools_dir]
  search <query> <out.json> [--abort-file <abort.flag>] [--tools-dir <dir>] [abort.flag] [tools_dir]
  resolve <url> <out.json> [--abort-file <abort.flag>] [--tools-dir <dir>] [abort.flag] [tools_dir]
  stream-url <url> <out.json> [tools_dir] [--abort-file <abort.flag>]
  download <url> <video_id> <out_dir> <status.json> [abort.flag] [tools_dir]
  install <tools_dir> <status.json>

The helper auto-detects yt-dlp (PATH, common Homebrew paths, or python -m yt_dlp),
returns structured JSON errors when yt-dlp is missing, writes status/result JSON
atomically, uses timeouts on every network call, and supports clean cancellation for
search/resolve/download via an abort flag file (the yt-dlp child is terminated).
"""

import json
import os
import queue
import re
import shutil
import ssl
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request

AUDIO_EXTS = (
    'm4a', 'mp3', 'opus', 'webm', 'ogg', 'oga', 'aac', 'flac', 'wav', 'mp4',
    'mkv', 'm4v', '3gp',
)
DOWNLOAD_FORMAT = 'bestaudio[ext=m4a]/bestaudio[ext=mp3]/bestaudio[ext=opus]/bestaudio[ext=webm]/bestaudio'
STREAM_FORMAT = (
    'bestaudio[protocol^=http][protocol!*=m3u8][protocol!*=dash][ext=m4a]/'
    'bestaudio[protocol^=http][protocol!*=m3u8][protocol!*=dash]/'
    + DOWNLOAD_FORMAT
)

PROBE_TIMEOUT = float(os.environ.get('AMV_YT_PROBE_TIMEOUT', '15'))
SEARCH_TIMEOUT = float(os.environ.get('AMV_YT_SEARCH_TIMEOUT', '45'))
RESOLVE_TIMEOUT = float(os.environ.get('AMV_YT_RESOLVE_TIMEOUT', '60'))
STREAM_TIMEOUT = float(os.environ.get('AMV_YT_STREAM_TIMEOUT', '30'))
DOWNLOAD_TIMEOUT = float(os.environ.get('AMV_YT_DOWNLOAD_TIMEOUT', '1800'))

YT_HOSTS = ('youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be')

NO_YTDLP_HINTS = {
    'macos': 'brew install yt-dlp',
    'windows': 'pip install yt-dlp  (or: winget install yt-dlp.yt-dlp)',
}

YTDLP_RELEASE_BASE_DEFAULT = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download'
INSTALL_TIMEOUT = float(os.environ.get('AMV_YT_INSTALL_TIMEOUT', '150'))
INSTALL_SOCKET_TIMEOUT = float(os.environ.get('AMV_YT_INSTALL_SOCKET_TIMEOUT', '25'))
VERIFY_TIMEOUT = float(os.environ.get('AMV_YT_VERIFY_TIMEOUT', '25'))
INSTALL_USER_AGENT = 'FoobarReborn-ytdlp-installer/1.0 (foobar2000)'
OUTDATED_PATTERNS = re.compile(
    r'(unsupported url|unable to extract|nsig extraction failed|signature extraction failed|'
    r'has not been extracted|some formats may be missing|please report this issue|'
    r'failed to extract|unable to download webpage|player response|'
    r'sign in to confirm you.?re not a bot|confirm you.?re not a bot)',
    re.I,
)


def _reconfigure_stdio():
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding='utf-8', errors='replace')
        except Exception:
            pass


def _win_creationflags():
    if os.name == 'nt':
        return getattr(subprocess, 'CREATE_NO_WINDOW', 0)
    return 0


def detect_os_family(name=None):
    raw = str(name if name is not None else (os.environ.get('AMV_YT_OS') or '')).strip().lower()
    if not raw:
        if sys.platform == 'darwin':
            raw = 'darwin'
        elif os.name == 'nt' or sys.platform.startswith('win'):
            raw = 'win32'
        else:
            raw = 'linux'
    if raw in ('darwin', 'macos', 'mac', 'osx'):
        return 'darwin'
    if raw in ('win32', 'windows', 'win', 'nt'):
        return 'win32'
    return 'linux'


def ytdlp_download_base():
    base = os.environ.get('AMV_YTDLP_BASE_URL') or YTDLP_RELEASE_BASE_DEFAULT
    return str(base).rstrip('/')


def ytdlp_asset_for_os(name=None):
    fam = detect_os_family(name)
    base = ytdlp_download_base()
    if fam == 'darwin':
        return {
            'os': 'darwin', 'asset': 'yt-dlp_macos', 'target': 'yt-dlp',
            'url': base + '/yt-dlp_macos', 'executable': True,
        }
    if fam == 'win32':
        return {
            'os': 'win32', 'asset': 'yt-dlp.exe', 'target': 'yt-dlp.exe',
            'url': base + '/yt-dlp.exe', 'executable': False,
        }
    return {
        'os': 'linux', 'asset': 'yt-dlp_linux', 'target': 'yt-dlp',
        'url': base + '/yt-dlp_linux', 'executable': True,
    }


def default_tools_dir():
    env = (os.environ.get('AMV_YT_TOOLS_DIR') or '').strip()
    if env:
        return env
    fam = detect_os_family()
    if fam == 'win32':
        base = os.environ.get('APPDATA') or os.path.expanduser('~')
        return os.path.join(base, 'foobar2000-v2', 'amv-tools')
    if fam == 'darwin':
        return os.path.join(os.path.expanduser('~/Library/foobar2000-v2'), 'amv-tools')
    return os.path.join(os.path.expanduser('~/.config/foobar2000-v2'), 'amv-tools')


def _resolve_tools_dir(tools_dir=None):
    t = str(tools_dir or '').strip()
    if t and not t.startswith('%profile%') and not re.search(r'%[A-Za-z_]+%', t):
        return t
    return default_tools_dir()


def managed_ytdlp_paths(tools_dir=None):
    root = _resolve_tools_dir(tools_dir)
    names = ('yt-dlp.exe', 'yt-dlp') if detect_os_family() == 'win32' else ('yt-dlp', 'yt-dlp.exe')
    return [os.path.join(root, n) for n in names]


def _looks_outdated(text):
    return bool(OUTDATED_PATTERNS.search(str(text or '')))


def _make_ssl_context():
    ctx = ssl.create_default_context()
    if sys.platform == 'darwin':
        for cafile in ('/etc/ssl/cert.pem', '/usr/local/etc/openssl/cert.pem',
                       '/opt/homebrew/etc/openssl/cert.pem'):
            if os.path.isfile(cafile):
                try:
                    ctx.load_verify_locations(cafile=cafile)
                except Exception:
                    pass
    return ctx


def _install_error(code, error, error_key='yt.err.installFailed', **extra):
    out = {
        'state': 'error', 'code': code,
        'errorKey': error_key, 'error': str(error or code),
    }
    out.update(extra)
    return out


def _verify_binary(path):
    try:
        p = subprocess.run(
            [path, '--version'],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            timeout=VERIFY_TIMEOUT,
            creationflags=_win_creationflags(),
            env=_env_without_fake(),
        )
    except Exception as e:
        return {'ok': False, 'error': str(e), 'version': ''}
    text = (p.stdout or b'').decode('utf-8', 'replace').strip()
    ver = text.splitlines()[0].strip() if text else ''
    if p.returncode != 0 or not ver:
        err = _tail_error((p.stderr or b'').decode('utf-8', 'replace')) or (p.stdout or b'').decode('utf-8', 'replace').strip()
        return {'ok': False, 'error': err or ('--version exited with code %s' % p.returncode), 'version': ''}
    return {'ok': True, 'error': '', 'version': ver}


def write_json(path, data):
    if not path:
        return
    try:
        parent = os.path.dirname(os.path.abspath(path))
        if parent:
            os.makedirs(parent, exist_ok=True)
        tmp = path + '.tmp'
        with open(tmp, 'w', encoding='utf-8') as f:
            json.dump(data, f, ensure_ascii=False)
        os.replace(tmp, path)
    except Exception:
        try:
            with open(path, 'w', encoding='utf-8') as f:
                json.dump(data, f, ensure_ascii=False)
        except Exception:
            pass


def no_ytdlp_result():
    return {
        'ok': False,
        'code': 'NO_YTDLP',
        'errorKey': 'yt.err.noYtdlpTitle',
        'hintKey': 'yt.err.noYtdlpDesc',
        'error': 'yt-dlp is not installed or could not be found',
        'hints': dict(NO_YTDLP_HINTS),
    }


def fail_result(code, error, error_key=None, **extra):
    out = {'ok': False, 'code': code, 'error': str(error or code)}
    if error_key:
        out['errorKey'] = error_key
    out.update(extra)
    return out


def _env_without_fake():
    env = os.environ.copy()
    env.setdefault('PYTHONIOENCODING', 'utf-8')
    # Never let yt-dlp block waiting for terminal input.
    env['PYTHONUNBUFFERED'] = '1'
    return env


def ytdlp_candidates(tools_dir=None):
    seen = set()
    out = []

    def add(kind, exe, args):
        if not exe:
            return
        key = (kind, str(exe), tuple(args))
        if key in seen:
            return
        seen.add(key)
        out.append({'kind': kind, 'exe': str(exe), 'args': list(args)})

    override = os.environ.get('AMV_YTDLP', '').strip()
    if override:
        exe = override
        if os.path.isdir(exe):
            exe = os.path.join(exe, 'yt-dlp.exe' if os.name == 'nt' else 'yt-dlp')
        add('override', exe, [])

    # Managed binary inside the foobar2000 profile tools dir (amv-tools).
    for managed in managed_ytdlp_paths(tools_dir):
        add('managed', managed, [])

    for name in ('yt-dlp', 'yt-dlp.exe'):
        hit = shutil.which(name)
        if hit:
            add('path', hit, [])

    if os.name != 'nt':
        homes = [
            '/opt/homebrew/bin/yt-dlp',
            '/usr/local/bin/yt-dlp',
            '/usr/bin/yt-dlp',
            os.path.expanduser('~/.local/bin/yt-dlp'),
        ]
        for p in homes:
            if os.path.isfile(p) and os.access(p, os.X_OK):
                add('homebrew' if 'homebrew' in p or '/usr/local/bin' in p else 'path', p, [])

    py_exes = []
    if sys.executable:
        py_exes.append(sys.executable)
    for name in (('py', 'python', 'python3') if os.name == 'nt' else ('python3', 'python')):
        hit = shutil.which(name)
        if hit:
            py_exes.append(hit)
    seen_py = set()
    for exe in py_exes:
        if not exe or exe in seen_py:
            continue
        seen_py.add(exe)
        base = os.path.basename(exe).lower()
        if os.name == 'nt' and base.startswith('py'):
            add('module', exe, ['-3', '-m', 'yt_dlp'])
        else:
            add('module', exe, ['-m', 'yt_dlp'])
    return out


def _probe_candidate(cand):
    exe = cand['exe']
    if not exe:
        return None
    # For a direct executable path, skip probing clearly missing files.
    if cand['kind'] != 'module' and not os.path.isabs(exe) and os.sep not in exe and not shutil.which(exe):
        return None
    try:
        if os.path.isabs(exe) and not os.path.exists(exe):
            return None
        p = subprocess.run(
            [exe] + list(cand.get('args') or []) + ['--version'],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            timeout=PROBE_TIMEOUT,
            creationflags=_win_creationflags(),
            env=_env_without_fake(),
        )
    except Exception:
        return None
    if p.returncode != 0:
        return None
    text = (p.stdout or b'').decode('utf-8', 'replace').strip()
    ver = text.splitlines()[0].strip() if text else ''
    return {
        'kind': cand['kind'],
        'exe': exe,
        'args': list(cand.get('args') or []),
        'path': exe if cand['kind'] != 'module' else '',
        'version': ver,
    }


def find_ytdlp(tools_dir=None):
    for cand in ytdlp_candidates(tools_dir):
        found = _probe_candidate(cand)
        if found:
            return found
    return None


def find_ytdlp_fast(tools_dir=None):
    """Return the first existing yt-dlp executable without an expensive --version probe."""
    for cand in ytdlp_candidates(tools_dir):
        exe = cand['exe']
        if cand['kind'] == 'module':
            return find_ytdlp(tools_dir)
        if not exe:
            continue
        if os.path.isabs(exe) or os.sep in exe:
            if not (os.path.isfile(exe) and os.access(exe, os.X_OK)):
                continue
        elif not shutil.which(exe):
            continue
        return {
            'kind': cand['kind'],
            'exe': exe,
            'args': list(cand.get('args') or []),
            'path': exe,
            'version': '',
        }
    return find_ytdlp(tools_dir)


def _yt_cmd(yt, extra):
    return [yt['exe']] + list(yt.get('args') or []) + list(extra)


def _abort_requested(abort_path):
    return bool(abort_path and os.path.exists(abort_path))


def _remove_quiet(path):
    if not path:
        return
    try:
        if os.path.exists(path):
            os.remove(path)
    except Exception:
        pass


def _kill_proc(proc):
    if proc is None:
        return
    try:
        if proc.poll() is not None:
            return
    except Exception:
        pass
    try:
        proc.terminate()
    except Exception:
        pass
    try:
        proc.wait(timeout=2)
        return
    except Exception:
        pass
    try:
        proc.kill()
    except Exception:
        pass
    try:
        proc.wait(timeout=2)
    except Exception:
        pass


def cancelled_result(what=''):
    label = str(what or 'Operation').strip() or 'Operation'
    return {
        'ok': False, 'state': 'cancelled', 'code': 'CANCELLED',
        'errorKey': 'yt.err.cancelled', 'error': label + ' cancelled',
    }


def _final_result(res, state):
    out = dict(res or {})
    out['state'] = state
    return out


def _run_capture(yt, args, timeout, abort_path=''):
    """Run yt-dlp as a child process, polling for abort/timeout.

    Returns {status: 'done'|'timeout'|'cancelled'|'spawn_fail', code, out, err, error}.
    On timeout/cancel the child process is terminated (and killed if needed).
    """
    cmd = _yt_cmd(yt, args)
    try:
        proc = subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            stdin=subprocess.DEVNULL,
            creationflags=_win_creationflags(),
            env=_env_without_fake(),
        )
    except Exception as e:
        return {'status': 'spawn_fail', 'code': -1, 'out': '', 'err': str(e), 'error': str(e)}
    out_chunks = []
    err_chunks = []

    def _reader(stream, bucket):
        try:
            fd = stream.fileno()
            while True:
                chunk = os.read(fd, 65536)
                if not chunk:
                    break
                bucket.append(chunk)
        except Exception:
            pass

    t_out = threading.Thread(target=_reader, args=(proc.stdout, out_chunks), daemon=True)
    t_err = threading.Thread(target=_reader, args=(proc.stderr, err_chunks), daemon=True)
    t_out.start()
    t_err.start()
    started = time.time()
    cancelled = False
    timed_out = False
    while True:
        if _abort_requested(abort_path):
            cancelled = True
            break
        if proc.poll() is not None:
            break
        if time.time() - started > timeout:
            timed_out = True
            break
        time.sleep(0.1)
    if cancelled or timed_out:
        _kill_proc(proc)
    try:
        proc.wait(timeout=5)
    except Exception:
        _kill_proc(proc)
    t_out.join(timeout=1.0)
    t_err.join(timeout=1.0)
    for stream in (proc.stdout, proc.stderr):
        try:
            if stream:
                stream.close()
        except Exception:
            pass
    out_text = b''.join(out_chunks).decode('utf-8', 'replace')
    err_text = b''.join(err_chunks).decode('utf-8', 'replace')
    if cancelled:
        _remove_quiet(abort_path)
        return {'status': 'cancelled', 'code': -1, 'out': out_text, 'err': err_text}
    if timed_out:
        return {'status': 'timeout', 'code': -1, 'out': out_text, 'err': err_text}
    return {'status': 'done', 'code': proc.returncode, 'out': out_text, 'err': err_text}


def _run_capture_cancellable(yt, args, timeout, abort_path=None):
    """Run yt-dlp while polling an abort flag file; never leaves an orphan child."""
    if abort_path and os.path.exists(abort_path):
        try:
            os.remove(abort_path)
        except Exception:
            pass
        return {'code': -1, 'out': '', 'err': '', 'timeout': False, 'cancelled': True}
    try:
        proc = subprocess.Popen(
            _yt_cmd(yt, args),
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            stdin=subprocess.DEVNULL,
            creationflags=_win_creationflags(),
            env=_env_without_fake(),
        )
    except Exception as e:
        return {'code': -1, 'out': '', 'err': str(e), 'timeout': False, 'cancelled': False}
    out_chunks = []
    err_chunks = []

    def _drain(stream, sink):
        try:
            while True:
                chunk = stream.read(4096)
                if not chunk:
                    break
                sink.append(chunk)
        except Exception:
            pass
        finally:
            try:
                stream.close()
            except Exception:
                pass

    t_out = threading.Thread(target=_drain, args=(proc.stdout, out_chunks), daemon=True)
    t_err = threading.Thread(target=_drain, args=(proc.stderr, err_chunks), daemon=True)
    t_out.start()
    t_err.start()
    started = time.time()
    timed_out = False
    cancelled = False
    while proc.poll() is None:
        if abort_path and os.path.exists(abort_path):
            cancelled = True
            break
        if time.time() - started > timeout:
            timed_out = True
            break
        time.sleep(0.08)
    if cancelled or timed_out:
        try:
            proc.terminate()
        except Exception:
            pass
        try:
            proc.wait(timeout=1.5)
        except Exception:
            try:
                proc.kill()
            except Exception:
                pass
            try:
                proc.wait(timeout=2)
            except Exception:
                pass
        if abort_path and os.path.exists(abort_path):
            try:
                os.remove(abort_path)
            except Exception:
                pass
    t_out.join(timeout=1.0)
    t_err.join(timeout=1.0)
    return {
        'code': proc.returncode if proc.returncode is not None else -1,
        'out': b''.join(out_chunks).decode('utf-8', 'replace'),
        'err': b''.join(err_chunks).decode('utf-8', 'replace'),
        'timeout': timed_out,
        'cancelled': cancelled,
    }


def _tail_error(text, limit=400):
    lines = [l.strip() for l in str(text or '').splitlines() if l.strip()]
    if not lines:
        return ''
    msg = lines[-1]
    if len(msg) > limit:
        msg = msg[:limit - 1] + '\u2026'
    return msg


def _parse_json_output(text):
    s = str(text or '').strip()
    if not s:
        return None
    try:
        return json.loads(s)
    except Exception:
        pass
    # Tolerate leading noise before a JSON object.
    start = s.find('{')
    if start > 0:
        try:
            return json.loads(s[start:])
        except Exception:
            pass
    return None


def _num(v):
    try:
        n = float(v)
    except Exception:
        return 0
    if n != n or n in (float('inf'), float('-inf')):
        return 0
    return int(round(n)) if n >= 0 else 0


def _best_thumbnail(entry, vid):
    thumb = entry.get('thumbnail')
    if isinstance(thumb, str) and re.match(r'^https?://', thumb):
        return thumb
    thumbs = entry.get('thumbnails')
    if isinstance(thumbs, list) and thumbs:
        best = None
        best_w = -1
        for t in thumbs:
            if not isinstance(t, dict):
                continue
            u = t.get('url')
            if not isinstance(u, str) or not re.match(r'^https?://', u):
                continue
            w = _num(t.get('width'))
            if w >= best_w:
                best_w = w
                best = u
        if best:
            return best
    if vid and re.match(r'^[A-Za-z0-9_-]{6,}$', vid):
        return 'https://i.ytimg.com/vi/%s/hqdefault.jpg' % vid
    return ''


def _video_id_from_entry(entry):
    vid = str(entry.get('id') or '').strip()
    if vid and re.match(r'^[A-Za-z0-9_-]{6,}$', vid):
        return vid
    for key in ('webpage_url', 'url', 'original_url'):
        u = str(entry.get(key) or '')
        m = re.search(r'(?:[?&]v=|youtu\.be/|/shorts/|/embed/|/live/)([A-Za-z0-9_-]{6,})', u)
        if m:
            return m.group(1)
    return vid


def norm_item(entry):
    if not isinstance(entry, dict):
        return None
    vid = _video_id_from_entry(entry)
    title = str(entry.get('title') or entry.get('fulltitle') or '').strip() or vid or 'YouTube track'
    artist = entry.get('artist')
    if isinstance(artist, list):
        artist = ', '.join(str(x).strip() for x in artist if str(x).strip())
    if not artist:
        artist = entry.get('creator') or entry.get('uploader') or entry.get('channel') or ''
    if isinstance(artist, list):
        artist = ', '.join(str(x).strip() for x in artist if str(x).strip())
    artist = str(artist or '').strip()
    dur = entry.get('duration')
    if dur is None:
        dur = entry.get('length')
    duration = _num(dur)
    thumb = _best_thumbnail(entry, vid)
    url = ''
    if vid and re.match(r'^[A-Za-z0-9_-]{6,}$', vid):
        url = 'https://www.youtube.com/watch?v=' + vid
    else:
        for key in ('webpage_url', 'original_url'):
            u = entry.get(key)
            if isinstance(u, str) and re.match(r'^https?://', u):
                url = u
                break
    return {
        'id': vid,
        'title': title,
        'artist': artist,
        'duration': duration,
        'thumbnail': thumb,
        'url': url,
    }


def _is_youtube_url(url):
    try:
        from urllib.parse import urlsplit, parse_qs
        sp = urlsplit(str(url or '').strip())
        host = (sp.hostname or '').lower()
        if host not in YT_HOSTS and not host.endswith('.youtube.com'):
            return False
        return True
    except Exception:
        return False


def _is_playlist_url(url):
    try:
        from urllib.parse import urlsplit, parse_qs
        sp = urlsplit(str(url or '').strip())
        host = (sp.hostname or '').lower()
        qs = parse_qs(sp.query or '')
        if host == 'youtu.be':
            return bool(qs.get('list'))
        path = (sp.path or '').lower()
        if path.startswith('/playlist'):
            return True
        if qs.get('list'):
            return True
        return False
    except Exception:
        return False


def cmd_probe(out_path, tools_dir=None):
    write_json(out_path, {'state': 'running', 'phase': 'probe'})
    yt = find_ytdlp(tools_dir)
    if not yt:
        res = no_ytdlp_result()
    else:
        res = {'ok': True, 'code': 'OK', 'ytdlp': {
            'kind': yt.get('kind') or '',
            'path': yt.get('path') or yt.get('exe') or '',
            'exe': yt.get('exe') or '',
            'args': yt.get('args') or [],
            'version': yt.get('version') or '',
        }}
    final = _final_result(res, 'done' if res.get('ok') else 'error')
    write_json(out_path, final)
    return final


def cmd_search(query, out_path, tools_dir=None, abort_path=''):
    query = str(query or '').strip()
    write_json(out_path, {'state': 'running', 'phase': 'search', 'query': query})
    if _abort_requested(abort_path):
        _remove_quiet(abort_path)
        final = cancelled_result('Search')
        write_json(out_path, final)
        return final
    if not query:
        final = _final_result(fail_result('EMPTY_QUERY', 'Empty search query', 'yt.missingQuery'), 'error')
        write_json(out_path, final)
        return final
    yt = find_ytdlp(tools_dir)
    if not yt:
        final = _final_result(no_ytdlp_result(), 'error')
        write_json(out_path, final)
        return final
    args = [
        '--flat-playlist', '--dump-single-json', '--no-warnings', '--no-colors',
        '--socket-timeout', '15', '--retries', '1',
        'ytsearch20:' + query,
    ]
    r = _run_capture(yt, args, SEARCH_TIMEOUT, abort_path)
    if r['status'] == 'cancelled':
        final = cancelled_result('Search')
        write_json(out_path, final)
        return final
    if r['status'] == 'timeout':
        final = _final_result(fail_result('TIMEOUT', 'yt-dlp search timed out', 'yt.err.timeout'), 'error')
        write_json(out_path, final)
        return final
    if r['status'] == 'spawn_fail':
        final = _final_result(fail_result('SPAWN_FAIL', r.get('error') or 'yt-dlp could not start', 'yt.err.failed'), 'error')
        write_json(out_path, final)
        return final
    if r['code'] != 0:
        raw_err = r['err'] + '\n' + r['out']
        msg = _tail_error(r['err']) or _tail_error(r['out']) or ('yt-dlp exited with code %s' % r['code'])
        res = fail_result('YTDLP_FAILED', msg, 'yt.err.failed')
        if _looks_outdated(raw_err):
            res['updateSuggested'] = True
        final = _final_result(res, 'error')
        write_json(out_path, final)
        return final
    if _abort_requested(abort_path):
        _remove_quiet(abort_path)
        final = cancelled_result('Search')
        write_json(out_path, final)
        return final
    data = _parse_json_output(r['out'])
    if not isinstance(data, dict):
        final = _final_result(fail_result('BAD_JSON', 'yt-dlp returned invalid JSON', 'yt.err.failed'), 'error')
        write_json(out_path, final)
        return final
    entries = data.get('entries') if isinstance(data.get('entries'), list) else []
    items = []
    for e in entries:
        it = norm_item(e)
        if it and it.get('id'):
            items.append(it)
    res = {'ok': True, 'kind': 'search', 'query': query, 'count': len(items), 'items': items}
    final = _final_result(res, 'done')
    write_json(out_path, final)
    return final


def cmd_resolve(url, out_path, tools_dir=None, abort_path=''):
    url = str(url or '').strip()
    write_json(out_path, {'state': 'running', 'phase': 'resolve', 'url': url})
    if _abort_requested(abort_path):
        _remove_quiet(abort_path)
        final = cancelled_result('Resolve')
        write_json(out_path, final)
        return final
    if not url or not _is_youtube_url(url):
        final = _final_result(fail_result('BAD_URL', 'Not a YouTube URL', 'yt.err.badUrl'), 'error')
        write_json(out_path, final)
        return final
    yt = find_ytdlp(tools_dir)
    if not yt:
        final = _final_result(no_ytdlp_result(), 'error')
        write_json(out_path, final)
        return final
    playlist = _is_playlist_url(url)
    if playlist:
        args = [
            '--flat-playlist', '--dump-single-json', '--no-warnings', '--no-colors',
            '--socket-timeout', '15', '--retries', '1',
            url,
        ]
    else:
        args = [
            '--dump-single-json', '--no-warnings', '--no-colors', '--no-playlist',
            '--socket-timeout', '15', '--retries', '1',
            url,
        ]
    r = _run_capture(yt, args, RESOLVE_TIMEOUT, abort_path)
    if r['status'] == 'cancelled':
        final = cancelled_result('Resolve')
        write_json(out_path, final)
        return final
    if r['status'] == 'timeout':
        final = _final_result(fail_result('TIMEOUT', 'yt-dlp resolve timed out', 'yt.err.timeout'), 'error')
        write_json(out_path, final)
        return final
    if r['status'] == 'spawn_fail':
        final = _final_result(fail_result('SPAWN_FAIL', r.get('error') or 'yt-dlp could not start', 'yt.err.failed'), 'error')
        write_json(out_path, final)
        return final
    if r['code'] != 0:
        raw_err = r['err'] + '\n' + r['out']
        msg = _tail_error(r['err']) or _tail_error(r['out']) or ('yt-dlp exited with code %s' % r['code'])
        res = fail_result('YTDLP_FAILED', msg, 'yt.err.failed')
        if _looks_outdated(raw_err):
            res['updateSuggested'] = True
        final = _final_result(res, 'error')
        write_json(out_path, final)
        return final
    if _abort_requested(abort_path):
        _remove_quiet(abort_path)
        final = cancelled_result('Resolve')
        write_json(out_path, final)
        return final
    data = _parse_json_output(r['out'])
    if not isinstance(data, dict):
        final = _final_result(fail_result('BAD_JSON', 'yt-dlp returned invalid JSON', 'yt.err.failed'), 'error')
        write_json(out_path, final)
        return final
    if playlist:
        entries = data.get('entries') if isinstance(data.get('entries'), list) else []
        items = []
        for e in entries:
            it = norm_item(e)
            if it and it.get('id'):
                items.append(it)
        title = str(data.get('title') or data.get('playlist_title') or '').strip()
        if not title:
            title = 'YouTube Playlist'
        artist = data.get('uploader') or data.get('channel') or data.get('artist') or ''
        if isinstance(artist, list):
            artist = ', '.join(str(x).strip() for x in artist if str(x).strip())
        res = {
            'ok': True,
            'kind': 'playlist',
            'id': str(data.get('id') or ''),
            'title': title,
            'artist': str(artist or '').strip(),
            'thumbnail': _best_thumbnail(data, '') or (items[0]['thumbnail'] if items else ''),
            'url': url,
            'count': len(items),
            'items': items,
        }
    else:
        item = norm_item(data)
        if not item:
            final = _final_result(fail_result('EMPTY', 'Could not resolve this YouTube URL', 'yt.err.failed'), 'error')
            write_json(out_path, final)
            return final
        res = {
            'ok': True,
            'kind': 'track',
            'id': item.get('id') or '',
            'title': item.get('title') or '',
            'item': item,
            'count': 1,
            'items': [item],
            'url': url,
        }
    final = _final_result(res, 'done')
    write_json(out_path, final)
    return final


def _stream_format_entry(data):
    if not isinstance(data, dict):
        return {}
    rd = data.get('requested_downloads')
    if isinstance(rd, list):
        for entry in rd:
            if isinstance(entry, dict) and entry.get('url'):
                return entry
    if data.get('url'):
        return data
    fid = str(data.get('format_id') or '')
    formats = data.get('formats') if isinstance(data.get('formats'), list) else []
    if fid:
        for entry in formats:
            if isinstance(entry, dict) and str(entry.get('format_id') or '') == fid:
                return entry
    rf = data.get('requested_formats')
    if isinstance(rf, list):
        for entry in rf:
            if isinstance(entry, dict) and entry.get('url'):
                return entry
    return data


def _stream_headers(entry, data):
    raw = entry.get('http_headers') if isinstance(entry, dict) else None
    if not isinstance(raw, dict):
        raw = data.get('http_headers') if isinstance(data, dict) else None
    out = {}
    if isinstance(raw, dict):
        for k, v in raw.items():
            if k is None or v is None:
                continue
            ks = str(k).strip()
            if ks:
                out[ks] = str(v)
    return out


def cmd_stream_url(url, out_path, tools_dir=None, abort_path=None):
    url = str(url or '').strip()
    if not url or not _is_youtube_url(url):
        res = fail_result('BAD_URL', 'Not a YouTube URL', 'yt.err.badUrl')
        write_json(out_path, res)
        return res
    if abort_path and os.path.exists(abort_path):
        try:
            os.remove(abort_path)
        except Exception:
            pass
        res = fail_result('CANCELLED', 'stream-url cancelled')
        write_json(out_path, res)
        return res
    yt = find_ytdlp_fast(tools_dir)
    if not yt:
        res = no_ytdlp_result()
        write_json(out_path, res)
        return res
    args = [
        '--no-playlist', '--no-warnings', '--no-colors', '--skip-download',
        '--socket-timeout', '15', '--retries', '1',
        '-J', '-f', STREAM_FORMAT,
        url,
    ]
    r = _run_capture_cancellable(yt, args, STREAM_TIMEOUT, abort_path)
    if r.get('cancelled'):
        res = fail_result('CANCELLED', 'stream-url cancelled')
        write_json(out_path, res)
        return res
    if r['timeout']:
        res = fail_result('TIMEOUT', 'yt-dlp stream-url timed out', 'yt.err.timeout')
        write_json(out_path, res)
        return res
    if r['code'] != 0:
        raw_err = r['err'] + '\n' + r['out']
        msg = _tail_error(r['err']) or _tail_error(r['out']) or ('yt-dlp exited with code %s' % r['code'])
        res = fail_result('YTDLP_FAILED', msg, 'yt.err.failed')
        if _looks_outdated(raw_err):
            res['updateSuggested'] = True
        write_json(out_path, res)
        return res
    data = _parse_json_output(r['out'])
    if not isinstance(data, dict):
        res = fail_result('BAD_JSON', 'yt-dlp returned invalid JSON', 'yt.err.failed')
        write_json(out_path, res)
        return res
    entry = _stream_format_entry(data)
    if not isinstance(entry, dict):
        entry = {}
    item = norm_item(data) or {}
    vid = str(item.get('id') or data.get('id') or '').strip()
    title = str(item.get('title') or data.get('title') or '').strip()
    artist = str(item.get('artist') or '').strip()
    duration = _num(item.get('duration'))
    thumbs = item.get('thumbnail') or _best_thumbnail(data, vid)
    fmt_url = str(entry.get('url') or data.get('url') or '').strip()
    protocol = str(entry.get('protocol') or data.get('protocol') or '').strip()
    ext = str(entry.get('ext') or data.get('ext') or '').strip().lower().lstrip('.')
    acodec = str(entry.get('acodec') or data.get('acodec') or '').strip().lower()
    filesize = _num(entry.get('filesize') if entry.get('filesize') is not None else data.get('filesize'))
    filesize_approx = _num(entry.get('filesize_approx') if entry.get('filesize_approx') is not None else data.get('filesize_approx'))
    fragments = entry.get('fragments') if isinstance(entry.get('fragments'), list) else data.get('fragments')
    proto_low = protocol.lower()
    effective_proto = proto_low
    if not effective_proto and re.match(r'^https?://', fmt_url, re.I):
        effective_proto = 'https' if fmt_url.lower().startswith('https://') else 'http'
    bad_proto = any(x in proto_low for x in ('m3u8', 'dash', 'hls', 'ism', 'f4m'))
    url_path = re.split(r'[?#]', fmt_url, 1)[0].lower()
    manifest_url = url_path.endswith(('.m3u8', '.mpd'))
    streamable = bool(
        fmt_url
        and re.match(r'^https?://', fmt_url, re.I)
        and effective_proto in ('http', 'https')
        and not bad_proto
        and not manifest_url
        and not fragments
        and ext in AUDIO_EXTS
        and acodec != 'none'
    )
    res = {
        'ok': True,
        'id': vid,
        'url': fmt_url,
        'http_headers': _stream_headers(entry, data),
        'ext': ext,
        'filesize': filesize,
        'filesize_approx': filesize_approx,
        'duration': duration,
        'title': title,
        'artist': artist,
        'thumbnail': str(thumbs or ''),
        'protocol': protocol,
        'streamable': streamable,
    }
    write_json(out_path, res)
    return res


def _safe_id(raw):
    s = re.sub(r'[^A-Za-z0-9_-]+', '_', str(raw or '').strip())
    return s[:120] or 'track'


def _find_downloaded_file(dest_dir, vid):
    if not os.path.isdir(dest_dir):
        return ''
    best = ''
    best_size = -1
    for root, _dirs, files in os.walk(dest_dir):
        for name in files:
            low = name.lower()
            if low.endswith(('.part', '.ytdl', '.temp', '.tmp')):
                continue
            ext = low.rsplit('.', 1)[-1] if '.' in low else ''
            if ext not in AUDIO_EXTS:
                continue
            p = os.path.join(root, name)
            try:
                size = os.path.getsize(p)
            except Exception:
                continue
            if size <= 0:
                continue
            if vid and name.startswith(vid + '.'):
                if size > best_size:
                    best, best_size = p, size
            elif size > best_size:
                best, best_size = p, size
    return best


def _cleanup_dest(dest_dir):
    try:
        if dest_dir and os.path.isdir(dest_dir):
            shutil.rmtree(dest_dir, ignore_errors=True)
    except Exception:
        pass


def _read_num(line_token):
    try:
        return int(float(line_token))
    except Exception:
        return 0


def cmd_download(url, vid, out_dir, status_path, abort_path, tools_dir=None):
    vid_safe = _safe_id(vid)
    dest_dir = os.path.join(str(out_dir or ''), vid_safe)
    write_json(status_path, {'state': 'running', 'got': 0, 'total': 0, 'pct': 0, 'phase': 'probing'})
    if abort_path and os.path.exists(abort_path):
        try:
            os.remove(abort_path)
        except Exception:
            pass
        final = {'state': 'cancelled'}
        write_json(status_path, final)
        return final
    yt = find_ytdlp(tools_dir)
    if not yt:
        res = no_ytdlp_result()
        final = {
            'state': 'error', 'code': 'NO_YTDLP', 'errorKey': 'yt.err.noYtdlpTitle',
            'hintKey': 'yt.err.noYtdlpDesc', 'error': res['error'], 'hints': res['hints'],
        }
        write_json(status_path, final)
        return final
    try:
        os.makedirs(dest_dir, exist_ok=True)
    except Exception as e:
        final = {'state': 'error', 'code': 'FS_ERROR', 'errorKey': 'yt.err.failed', 'error': 'Cannot create download folder: %s' % e}
        write_json(status_path, final)
        return final
    template = os.path.join(dest_dir, '%(id)s.%(ext)s')
    args = [
        '--no-playlist', '--no-warnings', '--no-colors', '--newline',
        '--socket-timeout', '15', '--retries', '1', '--fragment-retries', '1',
        '-f', DOWNLOAD_FORMAT,
        '-o', template,
        '--progress-template',
        'download:AMVP %(progress.downloaded_bytes)s %(progress.total_bytes)s %(progress.total_bytes_estimate)s %(progress.status)s',
        str(url),
    ]
    cmd = _yt_cmd(yt, args)
    try:
        proc = subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            stdin=subprocess.DEVNULL,
            text=True,
            encoding='utf-8',
            errors='replace',
            bufsize=1,
            creationflags=_win_creationflags(),
            env=_env_without_fake(),
        )
    except Exception as e:
        _cleanup_dest(dest_dir)
        final = {'state': 'error', 'code': 'SPAWN_FAIL', 'errorKey': 'yt.err.failed', 'error': str(e)}
        write_json(status_path, final)
        return final

    lines_q = queue.Queue()

    def _reader():
        try:
            for line in proc.stdout:
                lines_q.put(line.rstrip('\r\n'))
        except Exception:
            pass
        finally:
            lines_q.put(None)

    th = threading.Thread(target=_reader, daemon=True)
    th.start()

    started = time.time()
    last_progress_write = 0.0
    got = 0
    total = 0
    tail = []
    cancelled = False
    timed_out = False
    eof = False
    while True:
        now = time.time()
        if abort_path and os.path.exists(abort_path):
            cancelled = True
            break
        if now - started > DOWNLOAD_TIMEOUT:
            timed_out = True
            break
        try:
            line = lines_q.get(timeout=0.12)
        except queue.Empty:
            line = ''
        if line is None:
            eof = True
            if proc.poll() is not None:
                break
            continue
        if line:
            if line.startswith('AMVP '):
                parts = line.split()
                if len(parts) >= 4:
                    g = _read_num(parts[1])
                    tb = _read_num(parts[2])
                    te = _read_num(parts[3])
                    if g >= 0:
                        got = g
                    if tb > 0:
                        total = tb
                    elif te > 0 and total <= 0:
                        total = te
                    pct = int(max(0, min(99, (got * 100 // total))) if total > 0 else 0)
                    if now - last_progress_write >= 0.1:
                        last_progress_write = now
                        write_json(status_path, {
                            'state': 'running', 'got': got, 'total': total, 'pct': pct,
                        })
            else:
                tail.append(line)
                if len(tail) > 40:
                    tail = tail[-40:]
        if eof and proc.poll() is not None:
            break
    if cancelled or timed_out:
        try:
            proc.terminate()
        except Exception:
            pass
        try:
            proc.wait(timeout=2)
        except Exception:
            try:
                proc.kill()
            except Exception:
                pass
        _cleanup_dest(dest_dir)
        if abort_path and os.path.exists(abort_path):
            try:
                os.remove(abort_path)
            except Exception:
                pass
        if cancelled:
            final = {'state': 'cancelled'}
        else:
            final = {'state': 'error', 'code': 'TIMEOUT', 'errorKey': 'yt.err.timeout', 'error': 'Download timed out'}
        write_json(status_path, final)
        return final
    try:
        exit_code = proc.wait(timeout=5)
    except Exception:
        exit_code = proc.poll()
        if exit_code is None:
            try:
                proc.kill()
            except Exception:
                pass
            exit_code = -1
    if abort_path and os.path.exists(abort_path):
        try:
            os.remove(abort_path)
        except Exception:
            pass
        _cleanup_dest(dest_dir)
        final = {'state': 'cancelled'}
        write_json(status_path, final)
        return final
    if exit_code != 0:
        _cleanup_dest(dest_dir)
        raw_tail = '\n'.join(tail)
        msg = _tail_error(raw_tail) or ('yt-dlp exited with code %s' % exit_code)
        final = {'state': 'error', 'code': 'YTDLP_FAILED', 'errorKey': 'yt.err.failed', 'error': msg, 'exitCode': exit_code}
        if _looks_outdated(raw_tail):
            final['updateSuggested'] = True
        write_json(status_path, final)
        return final
    outpath = _find_downloaded_file(dest_dir, vid_safe)
    if not outpath:
        _cleanup_dest(dest_dir)
        final = {'state': 'error', 'code': 'NO_FILE', 'errorKey': 'yt.err.noFile', 'error': 'yt-dlp finished without an audio file'}
        write_json(status_path, final)
        return final
    try:
        size = os.path.getsize(outpath)
    except Exception:
        size = got
    ext = outpath.rsplit('.', 1)[-1].lower() if '.' in outpath else ''
    final = {'state': 'done', 'path': outpath, 'ext': ext, 'size': size, 'got': size, 'total': size, 'pct': 100}
    write_json(status_path, final)
    return final


def cmd_install(tools_dir, status_path):
    asset = ytdlp_asset_for_os()
    root = _resolve_tools_dir(tools_dir)
    target = os.path.join(root, asset['target'])
    tmp = os.path.join(root, 'yt-dlp.tmp.exe' if asset['os'] == 'win32' else 'yt-dlp.tmp')
    running = {
        'state': 'running', 'phase': 'downloading', 'asset': asset['asset'], 'os': asset['os'],
        'url': asset['url'], 'path': target, 'got': 0, 'total': 0, 'pct': 0,
    }
    write_json(status_path, running)

    def fail(code, message, error_key='yt.err.installFailed'):
        try:
            if os.path.exists(tmp):
                os.remove(tmp)
        except Exception:
            pass
        out = _install_error(code, message, error_key, asset=asset['asset'], os=asset['os'], url=asset['url'])
        write_json(status_path, out)
        return out

    try:
        os.makedirs(root, exist_ok=True)
        if os.path.exists(tmp):
            os.remove(tmp)
    except Exception as e:
        return fail('FS_ERROR', 'Cannot prepare yt-dlp tools folder: %s' % e)
    started = time.time()
    got = 0
    total = 0
    last_write = 0.0
    try:
        req = urllib.request.Request(asset['url'], headers={
            'User-Agent': INSTALL_USER_AGENT,
            'Accept': 'application/octet-stream, */*',
        })
        ctx = _make_ssl_context() if asset['url'].lower().startswith('https://') else None
        timeout = min(INSTALL_SOCKET_TIMEOUT, max(1.0, INSTALL_TIMEOUT))
        with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
            hdr = resp.headers.get('Content-Length') if resp.headers else None
            try:
                total = int(hdr) if hdr else 0
            except Exception:
                total = 0
            with open(tmp, 'wb') as f:
                while True:
                    if time.time() - started > INSTALL_TIMEOUT:
                        raise TimeoutError('yt-dlp download timed out')
                    chunk = resp.read(64 * 1024)
                    if not chunk:
                        break
                    f.write(chunk)
                    got += len(chunk)
                    now = time.time()
                    if now - last_write >= 0.1:
                        last_write = now
                        pct = int(max(0, min(99, got * 100 // total))) if total > 0 else 0
                        running.update({'got': got, 'total': total, 'pct': pct, 'phase': 'downloading'})
                        write_json(status_path, running)
        if got <= 0 or not os.path.isfile(tmp) or os.path.getsize(tmp) <= 0:
            return fail('EMPTY_DOWNLOAD', 'Downloaded yt-dlp file is empty')
        if os.name != 'nt':
            try:
                os.chmod(tmp, 0o755)
            except Exception:
                pass
        if asset['os'] == 'darwin':
            try:
                subprocess.run(
                    ['xattr', '-d', 'com.apple.quarantine', tmp],
                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                    timeout=5, creationflags=_win_creationflags(),
                )
            except Exception:
                pass
        running.update({'got': got, 'total': total or got, 'pct': 100, 'phase': 'verifying'})
        write_json(status_path, running)
        vr = _verify_binary(tmp)
        if not vr.get('ok'):
            return fail('VERIFY_FAILED', 'Downloaded yt-dlp failed --version: %s' % vr.get('error'), 'yt.err.installVerifyFailed')
        try:
            os.replace(tmp, target)
        except Exception as e:
            return fail('MOVE_FAILED', 'Cannot move yt-dlp into place: %s' % e)
        if os.name != 'nt':
            try:
                os.chmod(target, 0o755)
            except Exception:
                pass
        if asset['os'] == 'darwin':
            try:
                subprocess.run(
                    ['xattr', '-d', 'com.apple.quarantine', target],
                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                    timeout=5, creationflags=_win_creationflags(),
                )
            except Exception:
                pass
        done = {
            'state': 'done', 'path': target, 'version': vr.get('version') or '',
            'asset': asset['asset'], 'os': asset['os'], 'url': asset['url'],
            'got': got, 'total': got, 'pct': 100, 'kind': 'managed',
        }
        write_json(status_path, done)
        return done
    except urllib.error.HTTPError as e:
        return fail('DOWNLOAD_FAILED', 'HTTP %s while downloading yt-dlp' % getattr(e, 'code', '?'))
    except urllib.error.URLError as e:
        return fail('DOWNLOAD_FAILED', 'Network error downloading yt-dlp: %s' % getattr(e, 'reason', e))
    except TimeoutError as e:
        return fail('TIMEOUT', str(e), 'yt.err.timeout')
    except Exception as e:
        return fail('DOWNLOAD_FAILED', 'Could not download yt-dlp: %s' % e)


def _split_flags(argv):
    flags = {}
    pos = []
    i = 0
    while i < len(argv):
        a = argv[i]
        if a in ('--abort-file', '--tools-dir') and i + 1 < len(argv):
            flags[a[2:].replace('-', '_')] = argv[i + 1]
            i += 2
            continue
        if a.startswith('--abort-file='):
            flags['abort_file'] = a.split('=', 1)[1]
            i += 1
            continue
        if a.startswith('--tools-dir='):
            flags['tools_dir'] = a.split('=', 1)[1]
            i += 1
            continue
        pos.append(a)
        i += 1
    return pos, flags


def main(argv):
    _reconfigure_stdio()
    if len(argv) < 2:
        print(json.dumps(fail_result('USAGE', 'Missing command'), ensure_ascii=False))
        return 2
    cmd = argv[1]
    argue = argv[2:]
    if cmd == 'probe':
        pos, flags = _split_flags(argue)
        out = pos[0] if len(pos) > 0 else ''
        tools = flags.get('tools_dir') or (pos[1] if len(pos) > 1 else None)
        res = cmd_probe(out, tools)
        print(json.dumps(res, ensure_ascii=False))
        return 0
    if cmd == 'search':
        pos, flags = _split_flags(argue)
        if len(pos) < 2:
            print(json.dumps(fail_result('USAGE', 'search <query> <out.json> [--abort-file abort.flag] [--tools-dir dir]'), ensure_ascii=False))
            return 2
        abort_path = flags.get('abort_file') or (pos[2] if len(pos) > 2 else '')
        tools = flags.get('tools_dir') or (pos[3] if len(pos) > 3 else None)
        res = cmd_search(pos[0], pos[1], tools, abort_path)
        print(json.dumps(res, ensure_ascii=False))
        return 0
    if cmd == 'resolve':
        pos, flags = _split_flags(argue)
        if len(pos) < 2:
            print(json.dumps(fail_result('USAGE', 'resolve <url> <out.json> [--abort-file abort.flag] [--tools-dir dir]'), ensure_ascii=False))
            return 2
        abort_path = flags.get('abort_file') or (pos[2] if len(pos) > 2 else '')
        tools = flags.get('tools_dir') or (pos[3] if len(pos) > 3 else None)
        res = cmd_resolve(pos[0], pos[1], tools, abort_path)
        print(json.dumps(res, ensure_ascii=False))
        return 0
    if cmd in ('stream-url', 'resolve-stream'):
        args_list = list(argue)
        abort_flag = ''
        if '--abort-file' in args_list:
            ai = args_list.index('--abort-file')
            abort_flag = args_list[ai + 1] if ai + 1 < len(args_list) else ''
            del args_list[ai:ai + 2]
        if len(args_list) < 2:
            print(json.dumps(fail_result('USAGE', 'stream-url <url> <out.json> [tools_dir] [--abort-file path]'), ensure_ascii=False))
            return 2
        abort_path = abort_flag or (args_list[3] if len(args_list) > 3 else '')
        res = cmd_stream_url(args_list[0], args_list[1], args_list[2] if len(args_list) > 2 else None, abort_path)
        print(json.dumps(res, ensure_ascii=False))
        return 0
    if cmd == 'download':
        pos, flags = _split_flags(argue)
        if len(pos) < 4:
            print(json.dumps({'state': 'error', 'code': 'USAGE', 'error': 'download <url> <id> <out_dir> <status.json> [abort.flag] [tools_dir]'}, ensure_ascii=False))
            return 2
        url, vid, out_dir, status_path = pos[0], pos[1], pos[2], pos[3]
        abort_path = flags.get('abort_file') or (pos[4] if len(pos) > 4 else '')
        tools_dir = flags.get('tools_dir') or (pos[5] if len(pos) > 5 else None)
        res = cmd_download(url, vid, out_dir, status_path, abort_path, tools_dir)
        print(json.dumps(res, ensure_ascii=False))
        return 0
    if cmd == 'install':
        pos, flags = _split_flags(argue)
        if len(pos) < 1:
            print(json.dumps(_install_error('USAGE', 'install <tools_dir> <status.json>'), ensure_ascii=False))
            return 2
        tools_dir = pos[0]
        status_path = pos[1] if len(pos) > 1 else ''
        res = cmd_install(tools_dir, status_path)
        print(json.dumps(res, ensure_ascii=False))
        return 0 if res.get('state') == 'done' else 1
    print(json.dumps(fail_result('UNKNOWN_CMD', 'Unknown command: %s' % cmd), ensure_ascii=False))
    return 2


if __name__ == '__main__':
    try:
        sys.exit(main(sys.argv))
    except Exception as exc:
        try:
            print(json.dumps({'ok': False, 'code': 'INTERNAL', 'error': str(exc)}, ensure_ascii=False))
        except Exception:
            pass
        sys.exit(1)
