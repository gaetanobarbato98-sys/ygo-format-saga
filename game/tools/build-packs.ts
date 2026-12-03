/**
 * Genera i pacchetti di una fase dalle decklist di riferimento:
 * ogni carta usata dai mazzi meta finisce nel pacchetto della sua categoria.
 * Le rarita' partono da regole automatiche + eccezioni manuali in data/phases/<fase>.rarity.json.
 *
 *   npx tsx tools/build-packs.ts goat
 * Output: data/phases/<fase>.packs.json (versionato, modificabile a mano) e copia in public/data/<fase>/
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseYdk } from "../src/engine/deck.ts";
import type { PackDef, PhasePacks, Rarity } from "../src/engine/packs.ts";

const ROOT = resolve(import.meta.dirname, "../..");
const phaseId = process.argv[2] ?? "goat";
const dataDir = join(ROOT, "game/public/data", phaseId);
const cards = JSON.parse(readFileSync(join(dataDir, "cards.json"), "utf-8"));
const { pool } = JSON.parse(readFileSync(join(dataDir, "pool.json"), "utf-8"));
const overridesPath = join(ROOT, "data/phases", `${phaseId}.rarity.json`);
const overrides: Record<string, Rarity> = existsSync(overridesPath) ? JSON.parse(readFileSync(overridesPath, "utf-8")) : {};

const refDir = join(ROOT, "decks", phaseId, "ref");
const usage = new Map<number, number>(); // in quanti mazzi meta compare la carta
for (const f of readdirSync(refDir).filter((f) => f.endsWith(".ydk"))) {
  const d = parseYdk(readFileSync(join(refDir, f), "utf-8"));
  for (const c of new Set([...d.main, ...d.extra])) usage.set(c, (usage.get(c) ?? 0) + 1);
}

const EXTRA = 0x40 | 0x2000 | 0x800000 | 0x4000000;
const clean = (n: string) => n.replace(/\s*\((GOAT|Pre-Errata)\)$/i, "");
const category = (code: number) => {
  const t = cards[code].type;
  if (t & EXTRA) return "extra";
  if (t & 1) return "monsters";
  if (t & 2) return "spells";
  return "traps";
};
const autoRarity = (code: number): Rarity => {
  const limit = pool[code]?.limit ?? 3;
  if (limit === 1) return "super";          // limitate: pezzi forti
  if ((usage.get(code) ?? 0) >= 3) return "rare"; // staple usate da molti mazzi
  return "common";
};

// carte esclusive: si vincono solo battendo i Duellanti Leggendari, quindi niente bustine
const phaseCfg = JSON.parse(readFileSync(join(ROOT, "data/phases", `${phaseId}.json`), "utf-8"));
const exclusive = new Set<string>((phaseCfg.exclusive ?? []).map((n: string) => n.toLowerCase()));
const groups: Record<string, PackDef["cards"]> = { monsters: [], spells: [], traps: [], extra: [] };
for (const code of [...usage.keys()].filter((c) => !exclusive.has(clean(cards[c].name).toLowerCase())).sort((a, b) => cards[a].name.localeCompare(cards[b].name))) {
  const rarity = overrides[clean(cards[code].name)] ?? autoRarity(code);
  groups[category(code)].push({ code, rarity });
}
// --- riempitivo: carte comuni dell'epoca, solo se legali nella fase -----------------
const fillerPath = join(ROOT, "data/phases", `${phaseId}.filler.json`);
if (existsSync(fillerPath)) {
  const filler = JSON.parse(readFileSync(fillerPath, "utf-8"));
  const byName = new Map<string, number>();
  for (const code of Object.keys(pool)) byName.set(clean(cards[code].name).toLowerCase(), Number(code));
  for (const cat of ["monsters", "spells", "traps"]) {
    for (const name of filler[cat] ?? []) {
      const code = byName.get(String(name).toLowerCase());
      if (code === undefined) { console.warn(`  riempitivo scartato (non nel card pool): ${name}`); continue; }
      if ((pool[code]?.limit ?? 0) === 0) { console.warn(`  riempitivo scartato (proibita): ${name}`); continue; }
      if (usage.has(code) || category(code) !== cat) { if (category(code) !== cat) console.warn(`  riempitivo in categoria sbagliata: ${name}`); continue; }
      groups[cat].push({ code, rarity: overrides[clean(cards[code].name)] ?? "common" });
    }
  }
}
// Nel Goat le carte Extra sono poche Fusioni: vanno nel pacchetto Mostri
const hasExtraPack = groups.extra.length >= 8;
if (!hasExtraPack) { groups.monsters.push(...groups.extra); groups.extra = []; }

const packs: PackDef[] = [
  { id: "monsters", name: "Pacchetto Mostri", price: 380, cards: groups.monsters },
  { id: "spells", name: "Pacchetto Magie", price: 320, cards: groups.spells },
  { id: "traps", name: "Pacchetto Trappole", price: 320, cards: groups.traps },
  ...(hasExtraPack ? [{ id: "extra", name: "Pacchetto Extra", price: 480, cards: groups.extra }] : []),
];
const out: PhasePacks = { phase: phaseId, duplicateRefund: 20, packs };
writeFileSync(join(ROOT, "data/phases", `${phaseId}.packs.json`), JSON.stringify(out, null, 1) + "\n");
writeFileSync(join(dataDir, "packs.json"), JSON.stringify(out));

for (const p of packs) {
  const by: Record<string, string[]> = {};
  p.cards.forEach((c) => (by[c.rarity] ??= []).push(clean(cards[c.code].name)));
  console.log(`\n${p.name} (${p.cards.length} carte, ${p.price} monete)`);
  for (const r of ["ultra", "super", "rare", "common"]) if (by[r]) console.log(`  ${r.padEnd(6)} ${by[r].length}: ${by[r].join(", ")}`);
}
