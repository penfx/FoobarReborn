#!/usr/bin/env python3
"""FoobarReborn YouTube / YouTube Music helper (yt-dlp backend).

Commands (all arguments are passed as argv, never through a shell):
  probe <out.json>
  search <query> <out.json>
  resolve <url> <out.json>
  download <url> <video_id> <out_dir> <status.json> [abort.flag]

The helper auto-detects yt-dlp (PATH, common Homebrew paths, or python -m yt_dlp),
returns structured JSON errors when yt-dlp is missing, uses timeouts on every
network call, and supports clean cancellation for downloads via an abort flag file.
"""

import json
import os
import queue
import re
import shutil
import subprocess
import sys
import threading
import time

AUDIO_EXTS = (
    'm4a', 'mp3', 'opus', 'webm', 'ogg', 'oga', 'aac', 'flac', 'wav', 'mp4',
    'mkv', 'm4v', '3gp',
)
DOWNLOAD_FORMAT = 'bestaudio[ext=m4a]/bestaudio[ext=mp3]/bestaudio[ext=opus]/bestaudio[ext=webm]/bestaudio'

PROBE_TIMEOUT = float(os.environ.get('AMV_YT_PROBE_TIMEOUT', '15'))
SEARCH_TIMEOUT = float(os.environ.get('AMV_YT_SEARCH_TIMEOUT', '45'))
RESOLVE_TIMEOUT = float(os.environ.get('AMV_YT_RESOLVE_TIMEOUT', '60'))
DOWNLOAD_TIMEOUT = float(os.environ.get('AMV_YT_DOWNLOAD_TIMEOUT', '1800'))

YT_HOSTS = ('youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be')

NO_YTDLP_HINTS = {
    'macos': 'brew install yt-dlp',
    'windows': 'pip install yt-dlp  (or: winget install yt-dlp.yt-dlp)',
}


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


def ytdlp_candidates():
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
    for exe in py_exes:
        base = os.path.basename(exe).lower()
        if base in ('python3', 'python'):
            base_noext = base
        else:
            base_noext = base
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


def find_ytdlp():
    for cand in ytdlp_candidates():
        found = _probe_candidate(cand)
        if found:
            return found
    return None


def _yt_cmd(yt, extra):
    return [yt['exe']] + list(yt.get('args') or []) + list(extra)


def _run_capture(yt, args, timeout):
    try:
        p = subprocess.run(
            _yt_cmd(yt, args),
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            timeout=timeout,
            creationflags=_win_creationflags(),
            env=_env_without_fake(),
        )
        return {
            'code': p.returncode,
            'out': (p.stdout or b'').decode('utf-8', 'replace'),
            'err': (p.stderr or b'').decode('utf-8', 'replace'),
            'timeout': False,
        }
    except subprocess.TimeoutExpired as e:
        out = e.stdout if isinstance(e.stdout, str) else (e.stdout or b'').decode('utf-8', 'replace')
        err = e.stderr if isinstance(e.stderr, str) else (e.stderr or b'').decode('utf-8', 'replace')
        return {'code': -1, 'out': out or '', 'err': err or '', 'timeout': True}
    except Exception as e:
        return {'code': -1, 'out': '', 'err': str(e), 'timeout': False}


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


def cmd_probe(out_path):
    yt = find_ytdlp()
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
    write_json(out_path, res)
    return res


