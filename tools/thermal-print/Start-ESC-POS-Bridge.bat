@echo off
title Clinic Thermal Print Bridge (localhost:9100)

:: Optional: set your exact Windows thermal printer name below,
:: or leave blank to automatically use your Windows Default Printer.
:: Example: set PRINTER_NAME=XP-80C
set PRINTER_NAME=

cd /d "%~dp0"
node print-bridge.js
pause
