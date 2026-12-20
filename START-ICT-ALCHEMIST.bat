@echo off
title ICT x Alchemist - Real-Time Chart App
cd /d "%~dp0"
echo Menjalankan ICT x Alchemist Server di http://localhost:8080 ...
start "" "http://localhost:8080"
node server.js
pause
