@echo off
REM Menyalakan backend BAZZXX AI (Windows)
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js belum terpasang. Pasang Node.js 16 atau lebih baru dari https://nodejs.org lalu jalankan lagi.
  pause
  exit /b 1
)
node server.js
pause
