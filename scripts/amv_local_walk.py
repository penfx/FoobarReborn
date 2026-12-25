#!/usr/bin/env python3
"""NB-100: local audio picker/folder walker helper for the "+ Add files / folder" button.

Usage:
  amv_local_walk.py walk <folder> [out.json]
  amv_local_walk.py pick-files <out.json> [prompt]
  amv_local_walk.py pick-folder <out.json> [prompt]
  amv_local_walk.py pick-dir <out.json> [prompt]

The dialog commands use macOS osascript and write the result as UTF-8 JSON
({ "ok": true, "paths": [...] } / { "ok": true, "cancelled": true, "paths": [] })
so the WebView never relies on shell.spawn stdout.
"""
import json
import os
import re
import subprocess
import sys

AUDIO_EXTS = {
    '.flac', '.wav', '.wave', '.mp3', '.m4a', '.aac', '.ogg', '.oga', '.opus',
    '.aif', '.aiff', '.aifc', '.alac', '.wma', '.ape', '.wv', '.shn',
    '.dsf', '.dff', '.dsd', '.iso',
}


class Cancelled(Exception):
    pass


def natural_key(text):
    parts = re.split(r'(\d+)', str(text).casefold())
    return tuple((1, int(p)) if p.isdigit() else (0, p) for p in parts)


def collect_audio_files(root):
    root = os.path.abspath(os.path.expanduser(str(root)))
    found = []
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = sorted(
            [d for d in dirnames if not d.startswith('.')],
            key=natural_key,
        )
        for name in filenames:
            if name.startswith('.') or name.startswith('._'):
                continue
            ext = os.path.splitext(name)[1].lower()
            if ext not in AUDIO_EXTS:
                continue
            full = os.path.join(dirpath, name)
            rel = os.path.relpath(full, root).replace(os.sep, '/')
            found.append((rel, full))
    found.sort(key=lambda pair: natural_key(pair[0]))
    return [full for _, full in found]


def write_json(path, obj):
    path = str(path)
    parent = os.path.dirname(os.path.abspath(path))
    if parent:
        os.makedirs(parent, exist_ok=True)
    tmp = path + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as fp:
        json.dump(obj, fp, ensure_ascii=False)
    os.replace(tmp, path)


def _as_quote(text):
    s = str(text or '').replace('\r', ' ').replace('\n', ' ')
    s = s.replace('\\', '\\\\').replace('"', '\\"')
    return '"' + s + '"'


def _osascript(script):
    proc = subprocess.run(
        ['/usr/bin/osascript', '-e', script],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        encoding='utf-8',
        errors='replace',
    )
    if proc.returncode != 0:
        err = (proc.stderr or proc.stdout or '').strip()
        if proc.returncode == 128 or '-128' in err or 'User cancel' in err or 'User Cancel' in err:
            raise Cancelled()
        raise RuntimeError(err or ('osascript exited ' + str(proc.returncode)))
    return proc.stdout or ''


def choose_files(prompt):
    script = '\n'.join([
        'set fs to choose file with prompt ' + _as_quote(prompt) + ' with multiple selections allowed',
        'set outText to ""',
        'if class of fs is list then',
        '  repeat with f in fs',
        '    set outText to outText & (POSIX path of f) & linefeed',
        '  end repeat',
        'else',
        '  set outText to (POSIX path of fs) & linefeed',
        'end if',
        'return outText',
    ])
    out = _osascript(script)
    paths = []
    seen = set()
    for line in out.splitlines():
        p = line.strip()
        if not p or p in seen:
            continue
        seen.add(p)
        paths.append(p)
    return paths


def choose_folder(prompt):
    script = 'set d to choose folder with prompt ' + _as_quote(prompt) + '\nreturn POSIX path of d'
    out = _osascript(script)
    folder = out.strip()
    if not folder:
        raise RuntimeError('No folder selected')
    return folder


def run_pick(mode, out_path, prompt):
    try:
        if mode == 'files':
            paths = choose_files(prompt)
            write_json(out_path, {'ok': True, 'paths': paths})
        else:
            folder = choose_folder(prompt)
            paths = collect_audio_files(folder)
            write_json(out_path, {'ok': True, 'paths': paths})
    except Cancelled:
        write_json(out_path, {'ok': True, 'cancelled': True, 'paths': []})
    except Exception as exc:
        write_json(out_path, {'ok': False, 'error': str(exc)})
        return 1
    return 0


def main(argv):
    if len(argv) < 2:
        sys.stderr.write('usage: amv_local_walk.py walk <folder> | pick-files <out.json> <prompt> | pick-folder <out.json> <prompt>\n')
        return 2
    cmd = argv[1]
    if cmd == 'walk':
        if len(argv) < 3:
            sys.stderr.write('walk requires a folder\n')
            return 2
        try:
            paths = collect_audio_files(argv[2])
        except Exception as exc:
            sys.stdout.write(json.dumps({'ok': False, 'error': str(exc)}, ensure_ascii=False))
            return 2
        if len(argv) >= 4:
            write_json(argv[3], {'ok': True, 'paths': paths})
        else:
            sys.stdout.write(json.dumps({'ok': True, 'paths': paths}, ensure_ascii=False))
        return 0
    if cmd == 'pick-dir':
        if len(argv) < 3:
            sys.stderr.write('pick-dir requires an output path\n')
            return 2
        out_path = argv[2]
        prompt = argv[3] if len(argv) >= 4 else 'Choose folder'
        try:
            folder = choose_folder(prompt)
            write_json(out_path, {'ok': True, 'cancelled': False, 'folder': folder, 'paths': [folder]})
        except Cancelled:
            write_json(out_path, {'ok': True, 'cancelled': True, 'folder': '', 'paths': []})
        except Exception as exc:
            write_json(out_path, {'ok': False, 'error': str(exc)})
            return 1
        return 0
    if cmd in ('pick-files', 'pick-folder'):
        if len(argv) < 3:
            sys.stderr.write(cmd + ' requires an output path\n')
            return 2
        out_path = argv[2]
        prompt = argv[3] if len(argv) >= 4 else ('Choose music folder' if cmd == 'pick-folder' else 'Choose audio files')
        return run_pick('folder' if cmd == 'pick-folder' else 'files', out_path, prompt)
    sys.stderr.write('unknown command: ' + cmd + '\n')
    return 2


if __name__ == '__main__':
    sys.exit(main(sys.argv))
