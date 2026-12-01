/**
 * Pacchetti per categoria con rarita'. Regole (dal game design document):
 * - 10 carte: 7 comuni, 2 rare, 1 slot super/ultra
 * - mai piu' copie di quante la banlist ne permetta nella collezione
 *   (se un pacchetto non ha piu' carte utili, il "doppione" diventa soldi)
 */
export type Rarity = "common" | "rare" | "super" | "ultra";

export interface PackDef {
  id: string;
  name: string;
  price: number;
  cards: { code: number; rarity: Rarity }[];
}

export interface PhasePacks {
  phase: string;
  /** soldi dati per ogni carta "doppione" (collezione gia' al limite) */
  duplicateRefund: number;
  packs: PackDef[];
}

export type Collection = Record<number, number>;

export interface OpenResult {
  cards: { code: number; rarity: Rarity }[];
  refund: number;
}

const SLOTS: Rarity[][] = [
  ["common"], ["common"], ["common"], ["common"], ["common"], ["common"], ["common"],
  ["rare"], ["rare"],
  ["super", "ultra"],
];
const FALLBACK: Record<Rarity, Rarity[]> = {
  ultra: ["ultra", "super", "rare", "common"],
  super: ["super", "ultra", "rare", "common"],
  rare: ["rare", "common", "super"],
  common: ["common", "rare"],
};

export function openPack(pack: PackDef, collection: Collection, limits: Record<number, number>,
                         rand: () => number, refundEach: number): OpenResult {
  const owned = { ...collection };
  const out: OpenResult = { cards: [], refund: 0 };
  for (const slot of SLOTS) {
    // slot super/ultra: ultra con probabilita' 1/5
    const wanted: Rarity = slot.length > 1 ? (rand() < 0.2 ? "ultra" : "super") : slot[0];
    let picked: { code: number; rarity: Rarity } | null = null;
    for (const r of FALLBACK[wanted]) {
      const eligible = pack.cards.filter((c) => c.rarity === r && (owned[c.code] ?? 0) < (limits[c.code] ?? 3));
      if (eligible.length) { picked = eligible[Math.floor(rand() * eligible.length)]; break; }
    }
    if (!picked) { out.refund += refundEach; continue; }
    owned[picked.code] = (owned[picked.code] ?? 0) + 1;
    out.cards.push(picked);
  }
  return out;
}

export function addToCollection(collection: Collection, cards: { code: number }[]) {
  for (const c of cards) collection[c.code] = (collection[c.code] ?? 0) + 1;
}
