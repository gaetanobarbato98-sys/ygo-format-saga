/**
 * Ricostruzione "onesta" di una posizione per le simulazioni dell'AI.
 *
 * L'AI non deve mai sbirciare le carte nascoste dell'avversario. Per prevedere il suo turno:
 *  1. legge solo quello che vedrebbe un giocatore (campo scoperto, cimiteri, quante carte ha in mano...)
 *  2. capisce che mazzo sta giocando l'avversario dalle carte che ha visto (come farebbe un giocatore esperto)
 *  3. inventa mano, carte coperte e deck plausibili con le carte rimaste di quel mazzo
 *  4. costruisce un duello nuovo da quella posizione e lo gioca sul motore vero
 */
import { OcgLocation, OcgPosition } from "ocgcore-wasm";
import type { CardView, DuelSession, PlacedCard, PositionSetup } from "../engine/duel";
import type { Deck, PhaseData } from "../engine/types";

const T_MONSTER = 0x1, T_SPELL = 0x2, T_TRAP = 0x4, T_EQUIP = 0x40000, T_TOKEN = 0x4000;
const T_EXTRA = 0x40 | 0x2000 | 0x800000 | 0x4000000; // fusione, synchro, xyz, link

interface Side {
  hand: number[];               // codici (per noi tutti; per l'avversario solo quelli che ci ha mostrato)
  handCount: number;
  mzone: (CardView | null)[];
  szone: (CardView | null)[];
  grave: number[];
  removed: CardView[];
  deck: number[];
  deckCount: number;
  extra: number[];
  extraCount: number;
}

export interface PublicPosition {
  me: Side;
  opp: Side;
  lp: [number, number]; // [me, opp]
}

const codes = (v: (CardView | null)[]) => v.filter((c): c is CardView => !!c && !!c.code).map((c) => c.code);

/** Legge la posizione dal punto di vista di `me`. `oppDrew` = carte che l'avversario ha gia' pescato in questo turno. */
export function readPosition(d: DuelSession, me: 0 | 1, oppDrew = 0, knownOppHand: number[] = []): PublicPosition {
  const opp = (1 - me) as 0 | 1;
  const side = (p: 0 | 1): Side => {
    const hidden = p !== me;
    const hand = codes(d.query(p, OcgLocation.HAND, hidden ? me : undefined));
    return {
      hand: hidden ? [] : hand,
      handCount: d.count(p, OcgLocation.HAND),
      mzone: d.query(p, OcgLocation.MZONE, me).slice(0, 5),
      szone: d.query(p, OcgLocation.SZONE, me).slice(0, 6),
      grave: codes(d.query(p, OcgLocation.GRAVE, me)),
      removed: d.query(p, OcgLocation.REMOVED, me).filter((c): c is CardView => !!c),
      deck: hidden ? [] : codes(d.query(p, OcgLocation.DECK)),
      deckCount: d.count(p, OcgLocation.DECK),
      extra: hidden ? [] : codes(d.query(p, OcgLocation.EXTRA)),
      extraCount: d.count(p, OcgLocation.EXTRA),
    };
  };
  const pos: PublicPosition = { me: side(me), opp: side(opp), lp: [d.lp[me], d.lp[opp]] };
  if (oppDrew > 0) { pos.opp.handCount -= oppDrew; pos.opp.deckCount += oppDrew; }
  pos.opp.hand = knownOppHand.slice(0, Math.max(0, pos.opp.handCount));
  return pos;
}

/** Modello dell'avversario: quale lista sta giocando, secondo le carte viste. */
export function guessDeck(pos: PublicPosition, metaDecks: Deck[], data: PhaseData): Deck | null {
  if (!metaDecks.length) return null;
  const seen = seenCodes(pos.opp, data);
  let best: Deck | null = null, bestScore = -1;
  for (const deck of metaDecks) {
    const left = countMap(deck.main.concat(deck.extra));
    let score = 0;
    for (const c of seen) { const n = left.get(c) ?? 0; if (n > 0) { score++; left.set(c, n - 1); } }
    if (score > bestScore) { best = deck; bestScore = score; }
  }
  return best;
}

function seenCodes(s: Side, data: PhaseData) {
  const out = [...s.grave, ...s.removed.filter((c) => c.code).map((c) => c.code), ...codes(s.mzone), ...codes(s.szone)];
  return out.filter((c) => !((data.cards[c]?.type ?? 0) & T_TOKEN)).map((c) => baseCode(c, data));
}
function baseCode(c: number, data: PhaseData) { return data.cards[c]?.alias || c; }
function countMap(arr: number[]) { const m = new Map<number, number>(); for (const c of arr) m.set(c, (m.get(c) ?? 0) + 1); return m; }

