/**
 * Costruzione automatica dei mazzi da una collezione.
 * Usata dal pulsante "Costruisci per me" del deck editor e per i mazzi degli avversari "misti".
 */
import type { Collection, PhasePacks, Rarity } from "../engine/packs";
import type { Deck, PhaseData } from "../engine/types";

const EXTRA = 0x40 | 0x2000 | 0x800000 | 0x4000000;
const RARITY_SCORE: Record<Rarity, number> = { ultra: 6, super: 4, rare: 2.5, common: 1 };

export function rarityIndex(packs: PhasePacks): Record<number, Rarity> {
  const out: Record<number, Rarity> = {};
  for (const p of packs.packs) for (const c of p.cards) out[c.code] = c.rarity;
  return out;
}

/** quota del main deck di riferimento coperta dalla collezione (0..1) */
export function coverage(ref: Deck, col: Collection): number {
  const need = new Map<number, number>();
  ref.main.forEach((c) => need.set(c, (need.get(c) ?? 0) + 1));
  let have = 0;
  for (const [c, k] of need) have += Math.min(k, col[c] ?? 0);
  return have / Math.max(ref.main.length, 1);
}

export function autoBuild(name: string, col: Collection, data: PhaseData, refs: Deck[], rarity: Record<number, Rarity>,
                          preferred?: Deck): Deck {
  const cards = data.cards;
  const left: Collection = { ...col };
  const main: number[] = [];
  const take = (code: number) => { left[code]--; main.push(code); };
  const isMonster = (c: number) => (cards[c].type & 1) !== 0 && !(cards[c].type & EXTRA);

  // 1) l'ossatura del mazzo meta piu' vicino (o di quello preferito)
  const ref = preferred ?? [...refs].sort((a, b) => coverage(b, col) - coverage(a, col))[0];
  if (ref) for (const c of ref.main) if ((left[c] ?? 0) > 0 && main.length < 40) take(c);

  // 2) riempi con le carte migliori rimaste, puntando a ~17 mostri
  const score = (c: number) => RARITY_SCORE[rarity[c] ?? "common"] + (isMonster(c) ? cards[c].attack / 1200 : 0.8);
  const pool = Object.keys(left).map(Number).filter((c) => left[c] > 0 && cards[c] && !(cards[c].type & EXTRA))
    .sort((a, b) => score(b) - score(a));
  const monsters = () => main.filter(isMonster).length;
  for (const wantMonster of [true, false]) {
    for (const c of pool) {
      while ((left[c] ?? 0) > 0 && main.length < 40) {
        if (wantMonster && (!isMonster(c) || monsters() >= 17)) break;
        if (!wantMonster && isMonster(c) && monsters() >= 20) break;
        take(c);
      }
    }
  }
  // 3) se mancano ancora carte, qualunque cosa resti
  for (const c of pool) while ((left[c] ?? 0) > 0 && main.length < 40) take(c);

  const extra = Object.keys(col).map(Number).filter((c) => cards[c] && cards[c].type & EXTRA)
    .flatMap((c) => Array(col[c]).fill(c)).slice(0, 15);
  return { name, main, extra };
}
