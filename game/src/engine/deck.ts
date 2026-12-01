/** Mazzi: lettura .ydk e controllo di legalita' sulla banlist della fase. */
import type { Deck, PhaseData } from "./types";

const EXTRA_TYPES = 0x40 | 0x2000 | 0x800000 | 0x4000000; // fusion, synchro, xyz, link

export function parseYdk(text: string, name = "mazzo"): Deck {
  const deck: Deck = { name, main: [], extra: [] };
  let cur: number[] | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "#main") cur = deck.main;
    else if (line === "#extra") cur = deck.extra;
    else if (line.startsWith("!side")) cur = null;
    else if (/^\d+$/.test(line) && cur) cur.push(Number(line));
  }
  return deck;
}

/** Ritorna l'elenco degli errori: vuoto se il mazzo e' legale nella fase. */
export function validateDeck(deck: Deck, data: PhaseData): string[] {
  const errors: string[] = [];
  const name = (c: number) => data.cards[c]?.name ?? String(c);
  if (deck.main.length < 40 || deck.main.length > 60) errors.push(`main deck di ${deck.main.length} carte (servono 40-60)`);
  if (deck.extra.length > 15) errors.push(`extra deck di ${deck.extra.length} carte (max 15)`);
  const counts = new Map<number, number>();
  for (const c of [...deck.main, ...deck.extra]) counts.set(c, (counts.get(c) ?? 0) + 1);
  for (const [code, n] of counts) {
    if (!data.cards[code]) { errors.push(`${code}: carta sconosciuta`); continue; }
    const entry = data.pool[code];
    const limit = entry ? entry.limit : data.whitelist ? 0 : 3;
    if (n > limit) errors.push(`${name(code)}: ${n} copie, ${!entry && data.whitelist ? "fuori dal card pool" : `limite ${limit}`}`);
  }
  for (const c of deck.main) if (data.cards[c] && data.cards[c].type & EXTRA_TYPES) errors.push(`${name(c)} va nell'Extra Deck`);
  for (const c of deck.extra) if (data.cards[c] && !(data.cards[c].type & EXTRA_TYPES)) errors.push(`${name(c)} non e' una carta Extra`);
  return errors;
}
