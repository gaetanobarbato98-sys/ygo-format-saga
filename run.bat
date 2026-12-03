@echo off
setlocal
title YGO Format Saga
cd /d "%~dp0"

echo.
echo  ==========================================
echo     YGO Format Saga - avvio
echo  ==========================================
echo.

rem ---- requisiti --------------------------------------------------------------
where git >nul 2>nul
if errorlevel 1 goto :nogit
where node >nul 2>nul
if errorlevel 1 goto :nonode
node -e "const v=process.versions.node.split('.').map(Number);process.exit(v[0]>22||(v[0]===22&&v[1]>=13)?0:1)"
if errorlevel 1 goto :oldnode

rem ---- aggiornamento del gioco -------------------------------------------------
if not exist ".git" goto :data
echo [1/5] Controllo aggiornamenti del gioco...
rem i file rigenerati a ogni avvio (bustine, package-lock) bloccherebbero il pull: si ripristinano
git checkout -q -- "data/phases/*.packs.json" game/package-lock.json 2>nul
git pull --ff-only
if errorlevel 1 (
  echo.
  echo  [ATTENZIONE] Aggiornamento NON riuscito: stai per giocare la versione vecchia.
  echo  File modificati in locale:
  git status --short
  echo  Per forzare l'aggiornamento: git reset --hard origin/main  ^(i salvataggi nel browser non si toccano^)
  echo.
  pause
)

:data
echo [2/5] Dati delle carte...
if not exist "vendor" mkdir vendor
if exist "vendor\CardScripts" goto :have_scripts
git clone --depth 1 https://github.com/ProjectIgnis/CardScripts.git vendor\CardScripts
if errorlevel 1 goto :fail
:have_scripts
if exist "vendor\BabelCDB" goto :have_cdb
git clone --depth 1 https://github.com/ProjectIgnis/BabelCDB.git vendor\BabelCDB
if errorlevel 1 goto :fail
:have_cdb
if exist "vendor\LFLists" goto :have_lf
git clone --depth 1 https://github.com/ProjectIgnis/LFLists.git vendor\LFLists
if errorlevel 1 goto :fail
:have_lf
if exist "vendor\Distribution" goto :have_dist
git clone --depth 1 --filter=blob:none --sparse https://github.com/ProjectIgnis/Distribution.git vendor\Distribution
if errorlevel 1 goto :fail
git -C vendor\Distribution sparse-checkout set config
if errorlevel 1 goto :fail
:have_dist

cd game
echo [3/5] Componenti del gioco...
call npm install --no-fund --no-audit
if errorlevel 1 goto :fail

echo [4/5] Preparo carte, bustine e immagini...
call npm run --silent data
if errorlevel 1 goto :fail
call npm run --silent images
if errorlevel 1 goto :fail

if /i "%~1"=="telefono" goto :phone

echo.
echo [5/5] Avvio del gioco nel browser...
echo       Lascia aperta questa finestra mentre giochi: chiudendola chiudi il gioco.
echo.
call npm run --silent dev -- --open
echo.
echo Il gioco si e' chiuso.
pause
exit /b 0

:phone
echo.
echo [5/5] Preparo la versione per il telefono...
call npm run --silent build
if errorlevel 1 goto :fail
echo.
echo  ==========================================================
echo   Sul telefono (stessa rete Wi-Fi di questo PC) apri Safari
echo   e vai a uno di questi indirizzi:
for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /c:"IPv4"') do for /f "tokens=* delims= " %%b in ("%%a") do echo      http://%%b:4173
echo.
echo   Poi: Condividi ^> Aggiungi alla schermata Home.
echo   Se Windows chiede il permesso del firewall: consenti (reti private).
echo   Lascia aperta questa finestra mentre giochi.
echo  ==========================================================
echo.
call npx vite preview --host --port 4173 --strictPort
echo.
echo Il gioco si e' chiuso.
pause
exit /b 0

:nogit
echo [ERRORE] Git non trovato.
echo Installa Git con:  winget install --id Git.Git -e
echo poi chiudi e riapri questa finestra.
goto :end_error

:nonode
echo [ERRORE] Node.js non trovato.
echo Installa Node.js con:  winget install --id OpenJS.NodeJS.LTS -e
echo poi chiudi e riapri questa finestra.
goto :end_error

:oldnode
echo [ERRORE] La versione di Node.js e' troppo vecchia: serve la 22.13 o superiore.
echo Aggiorna con:  winget upgrade --id OpenJS.NodeJS.LTS -e
goto :end_error

:fail
echo.
echo [ERRORE] Qualcosa e' andato storto: leggi il messaggio qui sopra.

:end_error
echo.
pause
exit /b 1
