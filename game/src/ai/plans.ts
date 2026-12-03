/**
 * Piani di gioco: quello che un giocatore sa del proprio mazzo e che le regole generiche non vedono.
 *  - quanto vale davvero una carta (Pot of Greed non vale come Sakuretsu Armor)
 *  - cosa scartare (un mazzo Chaos vuole LIGHT e DARK nel cimitero)
 *  - cosa tenere (un mazzo Monarch ha bisogno di mostri da sacrificare)
 */
import type { PhaseData } from "../engine/types";

const ATTR_LIGHT = 0x10, ATTR_DARK = 0x20, T_MONSTER = 0x1;

/** valore (in "punti ATK equivalenti") delle magie, trappole e mostri il cui valore non sta nell'ATK */
export const CARD_VALUE: Record<string, number> = {
  "Pot of Greed": 2200, "Graceful Charity": 2100, "Snatch Steal": 2000, "Delinquent Duo": 1900, "Heavy Storm": 1800,
  "Mirror Force": 1800, "Premature Burial": 1700, "Call of the Haunted": 1700, "Torrential Tribute": 1700, "Scapegoat": 1700,
  "Metamorphosis": 1600, "Ring of Destruction": 1600, "Nobleman of Crossout": 1600, "Brain Control": 1600, "Creature Swap": 1400,
  "Book of Moon": 1500, "Mystical Space Typhoon": 1500, "Solemn Judgment": 1500, "Bottomless Trap Hole": 1500,
  "Sakuretsu Armor": 1300, "Magic Cylinder": 1300, "Card Destruction": 1300, "Swords of Revealing Light": 1300,
  "Monster Gate": 1300, "Reasoning": 1300, "Dimension Fusion": 1400, "Wave-Motion Cannon": 1200, "Just Desserts": 1100,
  "Ceasefire": 1300, "Level Limit - Area B": 1400, "Messenger of Peace": 1200, "Trap Dustshoot": 1300, "Giant Trunade": 1300,
  "Lightning Vortex": 1500, "Smashing Ground": 1400, "Enemy Controller": 1400, "Upstart Goblin": 900,
  // mostri che valgono per l'effetto
  "Sangan": 1700, "Witch of the Black Forest": 1700, "Magician of Faith": 1600, "Morphing Jar": 1600, "Cyber Jar": 1700,
  "Sinister Serpent": 1500, "Spirit Reaper": 1500, "Tsukuyomi": 1700, "Exiled Force": 1600, "Mystic Tomato": 1500,
  "Sacred Crane": 1400, "Nimble Momonga": 1300, "Night Assailant": 1500, "Old Vindictive Magician": 1500,
  "Breaker the Magical Warrior": 1900, "Tribe-Infecting Virus": 1900, "D.D. Warrior Lady": 1800, "Injection Fairy Lily": 2000,
  "Jinzo": 2600, "Airknight Parshath": 2100, "Dekoichi the Battlechanted Locomotive": 1500,
};

export interface Plan {
  chaos: boolean;   // Black Luster Soldier / Chaos Sorcerer / Chaos Emperor Dragon nel mazzo
  monarch: boolean; // 3+ Monarch
  goat: boolean;    // Scapegoat + Metamorphosis
  burn: boolean;
}

export function detectPlan(deckCodes: number[], data: PhaseData): Plan {
  const names = deckCodes.map((c) => data.cards[c]?.name ?? "");
  const has = (re: RegExp) => names.filter((n) => re.test(n)).length;
  return {
    chaos: has(/^(Black Luster Soldier - Envoy of the Beginning|Chaos Sorcerer|Chaos Emperor Dragon)/) > 0,
    monarch: has(/Monarch$/) >= 3,
    goat: has(/^Scapegoat$/) > 0 && has(/^Metamorphosis$/) > 0,
    burn: has(/^(Just Desserts|Ceasefire|Wave-Motion Cannon|Lava Golem|Magic Cylinder)$/) >= 4,
  };
}

/**
 * Valore di una nostra carta quando dobbiamo SCARTARLA o mandarla al cimitero come costo
 * (piu' basso = da scartare per prima). Il Chaos vuole LIGHT e DARK nel cimitero.
 */
export function discardValue(code: number, base: number, plan: Plan, data: PhaseData, graveCodes: number[]): number {
  const c = data.cards[code];
  if (!c) return base;
  if (plan.chaos && c.type & T_MONSTER) {
    const graveAttr = (a: number) => graveCodes.some((g) => (data.cards[g]?.type ?? 0) & T_MONSTER && (data.cards[g]?.attribute ?? 0) & a);
    const needLight = !graveAttr(ATTR_LIGHT), needDark = !graveAttr(ATTR_DARK);
    if ((c.attribute & ATTR_LIGHT && needLight) || (c.attribute & ATTR_DARK && needDark)) return base - 1200;
    if (c.attribute & (ATTR_LIGHT | ATTR_DARK)) return base - 400;
  }
  // il Monarch senza mostri da sacrificare e' un peso: si tengono i mostri piccoli
  if (plan.monarch && c.type & T_MONSTER && (c.level ?? 0) <= 4) return base + 300;
  return base;
}
