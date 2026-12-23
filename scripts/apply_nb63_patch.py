#!/usr/bin/env python3
"""Apply NB-63 patches to both index.html copies."""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
HTMLS = [
    ROOT / "webview-ui/AppleMusicVinyl/index.html",
    ROOT / "AppleMusicCD/webview-ui/AppleMusicVinyl/index.html",
]
PLATFORM = (Path(__file__).parent / "amv-downcode-platform.fragment.js").read_text()
CRYPTO = (Path(__file__).parent / "amv_downcode_crypto_inline.pyfragment").read_text()


def patch(html: str) -> str:
    if "function amvResolvePython3" in html:
        return html

    old_head = (
        "  // ======================= Downcode =======================\n"
        "  const DC_CACHE = '/tmp/amv-downcode-cache';\n"
        "  const DC_STATUS_DIR = '/tmp/amv-downcode-status';"
    )
    new_head = (
        PLATFORM
        + "\n  // ======================= Downcode =======================\n"
        "  const DC_SCRIPT_HASH_KEY = 'amv.dcScriptHash.v1';\n"
        "  const DC_CACHE = amvDcCacheRoot();\n"
        "  const DC_STATUS_DIR = amvDcStatusRoot();"
    )
    html = html.replace(old_head, new_head)

    html = html.replace(
        "import sys, os, json, base64, re, time, subprocess, urllib.request, urllib.error, struct, zlib, tarfile, html, shutil",
        "import sys, os, json, base64, re, time, subprocess, urllib.request, urllib.error, struct, zlib, tarfile, html, shutil, tempfile, zipfile",
        1,
    )
    if "def aes128_cbc_decrypt_nopad" not in html:
        html = html.replace("def _b64u(s):", CRYPTO + "\n\ndef _b64u(s):", 1)

    html = html.replace(
        "GD_CACHE = '/tmp/amv-downcode-cache'",
        "GD_CACHE = os.environ.get('AMV_DC_CACHE') or os.path.join(tempfile.gettempdir(), 'amv-downcode-cache')",
        1,
    )

    html = html.replace(
        """def _decrypt_attr(a, key16):
    ct = _b64u(a)
    p = subprocess.run(
        ['/usr/bin/openssl', 'enc', '-d', '-aes-128-cbc', '-nopad',
         '-K', key16.hex(), '-iv', '00' * 16],
        input=ct, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if p.returncode != 0:
        return ''
    pt = p.stdout.rstrip(b'\\x00')""",
        """def _decrypt_attr(a, key16):
    ct = _b64u(a)
    try:
        pt = _aes_cbc_nopad(ct, key16)
    except Exception:
        return ''
    pt = pt.rstrip(b'\\x00')""",
        1,
    )

    old_ctr = """                proc = subprocess.Popen(
                    ['/usr/bin/openssl', 'enc', '-d', '-aes-128-ctr', '-K', key16.hex(), '-iv', iv],
                    stdin=subprocess.PIPE, stdout=out_f, stderr=subprocess.DEVNULL)
                while True:
                    if abort_path and os.path.exists(abort_path):
                        cancelled = True
                        break
                    chunk = resp.read(262144)
                    if not chunk:
                        break
                    try:
                        proc.stdin.write(chunk)
                    except Exception:
                        break
                    got += len(chunk)
                    now = time.time()
                    if now - last_report >= 0.35:
                        last_report = now
                        _status(status_path, {'state': 'running', 'got': got, 'total': expected})
            if proc:
                try:
                    proc.stdin.close()
                except Exception:
                    pass
                rc = proc.wait()
            else:
                rc = 1"""

    new_ctr = """                dec = _MegaCtrDecryptor(key16, bytes.fromhex(iv))
                while True:
                    if abort_path and os.path.exists(abort_path):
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
                    now = time.time()
                    if now - last_report >= 0.35:
                        last_report = now
                        _status(status_path, {'state': 'running', 'got': got, 'total': expected})
                rc = 0
                proc = None"""
    html = html.replace(old_ctr, new_ctr, 1)

    html = html.replace(
        """def _gd_find_tool(ext):
    dirs = ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin']
    if ext == 'rar':
        names = ['unar', 'unrar', '7zz', '7z', '7za']
    else:
        names = ['7zz', '7z', '7za', 'unar']
    for d in dirs:
        for nm in names:
            p = os.path.join(d, nm)
            if os.path.isfile(p) and os.access(p, os.X_OK):
                return p
    return ''""",
        """def _gd_find_tool(ext):
    import shutil as _sh
    if ext == 'rar':
        names = ['unar', 'unrar', '7zz', '7z', '7za', '7z.exe', '7za.exe', '7zz.exe', 'WinRAR.exe']
    else:
        names = ['7zz', '7z', '7za', 'unar', '7z.exe', '7za.exe', '7zz.exe']
    dirs = ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin']
    if os.name == 'nt':
        pf = os.environ.get('ProgramFiles', 'C:\\\\Program Files')
        pf86 = os.environ.get('ProgramFiles(x86)', 'C:\\\\Program Files (x86)')
        dirs += [os.path.join(pf, '7-Zip'), os.path.join(pf86, '7-Zip'), os.path.join(pf, 'NanaZip'), os.path.join(pf, 'WinRAR')]
    for nm in names:
        w = _sh.which(nm)
        if w and os.path.isfile(w):
            return w
    for d in dirs:
        for nm in names:
            p = os.path.join(d, nm)
            if os.path.isfile(p) and os.access(p, os.X_OK):
                return p
    return ''""",
        1,
    )

    if "def _gd_extract_zip" not in html:
        zip_fn = '''def _gd_extract_zip(archive_path, extract_dir, abort_path):
    os.makedirs(extract_dir, exist_ok=True)
    try:
        with zipfile.ZipFile(archive_path, 'r') as zf:
            for info in zf.infolist():
                if _gd_check_abort(abort_path):
                    return {'ok': False, 'code': 'cancelled', 'error': 'Đã hủy giải nén'}
                name = str(info.filename or '').replace('\\\\', '/')
                if not name or name.endswith('/'):
                    continue
                parts = [x for x in name.split('/') if x and x not in ('.', '..')]
                if not parts:
                    continue
                dest = os.path.join(extract_dir, *parts)
                os.makedirs(os.path.dirname(dest) or extract_dir, exist_ok=True)
                with zf.open(info, 'r') as src, open(dest, 'wb') as out:
                    while True:
                        if _gd_check_abort(abort_path):
                            return {'ok': False, 'code': 'cancelled', 'error': 'Đã hủy giải nén'}
                        buf = src.read(262144)
                        if not buf:
                            break
                        out.write(buf)
        return {'ok': True}
    except Exception:
        return _gd_err('extract', 'Giải nén file zip thất bại')

'''
        html = html.replace("def _gd_extract_tar(archive_path, extract_dir, abort_path, status_path):", zip_fn + "def _gd_extract_tar(archive_path, extract_dir, abort_path, status_path):", 1)

    html = html.replace(
        """        if ext in ('tar', 'tar.gz'):
            r = _gd_extract_tar(archive_path, extract_dir, abort_path, status_path)
        elif ext in ('rar', '7z'):
            r = _gd_extract_tool(ext, archive_path, extract_dir, abort_path)
        else:
            r = _gd_err('unsupported', 'Định dạng file nén chưa được hỗ trợ')""",
        """        if ext in ('tar', 'tar.gz'):
            r = _gd_extract_tar(archive_path, extract_dir, abort_path, status_path)
        elif ext == 'zip':
            r = _gd_extract_zip(archive_path, extract_dir, abort_path)
        elif ext in ('rar', '7z'):
            r = _gd_extract_tool(ext, archive_path, extract_dir, abort_path)
        else:
            r = _gd_err('unsupported', 'Định dạng file nén chưa được hỗ trợ')""",
        1,
    )

    html = html.replace(
        """      const args = ['-S', '-c', DC_SCRIPT, cmd].concat(rest || [], [out]);
      const sr = await callResult('shell.spawn', { executable: '/usr/bin/python3', args, waitForExitMs: 30000 });""",
        """      let sr;
      try {
        const built = await dcBuildPyArgs(cmd, rest, out);
        sr = await dcSpawnPython(built.args.slice((built.py.args || []).length), 30000);
      } catch (e) {
        if (e && e.code === 'NO_PYTHON') return { ok: false, code: 'python', error: amvPythonMissingText() };
        throw e;
      }""",
        1,
    )

    for old in (
        """    const args = ['-S', '-c', DC_SCRIPT, 'gdprepare', lx.gdriveId || res.gdriveId || '', lx.resourceKey || res.resourceKey || '-', lx.archivePath, lx.extractDir, lx.archiveExt || '', String(lx.archiveSize || 0), statusPath];
    let spawnDiag = '';
    callResult('shell.spawn', { executable: '/usr/bin/python3', args }).then((sr) => {""",
        """        let args;
        if (item.gdrive) {
          if (item.gdrive.mode === 'zip') {
            args = ['-S', '-c', DC_SCRIPT, 'gdget', 'zip', album.gdriveId, album.resourceKey || '-', String(album.archiveSize || 0), String(item.gdrive.offset || 0), String(item.gdrive.compSize || 0), String(item.size || 0), String(item.gdrive.method || 0), String(item.gdrive.crc || 0), item.localPath, statusPath];
          } else {
            const fid = item.gdrive.id || album.gdriveId;
            const rk = (item.gdrive.resourceKey !== undefined && item.gdrive.resourceKey !== null) ? item.gdrive.resourceKey : (album.resourceKey || '');
            args = ['-S', '-c', DC_SCRIPT, 'gdget', 'file', fid, rk || '-', item.localPath, statusPath, String(item.size || 0)];
          }
        } else {
          args = ['-S', '-c', DC_SCRIPT, 'get', album.xh, item.h, item.key, item.localPath, statusPath, String(item.size || '')];
        }
        try { await call('file.mkdir', { path: DC_STATUS_DIR }); } catch (e) {}
        let spawnDiag = '';
        callResult('shell.spawn', { executable: '/usr/bin/python3', args }).then((sr) => {""",
    ):
        pass

    # gdrive prepare spawn
    html = html.replace(
        """    const args = ['-S', '-c', DC_SCRIPT, 'gdprepare', lx.gdriveId || res.gdriveId || '', lx.resourceKey || res.resourceKey || '-', lx.archivePath, lx.extractDir, lx.archiveExt || '', String(lx.archiveSize || 0), statusPath];
    let spawnDiag = '';
    callResult('shell.spawn', { executable: '/usr/bin/python3', args }).then((sr) => {""",
        """    let spawnDiag = '';
    dcBuildPyArgs('gdprepare', [lx.gdriveId || res.gdriveId || '', lx.resourceKey || res.resourceKey || '-', lx.archivePath, lx.extractDir, lx.archiveExt || '', String(lx.archiveSize || 0), statusPath]).then((built) => {
      return dcSpawnPython(built.args.slice((built.py.args || []).length));
    }).then((sr) => {""",
        1,
    )

    # download job spawn - replace args block
    html = html.replace(
        """        let args;
        if (item.gdrive) {
          if (item.gdrive.mode === 'zip') {
            args = ['-S', '-c', DC_SCRIPT, 'gdget', 'zip', album.gdriveId, album.resourceKey || '-', String(album.archiveSize || 0), String(item.gdrive.offset || 0), String(item.gdrive.compSize || 0), String(item.size || 0), String(item.gdrive.method || 0), String(item.gdrive.crc || 0), item.localPath, statusPath];
          } else {
            const fid = item.gdrive.id || album.gdriveId;
            const rk = (item.gdrive.resourceKey !== undefined && item.gdrive.resourceKey !== null) ? item.gdrive.resourceKey : (album.resourceKey || '');
            args = ['-S', '-c', DC_SCRIPT, 'gdget', 'file', fid, rk || '-', item.localPath, statusPath, String(item.size || 0)];
          }
        } else {
          args = ['-S', '-c', DC_SCRIPT, 'get', album.xh, item.h, item.key, item.localPath, statusPath, String(item.size || '')];
        }
        try { await call('file.mkdir', { path: DC_STATUS_DIR }); } catch (e) {}
        let spawnDiag = '';
        callResult('shell.spawn', { executable: '/usr/bin/python3', args }).then((sr) => {""",
        """        let jobArgs = null;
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
        try { await call('file.mkdir', { path: DC_STATUS_DIR }); } catch (e) {}
        let spawnDiag = '';
        dcBuildPyArgs(jobArgs[0], jobArgs.slice(1)).then((built) => dcSpawnPython(built.args.slice((built.py.args || []).length))).then((sr) => {""",
        1,
    )

    # abort touches
    html = html.replace(
        """      call('shell.spawn', { executable: '/bin/sh', args: ['-c', 'mkdir -p "$1" && : > "$2"', 'amvdcabort', DC_STATUS_DIR, job.abortPath], waitForExitMs: 1500 }).catch(() => {});""",
        """      dcTouchAbort(job.abortPath).catch(() => {});""",
    )
    html = html.replace(
        """          await call('shell.spawn', { executable: '/bin/sh', args: ['-c', 'mkdir -p "$1" && : > "$2"', 'amvdcabort', DC_STATUS_DIR, abortPath], waitForExitMs: 1500 });""",
        """          await dcTouchAbort(abortPath);""",
        1,
    )

    # save all
    html = html.replace(
        """      const script = [
        'album="$1"; shift',
        'base="$HOME/Music/Downcode"; dir="$base/$album"',
        'mkdir -p "$dir" || exit 1',
        'while [ "$#" -ge 2 ]; do',
        '  src="$1"; name="$2"; shift 2',
        '  cp -f "$src" "$dir/$name.part" && mv -f "$dir/$name.part" "$dir/$name" || exit 2',
        'done',
      ].join('\\n');
      await call('shell.spawn', { executable: '/bin/sh', args: ['-c', script, 'amvdcsave', albumDir].concat(pairs), waitForExitMs: 60000 });""",
        """      if (amvIsWindowsPlatform()) {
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
        ].join('\\n');
        await call('shell.spawn', { executable: '/bin/sh', args: ['-c', script, 'amvdcsave', albumDir].concat(pairs), waitForExitMs: 60000 });
      }""",
        1,
    )

    # dc path join in album build
    html = html.replace(
        "localPath: isLocal ? String(n.localPath) : (DC_CACHE + '/' + xh + '/' + nm),",
        "localPath: isLocal ? String(n.localPath) : amvJoinPath(DC_CACHE, xh, nm),",
        1,
    )
    html = html.replace(
        "localPath: cLocal ? String(cn.localPath) : (DC_CACHE + '/' + xh + '/' + dcSafeName(cn.name, 'cover.jpg')),",
        "localPath: cLocal ? String(cn.localPath) : amvJoinPath(DC_CACHE, xh, dcSafeName(cn.name, 'cover.jpg')),",
        1,
    )

    # detect downcode on Windows temp
    html = html.replace(
        "      if (/^\\/(?:private\\/)?tmp\\/amv-downcode-cache(?:\\/|$)/i.test(p) ||\n          /^~\\/Music\\/Downcode(?:\\/|$)/i.test(p) ||\n          /(?:^|\\/)Music\\/Downcode(?:\\/|$)/i.test(p)) return 'downcode';",
        "      if (/^\\/(?:private\\/)?tmp\\/amv-downcode-cache(?:\\/|$)/i.test(p) ||\n          /(?:^|[\\\\/])amv-downcode-cache(?:[\\\\/]|$)/i.test(p) ||\n          /^~\\/Music\\/Downcode(?:\\/|$)/i.test(p) ||\n          /(?:^|[\\\\/])Music[\\\\/]Downcode(?:[\\\\/]|$)/i.test(p)) return 'downcode';",
        1,
    )

    # stream proxy windows (str*)
    html = html.replace(
        """  function pyExecutable() {
    if (amvIsWindows()) return 'python';
    return '/usr/bin/python3';
  }""",
        """  async function pyExecutableAsync() {
    const py = await amvResolvePython3();
    if (!py) return 'python';
    return py.exe;
  }
  function pyExecutable() {
    if (amvIsWindows()) return 'python';
    return '/usr/bin/python3';
  }""",
        1,
    )

    html = html.replace(
        """      await call('shell.spawn', {
        executable: '/bin/sh',
        args: ['-c', STR_PY_SCRIPT, 'amvstrw', STREAM_PROXY_B64, STR_PROXY_SCRIPT],
        waitForExitMs: 12000,
      });""",
        """      const b64 = STREAM_PROXY_B64;
      const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      let text = '';
      for (let i = 0; i < bin.length; i++) text += String.fromCharCode(bin[i]);
      await call('file.write', { path: STR_PROXY_SCRIPT, content: text });""",
        1,
    )

    html = html.replace(
        """      const py = pyExecutable();
      const port = String(STR_PROXY_PORT);
      await call('shell.spawn', {
        executable: '/bin/sh',
        args: ['-c', STR_SPAWN_SCRIPT, 'amvstrspawn', token, STR_PROXY_INFO, STR_PROXY_SCRIPT, port, py],
        waitForExitMs: 1500,
      });""",
        """      const py = await pyExecutableAsync();
      const port = Number(STR_PROXY_PORT);
      const spawnArgs = amvIsWindows() ? ['-S', STR_PROXY_SCRIPT, '--port', String(port), '--token', token, '--idle', '1800'] : ['-S', STR_PROXY_SCRIPT, '--port', String(port), '--token', token, '--idle', '1800'];
      await call('shell.spawn', {
        executable: py,
        args: spawnArgs,
        waitForExitMs: 1500,
      });
      try { await call('file.write', { path: STR_PROXY_INFO, content: JSON.stringify({ port, token, pid: 0 }) }); } catch (e) {}""",
        1,
    )

    # i18n
    if "'dc.pythonMissing'" not in html:
        html = html.replace(
            "      'dc.codeInvalid': 'Mã code hoặc link không hợp lệ',",
            "      'dc.pythonMissing': 'Chưa tìm thấy Python 3 trên Windows. Cài Python 3 từ python.org hoặc Microsoft Store (tránh stub WindowsApps) và chọn “Add python.exe to PATH”, rồi thử lại.',\n      'dc.codeInvalid': 'Mã code hoặc link không hợp lệ',",
            1,
        )
        html = html.replace(
            "      'dc.codeInvalid': 'Invalid code or link',",
            "      'dc.pythonMissing': 'Python 3 was not found on Windows. Install Python 3 from python.org (avoid the WindowsApps stub), enable “Add python.exe to PATH”, then retry.',\n      'dc.codeInvalid': 'Invalid code or link',",
            1,
        )

    return html


def main():
    for p in HTMLS:
        text = p.read_text(encoding="utf-8")
        out = patch(text)
        p.write_text(out, encoding="utf-8")
        print("patched", p)


if __name__ == "__main__":
    main()