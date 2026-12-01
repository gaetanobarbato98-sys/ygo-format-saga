/**
 * Verifica la legalita' di tutti i .ydk di una cartella sulla banlist della fase
 * e stampa le liste in formato testo cercabile (es. per Dueling Nexus).
 *   npx tsx tools/validate-decks.ts goat ../decks/goat/ref
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseYdk, validateDeck } from "../src/engine/deck.ts";
import type { PhaseData } from "../src/engine/types.ts";

const [phaseId, dir] = process.argv.slice(2);
const dataDir = resolve(import.meta.dirname, "../public/data", phaseId);
const load = (f: string) => JSON.parse(readFileSync(join(dataDir, f), "utf-8"));
const p = load("pool.json");
const data: PhaseData = { phase: p.phase, whitelist: p.whitelist, pool: p.pool, cards: load("cards.json"), scripts: {} };
const clean = (n: string) => n.replace(/\s*\((GOAT|Pre-Errata)\)$/i, "");
let bad = 0;
for (const f of readdirSync(dir).filter((f) => f.endsWith(".ydk")).sort()) {
  const deck = parseYdk(readFileSync(join(dir, f), "utf-8"), f.replace(".ydk", ""));
  const errors = validateDeck(deck, data);
  const counts = (list: number[]) => {
    const m = new Map<number, number>();
    list.forEach((c) => m.set(c, (m.get(c) ?? 0) + 1));
    return [...m].map(([c, n]) => `${n} ${clean(data.cards[c].name)}`);
  };
  console.log(`\n## ${deck.name} (${deck.main.length}+${deck.extra.length}) ${errors.length ? "NON VALIDO" : "OK"}`);
  errors.forEach((e) => console.log(`  ! ${e}`));
  if (process.argv.includes("--list")) {
    console.log(counts(deck.main).join("\n"));
    if (deck.extra.length) console.log("Extra:\n" + counts(deck.extra).join("\n"));
  }
  if (errors.length) bad++;
}
process.exit(bad ? 1 : 0);
