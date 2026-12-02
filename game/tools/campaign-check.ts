/**
 * Controlla la campagna: mazzi degli avversari legali + curva di difficolta' simulata.
 * Il "giocatore" e' un SmartBot con un po' di errori e un mazzo da 5 bustine (+ 3 bustine per ogni luogo superato).
 *   npx tsx tools/campaign-check.ts goat [--games 40]
 */
import createCore, { OcgMessageType } from "ocgcore-wasm";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { DuelSession, toCoreCard } from "../src/engine/duel.ts";
import { parseYdk, validateDeck } from "../src/engine/deck.ts";
import { openPack, addToCollection, type Collection, type PhasePacks } from "../src/engine/packs.ts";
import { SmartBot } from "../src/ai/smartBot.ts";
import { aiLevel } from "../src/ai/levels.ts";
import { autoBuild, rarityIndex } from "../src/game/deckbuilder.ts";
import { opponentDeck, seededRand, type Campaign, type Character } from "../src/game/campaign.ts";
import type { Deck, PhaseData } from "../src/engine/types.ts";

const phaseId = process.argv[2] ?? "goat";
const gi = process.argv.indexOf("--games");
const GAMES = gi > 0 ? Number(process.argv[gi + 1]) : 40;
const arg = (n: string) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
const ONLY = arg("--only")?.split(",");
const LEVEL = arg("--level") !== undefined ? Number(arg("--level")) : undefined;
const pub = resolve(import.meta.dirname, "../public");
const J = (f: string) => JSON.parse(readFileSync(join(pub, f), "utf-8"));
const poolF = J(`data/${phaseId}/pool.json`);
const data: PhaseData = { phase: poolF.phase, whitelist: poolF.whitelist, pool: poolF.pool, cards: J(`data/${phaseId}/cards.json`), scripts: J(`data/${phaseId}/scripts.json`) };
const packs: PhasePacks = J(`data/${phaseId}/packs.json`);
const campaign: Campaign = J(`campaign/${phaseId}.json`);
const chars: Record<string, Character> = J(`campaign/${phaseId}.characters.json`);
const refDir = join(pub, `decks/${phaseId}/ref`);
const refs: Record<string, Deck> = Object.fromEntries(readdirSync(refDir).filter((f) => f.endsWith(".ydk")).map((f) => [f.replace(".ydk", ""), parseYdk(readFileSync(join(refDir, f), "utf-8"), f)]));
const limits = Object.fromEntries(Object.entries(data.pool).map(([c, e]) => [c, e.limit]));
const allCards = Object.values(data.cards).map(toCoreCard);
const core = await createCore({ sync: true });

function playerDeck(nPacks: number, seed: string): Deck {
  const rand = seededRand(seed);
  const col: Collection = {};
  const plan = ["monsters", "monsters", "spells", "traps"];
  for (let i = 0; i < nPacks; i++) addToCollection(col, openPack(packs.packs.find((p) => p.id === plan[i % plan.length])!, col, limits, rand, 0).cards);
  return autoBuild("giocatore", col, data, Object.values(refs), rarityIndex(packs));
}

const metaDecks = Object.values(refs);
function duel(d0: Deck, d1: Deck, noise0: number, level: number | undefined, seed: number) {
  const rand = seededRand(`d${seed}`);
  const s = new DuelSession(core, data, [d0, d1], BigInt(seed) + 1n, rand);
  const L = aiLevel(level);
  const look = L.depth === 2 ? { ...L.look, metaDecks } : {};
  const bots = [new SmartBot(0, s, seededRand(`a${seed}`), noise0, () => allCards),
    new SmartBot(1, s, seededRand(`b${seed}`), L.noise, () => allCards, L.depth > 0, look)];
  let attempt = 0, last: any = null;
  while (true) {
    const st = s.advance();
    for (const e of st.events) { bots.forEach((b) => b.observe(e)); if (e.type === OcgMessageType.NEW_TURN) bots.forEach((b) => b.onNewTurn()); }
    if (st.winner !== null || s.turn > 80) break;
    attempt = st.retry ? attempt + 1 : 0;
    if (attempt > 200) throw new Error("bloccato");
    const m = st.pending ?? last; last = m;
    s.respond(bots[m.player].choose(m, attempt));
  }
  const w = s.winner; s.destroy(); return w;
}

let stage = 0;
console.log(`Curva di difficolta' (${GAMES} duelli per avversario; giocatore = AI con 15% di errori)\n`);
for (const loc of campaign.locations) {
  if (loc.shop) continue;
  // bustine che un giocatore ha realisticamente a questo punto (soldi delle prime vittorie, niente grind)
  const nPacks = [5, 6, 8, 10, 12][Math.min(stage++, 4)];
  for (const id of loc.opponents) {
    if (ONLY && !ONLY.includes(id)) continue;
    const ch = { ...chars[id], ai: LEVEL !== undefined ? { level: LEVEL } : chars[id].ai };
    const deck = opponentDeck(id, ch, data, packs, refs);
    const errs = validateDeck(deck, data);
    let wins = 0;
    for (let g = 0; g < GAMES; g++) if (duel(playerDeck(nPacks, `p${id}${g}`), deck, 0.15, ch.ai?.level, g + 1) === 0) wins++;
    console.log(`${loc.name.padEnd(24)} ${ch.name.padEnd(14)} mazzo ${deck.main.length}+${deck.extra.length} ${errs.length ? "NON VALIDO: " + errs.join("; ") : "ok"} · ` +
      `livello AI ${ch.ai?.level ?? "-"} · giocatore con ${String(nPacks).padStart(2)} bustine vince ${Math.round((100 * wins) / GAMES)}%`);
  }
}
