/**
 * AI avversaria euristica. Non conosce le carte coperte avversarie (usa solo informazioni pubbliche).
 *
 * Idee principali:
 * - nel proprio turno: prima pesca/ricerca, poi rimozione se ci sono bersagli, poi evocazioni,
 *   infine posiziona le carte "di risposta" (trappole, Scapegoat, Book of Moon...)
 * - attacca solo quando vince lo scontro (o il bersaglio e' coperto e l'attaccante e' forte)
 * - nel turno avversario risponde ad attacchi, evocazioni e fine turno con le carte giuste
 * - sceglie i bersagli in base al suggerimento del core (distruggi/aggiungi/scarta...)
 * - `noise` (0..1) rende l'AI piu' o meno sbagliona: e' la manopola della difficolta'
 */
import {
  OcgLocation,
  OcgMessageType,
  OcgResponseType,
  SelectBattleCMDAction,
  SelectIdleCMDAction,
  type OcgCardData,
  type OcgMessage,
  type OcgResponse,
} from "ocgcore-wasm";
import type { CardView, DuelSession, SelectMessage } from "../engine/duel";
import { RandomBot, type Agent } from "./randomBot";
import { buildSample, guessDeck, readPosition } from "./position";
import { CARD_VALUE, detectPlan, discardValue, type Plan } from "./plans";
import type { Deck } from "../engine/types";

export interface LookaheadOpts {
  /** liste dei mazzi del format: l'AI le conosce come un giocatore esperto conosce il meta */
  metaDecks?: Deck[];
  /** quante versioni plausibili delle carte nascoste avversarie simulare */
  samples?: number;
  /** quante mosse candidate valutare a ogni scelta */
  candidates?: number;
  /** risposte in catena controllate con la simulazione (default: si') */
  chainSearch?: boolean;
  /** Main Phase 1 simulata su posizioni ricostruite in cui l'avversario risponde (sperimentale, default: no) */
  honest?: boolean;
}

type Role =
  | "draw"        // attiva appena possibile nel proprio turno
  | "removal"     // attiva se l'avversario ha bersagli
  | "steal"       // prende il controllo: serve un mostro avversario
  | "flipKill"    // Nobleman of Crossout: serve un mostro coperto avversario
  | "stRemoval"   // MST / Dust Tornado: serve una M/T avversaria
  | "massST"      // Heavy Storm: conviene se l'avversario ha piu' M/T di noi
  | "revive"      // Premature Burial / Call of the Haunted: serve un mostro nel cimitero
  | "onAttack"    // risposta a un attacco avversario
  | "onSummon"    // risposta a un'evocazione avversaria
  | "negate"      // Solemn Judgment / Magic Jammer: risposta a evocazioni o attivazioni
  | "holdQuick"   // Scapegoat: da tenere per il turno avversario
  | "moon"        // Book of Moon: solo con un bersaglio avversario scoperto che valga la carta
  | "burn"        // trappole che fanno danno: nel turno avversario, appena possibile
  | "dimFusion"   // Dimension Fusion: solo se abbiamo piu' mostri banditi dell'avversario
  | "metamorph"   // Metamorphosis: solo sacrificando un token o un mostro debole (Scapegoat -> Thousand-Eyes Restrict)
  | "never";      // non attivare di propria iniziativa

const ROLES: Record<string, Role> = {
  "pot of greed": "draw", "graceful charity": "draw", "upstart goblin": "draw", "card destruction": "draw",
  "reinforcement of the army": "draw", "delinquent duo": "draw", "the forceful sentry": "draw", "confiscation": "draw",
  "magical merchant": "draw", "jar of greed": "draw", "emergency provisions": "never",
  "nobleman of crossout": "flipKill", "smashing ground": "removal", "fissure": "removal", "lightning vortex": "removal",
  "raigeki": "removal", "dark hole": "removal", "enemy controller": "removal", "hammer shot": "removal", "exiled force": "removal",
  "snatch steal": "steal", "change of heart": "steal", "creature swap": "steal",
  "mystical space typhoon": "stRemoval", "dust tornado": "stRemoval", "heavy storm": "massST",
  "premature burial": "revive", "call of the haunted": "revive", "monster reborn": "revive",
  "sakuretsu armor": "onAttack", "mirror force": "onAttack", "magic cylinder": "onAttack", "negate attack": "onAttack",
  "draining shield": "onAttack", "waboku": "onAttack", "threatening roar": "onAttack", "spellbinding circle": "onAttack",
  "torrential tribute": "onSummon", "bottomless trap hole": "onSummon", "trap hole": "onSummon", "ring of destruction": "onSummon",
  "compulsory evacuation device": "onSummon", "widespread ruin": "onAttack",
  "solemn judgment": "negate", "magic jammer": "negate", "seven tools of the bandit": "negate",
  "scapegoat": "holdQuick", "book of moon": "moon", "metamorphosis": "metamorph",
  // Burn / Reasoning Gate / Monarch / Earth
  "tremendous fire": "draw", "wave-motion cannon": "draw", "level limit - area b": "draw", "swords of revealing light": "draw",
  "gaia power": "draw", "monster gate": "draw", "reasoning": "draw", "dimension fusion": "dimFusion", "return from the different dimension": "draw",
  "giant trunade": "massST", "soul exchange": "steal", "brain control": "steal",
  "just desserts": "burn", "secret barrel": "burn", "ceasefire": "burn", "ojama trio": "burn", "nightmare wheel": "onAttack",
  "trap dustshoot": "never",
};

/** mostri e carte che valgono una risposta costosa (Solemn Judgment, Bottomless...) */
const KEY_MONSTERS = new Set(["Black Luster Soldier - Envoy of the Beginning", "Chaos Sorcerer", "Jinzo", "Dark Magician of Chaos",
  "Thousand-Eyes Restrict", "Airknight Parshath", "Tsukuyomi", "Breaker the Magical Warrior", "Zaborg the Thunder Monarch",
  "Thestalos the Firestorm Monarch", "Mobius the Frost Monarch", "Gigantes", "Injection Fairy Lily", "Skilled White Magician",
  "Exiled Force", "Tribe-Infecting Virus", "Twin-Headed Thunder Dragon"]);
const KEY_SPELLS = new Set(["Pot of Greed", "Graceful Charity", "Snatch Steal", "Heavy Storm", "Metamorphosis", "Premature Burial",
  "Call of the Haunted", "Delinquent Duo", "Creature Swap", "Brain Control", "Soul Exchange", "Monster Gate", "Reasoning",
  "Dimension Fusion", "Card Destruction", "Giant Trunade", "Wave-Motion Cannon", "Level Limit - Area B"]);

/** valore di una vittoria/sconfitta: grande ma non tale che un solo campione sfortunato cancelli tutto il resto */
const WIN_VALUE = 25;
/** quanto deve essere migliore un'alternativa (in "carte") per sostituire la mossa delle regole */
const OVERRIDE_MARGIN = 0.4;
/** quanto deve essere migliore una risposta diversa da quella delle regole (in "carte") */
const CHAIN_MARGIN = 0.3;
const SAFE_DRAWS = new Set(["Pot of Greed", "Graceful Charity", "Upstart Goblin", "Delinquent Duo"]);

/** effetti che girano un mostro coperto: il bersaglio va scelto a mano */
/** carte continue che bloccano il nostro attacco: vale la pena distruggerle anche con Heavy Storm */
const LOCK_CARDS = new Set(["Level Limit - Area B", "Swords of Revealing Light", "Messenger of Peace", "Gravity Bind", "Nightmare Wheel", "Spellbinding Circle"]);

const FACE_DOWN_EFFECTS = new Set(["Tsukuyomi", "Book of Moon", "Guardian Sphinx", "Stealth Bird"]);

const T = { MONSTER: 1, SPELL: 2, TRAP: 4, FLIP: 0x200000, EXTRA: 0x40 | 0x2000 | 0x800000 | 0x4000000, QUICK: 0x10000, EQUIP: 0x40000 };
const NEGATIVE_HINTS = new Set([500, 501, 502, 503, 504, 505, 507, 519, 521]); // tributo, scarta, distruggi, bandisci, cimitero, mano, deck...
const POSITIVE_HINTS = new Set([506, 508, 509, 510, 527, 529, 573]);

