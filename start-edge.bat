@echo off
cd /d "%~dp0"
set "PATH=%~dp0.tools\node;%PATH%"
start "" msedge --force_high_performance_gpu --disable-renderer-backgrounding --disable-background-timer-throttling "http://localhost:5173"
call npm run dev
pause
