/**
 * Livelli di forza dell'AI lungo la campagna. Il primo avversario non e' forte come l'ultimo:
 * cambiano quanto ragiona (ricerca e simulazioni) e quanto sbaglia (noise = mosse a caso).
 */
import type { LookaheadOpts } from "./smartBot";

export interface AiLevel {
  /** 0 = solo regole, 1 = regole + controllo del proprio turno, 2 = previsione del turno avversario */
  depth: 0 | 1 | 2;
  noise: number;
  look?: Omit<LookaheadOpts, "metaDecks">;
}

export const AI_LEVELS: Record<number, AiLevel> = {
  1: { depth: 0, noise: 0.12 },
  2: { depth: 1, noise: 0.06 },
  3: { depth: 2, noise: 0.03, look: { samples: 2, candidates: 5 } },
  4: { depth: 2, noise: 0.01, look: { samples: 4, candidates: 7 } },
  5: { depth: 2, noise: 0, look: { samples: 5, candidates: 9 } },
  /** Duellanti Leggendari: tutto al massimo */
  6: { depth: 2, noise: 0, look: { samples: 7, candidates: 11 } },
};

export function aiLevel(level: number | undefined, noiseOverride?: number): AiLevel {
  const l = AI_LEVELS[Math.max(1, Math.min(6, level ?? 2))];
  return noiseOverride === undefined ? l : { ...l, noise: noiseOverride };
}