export class SmartBot implements Agent {
  private random: RandomBot;
  private lastHint = 0;
  /** finestre di risposta aperte dall'avversario dall'ultima scelta */
  private window = { attack: false, summon: false, chain: false, endPhase: false };
  private actionsThisTurn = 0;
  private attackerAtk: number | null = null;
  private lastSummonCode = 0;
  /** ultima carta evocata / attivata dall'avversario (per decidere se vale una risposta costosa) */
  private oppSummoned = 0;
  private oppChained = 0;
  /** carta nostra di cui sta risolvendo l'effetto (per scegliere i bersagli giusti) */
  private myEffect = 0;
  /** mostro avversario che sta attaccando (per Book of Moon & co.) */
  private oppAttacker = -1;
  /** fase corrente (0x4 = Main Phase 1) */
  private phase = 0;
  /** Evocazione Normale (o posizionamento) gia' fatta in questo turno */
  private normalUsed = false;
  /** nelle simulazioni: questo giocatore ha gia' usato l'Evocazione Normale nel turno vero */
  noNormal = false;
  /** carte che sappiamo essere nella mano avversaria */
  private knownOppHand: number[] = [];
  /** registro delle decisioni discutibili, per l'analisi automatica (tools/ai-audit.ts) */
  audit = { tributeLoss: [] as string[], defenseSets: 0, summons: 0, attackSets: 0, suicideAttacks: 0, attacks: 0, vetoed: 0,
    faceDown: { opp: 0, ownFlip: 0, self: 0, ownOther: 0 }, tsukuFlipNoTarget: 0, searches: 0, overrides: 0, samplesOk: 0, samplesFail: 0, searchMs: 0, maxSearchMs: 0, t1attacks: 0, t1bp: 0, chainSearches: 0, chainOverrides: 0 };
  private triedThisTurn = new Set<string>();

  constructor(private me: 0 | 1, private duel: DuelSession, private rand: () => number, private noise = 0,
              private allCards: () => OcgCardData[] = () => [], private planning = true, private look: LookaheadOpts = {}) {
    this.random = new RandomBot(rand, allCards);
  }

  // ------------------------------------------------------------ pianificazione (simula le mosse sul motore)
  /**
   * Valutazione di uno stato dal punto di vista dell'AI, usando SOLO informazioni pubbliche:
   * LP, mostri e carte in campo (le coperte avversarie contano "a peso medio"), carte in mano.
   */
  evaluate(d: DuelSession): number {
    if (d.winner === this.me) return WIN_VALUE;
    if (d.winner === 1 - this.me) return -WIN_VALUE;
    const side = (p: 0 | 1) => {
      let v = 0;
      for (const m of d.query(p, OcgLocation.MZONE, this.me)) {
        if (!m) continue;
        if (!m.code) { v += 1.4; continue; } // coperto avversario
        const card = d.data.cards[m.code];
        const token = ((card?.type ?? 0) & 0x4000) !== 0;
        const def = (m.position & 0xc) !== 0;
        const body = def ? Math.max(m.defense, m.attack * 0.6) : Math.max(m.attack, m.defense * 0.5);
        v += (token ? 0.2 : 0.6) + body / 1000;
        if ((m.position & 0xa) && p === this.me) v += 0.3; // mostro coperto: valore "a sorpresa"
      }
      for (const st of d.query(p, OcgLocation.SZONE, this.me).slice(0, 6)) if (st) v += 0.9;
      v += d.count(p, OcgLocation.HAND) * 0.75;
      return v;
    };
    const lp = (d.lp[this.me] - d.lp[1 - this.me]) / 1000 * 0.9 + (d.lp[1 - this.me] <= 2000 ? 0.5 : 0);
    return side(this.me) - side((1 - this.me) as 0 | 1) + lp;
  }

  /** Esegue una risposta su una copia del duello e porta avanti finche' non tocca di nuovo a noi decidere. */
  private simulate(resp: OcgResponse): number | null {
    const { duel: c } = this.duel.clone();
    try {
      const startTurn = c.turn;
      const self = new SmartBot(this.me, c, this.rand, 0, this.allCards, false);
      const passive = new PassiveBot(this.rand, this.allCards);
      c.respond(resp);
      let last: SelectMessage | null = null, attempt = 0;
      for (let steps = 0; steps < 600; steps++) {
        const st = c.advance();
        st.events.forEach((e) => self.observe(e));
        if (st.winner !== null || c.turn !== startTurn) break;
        if (st.retry) { attempt++; if (attempt > 15) return null; } else attempt = 0;
        const m: SelectMessage | null = st.pending ?? last;
        if (!m) break;
        last = m;
        // si gioca il resto del turno con le regole euristiche (attacchi compresi), poi si valuta
        // nelle simulazioni l'avversario non risponde mai: l'AI non puo' "sbirciare" trappole o mano
        c.respond(m.player === this.me ? self.choose(m, attempt) : passive.choose(m, attempt));
      }
      return this.evaluate(c);
    } catch {
      return null;
    } finally {
      c.destroy();
    }
  }

  /**
   * Valore "profondo" di una mossa: la si gioca, si finisce il proprio turno, poi si simula il turno
   * dell'avversario su piu' versioni inventate (ma plausibili) delle sue carte nascoste.
   */
  private deepValue(resp: OcgResponse, sampleSeed: number): number | null {
    const v = this.deepValues(resp, sampleSeed);
    return v ? v.reduce((a, b) => a + b, 0) / v.length : null;
  }

  private deepValues(resp: OcgResponse, sampleSeed: number): number[] | null {
    const n = this.look.samples ?? 4;
    const { duel: c } = this.duel.clone();
    try {
      const startTurn = c.turn;
      const self = new SmartBot(this.me, c, mulberry(sampleSeed ^ 0x5bd1), 0, this.allCards, false);
      const passive = new PassiveBot(mulberry(sampleSeed ^ 0x77), this.allCards);
      c.respond(resp);
      const trace = typeof process !== "undefined" && Number(process.env?.AI_TRACE) === this.duel.turn ? [] as string[] : null;
      let last: SelectMessage | null = null, attempt = 0, oppDrew = 0;
      for (let steps = 0; steps < 600; steps++) {
        const st = c.advance();
        st.events.forEach((e) => self.observe(e));
        if (trace) for (const e of st.events as any[]) {
          if ([OcgMessageType.SUMMONING, OcgMessageType.SPSUMMONING, OcgMessageType.CHAINING].includes(e.type)) trace.push(`${OcgMessageType[e.type]} ${c.name(e.code)}`);
          if (e.type === OcgMessageType.ATTACK) trace.push("attacco");
          if (e.type === OcgMessageType.DAMAGE) trace.push(`danno p${e.player} ${e.amount}`);
          if (e.type === OcgMessageType.MOVE && e.current?.location === OcgLocation.GRAVE) trace.push(`cimitero ${c.name(e.card)}`);
        }
        if (st.winner !== null) return Array(n).fill(this.evaluate(c));
        if (c.turn !== startTurn) {
          let after = false;
          for (const e of st.events) {
            if (e.type === OcgMessageType.NEW_TURN) after = true;
            else if (after && e.type === OcgMessageType.DRAW && e.player === this.opp) oppDrew += e.drawn.length;
          }
          break;
        }
        if (st.retry) { attempt++; if (attempt > 15) return null; } else attempt = 0;
        const m: SelectMessage | null = st.pending ?? last;
        if (!m) break;
        last = m;
        c.respond(m.player === this.me ? self.choose(m, attempt) : passive.choose(m, attempt));
      }
      if (c.turn === startTurn) return Array(n).fill(this.evaluate(c));
      const pos = readPosition(c, this.me, oppDrew, this.knownOppHand);
      const deck = guessDeck(pos, this.look.metaDecks ?? [], c.data);
      const base = this.evaluate(c);
      const out: number[] = [];
      for (let i = 0; i < n; i++) {
        const r = mulberry(sampleSeed + i * 7919);
        let sd: DuelSession | null = null;
        try {
          sd = buildSample(c, pos, deck, r, BigInt(sampleSeed + i * 104729));
          const v = this.playOpponentTurn(sd, r);
          if (v !== null) { out.push(v); this.audit.samplesOk++; } else { out.push(base); this.audit.samplesFail++; }
        } catch (err) {
          this.audit.samplesFail++; out.push(base); // posizione non ricostruibile: si usa la valutazione a fine turno
          if (typeof process !== "undefined" && process.env?.AI_DEBUG) console.error("SAMPLE-ERR", err);
        } finally { sd?.destroy(); }
      }
      if (trace) console.error(`   TRACE ${JSON.stringify(resp)} -> ${trace.join(", ")} | fine turno ${base.toFixed(2)} | campioni ${out.map((x) => x.toFixed(1)).join(" ")}`);
      return out;
    } catch {
      return null;
    } finally {
      c.destroy();
    }
  }

