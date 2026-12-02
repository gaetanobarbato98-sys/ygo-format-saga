/**
 * Web Worker dell'AI: la ricerca (centinaia di simulazioni sul motore) gira qui, cosi' la pagina non si blocca.
 * Il duello viene ricostruito dallo storico delle risposte (il motore e' deterministico).
 */
import createCore, { type OcgCoreSync, type OcgResponse } from "ocgcore-wasm";
import { DuelSession, toCoreCard, type SelectMessage } from "../engine/duel";
import type { Deck, PhaseData } from "../engine/types";
import { SmartBot, type LookaheadOpts } from "./smartBot";

let core: OcgCoreSync | null = null;
let data: PhaseData | null = null;
let allCards: ReturnType<typeof toCoreCard>[] = [];
let duel: { decks: [Deck, Deck]; seed: bigint; look: LookaheadOpts } | null = null;

export type WorkerIn =
  | { type: "data"; data: PhaseData }
  | { type: "duel"; decks: [Deck, Deck]; seed: bigint; look: LookaheadOpts }
  | { type: "idle"; id: number; me: 0 | 1; history: OcgResponse[]; msg: SelectMessage; state: ReturnType<SmartBot["exportState"]>; rseed: number };

self.onmessage = async (ev: MessageEvent<WorkerIn>) => {
  const m = ev.data;
  try {
    if (m.type === "data") {
      core ??= await createCore({ sync: true });
      data = m.data;
      allCards = Object.values(data.cards).map(toCoreCard);
      postMessage({ type: "ready" });
    } else if (m.type === "duel") {
      duel = { decks: m.decks, seed: m.seed, look: m.look };
    } else if (m.type === "idle") {
      if (!core || !data || !duel) throw new Error("worker non inizializzato");
      const d = new DuelSession(core, data, duel.decks, duel.seed, null);
      try {
        d.advance();
        for (const r of m.history) { d.respond(r); d.advance(); }
        let a = m.rseed >>> 0;
        const rand = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
        const bot = new SmartBot(m.me, d, rand, 0, () => allCards, true, duel.look);
        bot.importState(m.state);
        const resp = bot.searchIdle(m.msg);
        postMessage({ type: "idle", id: m.id, resp, state: bot.exportState() });
      } finally { d.destroy(); }
    }
  } catch (e) {
    postMessage({ type: "error", id: (m as any).id, error: String((e as Error)?.stack ?? e) });
  }
};
