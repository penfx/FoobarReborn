@echo off
rem FoobarReborn — double-click installer for Windows
setlocal
if exist "%~dp0install.ps1" (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" %*
) else (
  powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://raw.githubusercontent.com/penfx/FoobarReborn/main/install.ps1 | iex"
)
set "STATUS=%ERRORLEVEL%"
echo.
pause
exit /b %STATUS%
