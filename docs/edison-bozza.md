# Fase 2: Edison (marzo 2010), bozza da verificare

Questa è una bozza di ricerca. Prima di costruire la fase serve la tua conferma sui punti segnati con **❓**.

## 1. Banlist: lista TCG del 1° marzo 2010

Fonte: trascrizione completa su [goatworld.community/edison/banlist](https://goatworld.community/edison/banlist). Ho confrontato i numeri con le
pagine di [Yugipedia](https://yugipedia.com/wiki/March_2010_Lists_(TCG)) e con le variazioni annunciate da Konami. I nomi sono tutti
presenti nel database delle carte del motore. Il file con le liste è in `data/phases/edison.banlist.json`.

**Forbidden (43), Limited (70), Semi-Limited (19).**

Cose da notare, perché cambiano la campagna rispetto a Goat:
- in Edison sono **vietate** Pot of Greed, Graceful Charity, Delinquent Duo, Black Luster Soldier, Metamorphosis, Thousand-Eyes Restrict,
  Snatch Steal, Ring of Destruction, Premature Burial, Tsukuyomi, Witch of the Black Forest, Sinister Serpent, Magician of Faith;
- **limitate** Mirror Force, Heavy Storm, Torrential Tribute, Scapegoat, Dark Armed Dragon, Brionac, Chaos Sorcerer, Lumina,
  Charge of the Light Brigade, Gorz, Goyo Guardian;
- **semi-limitate** Judgment Dragon, Black Whirlwind, Honest, Treeborn Frog, Dandylion, Cyber Dragon.

<details><summary>Lista completa</summary>

### Forbidden (43)
- Black Luster Soldier - Envoy of the Beginning
- Butterfly Dagger - Elma
- Card of Safe Return
- Change of Heart
- Chaos Emperor Dragon - Envoy of the End
- Confiscation
- Crush Card Virus
- Cyber Jar
- Cyber-Stein
- Dark Hole
- Dark Magician of Chaos
- Dark Strike Fighter
- Delinquent Duo
- Destiny HERO - Disk Commander
- Dimension Fusion
- Exchange of the Spirit
- Fiber Jar
- Graceful Charity
- Harpie's Feather Duster
- Imperial Order
- Last Turn
- Last Will
- Magical Scientist
- Magician of Faith
- Makyura the Destructor
- Metamorphosis
- Mirage of Nightmare
- Monster Reborn
- Painful Choice
- Pot of Greed
- Premature Burial
- Raigeki
- Ring of Destruction
- Sinister Serpent
- Snatch Steal
- The Forceful Sentry
- Thousand-Eyes Restrict
- Time Seal
- Tribe-Infecting Virus
- Tsukuyomi
- Victory Dragon
- Witch of the Black Forest
- Yata-Garasu

### Limited (70)
- Advanced Ritual Art
- Allure of Darkness
- Black Rose Dragon
- Blackwing - Gale the Whirlwind
- Brain Control
- Brionac, Dragon of the Ice Barrier
- Burial from a Different Dimension
- Call of the Haunted
- Card Destruction
- Card Trooper
- Ceasefire
- Chaos Sorcerer
- Charge of the Light Brigade
- Cold Wave
- Dark Armed Dragon
- Destiny Draw
- Elemental HERO Stratos
- Emergency Teleport
- Exodia the Forbidden One
- Foolish Burial
- Future Fusion
- Giant Trunade
- Gladiator Beast Bestiari
- Gorz the Emissary of Darkness
- Goyo Guardian
- Gravity Bind
- Heavy Storm
- Left Arm of the Forbidden One
- Left Leg of the Forbidden One
- Level Limit - Area B
- Limiter Removal
- Lumina, Lightsworn Summoner
- Magic Cylinder
- Magical Explosion
- Marshmallon
- Megamorph
- Mezuki
- Mind Control
- Mind Crush
- Mind Master
- Mirror Force
- Monster Gate
- Morphing Jar
- Mystical Space Typhoon
- Necro Gardna
- Necroface
- Neo-Spacian Grand Mole
- Night Assailant
- Ojama Trio
- One for One
- Overload Fusion
- Plaguespreader Zombie
- Reasoning
- Reinforcement of the Army
- Rescue Cat
- Return from the Different Dimension
- Right Arm of the Forbidden One
- Right Leg of the Forbidden One
- Sangan
- Scapegoat
- Snipe Hunter
- Solemn Judgment
- Spirit Reaper
- Summoner Monk
- Swords of Revealing Light
- The Transmigration Prophecy
- Torrential Tribute
- Tragoedia
- Trap Dustshoot
- Wall of Revealing Light

### Semi-Limited (19)
- Black Whirlwind
- Bottomless Trap Hole
- Chain Strike
- Cyber Dragon
- Dandylion
- Demise, King of Armageddon
- Destiny HERO - Malicious
- Goblin Zombie
- Gold Sarcophagus
- Honest
- Judgment Dragon
- Lonefire Blossom
- Magical Stone Excavation
- Royal Decree
- Royal Oppression
- Skill Drain
- Treeborn Frog
- Ultimate Offering
- United We Stand
</details>

## 2. Card pool ❓

Le fonti non sono d'accordo sull'ultima busta legale:
- **goatworld.community**: fino a **The Shining Darkness (TSHD)**, con limite al 7 maggio 2010; esclusa Duelist Revolution.
- **YGOPRODeck** (articolo introduttivo su SJC Edison): l'ultima busta citata è **Absolute Powerforce (ABPF)**, poi Duelist Pack Kaiba,
  Hidden Arsenal 1, Structure Deck Machina Mayhem e altri prodotti fino ad aprile 2010.

La differenza conta perché TSHD porta Infernity e supporto X-Saber. ❓ **Tu che limite usi quando giochi Edison?**
La mia proposta: tutto fino al **24 aprile 2010** (data di SJC Edison), cioè TSHD compresa e Duelist Revolution esclusa.

## 3. Regole

- Regole TCG del 2008, equivalenti alle "Master Rule 1" del motore: **chi inizia pesca** al primo turno e non può attaccare.
- Synchro Summon dall'Extra Deck (il motore la gestisce già).
- Nessuna Extra Monster Zone, nessuna zona Pendulum.

## 4. I 10 mazzi della fase (proposta) ❓

Basata sul tier list di goatworld e sul top 16 di SJC Edison (vinto da Jeff Jones con Quickdraw Dandywarrior):

| # | Mazzo | Perché |
|---|---|---|
| 1 | Blackwing | tier 1 |
| 2 | Lightsworn | tier 1, 4 posti nel top 16 di SJC Edison |
| 3 | Quickdraw Dandywarrior (Plant) | ha vinto SJC Edison |
| 4 | Gladiator Beast | tier 2 |
| 5 | Frog Monarch | tier 2 |
| 6 | Machina Gadget | tier 2, top 16 |
| 7 | Hero Beat | tier 2 |
| 8 | Vayu Turbo / Dark Armed | tier 1 nelle liste moderne |
| 9 | Synchro Cat / Caliber Cat | top 4 (Caliber Cat) e top 16 |
| 10 | Zombie (Plaguespreader) | molto giocato nell'epoca |

Alternative: Gravekeeper Burn (top 16), Flamvell Synchro, Infernity / X-Saber (solo se TSHD è legale), Chain Burn.

❓ **Va bene questa lista? Quale cambieresti?**

## 5. Duellanti Leggendari di Edison (proposta) ❓

Le carte esclusive di Goat sono vietate in Edison, quindi ne servono di nuove. Tra limitate e semi-limitate propongo:
**Dark Armed Dragon**, **Judgment Dragon**, **Brionac, Dragon of the Ice Barrier**, **Mirror Force**. Da vincere al meglio di 3, come in Goat.

## 6. Cosa serve per costruire la fase

1. La tua conferma su card pool, 10 mazzi e carte esclusive.
2. Le liste dei 10 mazzi del periodo, che preparo con le fonti, verificate sulla banlist e scritte in formato cercabile su Dueling Nexus.
3. La lista delle carte legali (whitelist), da costruire dalle date di uscita dei set. Si fa sul tuo PC al primo avvio, come per le immagini.
4. Buste per categoria, personaggi, mappa, Leggende.
