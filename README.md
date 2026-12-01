# YGO Format Saga

Fan game non ufficiale, single player, in stile Tag Force: una campagna che attraversa
la storia competitiva di Yu-Gi-Oh! in cinque fasi (Goat 2005, Edison 2010, Tengu Plant 2011,
Pendulum 2015, Link 2018). Ogni fase ha il suo card pool, la sua banlist e le sue regole.

> Yu-Gi-Oh! è un marchio di Shueisha e Konami. Questo progetto non è affiliato né approvato da loro.

## Stato: M0, prototipo tecnico

- Motore duelli: [ygopro-core](https://github.com/edo9300/ygopro-core) (ocgcore, lo stesso di EDOPro), compilato come libreria.
- Regole per epoca tramite le modalità del core: `GOAT`, `MR1`, `MR2`, `MR3`, `MR4`.
- Fase Goat: card pool e banlist dalla whitelist `2005.4 GOAT` di ProjectIgnis, con le carte pre-errata.
- Harness Python (`proto/`) che fa giocare due bot di test fino alla fine del duello, con controllo di legalità dei mazzi.

## Avvio rapido

```bash
./scripts/setup_vendor.sh                  # scarica e compila motore, script e database carte
python3 scripts/build_deck.py goat decks/goat/goat_control.txt   # lista testuale -> .ydk
python3 proto/run_duel.py --phase goat --seed 1 decks/goat/goat_control.ydk decks/goat/chaos_turbo.ydk
python3 proto/run_duel.py --phase goat --games 100 --quiet decks/goat/goat_control.ydk decks/goat/chaos_turbo.ydk
```

## Struttura

| Percorso | Contenuto |
| --- | --- |
| `data/phases/*.json` | Definizione di ogni fase: banlist, modalità di regole, database e script |
| `decks/<fase>/` | Liste testuali (`.txt`) e mazzi generati (`.ydk`) |
| `proto/` | Prototipo M0: binding ctypes al core, bot di test, runner dei duelli |
| `scripts/` | Setup delle dipendenze e strumenti per i mazzi |
| `vendor/` | Dipendenze scaricate da `setup_vendor.sh` (non versionate) |

## Licenza

AGPL-3.0, come ygopro-core e gli script delle carte di ProjectIgnis da cui il gioco dipende.