  /**
   * Valori delle mosse candidate giocate su posizioni ricostruite a meta' del nostro turno: le carte nascoste
   * dell'avversario sono inventate (dal mazzo che sembra giocare) e il suo bot risponde con quelle.
   * Ritorna, per ogni candidata, i valori per campione (null se la mossa non si ritrova nella posizione).
   */
  private ownTurnValues(msg: Extract<SelectMessage, { type: OcgMessageType.SELECT_IDLECMD }>, cands: OcgResponse[], seed: number): (number[] | null)[] | null {
    const pos = readPosition(this.duel, this.me, 0, this.knownOppHand);
    const deck = guessDeck(pos, this.look.metaDecks ?? [], this.duel.data);
    const n = this.look.samples ?? 4;
    const out: (number[] | null)[] = cands.map(() => []);
    let okSamples = 0;
    for (let i = 0; i < n; i++) {
      const r = mulberry(seed + i * 7919);
      let base: DuelSession | null = null;
      try {
        base = buildSample(this.duel, pos, deck, r, BigInt(seed + i * 104729), true);
        const pre = new SmartBot(0, base, r, 0, this.allCards, false); pre.noNormal = this.normalUsed;
        const oppBot = new SmartBot(1, base, r, 0, this.allCards, false);
        let idle: Extract<SelectMessage, { type: OcgMessageType.SELECT_IDLECMD }> | null = null, last: SelectMessage | null = null;
        for (let steps = 0; steps < 200; steps++) {
          const st = base.advance();
          for (const e of st.events) { pre.observe(e); oppBot.observe(e); }
          if (st.winner !== null) break;
          const m: SelectMessage | null = st.pending ?? last;
          if (!m) break;
          last = m;
          if (m.type === OcgMessageType.SELECT_IDLECMD && m.player === 0) { idle = m; break; }
          base.respond((m.player === 0 ? pre : oppBot).choose(m, st.retry ? 1 : 0));
        }
        if (!idle) { this.audit.samplesFail++; continue; }
        const mapped = cands.map((c) => mapIdle(msg, c, idle!));
        okSamples++;
        cands.forEach((_, j) => {
          const vals = out[j];
          if (!vals) return;
          if (!mapped[j]) { out[j] = null; return; }
          const { duel: c } = base!.clone();
          try {
            const v = this.playSampleFrom(c, mapped[j]!, mulberry(seed + i * 7919 + j * 31));
            if (v === null) out[j] = null; else { vals.push(v); this.audit.samplesOk++; }
          } catch { out[j] = null; } finally { c.destroy(); }
        });
      } catch (err) {
        this.audit.samplesFail++;
        if (typeof process !== "undefined" && process.env?.AI_DEBUG) console.error("OWN-SAMPLE-ERR", err);
      } finally { base?.destroy(); }
    }
    if (!okSamples || !out[0]) return null;
    return out;
  }

  /** Dal punto della scelta: si gioca la mossa, il resto del nostro turno e il turno avversario; si valuta al turno 3. */
  private playSampleFrom(sd: DuelSession, first: OcgResponse, r: () => number): number | null {
    const mine = new SmartBot(0, sd, r, 0, this.allCards, false); mine.noNormal = this.normalUsed;
    const theirs = new SmartBot(1, sd, r, 0, this.allCards, false);
    sd.respond(first);
    let last: SelectMessage | null = null, attempt = 0;
    for (let steps = 0; steps < 900; steps++) {
      const st = sd.advance();
      for (const e of st.events) {
        mine.observe(e); theirs.observe(e);
        if (e.type === OcgMessageType.NEW_TURN) { mine.onNewTurn(); theirs.onNewTurn(); mine.noNormal = false; }
        if (e.type === OcgMessageType.ATTACK && sd.turn === 1) this.audit.t1attacks++;
        if (e.type === OcgMessageType.NEW_PHASE && sd.turn === 1 && e.phase === 0x8) this.audit.t1bp++;
      }
      if (st.winner !== null || sd.turn >= 3) return mine.evaluate(sd);
      if (st.retry) { attempt++; if (attempt > 15) return null; } else attempt = 0;
      const m: SelectMessage | null = st.pending ?? last;
      if (!m) break;
      last = m;
      sd.respond(m.player === 0 ? mine.choose(m, attempt) : theirs.choose(m, attempt));
    }
    return mine.evaluate(sd);
  }

  /** Nel duello ricostruito: noi passiamo il turno 1, l'avversario gioca il turno 2, si valuta all'inizio del turno 3. */
  private playOpponentTurn(sd: DuelSession, r: () => number): number | null {
    const mine = new SmartBot(0, sd, r, 0, this.allCards, false);
    const theirs = new SmartBot(1, sd, r, 0, this.allCards, false);
    let last: SelectMessage | null = null, attempt = 0;
    for (let steps = 0; steps < 800; steps++) {
      const st = sd.advance();
      for (const e of st.events) {
        mine.observe(e); theirs.observe(e);
        if (e.type === OcgMessageType.NEW_TURN) { mine.onNewTurn(); theirs.onNewTurn(); }
      }
      if (st.winner !== null || sd.turn >= 3) return mine.evaluate(sd);
      if (st.retry) { attempt++; if (attempt > 15) return null; } else attempt = 0;
      const m: SelectMessage | null = st.pending ?? last;
      if (!m) break;
      last = m;
      if (sd.turn === 1 && m.player === 0 && attempt === 0) {
        if (m.type === OcgMessageType.SELECT_IDLECMD) { sd.respond({ type: OcgResponseType.SELECT_IDLECMD, action: m.to_ep ? SelectIdleCMDAction.TO_EP : SelectIdleCMDAction.TO_BP, index: null }); continue; }
        if (m.type === OcgMessageType.SELECT_BATTLECMD) { sd.respond({ type: OcgResponseType.SELECT_BATTLECMD, action: SelectBattleCMDAction.TO_EP, index: null }); continue; }
      }
      sd.respond(m.player === 0 ? mine.choose(m, attempt) : theirs.choose(m, attempt));
    }
    return mine.evaluate(sd);
  }

  onNewTurn() {
    this.actionsThisTurn = 0;
    this.triedThisTurn.clear();
    this.random.onNewTurn();
  }

  observe(e: OcgMessage) {
    const opp = 1 - this.me;
    switch (e.type) {
      case OcgMessageType.HINT: if (e.hint_type === 3 && e.player === this.me) this.lastHint = Number(e.hint); break;
      case OcgMessageType.ATTACK: if (e.card.controller === opp) { this.window.attack = true; this.oppAttacker = e.card.sequence; } break;
      case OcgMessageType.SUMMONING: case OcgMessageType.SPSUMMONING: case OcgMessageType.FLIPSUMMONING:
        if (e.controller === opp) { this.window.summon = true; this.oppSummoned = e.code; } else this.myEffect = e.code; break;
      case OcgMessageType.CHAINING: if (e.controller === opp) { this.window.chain = true; this.oppChained = e.code; } else this.myEffect = e.code; break;
      case OcgMessageType.NEW_PHASE: this.phase = e.phase; if (this.duel.turnPlayer === opp && e.phase === 0x200) this.window.endPhase = true; break;
      case OcgMessageType.NEW_TURN: this.window = { attack: false, summon: false, chain: false, endPhase: false }; this.normalUsed = false; break;
      case OcgMessageType.SET: if (e.controller === this.me && e.location === OcgLocation.MZONE) this.normalUsed = true; break;
      // carte della mano avversaria che conosciamo: rivelate (Trap Dustshoot...) o tornate in mano dal campo
      case OcgMessageType.CONFIRM_CARDS:
        for (const c of e.cards) if (c.controller === opp && c.location === OcgLocation.HAND && c.code) this.learnHand(c.code, e.cards.filter((x) => x.code === c.code && x.controller === opp && x.location === OcgLocation.HAND).length);
        break;
      case OcgMessageType.MOVE: {
        if (e.to.controller === opp && e.to.location === OcgLocation.HAND && e.card && e.from.location !== OcgLocation.DECK && e.from.location !== OcgLocation.HAND)
          this.knownOppHand.push(e.card);
        if (e.from.controller === opp && e.from.location === OcgLocation.HAND && e.to.location !== OcgLocation.HAND) {
          const i = e.card ? this.knownOppHand.indexOf(e.card) : -1;
          if (i >= 0) this.knownOppHand.splice(i, 1);
        }
        break;
      }
    }
    if (e.type === OcgMessageType.SUMMONING && e.controller === this.me) this.normalUsed = true;
  }

  /** la mano avversaria contiene almeno n copie di questa carta */
  private learnHand(code: number, n: number) {
    while (this.knownOppHand.filter((x) => x === code).length < n) this.knownOppHand.push(code);
  }

  // ------------------------------------------------------------ conoscenza del campo
  private role(code: number): Role | undefined {
    const name = this.duel.name(code).toLowerCase();
    return ROLES[name];
  }
  private card(code: number) { return this.duel.data.cards[code]; }
  private isToken(code: number) { return ((this.card(code)?.type ?? 0) & 0x4000) !== 0; }
  private isMonarch(code: number) { return /Monarch/.test(this.duel.name(code)); }
  private monsters(p: 0 | 1) { return this.duel.query(p, OcgLocation.MZONE, this.me).filter(Boolean) as CardView[]; }
  private spells(p: 0 | 1) { return (this.duel.query(p, OcgLocation.SZONE, this.me).slice(0, 6).filter(Boolean)) as CardView[]; }
  private grave(p: 0 | 1) { return this.duel.query(p, OcgLocation.GRAVE, this.me).filter(Boolean) as CardView[]; }
  private get opp(): 0 | 1 { return (1 - this.me) as 0 | 1; }
  private faceUp(c: CardView) { return (c.position & 0x5) !== 0; }
  private isDef(c: CardView) { return (c.position & 0xc) !== 0; }
  /** valore "di battaglia" di un mostro avversario visibile */
  private oppBestAtk() { return Math.max(0, ...this.monsters(this.opp).filter((c) => this.faceUp(c) && !this.isDef(c)).map((c) => c.attack)); }
  private value(code: number, onField?: CardView): number {
    const c = this.card(code);
    if (!c) return 1000;
    const known = CARD_VALUE[c.name];
    if (c.type & T.MONSTER) {
      const body = Math.max(onField?.attack ?? c.attack, (onField?.defense ?? c.defense) * 0.6) + (c.type & T.EXTRA ? 800 : 0);
      return known ? Math.max(body, known) : body;
    }
    return known ?? 1200;
  }

