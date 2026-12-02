/**
 * Costruzione automatica dei mazzi da una collezione.
 * Usata dal pulsante "Costruisci per me" del deck editor e per i mazzi degli avversari "misti".
 *
 * Regole: prima l'ossatura del mazzo meta scelto (o il piu' vicino), poi le carte migliori
 * rispettando quote per tipo (~17 mostri, 12-14 magie, 8-10 trappole) e senza riempire di
 * copie multiple di carte deboli.
 */
import type { Collection, PhasePacks, Rarity } from "../engine/packs";
import type { Deck, PhaseData } from "../engine/types";

const EXTRA = 0x40 | 0x2000 | 0x800000 | 0x4000000;
const RARITY_SCORE: Record<Rarity, number> = { ultra: 6, super: 4.5, rare: 2.5, common: 1 };
const QUOTA = { m: [15, 19], s: [10, 15], t: [6, 10] } as const; // [minimo desiderato, massimo]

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
  const limitOf = (c: number) => data.pool[c]?.limit ?? 0;
  const left: Collection = {};
  for (const [c, n] of Object.entries(col)) left[Number(c)] = Math.min(n, limitOf(Number(c)));
  const kind = (c: number) => (cards[c].type & 1 ? "m" : cards[c].type & 2 ? "s" : "t") as "m" | "s" | "t";
  const main: number[] = [];
  const count = (k: string) => main.filter((c) => kind(c) === k).length;
  const take = (c: number) => { left[c]--; main.push(c); };

  // quanto e' "da torneo" una carta: in quanti mazzi meta compare e con quante copie
  const usage = new Map<number, number>();
  for (const r of refs) for (const c of new Set(r.main)) usage.set(c, (usage.get(c) ?? 0) + r.main.filter((x) => x === c).length / 3 + 1);
  const ref = preferred ?? [...refs].sort((a, b) => coverage(b, col) - coverage(a, col))[0];
  const inRef = new Set(ref?.main ?? []);
  const score = (c: number) => RARITY_SCORE[rarity[c] ?? "common"] + (usage.get(c) ?? 0) * 0.8 + (inRef.has(c) ? 4 : 0) +
    (kind(c) === "m" ? Math.min(cards[c].attack, 3000) / 1500 : 0);

  // 1) ossatura del mazzo meta scelto
  if (ref) for (const c of ref.main) if ((left[c] ?? 0) > 0 && !(cards[c].type & EXTRA)) {
    const k = kind(c);
    if (count(k) < QUOTA[k][1]) take(c);
  }
  // 2) carte migliori per tipo fino ai minimi desiderati, poi il resto fino a 40
  const candidates = Object.keys(left).map(Number).filter((c) => cards[c] && !(cards[c].type & EXTRA)).sort((a, b) => score(b) - score(a));
  const copiesOk = (c: number) => score(c) >= 4 || main.filter((x) => x === c).length < 2; // al massimo 2 copie delle carte deboli
  for (const k of ["m", "s", "t"] as const) {
    for (const c of candidates) {
      if (kind(c) !== k) continue;
      while ((left[c] ?? 0) > 0 && count(k) < QUOTA[k][0] && main.length < 40 && copiesOk(c)) take(c);
    }
  }
  for (const c of candidates) {
    while ((left[c] ?? 0) > 0 && main.length < 40 && count(kind(c)) < QUOTA[kind(c)][1] && copiesOk(c)) take(c);
  }
  for (const c of candidates) while ((left[c] ?? 0) > 0 && main.length < 40) take(c); // ultima risorsa

  const extra = Object.keys(col).map(Number).filter((c) => cards[c] && cards[c].type & EXTRA)
    .flatMap((c) => Array(Math.min(col[c], limitOf(c))).fill(c)).slice(0, 15);
  return { name, main, extra };
}
