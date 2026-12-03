# Fase 2: Edison (aprile 2010)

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

## 2. Card pool ✅

Deciso: tutto fino al **24 aprile 2010** (SJC Edison), **The Shining Darkness inclusa**, Duelist Revolution esclusa.

La whitelist è in `data/phases/edison.lflist.conf` (3817 carte). Viene dalla lista curata `2010-04-24 (Edison)` del progetto
TimeWizard (GitHub SantiagoRivera92/TimeWizard), costruita dalle date di uscita dei set. Ho confrontato i suoi limiti con la banlist
qui sopra: **0 differenze** su Forbidden, Limited e Semi-Limited.

Il pool **giocabile** però sono solo le **176 carte dei 10 mazzi** (`"pool_from_decks": true` in `edison.json`): sono le uniche che
escono da buste e Leggende, quindi le uniche di cui si scaricano le immagini. I dati della fase passano da ~10 MB a ~1 MB.
La whitelist completa resta nel repository come riferimento.

## 3. Regole

- Regole TCG del 2008, equivalenti alle "Master Rule 1" del motore: **chi inizia pesca** al primo turno e non può attaccare.
- Synchro Summon dall'Extra Deck (il motore la gestisce già).
- Nessuna Extra Monster Zone, nessuna zona Pendulum.

## 4. I 10 mazzi della fase ✅

Approvati. Le liste sono in `decks/edison/ref/*.txt` (testo) e `*.ydk`; il controllo automatico (`tools/validate-decks.ts`)
le dà tutte legali sulla banlist di marzo 2010 e sul card pool. I nomi sono quelli inglesi, da cercare così su Dueling Nexus.

- **Storiche (7)**: le 6 dal top 16 di SJC Edison e Frog Monarch dal Championship Series DC di maggio 2010 (stessa banlist).
  Gladiator e Lightsworn erano a 38 e 39 carte nella fonte: le ho portate a 40 (scritto sotto quali carte ho aggiunto).
- **Di community (3)**: per Vayu Turbo, Hero Beat e Zombie non ho trovato liste storiche complete. Ho preso liste di giocatori
  Edison su Dueling Nexus e **tolto le carte non legali** che quel sito ammette (Thor, Orichalcos, Dark Tuner): sono indicate.

Primo girone di prova (AI "smart" contro "smart", 8 duelli per coppia, 360 duelli, nessun blocco): Machina 72%, Frog Monarch 63%,
Synchro Cat 58%, Vayu 56%, Gladiator 51%, Blackwing 43%, Quickdraw 41%, Hero 40%, Lightsworn 38%, Zombie 33%.
Le valutazioni dell'AI sono ancora tarate su Goat: i mazzi lineari (Machina, Frog) rendono più di quelli che chiedono combo.

### quickdraw_dandy (41+15) OK

Quickdraw Dandywarrior - Jeff Jones, 1o posto, Shonen Jump Championship Edison (aprile 2010). Fonte: yugiohtopdecks.com/deck/2302

```
2 Caius the Shadow Monarch
1 Card Trooper
2 Dandylion
2 Debris Dragon
1 Light and Darkness Dragon
2 Lonefire Blossom
1 Morphing Jar
1 Night Assailant
2 Quickdraw Synchron
3 Ryko, Lightsworn Hunter
1 Sangan
2 Super-Nimble Mega Hamster
1 Tytannial, Princess of Camellias
2 Book of Moon
1 Brain Control
1 Foolish Burial
1 Heavy Storm
1 Mystical Space Typhoon
3 Pot of Avarice
2 Bottomless Trap Hole
1 Call of the Haunted
2 Dimensional Prison
2 Dust Tornado
1 Mirror Force
1 Solemn Judgment
1 Starlight Road
1 Torrential Tribute
Extra:
1 Ally of Justice Catastor
1 Ancient Fairy Dragon
1 Black Rose Dragon
1 Brionac, Dragon of the Ice Barrier
2 Drill Warrior
2 Iron Chain Dragon
1 Junk Archer
1 Nitro Warrior
1 Red Dragon Archfiend
3 Stardust Dragon
1 Turbo Warrior
```

### blackwing (40+15) OK

Blackwing - Bryan Ortiz, top 16 SJC Edison (aprile 2010). Fonte: yugiohtopdecks.com/deck/2314

