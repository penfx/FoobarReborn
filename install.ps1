# FoobarReborn — AppleMusicCD Liquid Glass skin installer / updater for foobar2000 Windows
#
#   irm https://raw.githubusercontent.com/penfx/FoobarReborn/main/install.ps1 | iex
#   .\install.ps1
#   .\install.ps1 -FoobarDir "D:\foobar2000\profile" -ForceComponents
#
# Environment variables:
#   FOOBAR_DIR       foobar2000 profile folder (default: %APPDATA%\foobar2000-v2)
#   REPO_REF         branch or tag to download when piped (default: main)
#   FORCE_COMPONENTS set to 1 to reinstall/replace foo_ui_panels and foo_js_panel
#                    from components/ (the existing ones are backed up first)
#
# Compatible with Windows PowerShell 5.1 and PowerShell 7+.

param(
    [string]$FoobarDir = '',
    [switch]$ForceComponents
)

function Invoke-FoobarRebornInstall {
    param(
        [string]$FoobarDir,
        [bool]$Force
    )

    $progressPrefPrev = $ProgressPreference
    $ProgressPreference = 'SilentlyContinue'

    $ErrorActionPreference = 'Stop'

    $Repo = 'penfx/FoobarReborn'
    $Skin = 'AppleMusicCD'

    function Write-Info([string]$Message) { Write-Host $Message }
    function Write-Ok([string]$Message) { Write-Host ('✓ ' + $Message) -ForegroundColor Green }
    function Write-Warn([string]$Message) { Write-Host ('⚠ ' + $Message) -ForegroundColor Yellow }
    function Write-Fail([string]$Message) { Write-Host ('✗ ' + $Message) -ForegroundColor Red }

    function Join-Parts {
        param([string[]]$Parts)
        $result = ''
        foreach ($part in $Parts) {
            if ([string]::IsNullOrEmpty($part)) { continue }
            if ($result -eq '') { $result = $part }
            else { $result = [System.IO.Path]::Combine($result, $part) }
        }
        return $result
    }

    function Get-FileSha256([string]$Path) {
        $sha = [System.Security.Cryptography.SHA256]::Create()
        try {
            $fs = [System.IO.File]::OpenRead($Path)
            try {
                return ([BitConverter]::ToString($sha.ComputeHash($fs))).Replace('-', '').ToLowerInvariant()
            } finally {
                $fs.Close()
            }
        } finally {
            $sha.Dispose()
        }
    }

    function Write-AmvProgress([string]$Dir, [string]$Step, [string]$Err, [bool]$Done) {
        if ([string]::IsNullOrWhiteSpace($Dir)) { return }
        $pyDir = Join-Parts @($Dir, 'amv-python')
        New-Item -ItemType Directory -Path $pyDir -Force | Out-Null
        $payload = @{ step = $Step; done = [bool]$Done; error = [string]$Err } | ConvertTo-Json -Compress
        $path = Join-Parts @($pyDir, 'progress.json')
        [System.IO.File]::WriteAllText($path, $payload)
    }

    function Get-AmvPythonFailureHint([object]$ExitCode) {
        if ($null -eq $ExitCode) { return '' }
        $code = 0
        try { $code = [int]$ExitCode } catch { return '' }
        if ($code -eq -1073741515 -or $code -eq 3221225781) {
            return 'Có thể thiếu Microsoft Visual C++ 2015–2022 Redistributable (x64). Cài https://aka.ms/vs/17/release/vc_redist.x64.exe rồi chạy lại installer.'
        }
        return ''
    }

    function Format-AmvPythonProbeFailure([hashtable]$Probe, [string]$Context) {
        $parts = New-Object System.Collections.Generic.List[string]
        if ($Context) { [void]$parts.Add($Context) }
        if ($null -ne $Probe.ExitCode) { [void]$parts.Add(('Mã thoát: ' + $Probe.ExitCode)) }
        if ($Probe.Error) { [void]$parts.Add([string]$Probe.Error) }
        $stderr = ''
        if ($Probe.Stderr) { $stderr = ($Probe.Stderr | Out-String).Trim() }
        if ($stderr) { [void]$parts.Add(('stderr: ' + $stderr)) }
        $hint = Get-AmvPythonFailureHint -ExitCode $Probe.ExitCode
        if ($hint) { [void]$parts.Add($hint) }
        return ($parts -join ' ')
    }

    function Invoke-AmvPythonProbe([string]$Exe) {
        $result = @{
            Ok = $false
            ExitCode = $null
            Stdout = ''
            Stderr = ''
            Error = ''
        }
        if (-not (Test-Path -LiteralPath $Exe -PathType Leaf)) {
            $result.Error = 'python.exe không tồn tại: ' + $Exe
            return $result
        }
        $workDir = [System.IO.Path]::GetDirectoryName($Exe)
        try {
            $psi = New-Object System.Diagnostics.ProcessStartInfo
            $psi.FileName = $Exe
            $psi.Arguments = '-c "import sys"'
            $psi.UseShellExecute = $false
            $psi.CreateNoWindow = $true
            $psi.RedirectStandardOutput = $true
            $psi.RedirectStandardError = $true
            if ($workDir) { $psi.WorkingDirectory = $workDir }
            $proc = [System.Diagnostics.Process]::Start($psi)
            if (-not $proc) {
                $result.Error = 'Không khởi chạy được python.exe (Process.Start trả về null).'
                return $result
            }
            $result.Stdout = $proc.StandardOutput.ReadToEnd()
            $result.Stderr = $proc.StandardError.ReadToEnd()
            $proc.WaitForExit()
            $result.ExitCode = $proc.ExitCode
            if ($proc.ExitCode -eq 0) {
                $result.Ok = $true
            } else {
                $result.Error = 'python.exe thoát với mã ' + $proc.ExitCode
            }
        } catch {
            $result.Error = $_.Exception.Message
        }
        return $result
    }

    function Test-AmvPython([string]$Exe) {
        $probe = Invoke-AmvPythonProbe -Exe $Exe
        return [bool]$probe.Ok
    }

    function Unblock-AmvPath([string]$Path) {
        if (-not (Test-Path -LiteralPath $Path)) { return }
        if (Test-Path -LiteralPath $Path -PathType Leaf) {
            try { Unblock-File -LiteralPath $Path -ErrorAction SilentlyContinue } catch { }
            return
        }
        $items = Get-ChildItem -LiteralPath $Path -Recurse -Force -ErrorAction SilentlyContinue
        foreach ($item in $items) {
            try { Unblock-File -LiteralPath $item.FullName -ErrorAction SilentlyContinue } catch { }
        }
    }

    function Clear-AmvPythonEmbedDir([string]$PyDir) {
        if (-not (Test-Path -LiteralPath $PyDir -PathType Container)) { return }
        $items = Get-ChildItem -LiteralPath $PyDir -Force -ErrorAction SilentlyContinue
        foreach ($item in $items) {
            if ($item.Name -ieq 'progress.json') { continue }
            Remove-Item -LiteralPath $item.FullName -Recurse -Force -ErrorAction SilentlyContinue
        }
    }

    function Repair-AmvPythonPth([string]$PyDir) {
        $pthFiles = @(Get-ChildItem -LiteralPath $PyDir -Filter 'python*._pth' -File -ErrorAction SilentlyContinue)
        foreach ($pth in $pthFiles) {
            $content = [System.IO.File]::ReadAllText($pth.FullName)
            if ($pth.Name -match '^python(\d+)\._pth$') {
                $zipLine = 'python' + $Matches[1] + '.zip'
                if ($content -notmatch [regex]::Escape($zipLine)) {
                    $content = $zipLine + "`r`n" + $content
                }
            }
            if ($content -notmatch '(?m)^\.\s*$') {
                $content = $content.TrimEnd() + "`r`n.`r`n"
            }
            $content = $content -replace '#import site', 'import site'
            [System.IO.File]::WriteAllText($pth.FullName, $content)
        }
    }

    function Ensure-AmvEmbedVcRuntime([string]$PyDir) {
        $sysRoot = $env:WINDIR
        if ([string]::IsNullOrWhiteSpace($sysRoot)) { return }
        $sys32 = Join-Parts @($sysRoot, 'System32')
        foreach ($dll in @('vcruntime140_1.dll')) {
            $dest = Join-Parts @($PyDir, $dll)
            if (Test-Path -LiteralPath $dest -PathType Leaf) { continue }
            $src = Join-Parts @($sys32, $dll)
            if (Test-Path -LiteralPath $src -PathType Leaf) {
                try { Copy-Item -LiteralPath $src -Destination $dest -Force } catch { }
            }
        }
    }

    function Save-UrlFile([string]$Url, [string]$OutFile) {
        $downloaded = $false
        if (Get-Command curl.exe -ErrorAction SilentlyContinue) {
            & curl.exe -fsSL --retry 2 --connect-timeout 20 -o $OutFile $Url
            if ($LASTEXITCODE -eq 0) { $downloaded = $true }
        }
        if (-not $downloaded) {
            try {
                $wc = [System.Net.WebClient]::new()
                try { $wc.DownloadFile($Url, $OutFile) } finally { $wc.Dispose() }
                $downloaded = $true
            } catch {
                Invoke-WebRequest -UseBasicParsing -Uri $Url -OutFile $OutFile
            }
        }
        Unblock-AmvPath $OutFile
    }

    function Install-AmvPythonEmbedZip {
        param(
            [string]$PyDir,
            [string]$TempRoot,
            [string]$Url,
            [string]$ExpectSha,
            [string]$Label
        )
        $zip = Join-Parts @($TempRoot, ('python-embed-' + ($Label -replace '[^\w\.-]', '_') + '.zip'))
        try {
            Save-UrlFile $Url $zip
        } catch {
            throw ('Tải Python embed ' + $Label + ' thất bại: ' + $_.Exception.Message)
        }
        $got = Get-FileSha256 $zip
        if ($got -ne $ExpectSha) {
            throw ('SHA-256 Python embed ' + $Label + ' không khớp (mong đợi ' + $ExpectSha + ', nhận ' + $got + ')')
        }
        try {
            Clear-AmvPythonEmbedDir $PyDir
            Expand-Archive -LiteralPath $zip -DestinationPath $PyDir -Force
        } catch {
            throw ('Giải nén Python embed ' + $Label + ' thất bại: ' + $_.Exception.Message)
        }
        Unblock-AmvPath $PyDir
        Repair-AmvPythonPth $PyDir
        Ensure-AmvEmbedVcRuntime $PyDir
    }

    function Install-AmvPython([string]$Dir, [string]$TempRoot) {
        Write-AmvProgress $Dir 'start' '' $false
        $pyDir = Join-Parts @($Dir, 'amv-python')
        $exe = Join-Parts @($pyDir, 'python.exe')
        New-Item -ItemType Directory -Path $pyDir -Force | Out-Null
        Unblock-AmvPath $exe
        if (Test-AmvPython $exe) {
            Write-AmvProgress $Dir 'python-ready' '' $false
            Write-Ok ('Python embed: ' + $exe)
            return
        }
        $embedPlans = @(
            @{
                Label = '3.14.11'
                Url = 'https://www.python.org/ftp/python/3.14.11/python-3.14.11-embed-amd64.zip'
                Sha = '52b9775fe08eb7344068fb2ea161482cd78fdccbbe921603271cd60aaaec5964'
            },
            @{
                Label = '3.12.10'
                Url = 'https://www.python.org/ftp/python/3.12.10/python-3.12.10-embed-amd64.zip'
                Sha = '3a2c811dd1b6eb2b30a56e13be6aac4e4bcd99342b315d9255fcd83bcd2f814f'
            }
        )
        Write-AmvProgress $Dir 'download-python' '' $false
        $failures = New-Object System.Collections.Generic.List[string]
        foreach ($plan in $embedPlans) {
            Write-Info ('Đang tải Python embed: ' + $plan.Url)
            try {
                Write-AmvProgress $Dir 'extract-python' '' $false
                Install-AmvPythonEmbedZip -PyDir $pyDir -TempRoot $TempRoot -Url $plan.Url -ExpectSha $plan.Sha -Label $plan.Label
            } catch {
                [void]$failures.Add([string]$_.Exception.Message)
                Write-Warn $_.Exception.Message
                continue
            }
            $probe = Invoke-AmvPythonProbe -Exe $exe
            if ($probe.Ok) {
                Write-AmvProgress $Dir 'python-ready' '' $false
                if ($plan.Label -ne '3.14.11') {
                    Write-Warn ('Đã dùng Python embed dự phòng ' + $plan.Label + '.')
                }
                Write-Ok ('Python embed: ' + $exe)
                return
            }
            $detail = Format-AmvPythonProbeFailure -Probe $probe -Context ('Python embed ' + $plan.Label + ' không chạy được sau khi giải nén.')
            [void]$failures.Add($detail)
            Write-Warn $detail
        }
        if ($failures.Count -eq 0) {
            throw 'Python embed không chạy được sau khi giải nén.'
        }
        throw ($failures -join ' | ')
    }

    function Get-PeMachine {
        param([string]$FilePath)
        try {
            $fs = [System.IO.File]::Open($FilePath, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]::ReadWrite)
            try {
                if ($fs.Length -lt 0x40) { return $null }
                $br = New-Object System.IO.BinaryReader -ArgumentList $fs
                $fs.Seek(0x3C, [System.IO.SeekOrigin]::Begin) | Out-Null
                $peOffset = [int64]$br.ReadUInt32()
                if ($peOffset -lt 0 -or ($peOffset + 6) -gt $fs.Length) { return $null }
                $fs.Seek($peOffset, [System.IO.SeekOrigin]::Begin) | Out-Null
                $signature = $br.ReadUInt32()
                if ($signature -ne 0x00004550) { return $null }
                return $br.ReadUInt16()
            } finally {
                $fs.Close()
            }
        } catch {
            return $null
        }
    }

    $tempRoot = $null
    $state = @{ BackedUp = $false }

    try {
        Write-Host ''
        Write-Host ('FoobarReborn · ' + $Skin + ' — cài đặt / cập nhật skin cho foobar2000 Windows') -ForegroundColor Cyan
        Write-Host ''

        # Windows PowerShell 5.1 needs TLS 1.2 explicitly for GitHub downloads.
        try {
            [System.Net.ServicePointManager]::SecurityProtocol = [System.Net.ServicePointManager]::SecurityProtocol -bor [System.Net.SecurityProtocolType]::Tls12
        } catch { }

        $tempRoot = Join-Parts @([System.IO.Path]::GetTempPath(), ('foobarreborn-' + [System.Guid]::NewGuid().ToString('N').Substring(0, 8)))
        New-Item -ItemType Directory -Path $tempRoot -Force | Out-Null

        # ---- 1. Locate the source files ---------------------------------------------------------
        $source = $null
        $scriptDir = ''
        if ($PSScriptRoot) { $scriptDir = $PSScriptRoot }
        elseif ($MyInvocation.MyCommand.Path) { $scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path }

        $sourceCandidates = @()
        if ($scriptDir) { $sourceCandidates += $scriptDir }
        try { $sourceCandidates += (Get-Location).Path } catch { }

        foreach ($cand in $sourceCandidates) {
            if ([string]::IsNullOrWhiteSpace($cand)) { continue }
            $candMain = Join-Parts @($cand, $Skin, 'main.txt')
            $candWeb = Join-Parts @($cand, 'webview-ui', 'AppleMusicVinyl', 'index.html')
            if ((Test-Path -LiteralPath $candMain -PathType Leaf) -and (Test-Path -LiteralPath $candWeb -PathType Leaf)) {
                $source = $cand
                break
            }
        }

        if ($source) {
            Write-Info ('Nguồn: thư mục cục bộ ' + $source)
        } else {
            $RepoRef = $env:REPO_REF
            if ([string]::IsNullOrWhiteSpace($RepoRef)) { $RepoRef = 'main' }
            $zipUrl = 'https://github.com/' + $Repo + '/archive/refs/heads/' + $RepoRef + '.zip'
            if ($RepoRef -match '^v[0-9]') {
                $zipUrl = 'https://github.com/' + $Repo + '/archive/refs/tags/' + $RepoRef + '.zip'
            }
            $zipPath = Join-Parts @($tempRoot, 'src.zip')
            $extractDir = Join-Parts @($tempRoot, 'src')
            Write-Info ('Đang tải ' + $zipUrl + ' ...')
            try {
                $downloaded = $false
                if (Get-Command curl.exe -ErrorAction SilentlyContinue) {
                    & curl.exe -fsSL --retry 2 --connect-timeout 20 -o $zipPath $zipUrl
                    if ($LASTEXITCODE -eq 0) { $downloaded = $true }
                }
                if (-not $downloaded) {
                    try {
                        $wc = [System.Net.WebClient]::new()
                        try {
                            $wc.DownloadFile($zipUrl, $zipPath)
                        } finally {
                            $wc.Dispose()
                        }
                        $downloaded = $true
                    } catch {
                        Invoke-WebRequest -UseBasicParsing -Uri $zipUrl -OutFile $zipPath
                    }
                }
            } catch {
                throw ('Tải thất bại: ' + $zipUrl + ' — ' + $_.Exception.Message)
            }
            try {
                Expand-Archive -LiteralPath $zipPath -DestinationPath $extractDir -Force
            } catch {
                throw ('Giải nén thất bại: ' + $_.Exception.Message)
            }
            $extractedDirs = Get-ChildItem -LiteralPath $extractDir -Directory
            foreach ($d in $extractedDirs) {
                $dMain = Join-Parts @($d.FullName, $Skin, 'main.txt')
                $dWeb = Join-Parts @($d.FullName, 'webview-ui', 'AppleMusicVinyl', 'index.html')
                if ((Test-Path -LiteralPath $dMain -PathType Leaf) -and (Test-Path -LiteralPath $dWeb -PathType Leaf)) {
                    $source = $d.FullName
                    break
                }
            }
            if (-not $source) { throw ('Không tìm thấy ' + $Skin + '/main.txt trong gói tải về.') }
            Write-Ok 'Đã tải và giải nén.'
        }

        $webSource = Join-Parts @($source, 'webview-ui', 'AppleMusicVinyl', 'index.html')
        if (-not (Test-Path -LiteralPath $webSource -PathType Leaf)) {
            throw 'Thiếu webview-ui/AppleMusicVinyl/index.html trong nguồn.'
        }

        # ---- 2. Check the foobar2000 profile ----------------------------------------------------
        if ([string]::IsNullOrWhiteSpace($FoobarDir)) {
            $appData = $env:APPDATA
            if ([string]::IsNullOrWhiteSpace($appData)) {
                if (-not [string]::IsNullOrWhiteSpace($env:USERPROFILE)) {
                    $appData = Join-Parts @($env:USERPROFILE, 'AppData', 'Roaming')
                } else {
                    $appData = Join-Parts @($HOME, 'AppData', 'Roaming')
                }
            }
            $FoobarDir = Join-Parts @($appData, 'foobar2000-v2')
        }
        $FoobarDir = [Environment]::ExpandEnvironmentVariables($FoobarDir.Trim().Trim('"'))
        if ($FoobarDir.StartsWith('~')) {
            $FoobarDir = Join-Parts @($HOME, $FoobarDir.Substring(1).TrimStart('\', '/'))
        }
        $FoobarDir = [System.IO.Path]::GetFullPath($FoobarDir)

        $exeCandidates = New-Object System.Collections.Generic.List[string]

        # Portable install: -FoobarDir may point at the program folder (with foobar2000.exe
        # and a profile\ subfolder) or directly at its profile folder.
        $foobarExeInDir = Join-Parts @($FoobarDir, 'foobar2000.exe')
        if (Test-Path -LiteralPath $foobarExeInDir -PathType Leaf) {
            $exeCandidates.Add($foobarExeInDir)
            $profileSub = Join-Parts @($FoobarDir, 'profile')
            $configDirect = Join-Parts @($FoobarDir, 'config.sqlite')
            if (Test-Path -LiteralPath $profileSub -PathType Container) {
                $FoobarDir = $profileSub
            } elseif (-not (Test-Path -LiteralPath $configDirect -PathType Leaf)) {
                $FoobarDir = $profileSub
            }
        }
        $parentDir = Split-Path -Parent $FoobarDir
        if ($parentDir) {
            $parentExe = Join-Parts @($parentDir, 'foobar2000.exe')
            if (Test-Path -LiteralPath $parentExe -PathType Leaf) { $exeCandidates.Add($parentExe) }
        }

        $programFiles = $env:ProgramFiles
        if (-not [string]::IsNullOrWhiteSpace($programFiles)) {
            $pfExe = Join-Parts @($programFiles, 'foobar2000', 'foobar2000.exe')
            if (Test-Path -LiteralPath $pfExe -PathType Leaf) { $exeCandidates.Add($pfExe) }
        }
        $programFilesX86 = [Environment]::GetEnvironmentVariable('ProgramFiles(x86)')
        if (-not [string]::IsNullOrWhiteSpace($programFilesX86)) {
            $pf86Exe = Join-Parts @($programFilesX86, 'foobar2000', 'foobar2000.exe')
            if (Test-Path -LiteralPath $pf86Exe -PathType Leaf) { $exeCandidates.Add($pf86Exe) }
        }
        if (-not [string]::IsNullOrWhiteSpace($env:LOCALAPPDATA)) {
            $localExe = Join-Parts @($env:LOCALAPPDATA, 'Programs', 'foobar2000', 'foobar2000.exe')
            if (Test-Path -LiteralPath $localExe -PathType Leaf) { $exeCandidates.Add($localExe) }
        }

        $registryRoots = @(
            'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*',
            'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*',
            'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*'
        )
        foreach ($regRoot in $registryRoots) {
            try {
                $regEntries = Get-ItemProperty -Path $regRoot -ErrorAction SilentlyContinue
                foreach ($entry in $regEntries) {
                    if ($entry.DisplayName -like 'foobar2000*' -and $entry.InstallLocation) {
                        $regExe = Join-Parts @([string]$entry.InstallLocation, 'foobar2000.exe')
                        if (Test-Path -LiteralPath $regExe -PathType Leaf) { $exeCandidates.Add($regExe) }
                    }
                }
            } catch { }
        }

        $foobarExe = $null
        foreach ($candidate in $exeCandidates) {
            if ($candidate -and (Test-Path -LiteralPath $candidate -PathType Leaf)) {
                $foobarExe = $candidate
                break
            }
        }

        $arch = 'x64'
        $archLabel = 'x64 (64-bit)'
        $componentsFolder = 'user-components-x64'
        $dllSubdir = 'x64'
        $archDetected = $false
        if ($foobarExe) {
            $machine = Get-PeMachine -FilePath $foobarExe
            if ($machine -eq 0x8664) {
                $arch = 'x64'
                $archLabel = 'x64 (64-bit)'
                $componentsFolder = 'user-components-x64'
                $dllSubdir = 'x64'
                $archDetected = $true
            } elseif ($machine -eq 0x014c) {
                $arch = 'x86'
                $archLabel = 'x86 (32-bit)'
                $componentsFolder = 'user-components'
                $dllSubdir = ''
                $archDetected = $true
            } elseif ($machine -eq 0xA641 -or $machine -eq 0xAA64) {
                $arch = 'arm64ec'
                $archLabel = 'ARM64EC (Windows on ARM)'
                $componentsFolder = 'user-components-arm64ec'
                $dllSubdir = 'arm64ec'
                $archDetected = $true
            }
        }
        if ($archDetected) {
            Write-Info ('foobar2000: ' + $foobarExe + ' — kiến trúc ' + $archLabel)
        } else {
            if ($foobarExe) {
                Write-Warn ('Không xác định được kiến trúc của ' + $foobarExe + ' — mặc định dùng x64 (64-bit).')
            } else {
                Write-Warn 'Chưa thấy foobar2000.exe — mặc định dùng x64 (64-bit). Hãy cài foobar2000 v2 trước khi mở skin.'
            }
        }

        $profileFresh = $false
        if (-not (Test-Path -LiteralPath (Join-Parts @($FoobarDir, 'config.sqlite'))) -and
            -not (Test-Path -LiteralPath (Join-Parts @($FoobarDir, 'config.sqlite.bad'))) -and
            -not (Test-Path -LiteralPath (Join-Parts @($FoobarDir, 'playlists-v2.0'))) -and
            -not (Test-Path -LiteralPath (Join-Parts @($FoobarDir, 'metadb.sqlite')))) {
            $profileFresh = $true
        }
        if (-not (Test-Path -LiteralPath $FoobarDir -PathType Container)) {
            Write-Info ('Chưa có thư mục cấu hình foobar2000: ' + $FoobarDir + ' — sẽ tạo mới.')
        }
        New-Item -ItemType Directory -Path $FoobarDir -Force | Out-Null
        Install-AmvPython -Dir $FoobarDir -TempRoot $tempRoot

        $compBaseDir = Join-Parts @($FoobarDir, $componentsFolder)
        $compSkinDir = Join-Parts @($compBaseDir, 'foo_ui_panels')
        $profileSkinDir = Join-Parts @($FoobarDir, 'foo_ui_panels')
        $layoutSkinsRoot = Join-Parts @($FoobarDir, 'foo_ui_panels-skins')
        $layoutSkinDir = Join-Parts @($layoutSkinsRoot, $Skin)
        $installLayoutSkin = Test-Path -LiteralPath $layoutSkinsRoot -PathType Container
        foreach ($dir in @($compBaseDir, $compSkinDir, $profileSkinDir)) {
            New-Item -ItemType Directory -Path $dir -Force | Out-Null
        }
        Write-Info ('Thư mục foobar2000: ' + $FoobarDir)
        Write-Info ('Component (' + $arch + '): ' + $compBaseDir)

        $foobarRunning = $false
        try {
            $foobarProcesses = Get-Process -Name 'foobar2000' -ErrorAction SilentlyContinue
            if ($foobarProcesses) { $foobarRunning = $true }
        } catch { }
        if ($foobarRunning) {
            Write-Warn 'foobar2000 đang chạy — nên đóng foobar2000 trước khi cài. Skin vẫn được cập nhật; component đang bị khoá sẽ được giữ nguyên.'
        }

        if ($profileFresh) {
            Write-Info 'Hồ sơ foobar2000 mới — sẽ cài skin và component.'
        }

        # ---- 3. Back up the existing installation ----------------------------------------------
        $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
        $backupRoot = Join-Parts @($FoobarDir, '.backups')
        $backupDir = Join-Parts @($backupRoot, ($Skin + '-' + $stamp))
        $backupSuffix = 1
        while (Test-Path -LiteralPath $backupDir) {
            $backupDir = Join-Parts @($backupRoot, ($Skin + '-' + $stamp + '-' + $backupSuffix))
            $backupSuffix++
        }

        function Backup-RelativePath {
            param([string[]]$Parts)
            $allSrc = @($FoobarDir) + $Parts
            $srcPath = Join-Parts $allSrc
            if (Test-Path -LiteralPath $srcPath) {
                $allDst = @($backupDir) + $Parts
                $dstPath = Join-Parts $allDst
                $dstParent = Split-Path -Parent $dstPath
                if ($dstParent -and -not (Test-Path -LiteralPath $dstParent)) {
                    New-Item -ItemType Directory -Path $dstParent -Force | Out-Null
                }
                Copy-Item -LiteralPath $srcPath -Destination $dstPath -Recurse -Force
                $state.BackedUp = $true
            }
        }

        $skinItems = @('main.txt', 'foo_ui_panels.ini', 'js', 'images', 'preview.png', 'webview-ui')
        $compSkinParts = @($componentsFolder, 'foo_ui_panels')
        $profSkinParts = @('foo_ui_panels')
        foreach ($item in $skinItems) {
            Backup-RelativePath ($compSkinParts + $item)
            Backup-RelativePath ($profSkinParts + $item)
        }
        Backup-RelativePath @('AppleMusicCD')
        Backup-RelativePath @('webview-ui', 'AppleMusicVinyl')
        Backup-RelativePath @('foo_ui_panels', 'AppleMusicCD')
        if ($installLayoutSkin) {
            Backup-RelativePath @('foo_ui_panels-skins', $Skin)
        }

        function Move-StrayTxtToBackup {
            param([string[]]$RootParts)
            $rootPath = Join-Parts (@($FoobarDir) + $RootParts)
            if (-not (Test-Path -LiteralPath $rootPath -PathType Container)) { return }
            $txtFiles = Get-ChildItem -LiteralPath $rootPath -File -Filter '*.txt' -ErrorAction SilentlyContinue
            foreach ($txt in $txtFiles) {
                if ($txt.Name -ieq 'main.txt') { continue }
                $dstPath = Join-Parts (@($backupDir) + $RootParts + $txt.Name)
                $dstParent = Split-Path -Parent $dstPath
                if ($dstParent -and -not (Test-Path -LiteralPath $dstParent)) {
                    New-Item -ItemType Directory -Path $dstParent -Force | Out-Null
                }
                Move-Item -LiteralPath $txt.FullName -Destination $dstPath -Force
                $state.BackedUp = $true
            }
        }

        # Any other top-level .txt in the skin folders makes Panels UI's main script choice ambiguous.
        Move-StrayTxtToBackup @($componentsFolder, 'foo_ui_panels')
        Move-StrayTxtToBackup @('foo_ui_panels')

        if ($state.BackedUp) {
            Write-Ok ('Đã sao lưu bản cũ vào ' + $backupDir)
        } else {
            Write-Info 'Chưa có bản cài cũ — cài mới.'
        }

        # ---- 4. Install bundled components (foo_ui_panels, foo_js_panel) -------------------------
        function Install-Component {
            param([string]$Name, [string]$Version, [string]$PackageFile)
            $pkgPath = Join-Parts @($source, 'components', $PackageFile)
            $destDir = Join-Parts @($compBaseDir, $Name)
            $dllName = $Name + '.dll'
            $destDll = Join-Parts @($destDir, $dllName)

            if (-not (Test-Path -LiteralPath $pkgPath -PathType Leaf)) {
                Write-Warn ('Thiếu gói component ' + $PackageFile + ' trong components/ — bỏ qua cài tự động ' + $Name + '.')
                return $false
            }
            $exists = Test-Path -LiteralPath $destDll -PathType Leaf
            if ($exists -and -not $Force) {
                Write-Info ('Component ' + $Name + ' đã có — giữ nguyên.')
                return $true
            }
            if ($exists -and $Force -and $foobarRunning) {
                Write-Warn ('foobar2000 đang chạy — không ghi đè component ' + $Name + '. Hãy đóng foobar2000 rồi chạy lại installer.')
                return $true
            }

            $compExtract = Join-Parts @($tempRoot, ('component-' + $Name + '-' + [System.Guid]::NewGuid().ToString('N').Substring(0, 6)))
            # Windows PowerShell 5.1 Expand-Archive only accepts .zip paths, so extract from a .zip copy.
            $pkgZip = Join-Parts @($tempRoot, ('component-' + $Name + '-' + [System.Guid]::NewGuid().ToString('N').Substring(0, 6) + '.zip'))
            try {
                New-Item -ItemType Directory -Path $compExtract -Force | Out-Null
                Copy-Item -LiteralPath $pkgPath -Destination $pkgZip -Force
                Expand-Archive -LiteralPath $pkgZip -DestinationPath $compExtract -Force
            } catch {
                Write-Warn ('Không giải nén được ' + $PackageFile + ' (' + $_.Exception.Message + ') — bỏ qua cài tự động ' + $Name + '.')
                if (Test-Path -LiteralPath $compExtract) { Remove-Item -LiteralPath $compExtract -Recurse -Force -ErrorAction SilentlyContinue }
                if (Test-Path -LiteralPath $pkgZip) { Remove-Item -LiteralPath $pkgZip -Force -ErrorAction SilentlyContinue }
                return $false
            }
            if (Test-Path -LiteralPath $pkgZip) { Remove-Item -LiteralPath $pkgZip -Force -ErrorAction SilentlyContinue }

            if ($dllSubdir) {
                $extractedDll = Join-Parts @($compExtract, $dllSubdir, $dllName)
            } else {
                $extractedDll = Join-Parts @($compExtract, $dllName)
            }
            if (-not (Test-Path -LiteralPath $extractedDll -PathType Leaf)) {
                Write-Warn ('Gói ' + $PackageFile + ' không chứa ' + $dllSubdir + '/' + $dllName + ' hợp lệ — bỏ qua cài tự động ' + $Name + '.')
                Remove-Item -LiteralPath $compExtract -Recurse -Force -ErrorAction SilentlyContinue
                return $false
            }

            if ($exists) {
                $relParts = @($componentsFolder, $Name, $dllName)
                Backup-RelativePath $relParts
                Write-Ok ('Đã sao lưu component cũ ' + $Name + ' vào ' + (Join-Parts (@($backupDir) + $relParts)))
            }

            try {
                if (-not (Test-Path -LiteralPath $destDir -PathType Container)) {
                    New-Item -ItemType Directory -Path $destDir -Force | Out-Null
                }
                Copy-Item -LiteralPath $extractedDll -Destination $destDll -Force
            } catch {
                Write-Warn ('Không ghi được component ' + $Name + ' (' + $_.Exception.Message + ') — hãy đóng foobar2000 rồi thử lại.')
                Remove-Item -LiteralPath $compExtract -Recurse -Force -ErrorAction SilentlyContinue
                return $false
            }
            Remove-Item -LiteralPath $compExtract -Recurse -Force -ErrorAction SilentlyContinue

            if (Test-Path -LiteralPath $destDll -PathType Leaf) {
                Write-Ok ('Component ' + $Name + ' ' + $Version + ': ' + $destDll)
                return $true
            }
            Write-Warn ('Cài ' + $Name + ' chưa đầy đủ — thiếu ' + $destDll)
            return $false
        }

        $componentSpecs = @(
            @{ Name = 'foo_ui_panels'; Version = '1.31.0'; Package = 'foo_ui_panels_1.31.0.fb2k-component' },
            @{ Name = 'foo_js_panel'; Version = '1.20.0'; Package = 'foo_js_panel_1.20.0.fb2k-component' }
        )
        foreach ($spec in $componentSpecs) {
            $installedDll = Join-Parts @($compBaseDir, $spec.Name, ($spec.Name + '.dll'))
            $alreadyInstalled = Test-Path -LiteralPath $installedDll -PathType Leaf
            if ($Force -or -not $alreadyInstalled) {
                [void](Install-Component -Name $spec.Name -Version $spec.Version -PackageFile $spec.Package)
            } else {
                Write-Info ('Component ' + $spec.Name + ' đã có — giữ nguyên (dùng -ForceComponents hoặc FORCE_COMPONENTS=1 để cài lại).')
            }
        }

        # ---- 5. Install skin --------------------------------------------------------------------
        # Panels UI (reborn) on Windows uses component_dir() — the folder of foo_ui_panels.dll,
        # i.e. user-components-<arch>\foo_ui_panels — as its default skin directory.
        # If Panels UI has already run its first-run wizard, it may instead load
        # <profile>\foo_ui_panels-skins\<active_skin>; refresh our skin there when that folder exists.
        # We also mirror the macOS layout under <profile>\foo_ui_panels and <profile>\AppleMusicCD.
        function Install-SkinFolder {
            param([string]$Destination, [string]$Label, [bool]$ReplaceWhole)
            $skinSrc = Join-Parts @($source, $Skin)
            if ($ReplaceWhole -and (Test-Path -LiteralPath $Destination)) {
                Remove-Item -LiteralPath $Destination -Recurse -Force
            }
            if (-not (Test-Path -LiteralPath $Destination -PathType Container)) {
                New-Item -ItemType Directory -Path $Destination -Force | Out-Null
            }
            if (-not $ReplaceWhole) {
                foreach ($item in $skinItems) {
                    $target = Join-Parts @($Destination, $item)
                    if (Test-Path -LiteralPath $target) { Remove-Item -LiteralPath $target -Recurse -Force }
                }
            }
            $children = Get-ChildItem -LiteralPath $skinSrc -Force
            foreach ($child in $children) {
                Copy-Item -LiteralPath $child.FullName -Destination $Destination -Recurse -Force
            }
            Write-Ok ($Label + ': ' + $Destination + [System.IO.Path]::DirectorySeparatorChar)
        }

        Write-AmvProgress $FoobarDir 'copy-skin' '' $false
        Install-SkinFolder -Destination $compSkinDir -Label 'Skin (mặc định Panels UI trên Windows)' -ReplaceWhole $false
        if ($installLayoutSkin) {
            Install-SkinFolder -Destination $layoutSkinDir -Label 'Skin (foo_ui_panels-skins)' -ReplaceWhole $true
        }
        Install-SkinFolder -Destination $profileSkinDir -Label 'Skin (mặc định Panels UI)' -ReplaceWhole $false
        Install-SkinFolder -Destination (Join-Parts @($FoobarDir, $Skin)) -Label 'Skin' -ReplaceWhole $true

        $legacySkinDir = Join-Parts @($FoobarDir, 'foo_ui_panels', $Skin)
        if (Test-Path -LiteralPath $legacySkinDir -PathType Container) {
            Install-SkinFolder -Destination $legacySkinDir -Label ('Đã đồng bộ bản cũ trong foo_ui_panels/' + $Skin) -ReplaceWhole $true
        }

        $webDestDir = Join-Parts @($FoobarDir, 'webview-ui', 'AppleMusicVinyl')
        New-Item -ItemType Directory -Path $webDestDir -Force | Out-Null
        $webDest = Join-Parts @($webDestDir, 'index.html')
        Copy-Item -LiteralPath $webSource -Destination $webDest -Force
        Write-Ok ('Giao diện WebView: ' + $webDest)

        if (-not (Test-Path -LiteralPath (Join-Parts @($compSkinDir, 'main.txt')) -PathType Leaf)) {
            throw ('Cài đặt không thành công: thiếu ' + (Join-Parts @($compSkinDir, 'main.txt')))
        }
        if ($installLayoutSkin -and -not (Test-Path -LiteralPath (Join-Parts @($layoutSkinDir, 'main.txt')) -PathType Leaf)) {
            throw ('Cài đặt không thành công: thiếu ' + (Join-Parts @($layoutSkinDir, 'main.txt')))
        }
        if (-not (Test-Path -LiteralPath (Join-Parts @($profileSkinDir, 'main.txt')) -PathType Leaf)) {
            throw ('Cài đặt không thành công: thiếu ' + (Join-Parts @($profileSkinDir, 'main.txt')))
        }
        if (-not (Test-Path -LiteralPath (Join-Parts @($FoobarDir, $Skin, 'main.txt')) -PathType Leaf)) {
            throw ('Cài đặt không thành công: thiếu ' + $Skin + '/main.txt')
        }
        if (-not (Test-Path -LiteralPath $webDest -PathType Leaf) -or ((Get-Item -LiteralPath $webDest).Length -le 0)) {
            throw 'Cài đặt không thành công: thiếu index.html'
        }

        # ---- 6. Component checks ----------------------------------------------------------------
        Write-Host ''
        Write-Host 'Thành phần cần thiết:' -ForegroundColor Cyan
        $missing = $false
        if (Test-Path -LiteralPath (Join-Parts @($compBaseDir, 'foo_ui_panels', 'foo_ui_panels.dll')) -PathType Leaf) {
            Write-Ok 'Panels UI (reborn) — foo_ui_panels đã cài'
        } else {
            Write-Warn 'Chưa thấy Panels UI (reborn) — foo_ui_panels. Cài component này trong Preferences → Components.'
            $missing = $true
        }
        if (Test-Path -LiteralPath (Join-Parts @($compBaseDir, 'foo_js_panel', 'foo_js_panel.dll')) -PathType Leaf) {
            Write-Ok 'JS Panel — foo_js_panel đã cài'
        } else {
            Write-Warn 'Chưa thấy JS Panel — foo_js_panel. Cần component này để hiện giao diện Liquid Glass (Web Panel).'
            $missing = $true
        }

        # Windows usually has no sqlite3, so config.sqlite is never modified by this installer.
        # Activating Panels UI (reborn) is left to Preferences → Display → User interface module.

        # ---- 7. Next steps ----------------------------------------------------------------------
        Write-Host ''
        Write-Host 'Hoàn tất. Các bước tiếp theo:' -ForegroundColor Green
        Write-Info ('  1. Mở (hoặc khởi động lại) foobar2000 — skin ' + $Skin + ' sẽ tự hiện.')
        Write-Info '  2. Preferences → Display → User interface module → chọn Panels UI (reborn) → khởi động lại foobar2000.'
        Write-Info ('     Skin đã nằm sẵn trong thư mục mặc định của Panels UI trên Windows: ' + $compSkinDir)
        if ($installLayoutSkin) {
            Write-Info ('     Đã cập nhật cả: ' + $layoutSkinDir)
        }
        Write-Info ('     Bản sao: ' + $profileSkinDir + ' và ' + (Join-Parts @($FoobarDir, $Skin)))
        Write-Info '  3. Nếu skin chưa hiện: trong Preferences → Display → Panels UI (reborn), chọn thư mục skin AppleMusicCD.'
        Write-Info '     Nếu skin chưa cập nhật: chuột phải lên panel → Reload, hoặc mở lại foobar2000.'
        Write-Info '     Trên Windows, Web Panel cần Microsoft Edge WebView2 Runtime (Windows 11 đã có sẵn).'
        if ($foobarRunning) {
            Write-Warn 'foobar2000 đang chạy lúc cài — hãy thoát hẳn foobar2000 rồi chạy lại installer nếu component chưa được cập nhật.'
        }
        if ($state.BackedUp) {
            Write-Info ''
            Write-Info ('Khôi phục bản cũ nếu cần: chép lại từ ' + $backupDir)
        }
        if ($missing) {
            Write-Info ''
            Write-Warn 'Một số component còn thiếu — xem cảnh báo ở trên.'
        }
        Write-AmvProgress $FoobarDir 'done' '' $true
        Write-Host ''
        return 0
    } catch {
        try { Write-AmvProgress $FoobarDir 'error' $_.Exception.Message $false } catch { }
        Write-Fail $_.Exception.Message
        return 1
    } finally {
        $ProgressPreference = $progressPrefPrev
        if ($tempRoot -and (Test-Path -LiteralPath $tempRoot)) {
            try { Remove-Item -LiteralPath $tempRoot -Recurse -Force -ErrorAction SilentlyContinue } catch { }
        }
    }
}

$exitCode = 0
[bool]$force = $false
$force = [bool]($ForceComponents -and $ForceComponents.IsPresent)
if (-not $force) {
    $envForce = $env:FORCE_COMPONENTS
    if ($envForce -and ($envForce.Trim() -match '^(1|true|yes|on)$')) { $force = $true }
}
if ([string]::IsNullOrWhiteSpace($FoobarDir)) {
    $FoobarDir = $env:FOOBAR_DIR
}

try {
    $exitCode = Invoke-FoobarRebornInstall -FoobarDir $FoobarDir -Force $force
} catch {
    Write-Host ('✗ ' + $_.Exception.Message) -ForegroundColor Red
    $exitCode = 1
}

# Do not call exit when piped into iex (no script path) — it would close the user's PowerShell window.
if ($PSCommandPath) {
    exit $exitCode
}
