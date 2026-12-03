/** Campagna: luoghi della mappa, sblocchi, personaggi e mazzi degli avversari. */
import { openPack, addToCollection, type Collection, type PhasePacks } from "../engine/packs";
import type { Deck, PhaseData } from "../engine/types";
import { autoBuild, rarityIndex } from "./deckbuilder";
import type { PhaseProgress } from "./save";

export type Unlock = null | { beatenFrom: string; count: number } | { beaten: string } | { all: Unlock[] };

export interface Location {
  id: string;
  name: string;
  desc: string;
  x: number;
  y: number;
  shop?: boolean;
  tournament?: boolean;
  /** luogo fuori dal percorso (es. il negozio): niente linea sulla mappa */
  offPath?: boolean;
  /** luogo di un Duellante Leggendario */
  legend?: boolean;
  unlock: Unlock;
  opponents: string[];
}

export interface Campaign {
  phase: string;
  title: string;
  subtitle: string;
  intro: { who: string; text: string }[];
  startMoney: number;
  locations: Location[];
  merchant: { location: string; unlock: Unlock; stock: number };
}

export interface Character {
  name: string;
  title: string;
  color: string;
  boss?: boolean;
  portrait?: string;
  deck?: { kind: "mixed"; packs: number; prefer?: string } | { kind: "ref"; ref: string; missing: number };
  /** level: 1-5 (vedi ai/levels.ts); noise opzionale per forzare gli errori */
  ai?: { level?: number; noise?: number };
  reward?: number;
  dialogue?: { intro: string; win: string; lose: string; next?: string };
  /** sfida al meglio di N duelli (Duellanti Leggendari: 3) */
  match?: number;
  /** carta esclusiva vinta battendolo la prima volta (non esce nelle bustine ne' dal mercante) */
  prize?: string;
  legend?: boolean;
}

export function isUnlocked(u: Unlock, progress: PhaseProgress, campaign: Campaign): boolean {
  if (!u) return true;
  if ("all" in u) return u.all.every((x) => isUnlocked(x, progress, campaign));
  if ("beaten" in u) return progress.beaten.includes(u.beaten);
  const loc = campaign.locations.find((l) => l.id === u.beatenFrom);
  return !!loc && loc.opponents.filter((o) => progress.beaten.includes(o)).length >= u.count;
}

/** Nel torneo si affrontano gli avversari in ordine: ritorna il prossimo, o null se finito. */
export function nextTournamentOpponent(loc: Location, progress: PhaseProgress): string | null {
  const run = progress.tourney ?? [];
  return loc.opponents.find((o) => !run.includes(o)) ?? null;
}

/** Generatore pseudo-casuale deterministico da una stringa (stesso personaggio = stesso mazzo). */
export function seededRand(seedText: string) {
  let h = 2166136261;
  for (const ch of seedText) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  let a = h >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export function opponentDeck(id: string, ch: Character, data: PhaseData, packs: PhasePacks, refs: Record<string, Deck>): Deck {
  const rand = seededRand(`${data.phase.id}:${id}`);
  const limits = Object.fromEntries(Object.entries(data.pool).map(([c, e]) => [c, e.limit]));
  const spec = ch.deck ?? { kind: "mixed", packs: 5 };
  if (spec.kind === "mixed") {
    const col: Collection = {};
    const kinds = packs.packs.map((p) => p.id);
    for (let i = 0; i < spec.packs; i++) {
      // circa meta' bustine mostri, il resto magie/trappole
      const pid = i % 2 === 0 ? kinds[0] : kinds[1 + Math.floor(rand() * (kinds.length - 1))];
      addToCollection(col, openPack(packs.packs.find((p) => p.id === pid)!, col, limits, rand, 0).cards);
    }
    return autoBuild(ch.name, col, data, Object.values(refs), rarityIndex(packs), spec.prefer ? refs[spec.prefer] : undefined);
  }
  // mazzo meta con una parte di carte sostituite da comuni della stessa categoria
  const ref = refs[spec.ref];
  const commons = (type: number) => packs.packs.flatMap((p) => p.cards).filter((c) => c.rarity === "common" &&
    (data.cards[c.code].type & 7) === (type & 7) && !(data.cards[c.code].type & (0x40 | 0x2000 | 0x800000 | 0x4000000)));
  const counts = new Map<number, number>();
  const main = ref.main.map((code) => {
    if (rand() >= spec.missing) return code;
    const options = commons(data.cards[code].type).filter((c) => (counts.get(c.code) ?? 0) < (limits[c.code] ?? 3));
    if (!options.length) return code;
    const pick = options[Math.floor(rand() * options.length)].code;
    counts.set(pick, (counts.get(pick) ?? 0) + 1);
    return pick;
  });
  // rispetta comunque i limiti della banlist anche dopo le sostituzioni
  const tally = new Map<number, number>();
  const legal = main.filter((c) => { const n = (tally.get(c) ?? 0) + 1; tally.set(c, n); return n <= (limits[c] ?? 0); });
  // se la banlist ha tolto copie, si completa a 40 con altre carte delle buste (prima le comuni)
  const pool = packs.packs.flatMap((p) => p.cards);
  const fill = [...pool.filter((c) => c.rarity === "common"), ...pool];
  for (let guard = 0; legal.length < 40 && fill.length && guard < 5000; guard++) {
    const c = fill[Math.floor(rand() * fill.length)].code;
    if ((tally.get(c) ?? 0) < (limits[c] ?? 0) && !(data.cards[c].type & (0x40 | 0x2000 | 0x800000 | 0x4000000))) { legal.push(c); tally.set(c, (tally.get(c) ?? 0) + 1); }
  }
  return { name: ch.name, main: legal, extra: ref.extra.slice() };
}
