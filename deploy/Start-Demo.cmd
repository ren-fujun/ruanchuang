@echo off
chcp 65001 >nul
cd /d "%~dp0"
"%~dp0runtime\node.exe" "%~dp0deploy\start-defense.mjs"
if errorlevel 1 (
  echo Demo startup failed. Check whether ports 5489 and 5490-5495 are already in use.
  pause
)