```
1 Dark Armed Dragon
3 Blackwing - Blizzard the Far North
3 Blackwing - Bora the Spear
1 Blackwing - Gale the Whirlwind
3 Blackwing - Kalut the Moon Shadow
3 Blackwing - Shura the Blue Flame
3 Blackwing - Sirocco the Dawn
2 Blackwing - Vayu the Emblem of Honor
1 Allure of Darkness
2 Black Whirlwind
3 Book of Moon
1 Brain Control
1 Heavy Storm
1 My Body as a Shield
1 Mystical Space Typhoon
2 Bottomless Trap Hole
1 Delta Crow - Anti Reverse
3 Icarus Attack
1 Mirror Force
2 Royal Oppression
1 Torrential Tribute
1 Trap Dustshoot
Extra:
1 Ally of Justice Catastor
1 Black Rose Dragon
3 Blackwing Armed Wing
2 Blackwing Armor Master
1 Blackwing - Silverwind the Ascendant
1 Brionac, Dragon of the Ice Barrier
1 Colossal Fighter
1 Goyo Guardian
1 Magical Android
1 Mist Wurm
2 Stardust Dragon
```

### lightsworn (40+15) OK

Lightsworn - Thai Bui, top 16 SJC Edison (aprile 2010). Fonte: yugiohtopdecks.com/deck/2316 - lista trovata a 39 carte, completata a 40 con +1 Lyla

```
2 Aurkus, Lightsworn Druid
1 Card Trooper
3 Celestia, Lightsworn Angel
1 Ehren, Lightsworn Monk
1 Garoth, Lightsworn Warrior
1 Gorz the Emissary of Darkness
2 Honest
1 Jain, Lightsworn Paladin
2 Judgment Dragon
1 Lumina, Lightsworn Summoner
1 Lyla, Lightsworn Sorceress
1 Necro Gardna
1 Plaguespreader Zombie
2 Ryko, Lightsworn Hunter
3 Wulf, Lightsworn Beast
1 Brain Control
1 Charge of the Light Brigade
1 Cold Wave
1 Foolish Burial
1 Gold Sarcophagus
1 Heavy Storm
1 My Body as a Shield
1 Mystical Space Typhoon
3 Solar Recharge
2 Beckoning Light
1 Mirror Force
1 Threatening Roar
1 Torrential Tribute
1 Trap Dustshoot
Extra:
1 Ally of Justice Catastor
1 Armory Arm
1 Avenging Knight Parshath
1 Black Rose Dragon
1 Blackwing Armor Master
1 Brionac, Dragon of the Ice Barrier
1 Chimeratech Fortress Dragon
1 Colossal Fighter
1 Goyo Guardian
1 Magical Android
1 Mist Wurm
1 Red Dragon Archfiend
2 Stardust Dragon
1 Tempest Magician
```

### gladiator (40+15) OK

Gladiator Beasts - Ira D. Jones, top 16 SJC Edison (aprile 2010). Fonte: yugiohtopdecks.com/deck/2311 - lista trovata a 38 carte, completata a 40 con +1 Gladiator Beast Andal e +1 Book of Moon

```
2 Cyber Dragon
1 Gladiator Beast Bestiari
2 Gladiator Beast Darius
1 Gladiator Beast Andal
1 Gladiator Beast Equeste
1 Gladiator Beast Hoplomus
2 Gladiator Beast Laquari
1 Gladiator Beast Murmillo
1 Gladiator Beast Samnite
1 Gladiator Beast Secutor
1 Gorz the Emissary of Darkness
2 Honest
1 Phantom Dragon
1 Rescue Cat
2 Test Tiger
1 X-Saber Airbellum
3 Book of Moon
1 Giant Trunade
1 Heavy Storm
1 Mystical Space Typhoon
2 Bottomless Trap Hole
2 Dimensional Prison
2 Gladiator Beast War Chariot
1 Mirror Force
1 Solemn Judgment
2 Starlight Road
1 Trap Dustshoot
1 Trap Stun
1 Waboku
Extra:
1 Ally of Justice Catastor
1 Ancient Fairy Dragon
1 Black Rose Dragon
1 Brionac, Dragon of the Ice Barrier
1 Chimeratech Fortress Dragon
1 Colossal Fighter
2 Gladiator Beast Gyzarus
1 Gladiator Beast Heraklinos
1 Goyo Guardian
1 Mist Wurm
1 Red Dragon Archfiend
2 Stardust Dragon
1 Thought Ruler Archfiend
```

### machina_gadget (44+12) OK

Machina Gadgets - Enye Gilmore, top 16 SJC Edison (aprile 2010). Fonte: yugiohtopdecks.com/deck/2317

