@echo off
title TradePulse NSE F&O Analytics Terminal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js is not installed. Please install Node.js LTS from https://nodejs.org/
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo First-time setup: installing packages...
  call npm install --legacy-peer-deps
  if errorlevel 1 (
    echo [ERROR] npm install failed. Check your internet connection and try again.
    pause
    exit /b 1
  )
)

echo.
echo Starting NSE F&O Terminal on http://localhost:3000 ...
echo No API key is needed. Keep this window open while trading.
echo.

start "" cmd /c "timeout /t 4 /nobreak >nul & start http://localhost:3000"
call npm run dev
pause
