@echo off
title Collaborative To-Do App
cd /d "%~dp0"

echo ======================================================
echo          Starting Collaborative To-Do App
echo ======================================================
echo.

where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [INFO] Node.js is not detected on your system.
    echo.
    echo Launching the To-Do App directly in your browser...
    start "" "%~dp0public\index.html"
    echo.
    echo [OK] The app is now open in your browser!
    echo Tasks and settings will be saved in your browser storage.
    echo.
    echo ------------------------------------------------------
    echo To enable the Node.js server and real-time team sharing:
    echo Install Node.js LTS from https://nodejs.org/
    echo ------------------------------------------------------
    echo.
    pause
    exit /b
)

echo [OK] Node.js detected! Starting server...
echo Opening http://localhost:3000 in your browser...
start "" http://localhost:3000
node server.js
pause