```
3 Green Gadget
2 Machina Fortress
3 Machina Gearframe
2 Machina Peacekeeper
3 Red Gadget
3 Yellow Gadget
3 Creature Swap
1 Limiter Removal
1 Mystical Space Typhoon
3 Nobleman of Crossout
3 Smashing Ground
3 Solidarity
2 Bottomless Trap Hole
3 Dimensional Prison
1 Mirror Force
2 Royal Oppression
1 Solemn Judgment
1 Starlight Road
1 Torrential Tribute
1 Trap Dustshoot
2 Ultimate Offering
Extra:
1 Ally of Justice Catastor
1 Black Rose Dragon
1 Blackwing Armor Master
1 Brionac, Dragon of the Ice Barrier
3 Chimeratech Fortress Dragon
1 Colossal Fighter
1 Goyo Guardian
1 Power Tool Dragon
2 Stardust Dragon
```

### synchro_cat (40+14) OK

Synchro Cat - Miguel Garcia, top 16 SJC Edison (aprile 2010). Fonte: yugiohtopdecks.com/deck/2315

```
1 Caius the Shadow Monarch
1 Chaos Sorcerer
2 Cyber Dragon
1 Dark Armed Dragon
1 Gorz the Emissary of Darkness
1 Gravekeeper's Descendant
3 Gravekeeper's Spy
1 Plaguespreader Zombie
1 Rescue Cat
2 Ryko, Lightsworn Hunter
1 Summoner Monk
2 Super-Nimble Mega Hamster
3 X-Saber Airbellum
3 Book of Moon
1 Brain Control
1 Cold Wave
2 Gold Sarcophagus
1 Heavy Storm
1 Mind Control
1 Mystical Space Typhoon
2 Pot of Avarice
2 Bottomless Trap Hole
1 Dimensional Prison
1 Mirror Force
1 Solemn Judgment
1 Starlight Road
1 Torrential Tribute
1 Trap Dustshoot
Extra:
1 Ally of Justice Catastor
2 Arcanite Magician
1 Black Rose Dragon
1 Brionac, Dragon of the Ice Barrier
2 Chimeratech Fortress Dragon
1 Colossal Fighter
1 Goyo Guardian
1 Magical Android
1 Mist Wurm
1 Red Dragon Archfiend
2 Stardust Dragon
```

### frog_monarch (40+12) OK

Frog Monarch - Devin Djuricin, top 16 Championship Series DC (maggio 2010, stessa banlist di marzo 2010). Fonte: yugiohtopdecks.com/deck/2383

```
1 Arcana Force XIV - Temperance
3 Battle Fader
3 Caius the Shadow Monarch
1 Cyber Dragon
1 D.D. Crow
1 Gorz the Emissary of Darkness
1 Jinzo
3 Light and Darkness Dragon
1 Mobius the Frost Monarch
3 Raiza the Storm Monarch
3 Substitoad
3 Swap Frog
1 Thestalos the Firestorm Monarch
1 Tragoedia
2 Treeborn Frog
1 Brain Control
1 Creature Swap
3 Enemy Controller
1 Heavy Storm
1 Mystical Space Typhoon
1 Nobleman of Extermination
1 Smashing Ground
3 Soul Exchange
Extra:
2 Chimeratech Fortress Dragon
1 Cyber Ogre 2
1 Ally of Justice Catastor
1 Black Rose Dragon
1 Brionac, Dragon of the Ice Barrier
1 Colossal Fighter
1 Goyo Guardian
1 Red Dragon Archfiend
2 Stardust Dragon
1 X-Saber Urbellum
```

### vayu_turbo (40+13) OK

Vayu Turbo - lista di community (Nevidebla, Dueling Nexus) ADATTATA: tolte carte uscite dopo aprile 2010 (3 Thor -> 3 Ryko, Dark Tuner Spider Cocoon -> Card Trooper, Orichalcos Malevolence -> Brionac); tolti Aslla piscu e Uria (mostri del Main messi nell Extra dalla fonte)

