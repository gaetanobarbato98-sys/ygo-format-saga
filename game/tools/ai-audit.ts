/**
 * Analisi delle decisioni dell'AI su molte partite AI contro AI (tutti i mazzi di riferimento).
 *   npx tsx tools/ai-audit.ts goat [--games 20]
 */
import createCore, { OcgMessageType } from "ocgcore-wasm";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { DuelSession, toCoreCard } from "../src/engine/duel.ts";
import { parseYdk } from "../src/engine/deck.ts";
import { SmartBot } from "../src/ai/smartBot.ts";
import { seededRand } from "../src/game/campaign.ts";
import type { PhaseData } from "../src/engine/types.ts";

const phaseId = process.argv[2] ?? "goat";
const gi = process.argv.indexOf("--games");
const GAMES = gi > 0 ? Number(process.argv[gi + 1]) : 20;
const pub = resolve(import.meta.dirname, "../public");
const J = (f: string) => JSON.parse(readFileSync(join(pub, f), "utf-8"));
const p = J(`data/${phaseId}/pool.json`);
const data: PhaseData = { phase: p.phase, whitelist: p.whitelist, pool: p.pool, cards: J(`data/${phaseId}/cards.json`), scripts: J(`data/${phaseId}/scripts.json`) };
const refDir = join(pub, `decks/${phaseId}/ref`);
const decks = readdirSync(refDir).filter((f) => f.endsWith(".ydk")).map((f) => parseYdk(readFileSync(join(refDir, f), "utf-8"), f.replace(".ydk", "")));
const allCards = Object.values(data.cards).map(toCoreCard);
const core = await createCore({ sync: true });

const total = { summons: 0, defenseSets: 0, attacks: 0, vetoed: 0, fd: { opp: 0, ownFlip: 0, self: 0, ownOther: 0 }, tributeLoss: [] as string[], games: 0, turns: 0 };
const wins = new Map<string, [number, number]>();
let seed = 1;
for (const a of decks) for (const b of decks) {
  if (a === b) continue;
  for (let g = 0; g < GAMES; g++, seed++) {
    const s = new DuelSession(core, data, [a, b], BigInt(seed), seededRand(`x${seed}`));
    const bots = [new SmartBot(0, s, seededRand(`a${seed}`), 0, () => allCards), new SmartBot(1, s, seededRand(`b${seed}`), 0, () => allCards)];
    let attempt = 0, last: any = null;
    while (true) {
      const st = s.advance();
      for (const e of st.events) { bots.forEach((x) => x.observe(e)); if (e.type === OcgMessageType.NEW_TURN) bots.forEach((x) => x.onNewTurn()); }
      if (st.winner !== null || s.turn > 80) break;
      attempt = st.retry ? attempt + 1 : 0;
      const m = st.pending ?? last; last = m;
      s.respond(bots[m.player].choose(m, attempt));
    }
    for (const [i, d] of [a, b].entries()) {
      const w = wins.get(d.name) ?? [0, 0];
      w[1]++; if (s.winner === i) w[0]++;
      wins.set(d.name, w);
    }
    for (const bot of bots) {
      total.vetoed += bot.audit.vetoed;
      for (const k of Object.keys(total.fd) as (keyof typeof total.fd)[]) total.fd[k] += bot.audit.faceDown[k];
      total.summons += bot.audit.summons; total.defenseSets += bot.audit.defenseSets; total.attacks += bot.audit.attacks;
      total.tributeLoss.push(...bot.audit.tributeLoss);
    }
    total.games++; total.turns += s.turn;
    s.destroy();
  }
}
console.log(`${total.games} partite AI contro AI, ${(total.turns / total.games).toFixed(1)} turni di media`);
console.log(`evocazioni normali ${total.summons} · mostri non-Flip messi coperti ${total.defenseSets} (${Math.round(100 * total.defenseSets / (total.summons + total.defenseSets))}%) · attacchi ${total.attacks}`);
console.log(`mosse scartate dal controllo con simulazione: ${total.vetoed}`);
console.log(`Tsukuyomi/Book of Moon -> avversario ${total.fd.opp}, nostro Flip ${total.fd.ownFlip}, se stessa ${total.fd.self}, altro nostro ${total.fd.ownOther}`);
console.log(`tributi in perdita: ${total.tributeLoss.length}${total.tributeLoss.length ? " — es. " + [...new Set(total.tributeLoss)].slice(0, 6).join("; ") : ""}`);
console.log("percentuale vittorie per mazzo (contro tutti gli altri):");
for (const [n, [w, t]] of [...wins].sort((x, y) => y[1][0] / y[1][1] - x[1][0] / x[1][1])) console.log(`  ${n.padEnd(16)} ${Math.round((100 * w) / t)}%`);
