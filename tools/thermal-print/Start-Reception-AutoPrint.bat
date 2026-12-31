@echo off
title Clinic Reception - Auto-Print Mode (No Print Dialog)

:: Find Chrome or Edge
set "BROWSER="
if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" set "BROWSER=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not defined BROWSER if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" set "BROWSER=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
if not defined BROWSER if exist "%LocalAppData%\Google\Chrome\Application\chrome.exe" set "BROWSER=%LocalAppData%\Google\Chrome\Application\chrome.exe"
if not defined BROWSER if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" set "BROWSER=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if not defined BROWSER if exist "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" set "BROWSER=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"

if not defined BROWSER (
  echo Google Chrome or Microsoft Edge was not found on this PC.
  pause
  exit /b 1
)

echo.
echo ====================================================================
echo  Opening Reception Desk in SILENT AUTO-PRINT mode (--kiosk-printing)
echo ====================================================================
echo  Make sure your 80mm thermal printer is set as the Windows Default
echo  Printer in Windows Settings ^> Printers ^& scanners.
echo.

:: Uses a dedicated profile folder so --kiosk-printing works even if normal Chrome is already open
start "" "%BROWSER%" ^
  --user-data-dir="%LOCALAPPDATA%\CMS-Reception-AutoPrint" ^
  --kiosk-printing ^
  --app="https://sethsa.vercel.app/reception"
