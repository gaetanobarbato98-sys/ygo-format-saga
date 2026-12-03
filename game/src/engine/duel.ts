/**
 * Sessione di duello sopra ocgcore-wasm. Gira identica in Node (simulazioni)
 * e nel browser (gioco). Non sa nulla di grafica: produce eventi e richieste di scelta.
 */
import {
  OcgLocation,
  OcgMessageType,
  OcgPosition,
  OcgProcessResult,
  type OcgCardData,
  type OcgCoreSync,
  type OcgDuelHandle,
  type OcgMessage,
  type OcgResponse,
} from "ocgcore-wasm";
import type { CardRow, Deck, DuelModeName, PhaseData } from "./types";

const MR1 = 0x100n | 0x200n | 0x400n | 0x40000n | 0x10000n | 0x80000n;
/** Regole per epoca (stessi flag di ocgapi_constants.h). */
export const DUEL_MODES: Record<DuelModeName, bigint> = {
  GOAT: MR1 | 0x400000000n | 0x04n | 0x08n | 0x20n | 0x8000000n | 0x10000000n | 0x20000000n |
    0x40000000n | 0x80000000n | 0x100000000n | 0x200000000n,
  MR1,
  MR2: 0x200n | 0x400n | 0x40000n | 0x10000n | 0x80000n,
  MR3: 0x800n | 0x1000n | 0x40000n | 0x10000n | 0x80000n,
  MR4: 0x800n | 0x2000n | 0x40000n | 0x10000n | 0x80000n,
  MR5: 0x800n | 0x2000n | 0x4000n | 0x8000n | 0x20000n,
};

/** Tipi di messaggio che richiedono una risposta. */
export const SELECT_MESSAGES = new Set<number>([
  OcgMessageType.SELECT_BATTLECMD, OcgMessageType.SELECT_IDLECMD, OcgMessageType.SELECT_EFFECTYN,
  OcgMessageType.SELECT_YESNO, OcgMessageType.SELECT_OPTION, OcgMessageType.SELECT_CARD,
  OcgMessageType.SELECT_CHAIN, OcgMessageType.SELECT_PLACE, OcgMessageType.SELECT_POSITION,
  OcgMessageType.SELECT_TRIBUTE, OcgMessageType.SORT_CHAIN, OcgMessageType.SELECT_COUNTER,
  OcgMessageType.SELECT_SUM, OcgMessageType.SELECT_DISFIELD, OcgMessageType.SORT_CARD,
  OcgMessageType.SELECT_UNSELECT_CARD, OcgMessageType.ROCK_PAPER_SCISSORS, OcgMessageType.ANNOUNCE_RACE,
  OcgMessageType.ANNOUNCE_ATTRIB, OcgMessageType.ANNOUNCE_CARD, OcgMessageType.ANNOUNCE_NUMBER,
]);

export type SelectMessage = OcgMessage & { player: number };

export interface StepResult {
  /** messaggi informativi prodotti dal motore (pescate, evocazioni, danni...) */
  events: OcgMessage[];
  /** richiesta di scelta in attesa, se c'e' */
  pending: SelectMessage | null;
  /** true se la risposta precedente e' stata rifiutata dal motore */
  retry: boolean;
  /** vincitore (0/1), 2 = pareggio, null = duello in corso */
  winner: number | null;
  winReason?: number;
}

export function toCoreCard(row: CardRow): OcgCardData {
  return { ...row, race: BigInt(row.race) } as unknown as OcgCardData;
}

