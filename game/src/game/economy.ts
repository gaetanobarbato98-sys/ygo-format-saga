/** Prezzi e ricompense. Valori iniziali: si tarano con i test (vedi tools/pack-sim.ts). */
import type { Rarity } from "../engine/packs";

export const SINGLE_PRICE: Record<Rarity, number> = { common: 80, rare: 250, super: 700, ultra: 1500 };
export const LOSS_CONSOLATION = 50;
/** bonus vittoria netta: fino a +50% in base ai LP rimasti */
export function winReward(base: number, lpLeft: number) {
  return Math.round(base * (1 + Math.min(lpLeft, 8000) / 16000));
}