  /** piano di gioco del nostro mazzo (Chaos, Monarch, Goat Control...) */
  private planCache: Plan | null = null;
  private get plan(): Plan {
    if (!this.planCache) {
      const d = this.duel.orderedDecks?.[this.me];
      this.planCache = detectPlan(d ? [...d.main, ...d.extra] : [], this.duel.data);
    }
    return this.planCache;
  }

  private conditionOk(role: Role | undefined, inOwnTurn: boolean): boolean {
    const oppMon = this.monsters(this.opp), oppST = this.spells(this.opp);
    switch (role) {
      case "draw": return true;
      case "removal": return oppMon.length > 0;
      case "steal": return oppMon.length > 0 && Math.max(...oppMon.map((c) => this.faceUp(c) ? c.attack : 1200)) >= 1000;
      case "flipKill": return oppMon.some((c) => !this.faceUp(c));
      case "stRemoval": return oppST.some((c) => !this.faceUp(c) || LOCK_CARDS.has(this.duel.name(c.code))) || (!inOwnTurn && this.window.endPhase && oppST.length > 0);
      case "massST": return oppST.length >= 2 && (oppST.length > this.spells(this.me).length
        || (inOwnTurn && oppST.some((c) => this.faceUp(c) && LOCK_CARDS.has(this.duel.name(c.code)))));
      case "revive": return this.grave(this.me).concat(this.grave(this.opp)).some((c) => { const d = this.card(c.code); return d && d.type & T.MONSTER && d.attack >= 1500; });
      case "onAttack": return !inOwnTurn && this.window.attack;
      case "onSummon": {
        if (inOwnTurn || !this.window.summon) return false;
        const threat = this.value(this.oppSummoned) >= 1500 || KEY_MONSTERS.has(this.duel.name(this.oppSummoned));
        return threat || this.monsters(this.opp).length >= this.monsters(this.me).length + 2;
      }
      case "negate": {
        if (inOwnTurn) return false;
        const lpOk = this.duel.lp[this.me] > 2500;
        if (this.window.chain && KEY_SPELLS.has(this.duel.name(this.oppChained))) return lpOk || this.duel.name(this.oppChained) !== "";
        if (this.window.summon) return lpOk && (this.value(this.oppSummoned) >= 2000 || KEY_MONSTERS.has(this.duel.name(this.oppSummoned)));
        return false;
      }
      case "holdQuick": return !inOwnTurn && (this.window.attack || this.window.endPhase);
      case "moon": {
        const targets = oppMon.filter((c) => this.faceUp(c) && !this.isToken(c.code));
        if (!targets.length) return false;
        if (!inOwnTurn && this.window.attack) return targets.some((c) => c.sequence === this.oppAttacker);
        const big = targets.some((c) => this.value(c.code, c) >= 1900 || KEY_MONSTERS.has(this.duel.name(c.code)));
        return big && (inOwnTurn || this.window.endPhase);
      }
      case "burn": return !inOwnTurn;
      case "metamorph":
        return inOwnTurn && this.monsters(this.me).some((m) => this.faceUp(m) && (this.isToken(m.code) || this.value(m.code, m) <= 1200));
      case "dimFusion": {
        const ban = (p: 0 | 1) => (this.duel.query(p, OcgLocation.REMOVED, this.me).filter((c) => c && c.code && ((this.card(c.code)?.type ?? 0) & T.MONSTER) && (c.position & 0x5)) as CardView[]).length;
        const mineB = ban(this.me), theirs = ban(this.opp);
        return inOwnTurn && mineB >= 2 && mineB > theirs && this.duel.lp[this.me] > 2500;
      }
      case "never": return false;
      default: return true; // effetti di mostri e carte sconosciute: in genere conviene usarli
    }
  }

  // ------------------------------------------------------------ stato (per spostare la ricerca in un Web Worker)
  exportState() {
    return {
      lastHint: this.lastHint, window: { ...this.window }, actionsThisTurn: this.actionsThisTurn, attackerAtk: this.attackerAtk,
      lastSummonCode: this.lastSummonCode, oppSummoned: this.oppSummoned, oppChained: this.oppChained, myEffect: this.myEffect,
      oppAttacker: this.oppAttacker, triedThisTurn: [...this.triedThisTurn], searchCounter: this.searchCounter,
      phase: this.phase, normalUsed: this.normalUsed, knownOppHand: [...this.knownOppHand],
    };
  }
  importState(st: ReturnType<SmartBot["exportState"]>) {
    Object.assign(this, { ...st, window: { ...st.window }, triedThisTurn: new Set(st.triedThisTurn), knownOppHand: [...st.knownOppHand] });
  }

  /**
   * Come choose(), ma se la scelta richiede la ricerca lunga ritorna null: chi chiama la fa eseguire
   * altrove (Web Worker) con searchIdle() e poi importa lo stato.
   */
  chooseQuick(msg: SelectMessage, attempt: number): OcgResponse | null {
    if (attempt > 0 || this.rand() < this.noise) return this.random.choose(msg, attempt);
    if (msg.type === OcgMessageType.SELECT_IDLECMD && this.planning && this.look.metaDecks?.length) return null;
    if (msg.type === OcgMessageType.SELECT_CHAIN && !msg.forced && this.planning && this.look.metaDecks?.length
        && this.look.chainSearch !== false && this.chainCandidates(msg).length) return null;
    return this.decide(msg) ?? this.random.choose(msg, attempt);
  }
  searchIdle(msg: SelectMessage): OcgResponse {
    return (msg.type === OcgMessageType.SELECT_IDLECMD ? this.idle(msg) : this.decide(msg)) ?? this.random.choose(msg, 0);
  }

  // ------------------------------------------------------------ scelte
  choose(msg: SelectMessage, attempt: number): OcgResponse {
    if (attempt > 0 || this.rand() < this.noise) return this.random.choose(msg, attempt);
    const r = this.decide(msg);
    return r ?? this.random.choose(msg, attempt);
  }

  private decide(msg: SelectMessage): OcgResponse | null {
    switch (msg.type) {
      case OcgMessageType.SELECT_IDLECMD: return this.idle(msg);
      case OcgMessageType.SELECT_BATTLECMD: return this.battle(msg);
      case OcgMessageType.SELECT_CHAIN: {
        const inOwn = this.duel.turnPlayer === this.me;
        let pick: number | null = null;
        msg.selects.forEach((c, i) => {
          if (pick !== null) return;
          const role = this.role(c.code);
          const d = this.card(c.code);
          const isMonsterEffect = d && d.type & T.MONSTER;
          if (isMonsterEffect && c.location !== OcgLocation.HAND) pick = i; // trigger dei mostri (Sangan, Magician of Faith...)
          else if (role && this.conditionOk(role, inOwn)) pick = i;
        });
        if (msg.forced && pick === null) pick = 0;
        // AI forti: la risposta delle regole viene controllata simulando (attivare questa / un'altra / niente)
        if (!msg.forced && this.planning && this.look.metaDecks?.length && this.look.chainSearch !== false) pick = this.chainSearch(msg, pick);
        if (pick !== null) this.myEffect = msg.selects[pick].code;
        this.window = { attack: false, summon: false, chain: false, endPhase: false };
        return { type: OcgResponseType.SELECT_CHAIN, index: pick };
      }
      case OcgMessageType.SELECT_EFFECTYN: return { type: OcgResponseType.SELECT_EFFECTYN, yes: true };
      case OcgMessageType.SELECT_YESNO: return { type: OcgResponseType.SELECT_YESNO, yes: true };
      case OcgMessageType.SELECT_POSITION: {
        const c = this.card(msg.code);
        const strong = c && (c.attack >= 1600 || c.attack > this.oppBestAtk() || this.monsters(this.opp).length === 0 || c.attack >= c.defense);
        const order = strong ? [0x1, 0x4, 0x8, 0x2] : [0x8, 0x4, 0x1, 0x2];
        for (const p of order) if (msg.positions & p) return { type: OcgResponseType.SELECT_POSITION, position: p as any };
        return null;
      }
      case OcgMessageType.SELECT_CARD: {
        // bersaglio d'attacco: il mostro di valore piu' alto che l'attaccante batte
        if (this.attackerAtk !== null && msg.selects.length && msg.selects.every((c) => c.controller === this.opp && c.location === OcgLocation.MZONE)) {
          const atk = this.attackerAtk;
          this.attackerAtk = null;
          const opts = msg.selects.map((c, i) => {
            const v = this.monsters(this.opp).find((m) => m.sequence === c.sequence);
            const beat = !v ? false : this.faceUp(v) ? atk > (this.isDef(v) ? v.defense : v.attack) : atk >= 1500;
            return { i, beat, v: v ? this.value(v.code, v) : 0 };
          }).sort((a, b) => Number(b.beat) - Number(a.beat) || (a.beat ? b.v - a.v : a.v - b.v));
          return { type: OcgResponseType.SELECT_CARD, indicies: [opts[0].i] };
        }
        const fd = this.faceDownTarget(msg.selects);
        if (fd !== null) return { type: OcgResponseType.SELECT_CARD, indicies: [fd] };
        const idx = this.rankSelection(msg.selects, msg.min, msg.max);
        return { type: OcgResponseType.SELECT_CARD, indicies: idx };
      }
      case OcgMessageType.SELECT_TRIBUTE: {
        // offri i mostri di valore piu' basso finche' basta
        const order = msg.selects.map((c, i) => ({ i, v: this.isToken(c.code) ? 100 : this.value(c.code), p: c.release_param })).sort((a, b) => a.v - b.v);
        const out: number[] = [];
        let sum = 0;
        for (const o of order) { if (sum >= msg.min) break; out.push(o.i); sum += o.p; }
        const lost = out.reduce((a, i) => a + order.find((o) => o.i === i)!.v, 0);
        if (this.lastSummonCode && lost > this.value(this.lastSummonCode) + (this.isMonarch(this.lastSummonCode) ? 700 : 0))
          this.audit.tributeLoss.push(`${out.map((i) => this.duel.name(msg.selects[i].code)).join("+")} -> ${this.duel.name(this.lastSummonCode)}`);
        return sum >= msg.min ? { type: OcgResponseType.SELECT_TRIBUTE, indicies: out } : null;
      }
      default: return null;
    }
  }