export function shuffled<T>(arr: T[], rand: () => number): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Informazioni pubbliche su una carta (quelle che un giocatore puo' vedere). */
export interface CardView {
  code: number;
  position: number;
  attack: number;
  defense: number;
  level: number;
  sequence: number;
}

const QUERY_FLAGS = 1 | 2 | 16 | 256 | 512; // code, position, level, attack, defense (TYPE va in errore in ocgcore-wasm 0.1.7)

/** Carta da piazzare direttamente in una zona (posizioni costruite dall'AI per le simulazioni). */
export interface PlacedCard { team: 0 | 1; code: number; location: OcgLocation; sequence: number; position: number }
export interface PositionSetup {
  placed: PlacedCard[];
  lp: [number, number];
  /** la squadra 0 puo' attaccare gia' nel turno 1 (posizione ricostruita a meta' del proprio turno) */
  attackFirstTurn?: boolean;
}
const FIRST_TURN_DRAW = 0x200n, ATTACK_FIRST_TURN = 0x2n;

export class DuelSession {
  readonly handle: OcgDuelHandle;
  lp: [number, number] = [8000, 8000];
  turn = 0;
  turnPlayer = 0;
  winner: number | null = null;
  winReason = 0;
  missingScripts = new Set<string>();
  errors: string[] = [];
  /** tutte le risposte date al motore: con seed e ordine dei mazzi permettono di ricostruire il duello */
  readonly history: OcgResponse[] = [];
  /** mazzi nell'ordine effettivo (dopo il mescolamento) */
  readonly orderedDecks: [Deck, Deck];

  constructor(
    readonly core: OcgCoreSync,
    readonly data: PhaseData,
    decks: [Deck, Deck],
    readonly seed: bigint,
    rand: (() => number) | null,
    readonly setup?: PositionSetup,
  ) {
    const handle = core.createDuel({
      // nelle posizioni ricostruite niente pescata extra al turno 1 (la mano e' gia' quella vera)
      flags: setup ? (DUEL_MODES[data.phase.duel_mode] & ~FIRST_TURN_DRAW) | (setup.attackFirstTurn ? ATTACK_FIRST_TURN : 0n) : DUEL_MODES[data.phase.duel_mode],
      seed: [seed | 1n, seed ^ 0x9e3779b97f4a7c15n, seed * 3n + 7n, seed * 5n + 11n],
      team1: { startingLP: setup?.lp[0] ?? 8000, startingDrawCount: setup ? 0 : 5, drawCountPerTurn: 1 },
      team2: { startingLP: setup?.lp[1] ?? 8000, startingDrawCount: setup ? 0 : 5, drawCountPerTurn: 1 },
      cardReader: (code) => {
        const row = data.cards[code];
        return row ? toCoreCard(row) : null;
      },
      scriptReader: (name) => {
        const file = name.split("/").pop()!;
        const src = data.scripts[file];
        if (src === undefined) this.missingScripts.add(file);
        return src ?? null;
      },
      errorHandler: (_type, text) => { this.errors.push(text); },
    });
    if (!handle) throw new Error("creazione duello fallita");
    this.handle = handle;
    // script base richiesti da tutte le carte (GetID, costanti, procedure di evocazione...)
    for (const base of ["constant.lua", "utility.lua"]) {
      if (!core.loadScript(handle, base, data.scripts[base] ?? "")) throw new Error(`script base mancante: ${base}`);
    }
    this.orderedDecks = decks.map((d) => ({ ...d, main: rand ? shuffled(d.main, rand) : d.main.slice(), extra: d.extra.slice() })) as [Deck, Deck];
    this.orderedDecks.forEach((deck, team) => {
      for (const code of deck.main) this.addCard(team as 0 | 1, code, OcgLocation.DECK);
      for (const code of deck.extra) this.addCard(team as 0 | 1, code, OcgLocation.EXTRA);
    });
    if (setup) {
      this.lp = [setup.lp[0], setup.lp[1]];
      for (const c of setup.placed) {
        core.duelNewCard(handle, { team: c.team, duelist: 0, code: c.code, controller: c.team, location: c.location, sequence: c.sequence, position: c.position as OcgPosition });
      }
    }
    core.startDuel(handle);
  }

  /**
   * Copia esatta del duello allo stato attuale (il motore e' deterministico: stesso seed,
   * stesso ordine dei mazzi, stesse risposte). Serve all'AI per simulare le mosse.
   */
  clone(): { duel: DuelSession; step: StepResult } {
    const c = new DuelSession(this.core, this.data, this.orderedDecks, this.seed, null, this.setup);
    let step = c.advance();
    for (const r of this.history) { c.respond(r); step = c.advance(); }
    return { duel: c, step };
  }

  private addCard(team: 0 | 1, code: number, location: OcgLocation) {
    this.core.duelNewCard(this.handle, {
      team, duelist: 0, code, controller: team, location, sequence: 0,
      position: OcgPosition.FACEDOWN_DEFENSE,
    });
  }

  /** Fa avanzare il motore fino alla prossima scelta o alla fine del duello. */
  advance(): StepResult {
    const events: OcgMessage[] = [];
    let pending: SelectMessage | null = null;
    let retry = false;
    while (this.winner === null) {
      const status = this.core.duelProcess(this.handle);
      for (const msg of this.core.duelGetMessage(this.handle)) {
        this.track(msg);
        if (msg.type === OcgMessageType.RETRY) retry = true;
        else if (SELECT_MESSAGES.has(msg.type)) pending = msg as SelectMessage;
        else events.push(msg);
      }
      if (this.winner !== null || pending || retry) break;
      if (status === OcgProcessResult.END) { this.winner = 2; break; }
      if (status === OcgProcessResult.WAITING) break;
    }
    return { events, pending, retry, winner: this.winner, winReason: this.winReason };
  }

  respond(response: OcgResponse) {
    this.history.push(response);
    this.core.duelSetResponse(this.handle, response);
  }

  private track(msg: OcgMessage) {
    switch (msg.type) {
      case OcgMessageType.NEW_TURN: this.turn++; this.turnPlayer = msg.player; break;
      case OcgMessageType.DAMAGE:
      case OcgMessageType.PAY_LPCOST: this.lp[msg.player] = Math.max(0, this.lp[msg.player] - msg.amount); break;
      case OcgMessageType.RECOVER: this.lp[msg.player] += msg.amount; break;
      case OcgMessageType.LPUPDATE: this.lp[msg.player] = msg.lp; break;
      case OcgMessageType.WIN: this.winner = msg.player; this.winReason = msg.reason; break;
    }
  }

  /** Carte in una zona. Con `viewer` le carte coperte/segrete dell'avversario restano anonime (code 0). */
  query(player: 0 | 1, location: OcgLocation, viewer?: 0 | 1): (CardView | null)[] {
    const raw = this.core.duelQueryLocation(this.handle, { flags: QUERY_FLAGS as any, controller: player, location }) as any[];
    return raw.map((c, sequence) => {
      if (!c) return null;
      const v: CardView = { code: c.code ?? 0, position: c.position ?? 1, attack: c.attack ?? 0, defense: c.defense ?? 0, level: c.level ?? 0, sequence };
      const secret = location === OcgLocation.HAND || location === OcgLocation.DECK || location === OcgLocation.EXTRA || (v.position & 0xa) !== 0;
      if (viewer !== undefined && viewer !== player && secret) v.code = 0;
      return v;
    });
  }

  count(player: 0 | 1, location: OcgLocation) {
    return this.core.duelQueryCount(this.handle, player, location);
  }

  name(code: number) {
    return (this.data.cards[code]?.name ?? String(code)).replace(/\s*\((GOAT|Pre-Errata)\)$/i, "");
  }

  destroy() {
    this.core.destroyDuel(this.handle);
  }
}
