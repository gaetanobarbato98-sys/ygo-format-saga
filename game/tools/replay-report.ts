/**
 * Rigioca una segnalazione ("⚑ Segnala mossa" nel duello) e fa ridecidere l'AI nello stesso punto.
 * Le segnalazioni salvate in tests/reports/ diventano casi di prova: l'AI non deve rifare la mossa segnalata.
 *
 *   npx tsx tools/replay-report.ts segnalazione.json       # una segnalazione (mostra anche la ricerca)
 *   npx tsx tools/replay-report.ts --all                   # tutte quelle in tests/reports/ (esce con errore se una fallisce)
 */
import createCore, { OcgMessageType, type OcgResponse } from "ocgcore-wasm";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { DuelSession, toCoreCard, type SelectMessage } from "../src/engine/duel.ts";
import { parseYdk } from "../src/engine/deck.ts";
import { SmartBot } from "../src/ai/smartBot.ts";
import { aiLevel } from "../src/ai/levels.ts";
import type { PhaseData } from "../src/engine/types.ts";

const args = process.argv.slice(2);
const dir = resolve(import.meta.dirname, "../tests/reports");
const files = args.includes("--all") ? readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => join(dir, f)) : args.filter((a) => !a.startsWith("--"));
if (!files.length) { console.log("nessuna segnalazione"); process.exit(0); }
const core = await createCore({ sync: true });
const pub = resolve(import.meta.dirname, "../public");
const cache = new Map<string, { data: PhaseData; metas: ReturnType<typeof parseYdk>[]; all: ReturnType<typeof toCoreCard>[] }>();
function phase(id: string) {
  if (!cache.has(id)) {
    const J = (f: string) => JSON.parse(readFileSync(join(pub, f), "utf-8"));
    const p = J(`data/${id}/pool.json`);
    const data: PhaseData = { phase: p.phase, whitelist: p.whitelist, pool: p.pool, cards: J(`data/${id}/cards.json`), scripts: J(`data/${id}/scripts.json`) };
    const refDir = join(pub, `decks/${id}/ref`);
    const metas = readdirSync(refDir).filter((f) => f.endsWith(".ydk")).map((f) => parseYdk(readFileSync(join(refDir, f), "utf-8"), f));
    cache.set(id, { data, metas, all: Object.values(data.cards).map(toCoreCard) });
  }
  return cache.get(id)!;
}
const reviver = (_: string, v: unknown) => (typeof v === "string" && /^-?\d+n$/.test(v) ? BigInt(v.slice(0, -1)) : v);

let failed = 0;
for (const file of files) {
  const rep = JSON.parse(readFileSync(file, "utf-8"), reviver);
  const { data, metas, all } = phase(rep.phase);
  const k: number = rep.lastAiIndex;
  if (k < 0) { console.log(`${file}: nessuna mossa dell'AI registrata`); continue; }
  const duel = new DuelSession(core, data, rep.decks, BigInt(rep.seed), null);
  const L = aiLevel(rep.aiLevel ?? 5);
  const bot = new SmartBot(1, duel, () => 0.5, 0, () => all, L.depth > 0, L.depth === 2 ? { ...L.look, metaDecks: metas } : {});
  let st = duel.advance();
  const feed = () => { for (const e of st.events) { bot.observe(e); if (e.type === OcgMessageType.NEW_TURN) bot.onNewTurn(); } };
  feed();
  for (let i = 0; i < k; i++) { duel.respond(rep.history[i] as OcgResponse); st = duel.advance(); feed(); }
  const msg = st.pending as SelectMessage;
  const now = bot.choose(msg, 0);
  const before = JSON.stringify(rep.history[k]), after = JSON.stringify(now);
  const same = before === after;
  if (same) failed++;
  console.log(`${same ? "✗ STESSA MOSSA" : "✓ mossa diversa"}  ${file.split("/").pop()}  (turno ${duel.turn}, ${OcgMessageType[msg.type]})`);
  console.log(`   segnalata: ${before}\n   adesso:    ${after}${rep.note ? `\n   nota: ${rep.note}` : ""}`);
  duel.destroy();
}
if (args.includes("--all") && failed) { console.error(`${failed} segnalazioni ripetono ancora la mossa sbagliata`); process.exit(1); }
