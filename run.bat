@echo off
setlocal
title YGO Format Saga
cd /d "%~dp0"

echo.
echo  ==========================================
echo     YGO Format Saga - avvio
echo  ==========================================
echo.

rem --- requisiti -------------------------------------------------------------
where git >nul 2>nul
if errorlevel 1 (
  echo [ERRORE] Serve Git: scaricalo da https://git-scm.com/download/win e riavvia.
  pause & exit /b 1
)
where node >nul 2>nul
if errorlevel 1 (
  echo [ERRORE] Serve Node.js 22 o superiore: scaricalo da https://nodejs.org e riavvia.
  pause & exit /b 1
)
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)"
if errorlevel 1 (
  echo [ERRORE] La tua versione di Node.js e' troppo vecchia: serve la 22.13 o superiore. Aggiorna da https://nodejs.org
  pause & exit /b 1
)

rem --- aggiornamento del gioco -----------------------------------------------
if exist ".git" (
  echo [1/5] Controllo aggiornamenti del gioco...
  git pull --ff-only >nul 2>nul && echo       aggiornato. || echo       (aggiornamento saltato: modifiche locali o niente rete)
)

rem --- dati delle carte (solo la prima volta) ---------------------------------
echo [2/5] Dati delle carte...
if not exist "vendor" mkdir vendor
if not exist "vendor\CardScripts" git clone --depth 1 https://github.com/ProjectIgnis/CardScripts.git vendor\CardScripts || goto :fail
if not exist "vendor\BabelCDB" git clone --depth 1 https://github.com/ProjectIgnis/BabelCDB.git vendor\BabelCDB || goto :fail
if not exist "vendor\LFLists" git clone --depth 1 https://github.com/ProjectIgnis/LFLists.git vendor\LFLists || goto :fail
if not exist "vendor\Distribution" (
  git clone --depth 1 --filter=blob:none --sparse https://github.com/ProjectIgnis/Distribution.git vendor\Distribution || goto :fail
  git -C vendor\Distribution sparse-checkout set config || goto :fail
)

cd game
echo [3/5] Componenti del gioco...
if not exist "node_modules" (
  call npm install --no-fund --no-audit || goto :fail
) else (
  call npm install --no-fund --no-audit --silent >nul 2>nul
)

echo [4/5] Preparo carte, bustine e immagini...
call npm run --silent data || goto :fail
call npm run --silent images || goto :fail

echo [5/5] Avvio del gioco nel browser...
echo       (per chiudere il gioco chiudi questa finestra)
echo.
call npm run --silent dev -- --open
goto :eof

:fail
echo.
echo [ERRORE] Qualcosa e' andato storto: leggi il messaggio qui sopra.
pause
exit /b 1
