#!/usr/bin/env bash
# Scarica e compila le dipendenze (motore + dati carte) in ./vendor
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p vendor && cd vendor
clone() { [ -d "$2" ] || git clone --depth 1 "$1" "$2"; }
clone https://github.com/edo9300/ygopro-core.git ygopro-core
(cd ygopro-core && git submodule update --init --depth 1)
clone https://github.com/ProjectIgnis/CardScripts.git CardScripts
clone https://github.com/ProjectIgnis/BabelCDB.git BabelCDB
clone https://github.com/ProjectIgnis/LFLists.git LFLists
[ -d Distribution ] || (git clone --depth 1 --filter=blob:none --sparse https://github.com/ProjectIgnis/Distribution.git Distribution && git -C Distribution sparse-checkout set config)
command -v meson >/dev/null || pip install --user meson
(cd ygopro-core && meson setup build --buildtype=release --reconfigure >/dev/null && ninja -C build)
echo "OK: vendor pronto"
