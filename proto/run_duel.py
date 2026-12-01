#!/usr/bin/env python3
"""M0 - Esegue un duello completo senza grafica tra due bot e stampa il log.

Esempio:
  python3 proto/run_duel.py --phase goat decks/goat/goat_control.ydk decks/goat/chaos_turbo.ydk
  python3 proto/run_duel.py --phase goat --games 50 --quiet A.ydk B.ydk   # stress test
"""
import argparse
import json
import random
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from ocg import CardDB, Core, load_lflist, load_ydk  # noqa: E402
from bot import MSG, SELECT_TYPES, RandomBot, Reader  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
PHASE_NAMES = {0x01: "Draw", 0x02: "Standby", 0x04: "Main 1", 0x08: "Battle", 0x100: "Main 2", 0x200: "End"}
WIN_REASONS = {0x1: "LP a zero", 0x2: "deck finito", 0x10: "Exodia"}


def load_phase(name):
    cfg = json.loads((ROOT / "data" / "phases" / f"{name}.json").read_text(encoding="utf-8"))
    v = ROOT / "vendor"
    cfg["cdb_paths"] = [v / p for p in cfg["databases"]]
    cfg["script_paths"] = [v / p for p in cfg["script_dirs"]]
    return cfg


def validate_deck(db, phase, main, extra, label):
    """Controllo legalita': card pool + limiti della banlist della fase."""
    whitelist, allowed = load_lflist(ROOT / "vendor" / phase["lflist"]["file"], phase["lflist"]["section"])
    errors = []
    if not 40 <= len(main) <= 60:
        errors.append(f"main deck di {len(main)} carte (servono 40-60)")
    if len(extra) > 15:
        errors.append(f"extra deck di {len(extra)} carte (max 15)")
    for code, n in Counter(main + extra).items():
        if code not in db.rows:
            errors.append(f"{code}: non presente nel database")
            continue
        limit = allowed.get(code, 0 if whitelist else 3)
        if n > limit:
            why = "fuori dal card pool" if whitelist and code not in allowed else f"limite {limit}"
            errors.append(f"{db.name(code)} ({code}): {n} copie, {why}")
    for code in main:
        if db.is_extra(code):
            errors.append(f"{db.name(code)} e' una carta Extra nel main deck")
    if errors:
        raise SystemExit(f"Mazzo {label} NON valido per {phase['name']}:\n  - " + "\n  - ".join(errors))