```
1 Dark Armed Dragon
1 Gorz the Emissary of Darkness
3 Caius the Shadow Monarch
2 Blackwing - Sirocco the Dawn
2 Dark Grepher
1 Card Trooper
2 Armageddon Knight
2 Super-Nimble Mega Hamster
1 Necro Gardna
1 Plaguespreader Zombie
3 Ryko, Lightsworn Hunter
3 Blackwing - Vayu the Emblem of Honor
1 Earthbound Immortal Uru
1 Allure of Darkness
1 Heavy Storm
1 Reinforcement of the Army
1 Charge of the Light Brigade
1 Mystical Space Typhoon
1 Burial from a Different Dimension
2 Bottomless Trap Hole
1 Deck Devastation Virus
1 Mirror Force
1 Torrential Tribute
1 Trap Dustshoot
2 Dimensional Prison
2 Royal Oppression
1 Solemn Judgment
Extra:
1 Mist Wurm
1 Red Dragon Archfiend
1 Blackwing - Silverwind the Ascendant
1 Colossal Fighter
1 Dark End Dragon
1 Stardust Dragon
2 Blackwing Armor Master
1 Black Rose Dragon
2 Blackwing Armed Wing
1 Ally of Justice Catastor
1 Brionac, Dragon of the Ice Barrier
```

### hero_beat (40+15) OK

HERO Beat - lista moderna di community (NoivernTheDigimonRuler, Dueling Nexus 2025, banlist 2010.04 Edison): nessuna lista storica completa trovata

```
3 Elemental HERO Neos Alius
3 Thunder King Rai-Oh
1 Gemini Lancer
1 Elemental HERO Stratos
1 D.D. Warrior Lady
1 Elemental HERO Ocean
2 Honest
2 Snowman Eater
3 E - Emergency Call
1 Heavy Storm
1 Reinforcement of the Army
3 Miracle Fusion
1 Mystical Space Typhoon
3 Gemini Spark
1 Future Fusion
2 Bottomless Trap Hole
2 Hero Blast
1 Mirror Force
1 Torrential Tribute
1 Starlight Road
1 Trap Dustshoot
2 Dimensional Prison
2 Royal Oppression
1 Solemn Judgment
Extra:
3 Elemental HERO Absolute Zero
1 Chimeratech Fortress Dragon
1 Mist Wurm
1 Red Dragon Archfiend
1 Colossal Fighter
1 Thought Ruler Archfiend
2 Stardust Dragon
1 Black Rose Dragon
1 Goyo Guardian
1 Brionac, Dragon of the Ice Barrier
1 Magical Android
1 Ally of Justice Catastor
```

### zombie (40+12) OK

Zombie (Gadjiltron) - lista moderna di community (ButterSpreadz, Dueling Nexus 2024, banlist 2010.04 Edison): nessuna lista storica completa trovata; tolti Aslla piscu e Uria (mostri del Main messi nell Extra dalla fonte)

```
2 Ancient Gear Gadjiltron Dragon
2 Caius the Shadow Monarch
2 Zombie Master
1 Mezuki
3 Pyramid Turtle
2 Goblin Zombie
1 Spirit Reaper
1 Plaguespreader Zombie
2 Deep Sea Diva
1 Earthbound Immortal Uru
2 Instant Fusion
3 Book of Life
1 Heavy Storm
1 Mind Control
1 Giant Trunade
1 Terraforming
1 Foolish Burial
1 Mystical Space Typhoon
2 Zombie World
2 Geartown
1 Return from the Different Dimension
2 Bottomless Trap Hole
1 Mirror Force
1 Torrential Tribute
1 Starlight Road
1 Dimensional Prison
1 Solemn Judgment
Extra:
1 Mist Wurm
1 Colossal Fighter
1 Thought Ruler Archfiend
1 Dark End Dragon
1 Stardust Dragon
1 Blackwing Armor Master
1 Black Rose Dragon
1 Revived King Ha Des
1 Ally of Justice Catastor
1 Darkfire Dragon
1 Musician King
1 Reaper on the Nightmare
```

## 5. Duellanti Leggendari di Edison ✅

Le carte esclusive di Goat sono vietate in Edison, quindi ne servono di nuove. Tra limitate e semi-limitate propongo:
**Dark Armed Dragon**, **Judgment Dragon**, **Brionac, Dragon of the Ice Barrier**, **Mirror Force**. Da vincere al meglio di 3, come in Goat. Confermate il 3/12/2026: non escono da buste né dal mercante.

## 6. Stato della costruzione

1. ✅ Card pool, banlist, 10 mazzi.
2. ✅ Dati della fase: `data/phases/edison.json` (regole MR1), `npx tsx tools/build-phase-data.ts edison`.
3. ✅ Carte esclusive delle Leggende.
4. ⏳ Buste per categoria, personaggi, mappa, Leggende.
5. ⏳ Valori delle carte per l'AI in stile Edison (sincro, Blackwing, Lightsworn).