def cmd_search(query, out_path):
    query = str(query or '').strip()
    if not query:
        res = fail_result('EMPTY_QUERY', 'Empty search query', 'yt.missingQuery')
        write_json(out_path, res)
        return res
    yt = find_ytdlp()
    if not yt:
        res = no_ytdlp_result()
        write_json(out_path, res)
        return res
    args = [
        '--flat-playlist', '--dump-single-json', '--no-warnings', '--no-colors',
        '--socket-timeout', '15', '--retries', '1',
        'ytsearch20:' + query,
    ]
    r = _run_capture(yt, args, SEARCH_TIMEOUT)
    if r['timeout']:
        res = fail_result('TIMEOUT', 'yt-dlp search timed out', 'yt.err.timeout')
        write_json(out_path, res)
        return res
    if r['code'] != 0:
        msg = _tail_error(r['err']) or _tail_error(r['out']) or ('yt-dlp exited with code %s' % r['code'])
        res = fail_result('YTDLP_FAILED', msg, 'yt.err.failed')
        write_json(out_path, res)
        return res
    data = _parse_json_output(r['out'])
    if not isinstance(data, dict):
        res = fail_result('BAD_JSON', 'yt-dlp returned invalid JSON', 'yt.err.failed')
        write_json(out_path, res)
        return res
    entries = data.get('entries') if isinstance(data.get('entries'), list) else []
    items = []
    for e in entries:
        it = norm_item(e)
        if it and it.get('id'):
            items.append(it)
    res = {'ok': True, 'kind': 'search', 'query': query, 'count': len(items), 'items': items}
    write_json(out_path, res)
    return res


def cmd_resolve(url, out_path):
    url = str(url or '').strip()
    if not url or not _is_youtube_url(url):
        res = fail_result('BAD_URL', 'Not a YouTube URL', 'yt.err.badUrl')
        write_json(out_path, res)
        return res
    yt = find_ytdlp()
    if not yt:
        res = no_ytdlp_result()
        write_json(out_path, res)
        return res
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
    r = _run_capture(yt, args, RESOLVE_TIMEOUT)
    if r['timeout']:
        res = fail_result('TIMEOUT', 'yt-dlp resolve timed out', 'yt.err.timeout')
        write_json(out_path, res)
        return res
    if r['code'] != 0:
        msg = _tail_error(r['err']) or _tail_error(r['out']) or ('yt-dlp exited with code %s' % r['code'])
        res = fail_result('YTDLP_FAILED', msg, 'yt.err.failed')
        write_json(out_path, res)
        return res
    data = _parse_json_output(r['out'])
    if not isinstance(data, dict):
        res = fail_result('BAD_JSON', 'yt-dlp returned invalid JSON', 'yt.err.failed')
        write_json(out_path, res)
        return res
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
            res = fail_result('EMPTY', 'Could not resolve this YouTube URL', 'yt.err.failed')
            write_json(out_path, res)
            return res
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


def cmd_download(url, vid, out_dir, status_path, abort_path):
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
    yt = find_ytdlp()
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
        msg = _tail_error('\n'.join(tail)) or ('yt-dlp exited with code %s' % exit_code)
        final = {'state': 'error', 'code': 'YTDLP_FAILED', 'errorKey': 'yt.err.failed', 'error': msg, 'exitCode': exit_code}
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


def main(argv):
    _reconfigure_stdio()
    if len(argv) < 2:
        print(json.dumps(fail_result('USAGE', 'Missing command'), ensure_ascii=False))
        return 2
    cmd = argv[1]
    argue = argv[2:]
    if cmd == 'probe':
        res = cmd_probe(argue[0] if len(argue) > 0 else '')
        print(json.dumps(res, ensure_ascii=False))
        return 0 if res.get('ok') else 0
    if cmd == 'search':
        if len(argue) < 2:
            print(json.dumps(fail_result('USAGE', 'search <query> <out.json>'), ensure_ascii=False))
            return 2
        res = cmd_search(argue[0], argue[1])
        print(json.dumps(res, ensure_ascii=False))
        return 0
    if cmd == 'resolve':
        if len(argue) < 2:
            print(json.dumps(fail_result('USAGE', 'resolve <url> <out.json>'), ensure_ascii=False))
            return 2
        res = cmd_resolve(argue[0], argue[1])
        print(json.dumps(res, ensure_ascii=False))
        return 0
    if cmd == 'download':
        if len(argue) < 4:
            print(json.dumps({'state': 'error', 'code': 'USAGE', 'error': 'download <url> <id> <out_dir> <status.json> [abort.flag]'}, ensure_ascii=False))
            return 2
        url, vid, out_dir, status_path = argue[0], argue[1], argue[2], argue[3]
        abort_path = argue[4] if len(argue) > 4 else ''
        res = cmd_download(url, vid, out_dir, status_path, abort_path)
        print(json.dumps(res, ensure_ascii=False))
        return 0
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
