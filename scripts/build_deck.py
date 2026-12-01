#!/usr/bin/env python3
"""Costruisce un .ydk da una lista testuale "N Nome carta", risolvendo gli ID
solo dentro il card pool della fase (cosi' si prendono le versioni pre-errata giuste).

Uso: python3 scripts/build_deck.py goat decks/goat/goat_control.txt
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "proto"))
from ocg import CardDB, load_lflist  # noqa: E402


def main(phase_id, txt):
    phase = json.loads((ROOT / "data/phases" / f"{phase_id}.json").read_text())
    db = CardDB([ROOT / "vendor" / p for p in phase["databases"]])
    _, allowed = load_lflist(ROOT / "vendor" / phase["lflist"]["file"], phase["lflist"]["section"])
    norm = lambda s: re.sub(r"\s*\((GOAT|Pre-Errata)\)$", "", s, flags=re.I).strip().lower()
    by_name = {}
    for code in allowed:
        by_name.setdefault(norm(db.name(code)), code)
    out, section = {"main": [], "extra": []}, "main"
    for line in Path(txt).read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("//"):
            continue
        if line.lower() in ("#main", "#extra"):
            section = line[1:].lower()
            continue
        m = re.match(r"(\d+)\s+(.+)", line)
        n, name = int(m.group(1)), m.group(2).strip()
        code = by_name.get(norm(name))
        if code is None:
            raise SystemExit(f"'{name}' non trovata nel card pool di {phase['name']}")
        out[section] += [code] * n
    ydk = Path(txt).with_suffix(".ydk")
    ydk.write_text("#created by ygo-format-saga\n#main\n" + "\n".join(map(str, out["main"])) +
                   "\n#extra\n" + "\n".join(map(str, out["extra"])) + "\n!side\n", encoding="utf-8")
    print(f"{ydk}: main {len(out['main'])}, extra {len(out['extra'])}")


if __name__ == "__main__":
    main(*sys.argv[1:3])
