@echo off
cd /d "%~dp0"
if exist ".venv\Scripts\python.exe" (
    ".venv\Scripts\python.exe" tools\start_desk.py %*
) else (
    python tools\start_desk.py %*
)
if errorlevel 1 pause