function shuffle<T>(a: T[], rand: () => number) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/** Carte equipaggiate o legate a un mostro: in una posizione ricostruita perderebbero il legame, si saltano. */
function skipFaceUp(code: number, data: PhaseData) {
  const t = data.cards[code]?.type ?? 0;
  if (t & T_EQUIP) return true;
  const n = data.cards[code]?.name ?? "";
  return /^(Call of the Haunted|Premature Burial|Snatch Steal|Spellbinding Circle)/.test(n);
}

/**
 * Costruisce un duello dalla posizione: squadra 0 = noi, squadra 1 = l'avversario con carte nascoste inventate.
 * Il duello parte col NOSTRO turno (che verra' passato subito) cosi' il turno 2 e' un turno normale dell'avversario.
 */
export function buildSample(d: DuelSession, pos: PublicPosition, oppDeck: Deck | null, rand: () => number, seed: bigint,
                            ownTurn = false): DuelSession {
  const data = d.data;
  const placed: PlacedCard[] = [];
  const isMon = (c: number) => !!((data.cards[c]?.type ?? 0) & T_MONSTER);
  const isExtra = (c: number) => !!((data.cards[c]?.type ?? 0) & T_EXTRA);

  // carte nascoste dell'avversario: lista del mazzo meno quelle gia' viste
  const list = oppDeck ? oppDeck.main.slice() : [];
  const left = countMap(list);
  for (const c of [...seenCodes(pos.opp, data), ...pos.opp.hand.map((x) => baseCode(x, data))]) { const n = left.get(c); if (n) left.set(c, n - 1); }
  let pool: number[] = [];
  for (const [c, n] of left) for (let i = 0; i < n; i++) pool.push(c);
  shuffle(pool, rand);
  const fallback = list.length ? list : [...pos.me.deck];
  const take = (pred: (c: number) => boolean) => {
    const i = pool.findIndex(pred);
    if (i >= 0) return pool.splice(i, 1)[0];
    const f = fallback.filter(pred);
    return f.length ? f[Math.floor(rand() * f.length)] : 0;
  };

  const placeSide = (team: 0 | 1, s: Side, hidden: boolean) => {
    s.mzone.forEach((m, seq) => {
      if (!m) return;
      let code = m.code;
      if (!code) code = take((c) => isMon(c) && !isExtra(c) && (data.cards[c]?.level ?? 0) <= 4);
      if (code) placed.push({ team, code, location: OcgLocation.MZONE, sequence: seq, position: m.position });
    });
    s.szone.forEach((st, seq) => {
      if (!st) return;
      let code = st.code;
      const faceDown = (st.position & 0xa) !== 0;
      if (!code && hidden) code = take((c) => !isMon(c) && (seq === 5 ? false : true));
      if (!code || (!faceDown && skipFaceUp(code, data))) return;
      placed.push({ team, code, location: OcgLocation.SZONE, sequence: seq, position: faceDown ? OcgPosition.FACEDOWN : OcgPosition.FACEUP });
    });
    for (const c of s.grave) placed.push({ team, code: c, location: OcgLocation.GRAVE, sequence: 0, position: OcgPosition.FACEUP });
    for (const r of s.removed) {
      const code = r.code || (hidden ? take(() => true) : 0);
      if (code) placed.push({ team, code, location: OcgLocation.REMOVED, sequence: 0, position: r.code ? OcgPosition.FACEUP : OcgPosition.FACEDOWN });
    }
    // mano avversaria: le carte che ci ha mostrato + le altre inventate
    const hand = hidden ? [...s.hand, ...Array.from({ length: Math.max(0, s.handCount - s.hand.length) }, () => take((c) => !isExtra(c)))].filter(Boolean) : s.hand;
    for (const c of hand) placed.push({ team, code: c, location: OcgLocation.HAND, sequence: 0, position: OcgPosition.FACEDOWN });
  };
  placeSide(0, pos.me, false);
  placeSide(1, pos.opp, true);

  const myDeck = shuffle(pos.me.deck.slice(), rand);
  const oppMain: number[] = [];
  for (let i = 0; i < pos.opp.deckCount; i++) { const c = take((x) => !isExtra(x)); if (c) oppMain.push(c); }
  const oppExtra = oppDeck ? oppDeck.extra.slice(0, pos.opp.extraCount) : [];
  const setup: PositionSetup = { placed, lp: [pos.lp[0], pos.lp[1]], attackFirstTurn: ownTurn };
  return new (d.constructor as typeof DuelSession)(d.core, data,
    [{ name: "me", main: myDeck, extra: pos.me.extra }, { name: "opp", main: oppMain, extra: oppExtra }], seed, null, setup);
}

export { T_MONSTER, T_SPELL, T_TRAP };