def run(phase, db, deck_paths, seed, verbose, max_turns=60):
    rng = random.Random(seed)
    log = (lambda s: print(s)) if verbose else (lambda s: None)
    core = Core(ROOT / "vendor" / phase["core_lib"], db, phase["script_paths"], phase["duel_mode"], seed=seed,
                log=lambda s: print(s, file=sys.stderr) if verbose else None)
    bots = [RandomBot(random.Random(rng.random()), db), RandomBot(random.Random(rng.random()), db)]
    decks = []
    for team, path in enumerate(deck_paths):
        main, extra = load_ydk(path)
        main = main[:]
        rng.shuffle(main)
        core.load_deck(team, main, extra)
        decks.append(Path(path).stem)
    core.start()
    lp = [8000, 8000]
    turn, result, attempt, pending = 0, None, 0, None
    stats = Counter()

    while result is None:
        status, msgs = core.process()
        for m in msgs:
            t, r = m[0], Reader(m[1:])
            if t == 1:  # RETRY: la risposta precedente non era valida
                attempt += 1
                stats["retry"] += 1
                if attempt > 200:
                    raise RuntimeError(f"bot bloccato su {MSG.get(pending[0])}")
                core.respond(bots[pending[1]].respond(pending[0], pending[2], attempt))
            elif t == 40:
                turn += 1
                p = r.u8()
                for b in bots:
                    b.new_turn()
                log(f"\n=== Turno {turn} - giocatore {p} (LP {lp[0]} / {lp[1]}) ===")
                if turn > max_turns:
                    result = ("pareggio", f"limite di {max_turns} turni")
            elif t == 41:
                ph = r.u16()
                if ph in (0x04, 0x08, 0x100):
                    log(f"  -- {PHASE_NAMES.get(ph, hex(ph))}")
            elif t == 90:
                p, n = r.u8(), r.u32()
                log(f"  G{p} pesca {n}")
            elif t in (60, 62, 64):
                code = r.u32()
                c, *_ = r.loc()
                kind = {60: "evoca", 62: "evoca specialmente", 64: "evoca per scoprimento"}[t]
                log(f"  G{c} {kind}: {db.name(code)}")
                stats["summons"] += 1
            elif t == 54:
                code = r.u32()
                c, *_ = r.loc()
                log(f"  G{c} setta una carta")
            elif t == 70:
                code = r.u32()
                c, *_ = r.loc()
                log(f"  G{c} attiva: {db.name(code)}")
                stats["activations"] += 1
            elif t == 110:
                log("  attacco!")
                stats["attacks"] += 1
            elif t in (91, 100):
                p, amt = r.u8(), r.u32()
                lp[p] = max(0, lp[p] - amt)
                log(f"  G{p} perde {amt} LP -> {lp[p]}")
            elif t == 92:
                p, amt = r.u8(), r.u32()
                lp[p] += amt
            elif t == 94:
                p, v = r.u8(), r.u32()
                lp[p] = v
            elif t == 5:
                winner, reason = r.u8(), r.u8()
                result = (winner, WIN_REASONS.get(reason, f"motivo {reason}"))
            elif t in SELECT_TYPES:
                player = m[1] if t != 132 else 0
                if t in (21, 25):  # sort: il primo byte e' il giocatore
                    player = m[1]
                attempt = 0
                pending = (t, player, m[1:])
                core.respond(bots[player].respond(t, m[1:], attempt))
        if status == 0 and result is None:  # OCG_DUEL_STATUS_END
            result = ("fine", "duello terminato senza vincitore")
    core.close()
    return {"seed": seed, "decks": decks, "winner": result[0], "reason": result[1], "turns": turn,
            "lp": lp, "summons": stats["summons"], "activations": stats["activations"], "attacks": stats["attacks"], "retry": stats["retry"]}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("deck0")
    ap.add_argument("deck1")
    ap.add_argument("--phase", default="goat")
    ap.add_argument("--seed", type=int, default=None)
    ap.add_argument("--games", type=int, default=1)
    ap.add_argument("--quiet", action="store_true")
    a = ap.parse_args()

    phase = load_phase(a.phase)
    db = CardDB(phase["cdb_paths"])
    for label, path in (("0", a.deck0), ("1", a.deck1)):
        validate_deck(db, phase, *load_ydk(path), f"{label} ({Path(path).stem})")
    print(f"Fase: {phase['name']} | regole: {phase['duel_mode']} | mazzi validati sulla banlist {phase['lflist']['section']}")

    base = a.seed if a.seed is not None else random.randrange(1 << 30)
    results = []
    for g in range(a.games):
        res = run(phase, db, [a.deck0, a.deck1], base + g, verbose=not a.quiet and a.games == 1)
        results.append(res)
        w = res["winner"]
        who = res["decks"][w] if isinstance(w, int) and w in (0, 1) else w
        print(f"[seed {res['seed']}] vince: {who} ({res['reason']}) in {res['turns']} turni, LP {res['lp']}, "
              f"evocazioni {res['summons']}, attivazioni {res['activations']}, attacchi {res['attacks']}, retry {res['retry']}")
    if a.games > 1:
        wins = Counter(r["decks"][r["winner"]] if r["winner"] in (0, 1) else "pareggio/altro" for r in results)
        print("\nRiepilogo:", dict(wins))


if __name__ == "__main__":
    main()
