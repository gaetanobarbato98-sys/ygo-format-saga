# YGO Format Saga

Fan game non ufficiale, single player, in stile Tag Force: una campagna che attraversa
la storia competitiva di Yu-Gi-Oh! in cinque fasi (Goat 2005, Edison 2010, Tengu Plant 2011,
Pendulum 2015, Link 2018). Ogni fase ha il suo card pool, la sua banlist e le sue regole.

> Yu-Gi-Oh! è un marchio di Shueisha e Konami. Questo progetto non è affiliato né approvato da loro.

## Stato: M3 (capitolo Goat giocabile)

- **Capitolo 1 · 2005**: 5 bustine iniziali, mappa a 5 luoghi, 13 avversari originali, rivale, Torneo Regionale con boss.
- Negozio di bustine, mercante di singole, deck editor con controllo banlist, salvataggi automatici.
- AI avversaria euristica (vince ~90% contro un bot casuale) con difficolta' per personaggio.
- Solo immagini vere delle carte: il gioco non parte senza e `npm run build` fallisce se ne manca anche una.
- Personaggi sostituibili: metti `game/public/characters/<id>.png` per avere il ritratto.

Strumenti di bilanciamento: `npm run sim`, `npm run pack-sim`, `npx tsx tools/campaign-check.ts goat`.

Revisione automatica dell'AI: `npm run review` (nella cartella `game`) gioca 40 partite AI contro AI e scrive in `ai-review.md` le mosse sospette (attacchi suicidi, letali mancati, Pot of Greed non usato, partite bloccate, mosse che un'analisi più profonda giudica molto peggiori dell'alternativa).

Chaos test dell'interfaccia: `python3 game/tools/chaos-test.py --steps 500` (serve `pip install playwright` e il gioco avviato) clicca a caso ovunque, ricarica a metà duello, corrompe il salvataggio e ridimensiona la finestra, poi elenca errori, blocchi e problemi visivi. Con `--duel nico` fa caos solo dentro un duello.

## Storia: M0, prototipo tecnico

Piattaforma scelta: **TypeScript + ocgcore in WebAssembly** ([ocgcore-wasm](https://github.com/n1xx1/ocgcore-wasm)).
Lo stesso motore gira nel browser (gioco) e in Node (simulazioni e test); per PC e Android
si impacchetterà con Tauri / Capacitor.

- Motore duelli: [ygopro-core](https://github.com/edo9300/ygopro-core) (ocgcore, lo stesso di EDOPro), compilato come libreria.
- Regole per epoca tramite le modalità del core: `GOAT`, `MR1`, `MR2`, `MR3`, `MR4`.
- Fase Goat: card pool e banlist dalla whitelist `2005.4 GOAT` di ProjectIgnis, con le carte pre-errata.
- Harness Python (`proto/`) che fa giocare due bot di test fino alla fine del duello, con controllo di legalità dei mazzi.

## Avvio rapido (gioco nel browser)

```bash
./scripts/setup_vendor.sh            # motore nativo, script, database carte, banlist, stringhe
cd game
npm install
npm run data                         # genera public/data/goat (carte, pool, script, stringhe)
npm run images                       # scarica UNA VOLTA le immagini delle carte da YGOPRODeck (~1700 per il Goat)
npm run dev                          # apri l'indirizzo mostrato e gioca contro il bot
npm run sim -- goat ../decks/goat/goat_control.ydk ../decks/goat/chaos_turbo.ydk --games 200
```

## Prototipo Python (motore nativo, riferimento)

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
| `game/` | Il gioco: motore (`src/engine`), bot (`src/ai`), interfaccia (`src/ui`), strumenti (`tools`) |
| `proto/` | Primo prototipo Python con il core nativo (ctypes), tenuto come riferimento |
| `scripts/` | Setup delle dipendenze e strumenti per i mazzi |
| `vendor/` | Dipendenze scaricate da `setup_vendor.sh` (non versionate) |

## Licenza

AGPL-3.0, come ygopro-core e gli script delle carte di ProjectIgnis da cui il gioco dipende.

## Segnalazioni e verifiche

- Nel duello **⚑ Segnala mossa** scarica un file `segnalazione-….json` con la partita fino a quel punto.
  Messo in `game/tests/reports/`, diventa un caso di prova: `npx tsx tools/replay-report.ts --all` (cartella `game`)
  controlla che l'AI non rifaccia la mossa segnalata.
- `docs/verifica-regole-goat.md`: le carte da provare in partita per controllare che si comportino come nel 2005.

## Giocare su iPhone / telefono (stessa rete Wi-Fi del PC)

1. Sul PC fai doppio clic su **`gioca-su-telefono.bat`** (fa gli stessi passi di `run.bat`, poi avvia il gioco in modalità rete).
2. La finestra mostra uno o più indirizzi tipo `http://192.168.1.23:4173`: aprilo sull'iPhone in **Safari**.
3. Condividi → **Aggiungi alla schermata Home**: da lì si apre a schermo intero come un'app.
4. Gioca in orizzontale. Tieni premuta una carta per ingrandirla; **☰ Info** apre registro e dettagli.

Il PC deve restare acceso con la finestra aperta. I salvataggi del telefono sono separati da quelli del PC.
