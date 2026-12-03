/** Tipi condivisi tra strumenti (Node) e gioco (browser). */

export interface PhaseConfig {
  id: string;
  name: string;
  year: number;
  /** Modalita' di regole del core: GOAT, MR1, MR2, MR3, MR4, MR5 */
  duel_mode: DuelModeName;
  lflist: { file: string; section: string };
  databases: string[];
  script_dirs: string[];
  /** se true il card pool giocabile e' solo l'insieme delle carte dei mazzi di riferimento */
  pool_from_decks?: boolean;
  exclusive?: string[];
}

export type DuelModeName = "GOAT" | "MR1" | "MR2" | "MR3" | "MR4" | "MR5";

/** Dati carta come li vuole il core (race serializzata come stringa per il JSON). */
export interface CardRow {
  code: number;
  alias: number;
  setcodes: number[];
  type: number;
  level: number;
  lscale: number;
  rscale: number;
  attribute: number;
  race: string;
  attack: number;
  defense: number;
  link_marker: number;
  name: string;
}

export interface PoolEntry {
  code: number;
  /** copie massime ammesse dalla banlist della fase (0 = proibita) */
  limit: number;
  desc: string;
}

export interface PhaseData {
  phase: PhaseConfig;
  cards: Record<number, CardRow>;
  pool: Record<number, PoolEntry>;
  whitelist: boolean;
  scripts: Record<string, string>;
}

export interface Deck {
  name: string;
  main: number[];
  extra: number[];
}