  /**
   * Tsukuyomi / Book of Moon: girano un mostro coperto. Bersaglio giusto:
   * 1) il mostro avversario scoperto che conta di piu' (quello che sta attaccando, se c'e')
   * 2) un nostro mostro Flip scoperto, per riusarne l'effetto (Magician of Faith)
   * 3) solo se non c'e' altro, Tsukuyomi stessa (cosi' resta in campo invece di tornare in mano)
   * Mai un nostro mostro forte.
   */
  private faceDownTarget(selects: { code: number; controller: number; location: number; sequence: number }[]): number | null {
    const src = this.duel.name(this.myEffect);
    if (!FACE_DOWN_EFFECTS.has(src) || ![514, 515, 528, 551].includes(this.lastHint)) return null;
    if (!selects.length || !selects.every((c) => c.location === OcgLocation.MZONE)) return null;
    const theirs = selects.map((c, i) => ({ c, i })).filter((x) => x.c.controller === this.opp);
    if (theirs.length) {
      const att = theirs.find((x) => x.c.sequence === this.oppAttacker && this.window.attack);
      this.audit.faceDown.opp++;
      if (att) return att.i;
      return theirs.map((x) => {
        const v = this.monsters(this.opp).find((m) => m.sequence === x.c.sequence);
        const flipBonus = (this.card(x.c.code)?.type ?? 0) & T.FLIP ? -500 : 0; // un loro Flip girato coperto lo possono riusare
        return { i: x.i, v: this.value(x.c.code, v) + flipBonus };
      }).sort((a, b) => b.v - a.v)[0].i;
    }
    const mine = selects.map((c, i) => ({ c, i, d: this.card(c.code) }));
    const flip = mine.find((x) => x.d && x.d.type & T.FLIP);
    if (flip) { this.audit.faceDown.ownFlip++; return flip.i; }
    const self = mine.find((x) => this.duel.name(x.c.code) === src);
    if (self) { this.audit.faceDown.self++; return self.i; }
    this.audit.faceDown.ownOther++;
    if (typeof process !== "undefined" && process.env?.AI_DEBUG) console.error("FD-OTHER", src, mine.map((x) => this.duel.name(x.c.code)).join(","), "turnPlayer", this.duel.turnPlayer === this.me ? "me" : "opp");
    return mine.sort((a, b) => this.value(a.c.code) - this.value(b.c.code))[0].i;
  }

  /**
   * Mosse che bloccano noi stessi: un secondo Thousand-Eyes Restrict impedisce di attaccare a TUTTI
   * i nostri mostri, compresi i due TER (ognuno blocca "gli altri"). Partita ferma fino al deck-out.
   */
  private selfLock(code: number): boolean {
    const name = this.duel.name(code);
    if (name !== "Thousand-Eyes Restrict" && name !== "Metamorphosis") return false;
    return this.monsters(this.me).some((m) => this.faceUp(m) && this.duel.name(m.code) === "Thousand-Eyes Restrict");
  }

  private overextending(): boolean {
    const mine = this.monsters(this.me).length, theirs = this.monsters(this.opp).length;
    const backrow = this.spells(this.opp).filter((c) => !this.faceUp(c)).length;
    const myAtk = this.monsters(this.me).filter((m) => this.faceUp(m) && !this.isDef(m)).reduce((a, m) => a + m.attack, 0);
    return mine >= theirs + 2 && backrow >= 2 && myAtk < this.duel.lp[this.opp];
  }

  /** C'e' un bersaglio che vale l'effetto di Tsukuyomi? */
  private tsukuyomiHasTarget(): boolean {
    if (this.monsters(this.opp).some((m) => this.faceUp(m) && !this.isToken(m.code))) return true;
    return this.monsters(this.me).some((m) => this.faceUp(m) && ((this.card(m.code)?.type ?? 0) & T.FLIP));
  }

  /** Ordina i candidati secondo il suggerimento del core e prende i migliori. */
  private rankSelection(selects: { code: number; controller: number; location: number; sequence: number }[], min: number, max: number): number[] {
    const hint = this.lastHint;
    const negative = NEGATIVE_HINTS.has(hint);
    const positive = POSITIVE_HINTS.has(hint) || !negative;
    const scored = selects.map((c, i) => {
      const view = c.location === OcgLocation.MZONE ? this.monsters(c.controller as 0 | 1).find((m) => m.sequence === c.sequence) : undefined;
      let v = this.value(c.code, view);
      if (c.code === 0 || (view && !this.faceUp(view))) v = 1200; // carta coperta: valore medio
      const mine = c.controller === this.me;
      // scarti e costi: il piano del mazzo decide cosa sacrificare (il Chaos scarta volentieri LIGHT e DARK)
      if (mine && (hint === 501 || hint === 504) && c.location === OcgLocation.HAND)
        v = discardValue(c.code, v, this.plan, this.duel.data, (this.duel.query(this.me, OcgLocation.GRAVE) as (CardView | null)[]).filter(Boolean).map((g) => g!.code));
      // effetto negativo: colpisci l'avversario (o sacrifica le tue carte peggiori)
      // effetto positivo: prendi le carte migliori
      const score = negative ? (mine ? -v - 10000 : v) : positive ? (mine ? v : v - 5000) : v;
      return { i, score };
    });
    scored.sort((a, b) => b.score - a.score);
    const k = Math.min(Math.max(min, 1), max, selects.length);
    return scored.slice(0, k).map((s) => s.i);
  }

  /**
   * Nel proprio turno: decide con le regole, poi verifica la mossa simulandola sul motore.
   * Se la mossa peggiora la situazione rispetto a non farla, viene scartata e si passa alla successiva.
   */
  private idle(msg: Extract<SelectMessage, { type: OcgMessageType.SELECT_IDLECMD }>): OcgResponse | null {
    if (!this.planning) return this.idleHeuristic(msg);
    if (this.look.metaDecks?.length) {
      const t0 = performance.now();
      const r = this.idleSearch(msg);
      const ms = performance.now() - t0;
      this.audit.searchMs += ms; this.audit.maxSearchMs = Math.max(this.audit.maxSearchMs, ms);
      return r;
    }
    const pass: OcgResponse = { type: OcgResponseType.SELECT_IDLECMD, action: msg.to_bp ? SelectIdleCMDAction.TO_BP : SelectIdleCMDAction.TO_EP, index: null };
    let passValue: number | null | undefined;
    for (let tries = 0; tries < 5; tries++) {
      const r = this.idleHeuristic(msg);
      if (!r || r.type !== OcgResponseType.SELECT_IDLECMD) return r;
      const a = r.action;
      if (a === SelectIdleCMDAction.TO_BP || a === SelectIdleCMDAction.TO_EP || a === SelectIdleCMDAction.SELECT_SPELL_SET) return r;
      passValue ??= this.simulate(pass);
      const v = this.simulate(r);
      if (v === null || passValue === null || v >= passValue - 0.2) return r;
      this.audit.vetoed++; // mossa scartata: e' gia' segnata come provata, la prossima regola sceglie altro
    }
    return pass;
  }

