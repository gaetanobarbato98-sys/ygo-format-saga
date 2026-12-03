# Verifica delle regole — fase Goat (aprile 2005)

Il gioco usa il motore di EDOPro in modalità Goat, con le versioni "Goat" e "pre-errata" delle carte quando esistono.
Alcune carte, però, potrebbero comportarsi secondo regole o testi più recenti. Questa lista elenca le prove da fare
in partita. Basta segnare ✓ o ✗ e, se qualcosa non torna, usare **⚑ Segnala mossa** (oppure scrivermi cosa è successo).

"Da confermare" = sono quasi sicuro del comportamento del 2005, ma va controllato su una fonte dell'epoca.

## Regole generali

| # | Cosa provare | Atteso (2005) | Esito |
|---|---|---|---|
| G1 | Chi inizia, al turno 1 | Pesca normalmente (niente salto della pescata) — da confermare | |
| G2 | Chi inizia, al turno 1 | Non può entrare in Battle Phase | |
| G3 | End Phase con 7+ carte in mano | Si scarta fino a 6 | |
| G4 | Evocazione Speciale di una Fusione con Metamorphosis | Il mostro tributato è un costo: se Metamorphosis viene negata, il mostro resta nel Cimitero | |

## Carte

| # | Carta | Cosa provare | Atteso (2005) | Esito |
|---|---|---|---|---|
| 1 | Scapegoat | Attivarla in risposta a un attacco o a Heavy Storm | Si può; 4 Sheep Token in difesa. **Nessun** divieto di evocare altri mostri in quel turno (è un'errata successiva) | |
| 2 | Scapegoat + Metamorphosis | Tributare un Sheep Token con Metamorphosis | Si può: arriva Thousand-Eyes Restrict (livello 1) | |
| 3 | Sheep Token | Usarlo per un'Evocazione Normale tramite Tributo | Non si può | |
| 4 | Thousand-Eyes Restrict | Con TER in campo, provare ad attaccare con un altro tuo mostro | Gli altri mostri non possono attaccare né cambiare posizione | |
| 5 | Sinister Serpent | Mandarla al Cimitero, poi aspettare la tua Standby Phase | Torna in mano; succede ogni volta, senza limite di "una volta per duello" — da confermare | |
| 6 | Witch of the Black Forest | Mandarla al Cimitero dal campo | Prendi dal Deck un mostro con DIF ≤ 1500, **senza** limite di una volta per turno | |
| 7 | Sangan | Mandarlo al Cimitero dal campo | Prendi dal Deck un mostro con ATK ≤ 1500, senza limite di una volta per turno | |
| 8 | Ring of Destruction | Attivarla nel **tuo** turno su un mostro con ATK superiore ai LP rimasti dell'avversario | Versione pre-errata: si può, e il danno va a entrambi (si può anche pareggiare) | |
| 9 | Black Luster Soldier - Envoy of the Beginning | Bandire un mostro e poi provare ad attaccare | Non può attaccare nel turno in cui bandisce; con l'altro effetto attacca di nuovo dopo aver distrutto un mostro | |
| 10 | Chaos Sorcerer | Usare l'effetto e poi provare ad attaccare | Non può attaccare in quel turno | |
| 11 | Breaker the Magical Warrior | Evocazione Normale, poi Evocazione Speciale (es. Premature Burial) | Normale: prende il Segnalino Magia (+300 ATK). Speciale: niente segnalino | |
| 12 | Snatch Steal | Prendere un mostro e passare il turno | L'avversario guadagna 1000 LP in **ogni sua** Standby Phase | |
| 13 | Delinquent Duo | Attivarla | Paghi 1000 LP; l'avversario scarta 1 carta a caso e 1 a sua scelta | |
| 14 | Spirit Reaper | Attaccarlo con un mostro più forte; poi bersagliarlo con un effetto | Non viene distrutto in battaglia; viene distrutto se diventa bersaglio di un effetto | |
| 15 | Nobleman of Crossout | Su un mostro Flip coperto (es. Magician of Faith) | Viene distrutto e bandito; entrambi i giocatori bandiscono dal Deck le copie con lo stesso nome | |
| 16 | Mirror Force | Attaccare con più mostri in attacco | Distrugge tutti i mostri in posizione di attacco di chi attacca | |
| 17 | Jinzo | Con Jinzo scoperto, provare ad attivare una trappola | Nessuna trappola si può attivare; gli effetti delle trappole scoperte sono negati | |
| 18 | Airknight Parshath | Attaccare un mostro in difesa con DIF bassa | Danno perforante; se infligge danno, il controllore pesca 1 carta | |
| 19 | Tribe-Infecting Virus | Scartare 1 carta e dichiarare un Tipo | Distrugge tutti i mostri scoperti di quel Tipo | |
| 20 | Cyber Jar | Scoprirla | Distrugge tutti i mostri; ognuno guarda le prime 5 del Deck, evoca quelli di livello ≤ 4 e aggiunge il resto alla mano | |
| 21 | Morphing Jar | Scoprirla | Entrambi scartano tutta la mano e pescano 5 | |
| 22 | Swords of Revealing Light | Attivarla | Scopre i mostri coperti dell'avversario; resta per 3 turni dell'avversario | |
| 23 | Premature Burial | Attivarla | Paghi 800 LP; se la carta lascia il campo, il mostro viene distrutto | |
| 24 | Magician of Faith | Scoprirla | Una Magia dal Cimitero alla mano | |
| 25 | Graceful Charity | Attivarla | Peschi 3, scarti 2 | |

## Come segnalare

- Nel duello: **⚑ Segnala mossa** salva un file `segnalazione-….json` con tutta la partita fino a quel punto.
  Mandamelo: diventa un caso di prova in `game/tests/reports/` e l'errore non può tornare.
- Per un errore di regola (la carta fa una cosa diversa dal 2005), basta scrivere numero e carta di questa lista.
