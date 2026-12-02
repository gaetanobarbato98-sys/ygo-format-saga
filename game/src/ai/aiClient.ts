/** Lato pagina del Web Worker dell'AI. Un solo worker per tutta la partita; se non parte, l'AI calcola nella pagina. */
import type { OcgResponse } from "ocgcore-wasm";
import type { SelectMessage } from "../engine/duel";
import type { Deck, PhaseData } from "../engine/types";
import type { LookaheadOpts, SmartBot } from "./smartBot";

type State = ReturnType<SmartBot["exportState"]>;

export class AiWorkerClient {
  private w: Worker;
  private ready: Promise<void>;
  private nextId = 1;
  private waiting = new Map<number, { res: (v: { resp: OcgResponse; state: State }) => void; rej: (e: Error) => void }>();
  broken = false;

  constructor(data: PhaseData) {
    this.w = new Worker(new URL("./aiWorker.ts", import.meta.url), { type: "module" });
    let ok!: () => void, ko!: (e: Error) => void;
    this.ready = new Promise((a, b) => { ok = a; ko = b; });
    this.w.onmessage = (ev) => {
      const m = ev.data;
      if (m.type === "ready") ok();
      else if (m.type === "idle") { this.waiting.get(m.id)?.res({ resp: m.resp, state: m.state }); this.waiting.delete(m.id); }
      else if (m.type === "error") {
        const e = new Error(m.error);
        if (m.id && this.waiting.has(m.id)) { this.waiting.get(m.id)!.rej(e); this.waiting.delete(m.id); } else ko(e);
      }
    };
    this.w.onerror = (e) => { this.broken = true; ko(new Error(e.message)); for (const x of this.waiting.values()) x.rej(new Error(e.message)); this.waiting.clear(); };
    // i dati della fase (script compresi) si mandano una volta sola
    this.w.postMessage({ type: "data", data: { phase: data.phase, cards: data.cards, pool: data.pool, whitelist: data.whitelist, scripts: data.scripts } });
  }

  startDuel(decks: [Deck, Deck], seed: bigint, look: LookaheadOpts) {
    this.w.postMessage({ type: "duel", decks, seed, look });
  }

  async idle(me: 0 | 1, history: OcgResponse[], msg: SelectMessage, state: State, rseed: number) {
    await this.ready;
    const id = this.nextId++;
    return new Promise<{ resp: OcgResponse; state: State }>((res, rej) => {
      this.waiting.set(id, { res, rej });
      this.w.postMessage({ type: "idle", id, me, history, msg, state, rseed });
    });
  }
}