  /**
   * Ricerca: valuta la mossa suggerita dalle regole e le alternative principali, ciascuna giocata fino
   * alla fine del turno avversario simulato. Sceglie la migliore; a parita' tiene quella delle regole.
   */
  private searchCounter = 0;
  private idleSearch(msg: Extract<SelectMessage, { type: OcgMessageType.SELECT_IDLECMD }>): OcgResponse | null {
    const A = SelectIdleCMDAction;
    const triedBefore = new Set(this.triedThisTurn);
    const heur = this.idleHeuristic(msg);
    if (!heur || heur.type !== OcgResponseType.SELECT_IDLECMD) return heur;
    // le carte da posizionare (trappole) non cambiano molto: si lasciano alle regole
    if (heur.action === A.SELECT_SPELL_SET) return heur;
    // Pot of Greed & co. si giocano subito, prima di tutto il resto: non serve simulare
    if (heur.action === A.SELECT_ACTIVATE && heur.index !== null && SAFE_DRAWS.has(this.duel.name(msg.activates[heur.index].code))) return heur;
    const draw = msg.activates.findIndex((c) => c.location === OcgLocation.HAND && SAFE_DRAWS.has(this.duel.name(c.code))
      && !(this.duel.name(c.code) === "Delinquent Duo" && this.duel.lp[this.me] <= 2000));
    if (draw >= 0) {
      this.triedThisTurn = triedBefore;
      const c = msg.activates[draw];
      this.triedThisTurn.add(`act:${c.code}:${c.location}:${c.sequence}`);
      this.myEffect = c.code;
      return { type: OcgResponseType.SELECT_IDLECMD, action: A.SELECT_ACTIVATE, index: draw };
    }
    const cands = this.idleCandidates(msg, heur, this.look.candidates ?? 7);
    if (cands.length === 1) return heur;
    const seed = (Number(this.duel.seed % 1000003n) * 31 + this.duel.turn * 977 + ++this.searchCounter * 13) >>> 0;
    const debug = typeof process !== "undefined" && process.env?.AI_DEBUG_SEARCH;
    // Main Phase 1: si simula su una posizione ricostruita in cui le carte coperte avversarie (inventate ma
    // plausibili) RISPONDONO gia' durante il nostro turno: Mirror Force, Torrential, Sakuretsu fanno paura.
    // (sperimentale: nelle prove contro la versione senza ha vinto solo il 42% su 128 duelli, quindi e' spenta)
    const honest = this.phase === 0x4 && this.look.honest === true ? this.ownTurnValues(msg, cands, seed) : null;
    const valuesOf = (c: OcgResponse) => honest ? honest[cands.indexOf(c)] : this.deepValues(c, seed);
    const heurVals = valuesOf(heur);
    if (!heurVals) return heur;
    const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
    let best: OcgResponse = heur, bestV = mean(heurVals), heurV = bestV;
    const dbg: string[] = debug ? [`${honest ? "[onesta] " : ""}${this.describeIdle(msg, heur)}=${heurV.toFixed(2)}*`] : [];
    for (const c of cands) {
      if (c === heur) continue;
      const vals = valuesOf(c);
      if (vals && vals.length !== heurVals.length) continue;
      if (!vals) continue;
      const v = mean(vals);
      // si cambia mossa solo se l'alternativa e' migliore in modo netto E nella maggior parte dei campioni
      const wins = vals.filter((x, i) => x > heurVals[i] + 0.05).length;
      const clear = v - heurV >= OVERRIDE_MARGIN && wins * 3 >= vals.length * 2;
      if (debug) dbg.push(`${this.describeIdle(msg, c)}=${v.toFixed(2)}${clear ? "!" : ""}`);
      if (clear && v > bestV) { bestV = v; best = c; }
    }
    if (debug) console.error(`T${this.duel.turn} p${this.me}: ${dbg.join(" | ")}`);
    return this.commitSearch(msg, heur, best, bestV, heurV, triedBefore);
  }

  describeIdle(msg: Extract<SelectMessage, { type: OcgMessageType.SELECT_IDLECMD }>, r: OcgResponse): string {
    if (r.type !== OcgResponseType.SELECT_IDLECMD) return "?";
    const A = SelectIdleCMDAction;
    const pick = (l: { code: number }[]) => (r.index !== null && l[r.index] ? this.duel.name(l[r.index].code) : "?");
    switch (r.action) {
      case A.SELECT_SUMMON: return `evoca ${pick(msg.summons)}`;
      case A.SELECT_SPECIAL_SUMMON: return `sp ${pick(msg.special_summons)}`;
      case A.SELECT_MONSTER_SET: return `copre ${pick(msg.monster_sets)}`;
      case A.SELECT_SPELL_SET: return `posiziona ${pick(msg.spell_sets)}`;
      case A.SELECT_ACTIVATE: return `attiva ${pick(msg.activates)}`;
      case A.SELECT_POS_CHANGE: return `posizione ${pick(msg.pos_changes)}`;
      case A.TO_BP: return "BP";
      default: return "EP";
    }
  }

  /** Mosse candidate: quella delle regole, passare, e una per ogni carta giocabile (senza doppioni). */
  idleCandidates(msg: Extract<SelectMessage, { type: OcgMessageType.SELECT_IDLECMD }>, heur: OcgResponse | null, max: number): OcgResponse[] {
    const A = SelectIdleCMDAction;
    const passResp: OcgResponse = { type: OcgResponseType.SELECT_IDLECMD, action: msg.to_bp ? A.TO_BP : A.TO_EP, index: null };
    const cands: OcgResponse[] = heur ? [heur] : [];
    const add = (action: SelectIdleCMDAction, index: number) => {
      if (cands.length >= max) return;
      if (cands.some((c) => c.type === OcgResponseType.SELECT_IDLECMD && c.action === action && c.index === index)) return;
      cands.push({ type: OcgResponseType.SELECT_IDLECMD, action, index });
    };
    const seenCode = new Set<string>();
    const uniq = (kind: string, code: number) => { const k = kind + code; if (seenCode.has(k)) return false; seenCode.add(k); return true; };
    if (!heur || !(heur.type === OcgResponseType.SELECT_IDLECMD && (heur.action === A.TO_BP || heur.action === A.TO_EP))) cands.push(passResp);
    // le alternative passano gli stessi filtri di buon senso delle regole (niente Tsukuyomi senza bersaglio,
    // niente token in attacco, niente Heavy Storm che distrugge piu' carte nostre che loro...)
    const oppBest = this.oppBestAtk(), oppEmpty = this.monsters(this.opp).length === 0;
    const tsukuOk = (code: number) => this.duel.name(code) !== "Tsukuyomi" || this.tsukuyomiHasTarget();
    const over = this.overextending();
    msg.summons.forEach((c, i) => !over && tsukuOk(c.code) && uniq("s", c.code) && add(A.SELECT_SUMMON, i));
    msg.special_summons.forEach((c, i) => !this.selfLock(c.code) && uniq("p", c.code) && add(A.SELECT_SPECIAL_SUMMON, i));
    msg.monster_sets.forEach((c, i) => uniq("m", c.code) && add(A.SELECT_MONSTER_SET, i));
    msg.activates.forEach((c, i) => {
      const role = this.role(c.code);
      if (role === "never" || role === "onAttack" || role === "onSummon" || role === "negate") return;
      if (role && !this.conditionOk(role, true)) return;
      if (this.selfLock(c.code)) return;
      if (uniq("a", c.code)) add(A.SELECT_ACTIVATE, i);
    });
    msg.pos_changes.forEach((c, i) => {
      const v = this.monsters(this.me).find((m) => m.sequence === c.sequence);
      if (!v) return;
      if (!this.faceUp(v) && this.duel.name(v.code) === "Tsukuyomi" && !this.tsukuyomiHasTarget()) return;
      if (this.faceUp(v) && this.isDef(v) && (this.isToken(v.code) || (v.attack <= oppBest && !(oppEmpty && v.attack >= 1000)))) return;
      if (uniq("c", c.code)) add(A.SELECT_POS_CHANGE, i);
    });
    return cands;
  }

  /** Carte da "risposta": ha senso chiedersi se attivarle adesso o tenerle. */
  private chainCandidates(msg: Extract<SelectMessage, { type: OcgMessageType.SELECT_CHAIN }>): number[] {
    const RESP: Role[] = ["holdQuick", "onAttack", "onSummon", "negate", "moon", "stRemoval", "massST", "removal", "burn"];
    return msg.selects.map((c, i) => ({ c, i })).filter(({ c }) => {
      const role = this.role(c.code);
      return !!role && RESP.includes(role) && !this.selfLock(c.code);
    }).map((x) => x.i);
  }

