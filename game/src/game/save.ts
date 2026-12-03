/**
 * Salvataggio della partita. Una collezione per fase, un portafoglio globale
 * (vedi "Progressione tra le fasi" nel game design document).
 * Il backend di storage e' astratto: oggi localStorage, domani file (Tauri) o cloud.
 */
import type { Collection } from "../engine/packs";
import type { Deck } from "../engine/types";

export const SAVE_VERSION = 1;

export interface PhaseProgress {
  /** true dopo la scelta dei 5 pacchetti iniziali */
  started: boolean;
  collection: Collection;
  /** mazzo usato nei duelli (copia del mazzo attivo) */
  deck: Deck | null;
  /** tutti i mazzi salvati dal giocatore in questa fase */
  decks?: Deck[];
  activeDeck?: number;
  /** avversari battuti (id) */
  beaten: string[];
  /** duello in corso: se la pagina viene chiusa o ricaricata a meta', conta come sconfitta */
  activeDuel?: { opp: string; loc: string };
  /** sfida al meglio di 3 in corso (Duellanti Leggendari) */
  match?: { opp: string; w: number; l: number };
  /** torneo in corso: avversari battuti di fila (una sconfitta lo azzera) */
  tourney?: string[];
  /** fase completata (boss battuto) */
  completed: boolean;
  wins: number;
  losses: number;
  /** scorte del mercante: codici e rarita' */
  merchant: { code: number; rarity: string }[];
}

export interface SaveData {
  version: number;
  money: number;
  currentPhase: string;
  phases: Record<string, PhaseProgress>;
  /** carta "cimelio" scelta a fine fase (solo vetrina) */
  relics: Record<string, number>;
  settings: { alwaysAskChain: boolean; aiSpeedMs: number; noAnim?: boolean };
}

export interface SaveStorage {
  load(): string | null;
  store(data: string): void;
  clear(): void;
}

const KEY = "ygo-format-saga:save";
export const browserStorage: SaveStorage = {
  load: () => { try { return localStorage.getItem(KEY); } catch { return null; } },
  store: (d) => { try { localStorage.setItem(KEY, d); } catch { /* storage non disponibile */ } },
  clear: () => { try { localStorage.removeItem(KEY); } catch { /* */ } },
};

export function newPhaseProgress(): PhaseProgress {
  return { started: false, collection: {}, deck: null, beaten: [], completed: false, wins: 0, losses: 0, merchant: [] };
}

export function newSave(startMoney = 0): SaveData {
  return {
    version: SAVE_VERSION, money: startMoney, currentPhase: "goat",
    phases: { goat: newPhaseProgress() }, relics: {},
    settings: { alwaysAskChain: false, aiSpeedMs: 280 },
  };
}

export class SaveManager {
  data: SaveData;
  constructor(private storage: SaveStorage = browserStorage) {
    this.data = this.read() ?? newSave();
  }
  private read(): SaveData | null {
    const raw = this.storage.load();
    if (!raw) return null;
    try {
      const d = JSON.parse(raw) as SaveData;
      return d.version === SAVE_VERSION ? d : null;
    } catch { return null; }
  }
  hasSave() { return this.storage.load() !== null; }
  phase(id = this.data.currentPhase): PhaseProgress {
    return (this.data.phases[id] ??= newPhaseProgress());
  }
  persist() { this.storage.store(JSON.stringify(this.data)); }
  /** testo del salvataggio da scaricare (per spostarlo tra PC e telefono) */
  exportText() { return JSON.stringify({ app: "ygo-format-saga", ...this.data }); }
  /** carica un salvataggio esportato; ritorna un messaggio d'errore oppure null se tutto ok */
  importText(raw: string): string | null {
    let d: SaveData & { app?: string };
    try { d = JSON.parse(raw); } catch { return "Il file non e' un salvataggio valido."; }
    if (!d || typeof d !== "object" || d.app !== "ygo-format-saga") return "Il file non e' un salvataggio di YGO Format Saga.";
    if (d.version !== SAVE_VERSION) return "Il salvataggio e' di una versione del gioco non compatibile.";
    if (typeof d.money !== "number" || !d.phases || typeof d.phases !== "object") return "Il salvataggio e' danneggiato.";
    delete d.app;
    d.settings = Object.assign({ alwaysAskChain: false, aiSpeedMs: 280 }, d.settings);
    this.data = d;
    this.persist();
    return null;
  }
  reset() { this.data = newSave(); this.storage.clear(); }
}
