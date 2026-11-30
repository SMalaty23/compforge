@echo off
rem CompForge: double-click to open it. No terminal and no Rust needed.
rem It starts the app on this PC only and opens it in a window of its own.
rem Closing that window stops it. How it works: apps\desktop\scripts\launch.ts
setlocal
title CompForge
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo CompForge needs Node.js 23.6 or newer. Get it from https://nodejs.org and start this again.
  pause
  exit /b 1
)
node -e "const [major, minor] = process.versions.node.split('.').map(Number); process.exit(major > 23 || (major === 23 && minor >= 6) ? 0 : 1)"
if errorlevel 1 (
  echo CompForge needs Node.js 23.6 or newer, and this PC has an older one. Get it from https://nodejs.org and start this again.
  pause
  exit /b 1
)

node apps\desktop\scripts\launch.ts %*
if errorlevel 1 pause
