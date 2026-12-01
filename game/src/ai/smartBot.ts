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
  | "holdQuick"   // Scapegoat, Book of Moon: da tenere per il turno avversario
  | "burn"        // trappole che fanno danno: nel turno avversario, appena possibile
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
  "scapegoat": "holdQuick", "book of moon": "holdQuick",
  // Burn / Reasoning Gate / Monarch / Earth
  "tremendous fire": "draw", "wave-motion cannon": "draw", "level limit - area b": "draw", "swords of revealing light": "draw",
  "gaia power": "draw", "monster gate": "draw", "reasoning": "draw", "dimension fusion": "draw", "return from the different dimension": "draw",
  "giant trunade": "massST", "soul exchange": "steal", "brain control": "steal",
  "just desserts": "burn", "secret barrel": "burn", "ceasefire": "burn", "ojama trio": "burn", "nightmare wheel": "onAttack",
  "trap dustshoot": "never",
};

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
  private triedThisTurn = new Set<string>();

  constructor(private me: 0 | 1, private duel: DuelSession, private rand: () => number, private noise = 0,
              allCards: () => OcgCardData[] = () => []) {
    this.random = new RandomBot(rand, allCards);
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
      case OcgMessageType.ATTACK: if (e.card.controller === opp) this.window.attack = true; break;
      case OcgMessageType.SUMMONING: case OcgMessageType.SPSUMMONING: case OcgMessageType.FLIPSUMMONING:
        if (e.controller === opp) this.window.summon = true; break;
      case OcgMessageType.CHAINING: if (e.controller === opp) this.window.chain = true; break;
      case OcgMessageType.NEW_PHASE: if (this.duel.turnPlayer === opp && e.phase === 0x200) this.window.endPhase = true; break;
      case OcgMessageType.NEW_TURN: this.window = { attack: false, summon: false, chain: false, endPhase: false }; break;
    }
  }

  // ------------------------------------------------------------ conoscenza del campo
  private role(code: number): Role | undefined {
    const name = this.duel.name(code).toLowerCase();
    return ROLES[name];
  }
  private card(code: number) { return this.duel.data.cards[code]; }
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
    if (c.type & T.MONSTER) return Math.max(onField?.attack ?? c.attack, (onField?.defense ?? c.defense) * 0.6) + (c.type & T.EXTRA ? 800 : 0);
    return 1300;
  }

  private conditionOk(role: Role | undefined, inOwnTurn: boolean): boolean {
    const oppMon = this.monsters(this.opp), oppST = this.spells(this.opp);
    switch (role) {
      case "draw": return true;
      case "removal": return oppMon.length > 0;
      case "steal": return oppMon.length > 0 && Math.max(...oppMon.map((c) => this.faceUp(c) ? c.attack : 1200)) >= 1000;
      case "flipKill": return oppMon.some((c) => !this.faceUp(c));
      case "stRemoval": return oppST.some((c) => !this.faceUp(c)) || (!inOwnTurn && this.window.endPhase && oppST.length > 0);
      case "massST": return oppST.length >= 2 && oppST.length > this.spells(this.me).length;
      case "revive": return this.grave(this.me).concat(this.grave(this.opp)).some((c) => { const d = this.card(c.code); return d && d.type & T.MONSTER && d.attack >= 1500; });
      case "onAttack": return !inOwnTurn && this.window.attack;
      case "onSummon": return !inOwnTurn && this.window.summon;
      case "negate": return !inOwnTurn && (this.window.summon || this.window.chain);
      case "holdQuick": return !inOwnTurn && (this.window.attack || this.window.endPhase);
      case "burn": return !inOwnTurn;
      case "never": return false;
      default: return true; // effetti di mostri e carte sconosciute: in genere conviene usarli
    }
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
        this.window = { attack: false, summon: false, chain: false, endPhase: false };
        return { type: OcgResponseType.SELECT_CHAIN, index: pick };
      }
      case OcgMessageType.SELECT_EFFECTYN: return { type: OcgResponseType.SELECT_EFFECTYN, yes: true };
      case OcgMessageType.SELECT_YESNO: return { type: OcgResponseType.SELECT_YESNO, yes: true };
      case OcgMessageType.SELECT_POSITION: {
        const c = this.card(msg.code);
        const strong = c && (c.attack >= 1600 || c.attack > this.oppBestAtk());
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
        const idx = this.rankSelection(msg.selects, msg.min, msg.max);
        return { type: OcgResponseType.SELECT_CARD, indicies: idx };
      }
      case OcgMessageType.SELECT_TRIBUTE: {
        // offri i mostri di valore piu' basso finche' basta
        const order = msg.selects.map((c, i) => ({ i, v: this.value(c.code), p: c.release_param })).sort((a, b) => a.v - b.v);
        const out: number[] = [];
        let sum = 0;
        for (const o of order) { if (sum >= msg.min) break; out.push(o.i); sum += o.p; }
        return sum >= msg.min ? { type: OcgResponseType.SELECT_TRIBUTE, indicies: out } : null;
      }
      default: return null;
    }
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
      // effetto negativo: colpisci l'avversario (o sacrifica le tue carte peggiori)
      // effetto positivo: prendi le carte migliori
      const score = negative ? (mine ? -v - 10000 : v) : positive ? (mine ? v : v - 5000) : v;
      return { i, score };
    });
    scored.sort((a, b) => b.score - a.score);
    const k = Math.min(Math.max(min, 1), max, selects.length);
    return scored.slice(0, k).map((s) => s.i);
  }

  private idle(msg: Extract<SelectMessage, { type: OcgMessageType.SELECT_IDLECMD }>): OcgResponse | null {
    this.actionsThisTurn++;
    const act = (action: SelectIdleCMDAction, index: number, key: string): OcgResponse => {
      this.triedThisTurn.add(key);
      return { type: OcgResponseType.SELECT_IDLECMD, action, index };
    };
    const fresh = (key: string) => !this.triedThisTurn.has(key) && this.actionsThisTurn < 25;
    const k = (kind: string, c: { code: number; location: number; sequence: number }) => `${kind}:${c.code}:${c.location}:${c.sequence}`;

    // 1) pesca e ricerca, 2) rimozione/controllo, poi effetti dei mostri
    for (const wanted of ["draw", "flipKill", "removal", "steal", "massST", "stRemoval", "revive", undefined] as (Role | undefined)[]) {
      for (const [i, c] of msg.activates.entries()) {
        const role = this.role(c.code);
        if (role !== wanted) continue;
        if (wanted === undefined) {
          const d = this.card(c.code);
          if (!d || !(d.type & T.MONSTER) && !(d.type & T.EQUIP)) continue; // magie sconosciute: solo se sono effetti di mostri/equip
        }
        if (!this.conditionOk(role, true)) continue;
        const key = k("act", c);
        if (fresh(key)) return act(SelectIdleCMDAction.SELECT_ACTIVATE, i, key);
      }
    }
    // 3) evocazioni speciali (Chaos Sorcerer, BLS...)
    for (const [i, c] of msg.special_summons.entries()) {
      const key = k("sp", c);
      if (fresh(key)) return act(SelectIdleCMDAction.SELECT_SPECIAL_SUMMON, i, key);
    }
    // 4) evocazione normale: il mostro piu' forte se vince in campo, altrimenti posiziona un mostro scoprimento/difensivo
    const oppBest = this.oppBestAtk();
    const summons = msg.summons.map((c, i) => ({ c, i, atk: this.card(c.code)?.attack ?? 0 })).sort((a, b) => b.atk - a.atk);
    const best = summons[0];
    if (best && (best.atk > oppBest || best.atk >= 1900) && fresh(k("sum", best.c))) return act(SelectIdleCMDAction.SELECT_SUMMON, best.i, k("sum", best.c));
    const sets = msg.monster_sets.map((c, i) => ({ c, i, d: this.card(c.code) }))
      .sort((a, b) => Number(!!(b.d && b.d.type & T.FLIP)) - Number(!!(a.d && a.d.type & T.FLIP)) || (b.d?.defense ?? 0) - (a.d?.defense ?? 0));
    if (sets[0] && fresh(k("mset", sets[0].c))) return act(SelectIdleCMDAction.SELECT_MONSTER_SET, sets[0].i, k("mset", sets[0].c));
    if (best && fresh(k("sum", best.c))) return act(SelectIdleCMDAction.SELECT_SUMMON, best.i, k("sum", best.c));
    // 5) posiziona le carte di risposta
    for (const [i, c] of msg.spell_sets.entries()) {
      const role = this.role(c.code);
      const d = this.card(c.code);
      const isTrap = d && d.type & T.TRAP;
      if ((isTrap || role === "holdQuick" || role === "stRemoval" || role === "revive" || role === "burn") && this.spells(this.me).length < 5) {
        const key = k("sset", c);
        if (fresh(key)) return act(SelectIdleCMDAction.SELECT_SPELL_SET, i, key);
      }
    }
    // 6) cambia in attacco i mostri che ora vincono
    for (const [i, c] of msg.pos_changes.entries()) {
      const view = this.monsters(this.me).find((m) => m.sequence === c.sequence);
      if (view && this.faceUp(view) && this.isDef(view) && view.attack > oppBest && view.attack >= 1500) {
        const key = k("pos", c);
        if (fresh(key)) return act(SelectIdleCMDAction.SELECT_POS_CHANGE, i, key);
      }
    }
    // 7) battaglia se conviene, altrimenti fine turno
    const canHit = this.monsters(this.me).some((m) => this.faceUp(m) && !this.isDef(m) && (this.monsters(this.opp).length === 0 || m.attack > oppBest || m.attack >= 1800));
    if (msg.to_bp && canHit) return { type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.TO_BP, index: null };
    return { type: OcgResponseType.SELECT_IDLECMD, action: msg.to_ep ? SelectIdleCMDAction.TO_EP : SelectIdleCMDAction.TO_BP, index: null };
  }

  private battle(msg: Extract<SelectMessage, { type: OcgMessageType.SELECT_BATTLECMD }>): OcgResponse {
    const opp = this.monsters(this.opp);
    for (const [i, a] of msg.attacks.entries()) {
      const me = this.monsters(this.me).find((m) => m.sequence === a.sequence);
      if (!me) continue;
      const beats = opp.some((o) => (this.faceUp(o) ? (this.isDef(o) ? me.attack > o.defense : me.attack > o.attack) : me.attack >= 1500));
      if (opp.length === 0 || beats) {
        this.attackerAtk = me.attack;
        return { type: OcgResponseType.SELECT_BATTLECMD, action: SelectBattleCMDAction.SELECT_BATTLE, index: i };
      }
    }
    return { type: OcgResponseType.SELECT_BATTLECMD, action: msg.to_m2 ? SelectBattleCMDAction.TO_M2 : SelectBattleCMDAction.TO_EP, index: null };
  }
}
