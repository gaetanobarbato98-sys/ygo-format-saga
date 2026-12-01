#!/usr/bin/env bash
# YGO Format Saga - avvio con un comando (Linux / macOS). Su Windows usa run.bat
set -euo pipefail
cd "$(dirname "$0")"

say() { printf '%s\n' "$*"; }
fail() { say ""; say "[ERRORE] $*"; exit 1; }

command -v git >/dev/null || fail "Serve Git (https://git-scm.com)."
command -v node >/dev/null || fail "Serve Node.js 22.13 o superiore (https://nodejs.org)."
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)" \
  || fail "La tua versione di Node.js e' troppo vecchia: serve la 22.13 o superiore."

if [ -d .git ]; then
  say "[1/5] Controllo aggiornamenti del gioco..."
  git pull --ff-only >/dev/null 2>&1 && say "      aggiornato." || say "      (aggiornamento saltato: modifiche locali o niente rete)"
fi

say "[2/5] Dati delle carte..."
mkdir -p vendor
clone() { [ -e "vendor/$2" ] || git clone --depth 1 "$1" "vendor/$2"; }
clone https://github.com/ProjectIgnis/CardScripts.git CardScripts
clone https://github.com/ProjectIgnis/BabelCDB.git BabelCDB
clone https://github.com/ProjectIgnis/LFLists.git LFLists
if [ ! -e vendor/Distribution ]; then
  git clone --depth 1 --filter=blob:none --sparse https://github.com/ProjectIgnis/Distribution.git vendor/Distribution
  git -C vendor/Distribution sparse-checkout set config
fi

cd game
say "[3/5] Componenti del gioco..."
npm install --no-fund --no-audit --silent

say "[4/5] Preparo carte, bustine e immagini..."
npm run --silent data
if [ "${SKIP_IMAGES:-}" != "1" ]; then npm run --silent images; fi

if [ "${NO_START:-}" = "1" ]; then say "Pronto (avvio saltato)."; exit 0; fi
say "[5/5] Avvio del gioco nel browser... (Ctrl+C per chiudere)"
npm run --silent dev -- --open
