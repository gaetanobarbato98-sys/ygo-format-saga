/**
 * Bilanciamento dell'inizio fase: simula l'apertura dei 5 pacchetti iniziali
 * e misura quanto sono giocabili le collezioni risultanti.
 *   npx tsx tools/pack-sim.ts goat
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { openPack, addToCollection, type Collection, type PhasePacks } from "../src/engine/packs.ts";
import { parseYdk } from "../src/engine/deck.ts";

const phaseId = process.argv[2] ?? "goat";
const ROOT = resolve(import.meta.dirname, "../..");
const dataDir = join(ROOT, "game/public/data", phaseId);
const cards = JSON.parse(readFileSync(join(dataDir, "cards.json"), "utf-8"));
const { pool } = JSON.parse(readFileSync(join(dataDir, "pool.json"), "utf-8"));
const packs: PhasePacks = JSON.parse(readFileSync(join(dataDir, "packs.json"), "utf-8"));
const limits: Record<number, number> = Object.fromEntries(Object.entries(pool).map(([c, e]: any) => [c, e.limit]));
const refDir = join(ROOT, "decks", phaseId, "ref");
const refs = readdirSync(refDir).filter((f) => f.endsWith(".ydk")).map((f) => parseYdk(readFileSync(join(refDir, f), "utf-8"), f.replace(".ydk", "")));

let seed = 12345;
const rand = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const byId = Object.fromEntries(packs.packs.map((p) => [p.id, p]));
const plans: Record<string, string[]> = {
  "3 Mostri, 1 Magie, 1 Trappole": ["monsters", "monsters", "monsters", "spells", "traps"],
  "2 Mostri, 2 Magie, 1 Trappole": ["monsters", "monsters", "spells", "spells", "traps"],
  "2 Mostri, 1 Magie, 2 Trappole": ["monsters", "monsters", "spells", "traps", "traps"],
  "5 Mostri": ["monsters", "monsters", "monsters", "monsters", "monsters"],
};
const N = 2000;
console.log(`${N} simulazioni per piano · pacchetti: ${packs.packs.map((p) => `${p.name} ${p.cards.length}`).join(", ")}\n`);
for (const [label, plan] of Object.entries(plans)) {
  let total = 0, monsters = 0, refund = 0, ultras = 0, best = 0, deckable = 0;
  for (let i = 0; i < N; i++) {
    const col: Collection = {};
    for (const id of plan) {
      const r = openPack(byId[id], col, limits, rand, packs.duplicateRefund);
      addToCollection(col, r.cards);
      refund += r.refund;
      ultras += r.cards.filter((c) => c.rarity === "ultra").length;
    }
    const n = Object.values(col).reduce((a, b) => a + b, 0);
    const m = Object.entries(col).filter(([c]) => cards[c].type & 1 && !(cards[c].type & (0x40 | 0x2000 | 0x800000 | 0x4000000))).reduce((a, [, k]) => a + k, 0);
    total += n; monsters += m;
    if (n >= 40 && m >= 12) deckable++;
    // completezza del mazzo meta piu' vicino: % di carte del main deck di riferimento possedute
    let bestPct = 0;
    for (const d of refs) {
      const need = new Map<number, number>();
      d.main.forEach((c) => need.set(c, (need.get(c) ?? 0) + 1));
      let have = 0;
      for (const [c, k] of need) have += Math.min(k, col[c] ?? 0);
      bestPct = Math.max(bestPct, have / d.main.length);
    }
    best += bestPct;
  }
  console.log(`${label.padEnd(32)} carte ${(total / N).toFixed(1)} · mostri ${(monsters / N).toFixed(1)} · ultra ${(ultras / N).toFixed(2)} · ` +
    `rimborso ${(refund / N).toFixed(0)} · mazzo giocabile ${((100 * deckable) / N).toFixed(0)}% · mazzo meta piu' vicino ${((100 * best) / N).toFixed(0)}%`);
}
