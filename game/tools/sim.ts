/**
 * Simula duelli bot contro bot in Node (stesso motore WASM del browser).
 *
 *   npx tsx tools/sim.ts goat ../decks/goat/goat_control.ydk ../decks/goat/chaos_turbo.ydk --games 200
 *   npx tsx tools/sim.ts goat A.ydk B.ydk --seed 1 --log
 */
import createCore, { OcgMessageType } from "ocgcore-wasm";
import { readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { DuelSession } from "../src/engine/duel.ts";
import { parseYdk, validateDeck } from "../src/engine/deck.ts";
import { RandomBot, type Agent } from "../src/ai/randomBot.ts";
import { SmartBot } from "../src/ai/smartBot.ts";
import { toCoreCard } from "../src/engine/duel.ts";
import type { PhaseData } from "../src/engine/types.ts";

const args = process.argv.slice(2);
const flag = (n: string) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const [phaseId, deckA, deckB] = args.filter((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--"));
const games = Number(flag("--games") ?? 1);
const seed0 = BigInt(flag("--seed") ?? Math.floor(Math.random() * 1e9));
const showLog = args.includes("--log");
const aiKinds = [flag("--p0") ?? "random", flag("--p1") ?? "random"];
const noise = Number(flag("--noise") ?? 0);

const dataDir = resolve(import.meta.dirname, "../public/data", phaseId);
const load = (f: string) => JSON.parse(readFileSync(join(dataDir, f), "utf-8"));
const poolFile = load("pool.json");
const data: PhaseData = { phase: poolFile.phase, whitelist: poolFile.whitelist, pool: poolFile.pool, cards: load("cards.json"), scripts: load("scripts.json") };
const decks = [deckA, deckB].map((p) => parseYdk(readFileSync(p, "utf-8"), basename(p, ".ydk")));
for (const d of decks) {
  const err = validateDeck(d, data);
  if (err.length) { console.error(`Mazzo ${d.name} NON valido per ${data.phase.name}:\n  - ${err.join("\n  - ")}`); process.exit(1); }
}
const allCards = Object.values(data.cards).map(toCoreCard);
import { readdirSync } from "node:fs";
const refDir = resolve(import.meta.dirname, "../public/decks", phaseId, "ref");
const metaDecks = readdirSync(refDir).filter((f) => f.endsWith(".ydk")).map((f) => parseYdk(readFileSync(join(refDir, f), "utf-8"), f.replace(".ydk", "")));
const samples = Number(flag("--samples") ?? 3), cands = Number(flag("--cands") ?? 7);
const core = await createCore({ sync: true });
console.log(`Fase: ${data.phase.name} | regole ${data.phase.duel_mode} | core ${core.getVersion().join(".")} (WASM)`);

function mulberry32(a: number) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const REASONS: Record<number, string> = { 1: "LP a zero", 2: "deck finito", 0x10: "Exodia" };
const wins = new Map<string, number>();
const label = (i: number) => `${decks[i].name}${aiKinds[0] !== aiKinds[1] ? `[${aiKinds[i]}]` : ""}`;
const t0 = performance.now();
let totalRetry = 0;
const missing = new Set<string>();
const errors = new Set<string>();
const auditTot: Record<string, number> = {};

for (let g = 0; g < games; g++) {
  const seed = seed0 + BigInt(g);
  const rand = mulberry32(Number(seed % 2147483647n));
  const duel = new DuelSession(core, data, [decks[0], decks[1]], seed, rand);
  const bots: Agent[] = aiKinds.map((kind, p) => {
    const r = mulberry32(Number(seed % 1000003n) + 1 + p * 7919);
    return kind === "deepold" ? new SmartBot(p as 0 | 1, duel, r, noise, () => allCards, true, { metaDecks, samples, candidates: cands, chainSearch: false })
      : kind === "deep" ? new SmartBot(p as 0 | 1, duel, r, noise, () => allCards, true, { metaDecks, samples, candidates: cands })
      : kind === "smart" ? new SmartBot(p as 0 | 1, duel, r, noise, () => allCards)
      : kind === "heur" ? new SmartBot(p as 0 | 1, duel, r, noise, () => allCards, false) : new RandomBot(r, () => allCards);
  });
  let attempt = 0, retries = 0, last: any = null;
  while (true) {
    const step = duel.advance();
    for (const ev of step.events) {
      bots.forEach((b) => b.observe?.(ev));
      if (ev.type === OcgMessageType.NEW_TURN) bots.forEach((b) => b.onNewTurn?.());
      if (!showLog) continue;
      if (ev.type === OcgMessageType.NEW_TURN) console.log(`\n=== Turno ${duel.turn} - G${ev.player} (LP ${duel.lp.join(" / ")}) ===`);
      else if (ev.type === OcgMessageType.SUMMONING || ev.type === OcgMessageType.SPSUMMONING) console.log(`  G${ev.controller} evoca${ev.type === OcgMessageType.SPSUMMONING ? " specialmente" : ""}: ${duel.name(ev.code)}`);
      else if (ev.type === OcgMessageType.CHAINING) console.log(`  G${ev.controller} attiva: ${duel.name(ev.code)}`);
      else if (ev.type === OcgMessageType.DAMAGE) console.log(`  G${ev.player} perde ${ev.amount} LP -> ${duel.lp[ev.player]}`);
    }
    if (step.winner !== null) break;
    if (duel.turn > 80) { duel.winner = 2; break; }
    if (step.retry) { attempt++; retries++; if (attempt > 200) throw new Error(`bot bloccato: ${JSON.stringify(last, (_, v) => typeof v === "bigint" ? v.toString() : v)}`); }
    else attempt = 0;
    const msg = step.pending ?? last;
    if (!msg) throw new Error("nessuna scelta in attesa");
    last = msg;
    duel.respond(bots[msg.player].choose(msg, attempt));
  }
  totalRetry += retries;
  duel.missingScripts.forEach((s) => missing.add(s));
  duel.errors.forEach((e) => errors.add(e));
  const w = duel.winner === 0 || duel.winner === 1 ? label(duel.winner) : "pareggio";
  wins.set(w, (wins.get(w) ?? 0) + 1);
  if (games <= 20 || showLog)
    console.log(`[seed ${seed}] vince ${w} (${REASONS[duel.winReason] ?? duel.winReason}) in ${duel.turn} turni, LP ${duel.lp.join("/")}`);
  for (const b of bots) { const a = (b as any).audit; if (a) for (const k of ["searches", "overrides", "samplesOk", "samplesFail", "vetoed", "searchMs", "t1attacks", "t1bp", "chainSearches", "chainOverrides"]) auditTot[k] = Math.round((auditTot[k] ?? 0) + (a[k] ?? 0)); if (a) auditTot.maxSearchMs = Math.round(Math.max(auditTot.maxSearchMs ?? 0, a.maxSearchMs ?? 0)); }
  duel.destroy();
}
console.log("audit:", JSON.stringify(auditTot));
const secs = (performance.now() - t0) / 1000;
console.log(`\n${games} duelli in ${secs.toFixed(1)} s | vittorie: ${JSON.stringify(Object.fromEntries(wins))} | retry totali ${totalRetry}`);
if (missing.size) console.log(`script mancanti richiesti: ${[...missing].slice(0, 20).join(", ")}`);
if (errors.size) console.log(`errori script (${errors.size}):\n  ${[...errors].slice(0, 10).join("\n  ")}`);