  /**
   * Catena: confronta la scelta delle regole con "non fare niente" e con le altre risposte possibili.
   * Si simula fino alla fine del turno con l'avversario passivo (non usa le sue carte nascoste: niente sbirciate).
   */
  private chainSearch(msg: Extract<SelectMessage, { type: OcgMessageType.SELECT_CHAIN }>, rulePick: number | null): number | null {
    const extra = this.chainCandidates(msg).filter((i) => i !== rulePick);
    if (rulePick === null && !extra.length) return null;
    const cands: (number | null)[] = [rulePick, ...(rulePick === null ? [] : [null]), ...extra].slice(0, 4);
    const values = cands.map((ix) => this.chainValue({ type: OcgResponseType.SELECT_CHAIN, index: ix }));
    const ruleV = values[0];
    if (ruleV === null) return rulePick;
    let best = rulePick, bestV = ruleV;
    values.forEach((v, k) => { if (k > 0 && v !== null && v > bestV + CHAIN_MARGIN) { bestV = v; best = cands[k]; } });
    if (best !== rulePick) this.audit.chainOverrides++;
    this.audit.chainSearches++;
    if (typeof process !== "undefined" && process.env?.AI_DEBUG_SEARCH)
      console.error(`T${this.duel.turn} p${this.me} catena: ${cands.map((c, k) => `${c === null ? "niente" : this.duel.name(msg.selects[c].code)}=${values[k]?.toFixed(2)}`).join(" | ")} -> ${best === null ? "niente" : this.duel.name(msg.selects[best].code)}`);
    return best;
  }

  private chainValue(resp: OcgResponse): number | null {
    const { duel: c } = this.duel.clone();
    try {
      const startTurn = c.turn;
      const self = new SmartBot(this.me, c, mulberry(c.turn * 97 + 5), 0, this.allCards, false);
      self.importState({ ...this.exportState() });
      const passive = new PassiveBot(mulberry(11), this.allCards);
      c.respond(resp);
      let last: SelectMessage | null = null, attempt = 0;
      for (let steps = 0; steps < 500; steps++) {
        const st = c.advance();
        st.events.forEach((e) => self.observe(e));
        if (st.winner !== null || c.turn !== startTurn) break;
        if (st.retry) { attempt++; if (attempt > 15) return null; } else attempt = 0;
        const m: SelectMessage | null = st.pending ?? last;
        if (!m) break;
        last = m;
        c.respond(m.player === this.me ? self.choose(m, attempt) : passive.choose(m, attempt));
      }
      return this.evaluate(c);
    } catch { return null; } finally { c.destroy(); }
  }

  /** Per gli strumenti di analisi: valore profondo di ogni mossa possibile in questa scelta. */
  analyzeIdle(msg: Extract<SelectMessage, { type: OcgMessageType.SELECT_IDLECMD }>, extra: OcgResponse[] = [], max = 14): { resp: OcgResponse; v: number }[] {
    const cands = this.idleCandidates(msg, null, max);
    for (const e of extra) if (!cands.some((c) => JSON.stringify(c) === JSON.stringify(e))) cands.push(e);
    const seed = (Number(this.duel.seed % 1000003n) * 17 + this.duel.turn * 331) >>> 0;
    const out: { resp: OcgResponse; v: number }[] = [];
    for (const c of cands) { const v = this.deepValue(c, seed); if (v !== null) out.push({ resp: c, v }); }
    return out.sort((a, b) => b.v - a.v);
  }

  private commitSearch(msg: Extract<SelectMessage, { type: OcgMessageType.SELECT_IDLECMD }>, heur: OcgResponse, best: OcgResponse,
                       bestV: number, heurV: number, triedBefore: Set<string>): OcgResponse {
    const A = SelectIdleCMDAction;
    this.audit.searches++;
    if (best !== heur && best.type === OcgResponseType.SELECT_IDLECMD) {
      this.audit.overrides++;
      // la mossa delle regole non e' stata fatta: resta disponibile; quella scelta diventa "provata"
      this.triedThisTurn = triedBefore;
      const list = best.action === A.SELECT_SUMMON ? msg.summons : best.action === A.SELECT_SPECIAL_SUMMON ? msg.special_summons
        : best.action === A.SELECT_MONSTER_SET ? msg.monster_sets : best.action === A.SELECT_ACTIVATE ? msg.activates
        : best.action === A.SELECT_POS_CHANGE ? msg.pos_changes : null;
      const c = list && best.index !== null ? list[best.index] : null;
      if (c) {
        const kind = { [A.SELECT_SUMMON]: "sum", [A.SELECT_SPECIAL_SUMMON]: "sp", [A.SELECT_MONSTER_SET]: "mset", [A.SELECT_ACTIVATE]: "act", [A.SELECT_POS_CHANGE]: "pos" }[best.action as number];
        this.triedThisTurn.add(`${kind}:${c.code}:${c.location}:${c.sequence}`);
        this.myEffect = c.code;
        if (best.action === A.SELECT_SUMMON || best.action === A.SELECT_MONSTER_SET) this.lastSummonCode = c.code;
      }
    }
    return best;
  }

  private idleHeuristic(msg: Extract<SelectMessage, { type: OcgMessageType.SELECT_IDLECMD }>): OcgResponse | null {
    this.actionsThisTurn++;
    const act = (action: SelectIdleCMDAction, index: number, key: string): OcgResponse => {
      this.triedThisTurn.add(key);
      const code = Number(key.split(":")[1]);
      this.myEffect = code;
      if (action === SelectIdleCMDAction.SELECT_SUMMON) { this.audit.summons++; this.lastSummonCode = code; }
      if (action === SelectIdleCMDAction.SELECT_MONSTER_SET) {
        if (!((this.card(code)?.type ?? 0) & T.FLIP)) this.audit.defenseSets++;
        this.lastSummonCode = code;
      }
      return { type: OcgResponseType.SELECT_IDLECMD, action, index };
    };
    const fresh = (key: string) => !this.triedThisTurn.has(key) && this.actionsThisTurn < 25;
    const k = (kind: string, c: { code: number; location: number; sequence: number }) => `${kind}:${c.code}:${c.location}:${c.sequence}`;

    // 1) pesca e ricerca, 2) rimozione/controllo, poi effetti dei mostri
    for (const wanted of ["draw", "flipKill", "removal", "steal", "massST", "stRemoval", "revive", "dimFusion", undefined] as (Role | undefined)[]) {
      for (const [i, c] of msg.activates.entries()) {
        const role = this.role(c.code);
        if (role !== wanted) continue;
        if (wanted === undefined) {
          const d = this.card(c.code);
          if (!d || !(d.type & T.MONSTER) && !(d.type & T.EQUIP)) continue; // magie sconosciute: solo se sono effetti di mostri/equip
        }
        if (!this.conditionOk(role, true)) continue;
        if (this.selfLock(c.code)) continue;
        const key = k("act", c);
        if (fresh(key)) return act(SelectIdleCMDAction.SELECT_ACTIVATE, i, key);
      }
    }
    // 3) evocazioni speciali (Chaos Sorcerer, BLS...)
    for (const [i, c] of msg.special_summons.entries()) {
      if (this.selfLock(c.code)) continue;
      const key = k("sp", c);
      if (fresh(key)) return act(SelectIdleCMDAction.SELECT_SPECIAL_SUMMON, i, key);
    }
    // 4) evocazione normale ragionata
    //    - mai sacrificare mostri che valgono piu' di quello che si evoca (niente BLS per un Thestalos)
    //    - in attacco se il mostro vince in campo o il campo avversario e' vuoto
    //    - coperto solo i mostri Flip o quando non c'e' niente di meglio da fare
    const oppBest = this.oppBestAtk();
    const oppEmpty = this.monsters(this.opp).length === 0;
    const mine = this.monsters(this.me).map((m) => ({ m, v: this.isToken(m.code) ? 100 : this.value(m.code, m) })).sort((a, b) => a.v - b.v);
    // i token di Scapegoat non si possono offrire per un'Evocazione tramite Tributo
    const tributable = mine.filter((x) => !this.isToken(x.m.code));
    const tributeCost = (code: number) => {
      const lv = this.card(code)?.level ?? 0;
      const n = lv >= 7 ? 2 : lv >= 5 ? 1 : 0;
      if (n === 0) return 0;
      if (tributable.length < n) return Infinity;
      return tributable.slice(0, n).reduce((a, b) => a + b.v, 0);
    };
    const gain = (code: number) => this.value(code) + (this.isMonarch(code) ? 700 : 0);
    const summons = (this.noNormal ? [] : msg.summons).map((c, i) => ({ c, i, atk: this.card(c.code)?.attack ?? 0, cost: tributeCost(c.code), g: gain(c.code) }))
      .filter((x) => x.cost === 0 || x.g > x.cost + 300)
      .filter((x) => this.duel.name(x.c.code) !== "Tsukuyomi" || this.tsukuyomiHasTarget())
      .sort((a, b) => (b.g - b.cost) - (a.g - a.cost));
    // non scoprirsi troppo: se siamo gia' avanti di 2 mostri e l'avversario ha 2+ carte coperte,
    // un mostro in piu' rischia solo di finire sotto Torrential Tribute / Mirror Force
    const overextend = this.overextending();
    const best = overextend ? undefined : summons[0];
    const isFlip = (code: number) => !!((this.card(code)?.type ?? 0) & T.FLIP);
    if (best && !isFlip(best.c.code) && (oppEmpty || best.atk > oppBest || best.atk >= 1900 || best.cost > 0) && fresh(k("sum", best.c)))
      return act(SelectIdleCMDAction.SELECT_SUMMON, best.i, k("sum", best.c));
    const sets = (this.noNormal ? [] : msg.monster_sets).map((c, i) => ({ c, i, d: this.card(c.code) }))
      .filter((x) => tributeCost(x.c.code) === 0)
      .sort((a, b) => Number(!!(b.d && b.d.type & T.FLIP)) - Number(!!(a.d && a.d.type & T.FLIP)) || (b.d?.defense ?? 0) - (a.d?.defense ?? 0));
    // piano Monarch: con un Monarch in mano e campo vuoto si mette giu' il mostro che vale meno, da sacrificare al turno dopo
    if (this.plan.monarch && this.monsters(this.me).length === 0 && sets.length) {
      const hand = (this.duel.query(this.me, OcgLocation.HAND) as (CardView | null)[]).filter(Boolean) as CardView[];
      if (hand.some((h) => /Monarch$/.test(this.duel.name(h.code)))) {
        const fodder = sets.slice().sort((a, b) => this.value(a.c.code) - this.value(b.c.code))[0];
        if (fresh(k("mset", fodder.c))) return act(SelectIdleCMDAction.SELECT_MONSTER_SET, fodder.i, k("mset", fodder.c));
      }
    }
    const flipSet = sets.find((x) => x.d && x.d.type & T.FLIP);
    if (flipSet && fresh(k("mset", flipSet.c))) return act(SelectIdleCMDAction.SELECT_MONSTER_SET, flipSet.i, k("mset", flipSet.c));
    // nessun Flip: evoca comunque il migliore se regge in attacco, altrimenti copri il piu' difensivo
    if (best && !isFlip(best.c.code) && best.atk >= oppBest && fresh(k("sum", best.c))) return act(SelectIdleCMDAction.SELECT_SUMMON, best.i, k("sum", best.c));
    if (sets[0] && fresh(k("mset", sets[0].c))) return act(SelectIdleCMDAction.SELECT_MONSTER_SET, sets[0].i, k("mset", sets[0].c));
    // 5) posiziona le carte di risposta
    for (const [i, c] of msg.spell_sets.entries()) {
      const role = this.role(c.code);
      const d = this.card(c.code);
      const isTrap = d && d.type & T.TRAP;
      if ((isTrap || role === "holdQuick" || role === "moon" || role === "stRemoval" || role === "revive" || role === "burn") && this.spells(this.me).length < 5) {
        const key = k("sset", c);
        if (fresh(key)) return act(SelectIdleCMDAction.SELECT_SPELL_SET, i, key);
      }
    }
    // 6) posizioni: scopri i Flip, passa in attacco chi ora vince, in difesa chi rischia
    for (const [i, c] of msg.pos_changes.entries()) {
      const view = this.monsters(this.me).find((m) => m.sequence === c.sequence);
      if (!view) continue;
      const d = this.card(view.code);
      let want = false;
      if (!this.faceUp(view)) want = this.duel.name(view.code) === "Tsukuyomi" ? this.tsukuyomiHasTarget()
        : !!(d && d.type & T.FLIP) || (d?.attack ?? 0) > oppBest;   // Evocazione per Scoprimento
      else if (this.isDef(view)) want = view.attack > oppBest || (oppEmpty && view.attack >= 1000);
      else want = view.attack < oppBest && view.defense > view.attack && !oppEmpty;             // troppo debole in attacco
      const key = k("pos", c);
      if (want && fresh(key)) return act(SelectIdleCMDAction.SELECT_POS_CHANGE, i, key);
    }
    // 7) battaglia se conviene, altrimenti fine turno
    const canHit = this.monsters(this.me).some((m) => this.faceUp(m) && !this.isDef(m) && (this.monsters(this.opp).length === 0 || m.attack > oppBest || m.attack >= 1800));
    if (msg.to_bp && canHit) return { type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.TO_BP, index: null };
    return { type: OcgResponseType.SELECT_IDLECMD, action: msg.to_ep ? SelectIdleCMDAction.TO_EP : SelectIdleCMDAction.TO_BP, index: null };
  }

