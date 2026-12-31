@echo off
cd /d "%~dp0"
set "PATH=%~dp0.tools\node;%PATH%"
start "" "http://localhost:5173"
call npm run dev
pause
