@echo off
REM DataTech kollektoru (Windows). Node.js 22+ lazimdir: https://nodejs.org
cd /d "%~dp0"
if not exist node_modules (
  echo Paketler yuklenir...
  call npm install --omit=dev
)
:loop
node --env-file-if-exists=.env index.js
echo Kollektor dayandi, 10 saniye sonra yeniden basliyir...
timeout /t 10 > nul
goto loop