  private battle(msg: Extract<SelectMessage, { type: OcgMessageType.SELECT_BATTLECMD }>): OcgResponse {
    const opp = this.monsters(this.opp);
    // prima il mostro piu' forte: toglie di mezzo i difensori, poi i piu' deboli possono colpire direttamente
    const order = msg.attacks.map((a, i) => ({ a, i, me: this.monsters(this.me).find((m) => m.sequence === a.sequence) }))
      .filter((x) => x.me).sort((x, y) => y.me!.attack - x.me!.attack);
    const totalAtk = order.reduce((s, x) => s + x.me!.attack, 0);
    const pressing = totalAtk >= this.duel.lp[this.opp] && order.length > opp.length; // c'e' odore di letale
    // campo avversario vuoto ma con carte coperte: si attacca prima col mostro che vale meno, per "bruciare"
    // Mirror Force, Sakuretsu Armor o Magic Cylinder prima che colpiscano il mostro migliore
    const backrow = this.spells(this.opp).filter((c) => !this.faceUp(c)).length;
    if (opp.length === 0 && backrow > 0 && order.length > 1)
      order.sort((x, y) => this.value(x.me!.code, x.me!) - this.value(y.me!.code, y.me!));
    for (const { i, me } of order) {
      const beats = opp.some((o) => (this.faceUp(o) ? (this.isDef(o) ? me!.attack > o.defense : me!.attack > o.attack)
        : me!.attack >= 1500 || (pressing && me!.attack >= 1000)));
      if (opp.length === 0 || beats) {
        this.attackerAtk = me!.attack;
        this.audit.attacks++;
        return { type: OcgResponseType.SELECT_BATTLECMD, action: SelectBattleCMDAction.SELECT_BATTLE, index: i };
      }
    }
    return { type: OcgResponseType.SELECT_BATTLECMD, action: msg.to_m2 ? SelectBattleCMDAction.TO_M2 : SelectBattleCMDAction.TO_EP, index: null };
  }
}

/** Avversario "passivo" usato nelle simulazioni: non attiva nulla, risponde solo quando e' obbligato. */
class PassiveBot {
  private random: RandomBot;
  constructor(rand: () => number, allCards: () => OcgCardData[]) { this.random = new RandomBot(rand, allCards); }
  choose(msg: SelectMessage, attempt: number): OcgResponse {
    switch (msg.type) {
      case OcgMessageType.SELECT_CHAIN: return { type: OcgResponseType.SELECT_CHAIN, index: msg.forced && msg.selects.length ? 0 : null };
      case OcgMessageType.SELECT_EFFECTYN: return { type: OcgResponseType.SELECT_EFFECTYN, yes: attempt > 0 };
      case OcgMessageType.SELECT_YESNO: return { type: OcgResponseType.SELECT_YESNO, yes: attempt > 0 };
      default: return this.random.choose(msg, attempt);
    }
  }
}

function mulberry(a: number) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Ritrova nella posizione ricostruita la stessa mossa scelta nella posizione vera (stessa carta, stesso posto). */
function mapIdle(real: Extract<SelectMessage, { type: OcgMessageType.SELECT_IDLECMD }>, r: OcgResponse,
                 syn: Extract<SelectMessage, { type: OcgMessageType.SELECT_IDLECMD }>): OcgResponse | null {
  if (r.type !== OcgResponseType.SELECT_IDLECMD) return null;
  const A = SelectIdleCMDAction;
  if (r.action === A.TO_BP) return { type: OcgResponseType.SELECT_IDLECMD, action: syn.to_bp ? A.TO_BP : A.TO_EP, index: null };
  if (r.action === A.TO_EP) return { type: OcgResponseType.SELECT_IDLECMD, action: A.TO_EP, index: null };
  const pick = (a: { code: number; location: number; sequence: number; description?: bigint }[], b: typeof a) => {
    if (r.index === null || !a[r.index]) return null;
    const c = a[r.index];
    const j = b.findIndex((x) => x.code === c.code && x.location === c.location
      && (c.location === OcgLocation.HAND || x.sequence === c.sequence) && (c.description === undefined || x.description === c.description));
    return j >= 0 ? { type: OcgResponseType.SELECT_IDLECMD, action: r.action, index: j } as OcgResponse : null;
  };
  switch (r.action) {
    case A.SELECT_SUMMON: return pick(real.summons, syn.summons);
    case A.SELECT_SPECIAL_SUMMON: return pick(real.special_summons, syn.special_summons);
    case A.SELECT_MONSTER_SET: return pick(real.monster_sets, syn.monster_sets);
    case A.SELECT_SPELL_SET: return pick(real.spell_sets, syn.spell_sets);
    case A.SELECT_ACTIVATE: return pick(real.activates, syn.activates);
    case A.SELECT_POS_CHANGE: return pick(real.pos_changes, syn.pos_changes);
  }
  return null;
}
