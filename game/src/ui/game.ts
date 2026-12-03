/**
 * Schermata di duello: tu (giocatore 0) contro il bot (giocatore 1).
 * Legge lo stato dal motore, lo disegna e traduce i click in risposte per il core.
 */
import {
  OcgLocation,
  OcgMessageType,
  OcgResponseType,
  SelectBattleCMDAction,
  SelectIdleCMDAction,
  type OcgCoreSync,
  type OcgMessage,
  type OcgResponse,
} from "ocgcore-wasm";
import { DuelSession, toCoreCard, type SelectMessage } from "../engine/duel";
import { describe, type LoadedPhase } from "../engine/data";
import type { Deck } from "../engine/types";
import { RandomBot, type Agent } from "../ai/randomBot";
import { SmartBot, type LookaheadOpts } from "../ai/smartBot";
import { aiLevel } from "../ai/levels";
import type { AiWorkerClient } from "../ai/aiClient";
import { cardDetailHtml, cardEl, escapeHtml, isFaceDown, type CardInfo } from "./cards";

const HUMAN = 0;
const Q = { CODE: 1, POSITION: 2, TYPE: 8, LEVEL: 16, ATTACK: 256, DEFENSE: 512 };
// niente Q.TYPE: in ocgcore-wasm 0.1.7 il parser di quel campo va in errore ("eof"); il tipo arriva dal database carte
const QFLAGS = Q.CODE | Q.POSITION | Q.LEVEL | Q.ATTACK | Q.DEFENSE;
const LOC_NAME: Record<number, string> = { 1: "Deck", 2: "Mano", 4: "Zona Mostri", 8: "Zona M/T", 16: "Cimitero", 32: "Banditi", 64: "Extra Deck" };
const REASONS: Record<number, string> = { 1: "Life Points a zero", 2: "Deck esaurito", 16: "Exodia" };

type Action = { label: string; response: OcgResponse };

export interface DuelOptions {
  opponentName: string;
  opponentColor?: string;
  /** errori dell'AI avversaria (0 = gioca al meglio) */
  noise: number;
  alwaysAskChain?: boolean;
  aiDelayMs?: number;
  /** chiamata a fine duello: vincitore (0 tu, 1 avversario, 2 pareggio) */
  onEnd: (result: { winner: number; lp: [number, number]; turns: number; forfeit?: boolean }) => void;
  /** solo per i test: anche il lato del giocatore lo gioca l'AI */
  autoplay?: boolean;
  /** livello di forza dell'avversario (1-5, vedi ai/levels.ts) */
  aiLevel?: number;
  /** mazzi del format: l'AI forte li usa per immaginare le tue carte nascoste */
  metaDecks?: Deck[];
  /** worker per la ricerca dell'AI */
  aiClient?: AiWorkerClient | null;
}

export class DuelScreen {
  private duel: DuelSession;
  private bot: SmartBot;
  private helper: RandomBot;
  private autoHuman: SmartBot | null = null;
  private pending: SelectMessage | null = null;
  private botAttempt = 0;
  /** true quando l'avversario ha fatto qualcosa a cui potresti voler rispondere */
  private responseWindow = false;
  private chainDepth = 0;
  /** catena in corso, per mostrarla a schermo */
  private chain: { code: number; controller: number }[] = [];
  /** LP mostrati (si animano verso quelli veri) */
  private shownLp: [number, number] = [8000, 8000];
  /** carte da far "lampeggiare" al prossimo disegno: chiave zona -> classe */
  private flashes = new Map<string, string>();
  private phase = 0;
  /** carte coperte avversarie che un effetto ti ha mostrato */
  private revealed = new Set<string>();
  alwaysAskChain = false;
  private actionsByCard = new Map<string, Action[]>();
  private root: HTMLElement;
  private logEl!: HTMLElement;
  private detailEl!: HTMLElement;
  private fieldEl!: HTMLElement;
  private barEl!: HTMLElement;
  private modalEl!: HTMLElement;

  constructor(host: HTMLElement, private core: OcgCoreSync, private data: LoadedPhase, decks: [Deck, Deck], seed: bigint,
              private opts: DuelOptions) {
    const rand = mulberry32(Number(seed % 2147483647n));
    const allCards = Object.values(data.cards).map(toCoreCard);
    this.duel = new DuelSession(core, data, decks, seed, rand);
    const lvl = aiLevel(opts.aiLevel, opts.aiLevel === undefined ? opts.noise : undefined);
    const look: LookaheadOpts = lvl.depth === 2 && opts.metaDecks?.length ? { ...lvl.look, metaDecks: opts.metaDecks } : {};
    // telefono: stessa logica ma meno simulazioni per mossa (meno attesa, meno batteria, telefono meno caldo)
    if (look.metaDecks && typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches) {
      look.samples = Math.min(look.samples ?? 4, 3);
      look.candidates = Math.min(look.candidates ?? 7, 6);
    }
    this.bot = new SmartBot(1, this.duel, mulberry32(Number(seed % 999983n) + 3), lvl.noise, () => allCards, lvl.depth > 0, look);
    if (look.metaDecks) opts.aiClient?.startDuel(this.duel.orderedDecks, seed, look);
    this.helper = new RandomBot(mulberry32(Number(seed % 7919n) + 5), () => allCards);
    if (opts.autoplay) this.autoHuman = new SmartBot(0, this.duel, mulberry32(11), 0.05, () => allCards);
    this.alwaysAskChain = !!opts.alwaysAskChain;
    this.root = host;
    this.buildLayout(decks);
    this.loop();
  }

  // ---------------------------------------------------------------- layout
  private buildLayout(decks: [Deck, Deck]) {
    this.root.innerHTML = `
      <div class="duel">
        <aside class="side">
          <div class="detail"><p class="hint">Passa sopra una carta per leggerla (sul telefono: tienila premuta).</p></div>
          <div class="log"></div>
        </aside>
        <main class="table">
          <div class="field"></div>
          <div class="bar"></div>
        </main>
        <div class="modal hidden"></div>
      </div>`;
    this.detailEl = this.root.querySelector(".detail")!;
    this.logEl = this.root.querySelector(".log")!;
    this.fieldEl = this.root.querySelector(".field")!;
    this.barEl = this.root.querySelector(".bar")!;
    this.modalEl = this.root.querySelector(".modal")!;
    this.log(`<b>${escapeHtml(this.data.phase.name)}</b> — ${escapeHtml(decks[0].name)} contro ${escapeHtml(decks[1].name)}`);
  }

  private log(html: string) {
    const p = document.createElement("div");
    p.innerHTML = html;
    this.logEl.appendChild(p);
    this.logEl.scrollTop = this.logEl.scrollHeight;
  }

  // ---------------------------------------------------------------- motore
  private loop() {
    const step = this.duel.advance();
    step.events.forEach((e) => this.logEvent(e));
    if (step.winner !== null) { this.render(); this.showEnd(); return; }
    if (step.retry) {
      if (this.pending?.player === HUMAN) { this.toast("Scelta non valida, riprova."); this.render(); this.prompt(this.pending); return; }
      this.botAttempt++;
    } else if (step.pending) {
      this.pending = step.pending;
      this.botAttempt = 0;
    }
    const msg = this.pending;
    if (!msg) return;
    this.render();
    if (msg.player !== HUMAN) {
      if (!isQuick(msg)) {
        const info = this.barEl.querySelector(".turninfo");
        if (info) info.textContent = `${this.opts.opponentName} sta pensando…`;
      }
      // lascia al browser il tempo di disegnare prima che l'AI simuli le sue mosse
      setTimeout(() => this.botMove(msg), isQuick(msg) ? 0 : (this.opts.aiDelayMs ?? 280));
    } else if (this.autoHuman) {
      this.prompt(msg); // mostra comunque la richiesta, poi risponde l'AI
      const a = this.autoHuman;
      setTimeout(() => { if (this.pending === msg) this.answer(a.choose(msg, step.retry ? 1 : 0)); }, this.opts.aiDelayMs ?? 280);
    } else {
      this.prompt(msg);
    }
  }

  /** posizione nello storico dell'ultima risposta dell'AI (per le segnalazioni) */
  private lastBotIndex = -1;
  private lastBotLog = "";

  /**
   * "Segnala mossa": scarica un file con tutto quello che serve per rigiocare il duello fino a qui
   * (mazzi nell'ordine, seme, storico delle risposte) e l'indice dell'ultima mossa dell'AI.
   */
  private saveReport() {
    const note = prompt("Cosa ha sbagliato l'avversario? (facoltativo)") ?? "";
    const rep = {
      format: "ygo-format-saga/report@1", phase: this.data.phase.id, opponent: this.opts.opponentName, aiLevel: this.opts.aiLevel ?? null,
      seed: this.duel.seed.toString(), decks: this.duel.orderedDecks, history: this.duel.history,
      lastAiIndex: this.lastBotIndex, lastAiMove: this.lastBotLog, turn: this.duel.turn, note, when: new Date().toISOString(),
      log: [...this.root.querySelectorAll(".log div, .log p")].slice(-30).map((e) => (e as HTMLElement).innerText),
    };
    const blob = new Blob([JSON.stringify(rep, (_, v) => (typeof v === "bigint" ? `${v}n` : v), 1)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `segnalazione-${this.opts.opponentName.toLowerCase().replace(/\W+/g, "-")}-turno${this.duel.turn}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  /** Mossa dell'avversario: le scelte veloci qui, la ricerca lunga nel Web Worker. */
  private botMove(msg: SelectMessage) {
    if (this.finished) return; // duello chiuso (abbandono) mentre l'AI aspettava il suo turno
    const quick = this.bot.chooseQuick(msg, this.botAttempt);
    if (quick) return this.answer(quick);
    const client = this.opts.aiClient;
    if (!client || client.broken) return this.answer(this.bot.searchIdle(msg));
    const t0 = performance.now();
    client.idle(1, this.duel.history.slice(), msg, this.bot.exportState(), (Math.random() * 2 ** 31) | 0)
      .then(({ resp, state }) => {
        if (this.finished || this.pending !== msg) return;
        (globalThis as any).__aiWorkerCalls = ((globalThis as any).__aiWorkerCalls ?? 0) + 1;
        this.bot.importState(state);
        // un attimo di "riflessione" visibile anche quando la ricerca e' rapida
        setTimeout(() => { if (this.pending === msg) this.answer(resp); }, Math.max(0, 250 - (performance.now() - t0)));
      })
      .catch((e) => { console.warn("AI worker:", e); if (this.pending === msg) this.answer(this.bot.searchIdle(msg)); });
  }

  private answer(resp: OcgResponse) {
    if (this.finished) return;
    // per le segnalazioni conta l'ultima mossa "vera" dell'AI (non i "passo" automatici nelle catene)
    const trivial = resp.type === OcgResponseType.SELECT_CHAIN && resp.index === null;
    if (this.pending && this.pending.player === 1 && !trivial) { this.lastBotIndex = this.duel.history.length; this.lastBotLog = JSON.stringify(resp); }
    this.closeModal();
    this.duel.respond(resp);
    this.loop();
  }

  private logEvent(e: OcgMessage) {
    this.bot.observe?.(e);
    this.autoHuman?.observe(e);
    if (e.type === OcgMessageType.NEW_TURN) this.autoHuman?.onNewTurn();
    const who = (p: number) => (p === HUMAN ? "Tu" : escapeHtml(this.opts.opponentName));
    const n = (c: number) => `<span class="cn" data-code="${c}">${escapeHtml(this.duel.name(c))}</span>`;
    if (e.type === OcgMessageType.CONFIRM_CARDS) this.showConfirmed(e.player, e.cards);
    switch (e.type) {
      case OcgMessageType.CHAINING: this.chainDepth++; this.chain.push({ code: e.code, controller: e.controller }); break;
      case OcgMessageType.CHAIN_END: this.chainDepth = 0; this.chain = []; break;
      case OcgMessageType.NEW_PHASE: this.phase = e.phase; break;
      case OcgMessageType.NEW_TURN: this.phase = 0x1; break;
      // effetti visivi: evocazioni, attivazioni, attacchi, distruzioni
      case OcgMessageType.SUMMONING: case OcgMessageType.SPSUMMONING: case OcgMessageType.FLIPSUMMONING:
        this.flashes.set(key(e.controller, e.location, e.sequence), "fx-summon"); break;
      case OcgMessageType.ATTACK:
        this.flashes.set(key(e.card.controller, e.card.location, e.card.sequence), "fx-attacker");
        if (e.target) this.flashes.set(key(e.target.controller, e.target.location, e.target.sequence), "fx-target");
        break;
    }
    if (e.type === OcgMessageType.CHAINING && (e.location === OcgLocation.MZONE || e.location === OcgLocation.SZONE))
      this.flashes.set(key(e.controller, e.location, e.sequence), "fx-activate");
    if (("controller" in e && e.controller !== HUMAN && [OcgMessageType.SUMMONING, OcgMessageType.SPSUMMONING, OcgMessageType.FLIPSUMMONING, OcgMessageType.CHAINING].includes(e.type))
      || (e.type === OcgMessageType.ATTACK && e.card.controller !== HUMAN)
      || (e.type === OcgMessageType.NEW_PHASE && this.duel.turnPlayer !== HUMAN && (e.phase === 0x08 || e.phase === 0x200)))
      this.responseWindow = true;
    switch (e.type) {
      case OcgMessageType.NEW_TURN:
        this.bot.onNewTurn?.();
        this.log(`<hr><b>Turno ${this.duel.turn}</b> — ${who(e.player)}`);
        break;
      case OcgMessageType.SUMMONING: this.log(`${who(e.controller)}: Evocazione Normale di ${n(e.code)}`); break;
      case OcgMessageType.SPSUMMONING: this.log(`${who(e.controller)}: Evocazione Speciale di ${n(e.code)}`); break;
      case OcgMessageType.FLIPSUMMONING: this.log(`${who(e.controller)}: Evocazione per Scoprimento di ${n(e.code)}`); break;
      case OcgMessageType.SET: if (e.location === OcgLocation.MZONE) this.log(`${who(e.controller)} posiziona un mostro`); else this.log(`${who(e.controller)} posiziona una carta`); break;
      case OcgMessageType.CHAINING: this.log(`${who(e.controller)} attiva ${n(e.code)}`); break;
      case OcgMessageType.DAMAGE: this.log(`<span class="dmg">${who(e.player)}: −${e.amount} LP</span>`); break;
      case OcgMessageType.RECOVER: this.log(`<span class="rec">${who(e.player)}: +${e.amount} LP</span>`); break;
      case OcgMessageType.PAY_LPCOST: this.log(`${who(e.player)} paga ${e.amount} LP`); break;
      case OcgMessageType.DRAW: if (e.player === HUMAN) this.log(`Peschi ${e.drawn.length} carta/e`); break;
      case OcgMessageType.ATTACK: {
        const atk = this.queryCard(e.card.controller, e.card.location, e.card.sequence);
        this.log(`${who(e.card.controller)} attacca${atk ? " con " + n(atk.code) : ""}${e.target ? "" : " direttamente"}`);
        break;
      }
    }
  }

  // ---------------------------------------------------------------- stato del campo
  private query(player: 0 | 1, location: OcgLocation): (CardInfo | null)[] {
    return this.core.duelQueryLocation(this.duel.handle, { flags: QFLAGS as any, controller: player, location }) as any;
  }

  private queryCard(player: number, location: OcgLocation, seq: number): CardInfo | null {
    return (this.query(player as 0 | 1, location)[seq] as CardInfo) ?? null;
  }

  private render() {
    this.actionsByCard.clear();
    const msg = this.pending?.player === HUMAN ? this.pending : null;
    if (msg?.type === OcgMessageType.SELECT_IDLECMD) this.collectIdleActions(msg);
    if (msg?.type === OcgMessageType.SELECT_BATTLECMD) this.collectBattleActions(msg);

    const f = this.fieldEl;
    f.innerHTML = "";
    const lps: (HTMLElement | null)[] = [null, null];
    for (const p of [1, 0] as const) {
      const side = document.createElement("section");
      side.className = `side-${p === HUMAN ? "me" : "opp"}`;
      const hand = this.query(p, OcgLocation.HAND);
      const mz = this.query(p, OcgLocation.MZONE).slice(0, 5);
      const sz = this.query(p, OcgLocation.SZONE);
      const grave = this.query(p, OcgLocation.GRAVE).filter(Boolean) as CardInfo[];
      const banished = this.query(p, OcgLocation.REMOVED).filter(Boolean) as CardInfo[];
      const deckN = this.core.duelQueryCount(this.duel.handle, p, OcgLocation.DECK);
      const extra = this.query(p, OcgLocation.EXTRA).filter(Boolean) as CardInfo[];

      const handRow = this.row("hand", hand.map((c, i) => this.cardWithActions(c && { ...c, position: 1 }, p, OcgLocation.HAND, i, p !== HUMAN)));
      const mRow = this.row("zones monsters", mz.map((c, i) => this.cardWithActions(c, p, OcgLocation.MZONE, i, p !== HUMAN && isFaceDown(c?.position), true)));
      // nella zona M/T le carte non hanno posizione di difesa: coperta = "attacco coperto"
      const upright = (c: CardInfo | null) => c && { ...c, position: isFaceDown(c.position) ? 0x2 : 0x1 };
      const sRow = this.row("zones spells", sz.slice(0, 5).map((c, i) => this.cardWithActions(upright(c), p, OcgLocation.SZONE, i, p !== HUMAN && isFaceDown(c?.position))));

      const piles = document.createElement("div");
      piles.className = "piles";
      piles.append(
        this.pile("Campo", sz[5] ? [this.cardWithActions(upright(sz[5]), p, OcgLocation.SZONE, 5, p !== HUMAN && isFaceDown(sz[5]?.position))] : [], null),
        this.pile("Cimitero", grave.length ? [cardEl({ ...grave[grave.length - 1], position: 1 }, this.data)] : [], grave.length, () => this.viewPile("Cimitero", grave)),
        this.pile("Banditi", banished.length ? [cardEl({ ...banished[banished.length - 1], position: isFaceDown(banished[banished.length - 1].position) ? 0x2 : 1 }, this.data, isFaceDown(banished[banished.length - 1].position) && p !== HUMAN)] : [], banished.length, () => this.viewPile("Carte bandite", banished)),
        this.pile("Deck", deckN ? [cardEl({ code: 0 }, this.data, true)] : [], deckN),
        this.pile("Extra", extra.length ? [cardEl({ code: 0 }, this.data, true)] : [], extra.length, p === HUMAN ? () => this.viewPile("Extra Deck", extra) : undefined),
      );
      const lp = document.createElement("div");
      lp.className = "lp";
      lp.className = `lp ${p === HUMAN ? "lp-me" : "lp-opp"}`;
      lp.innerHTML = `<span>${p === HUMAN ? "TU" : escapeHtml(this.opts.opponentName.toUpperCase())}</span><b>${this.shownLp[p]}</b>`;
      this.animateLp(lp, p);
      if (p !== HUMAN && this.pending && this.pending.player !== HUMAN && !isQuick(this.pending)) {
        const t = document.createElement("div");
        t.className = "thinking";
        t.innerHTML = `<i></i><i></i><i></i> sta pensando`;
        lp.append(t);
      }
      lps[p] = lp;
      const board = document.createElement("div");
      board.className = "board";
      board.append(...(p === HUMAN ? [mRow, sRow] : [sRow, mRow]));
      const mid = document.createElement("div");
      mid.className = "mid";
      mid.append(board, piles);
      side.append(...(p === HUMAN ? [mid, handRow] : [handRow, mid]));
      f.append(side);
      // tra i due campi: la fascia con i punti vita e le fasi (tavolo "classico")
      if (p !== HUMAN) {
        const center = document.createElement("div");
        center.className = "centerline";
        f.append(center);
      }
    }
    const center = f.querySelector(".centerline")!;
    const phases = document.createElement("div");
    phases.className = `phases ${this.duel.turnPlayer === HUMAN ? "me" : "opp"}`;
    const P: [number, string, string][] = [[0x1, "DP", "Draw Phase"], [0x2, "SP", "Standby Phase"], [0x4, "M1", "Main Phase 1"],
      [0x8, "BP", "Battle Phase"], [0x100, "M2", "Main Phase 2"], [0x200, "EP", "End Phase"]];
    const cur = this.phase >= 0x8 && this.phase < 0x100 ? 0x8 : this.phase;
    phases.innerHTML = P.map(([v, l, t]) => `<span class="${v === cur ? "on" : ""}" title="${t}">${l}</span>`).join("");
    center.append(lps[1]!, phases, lps[0]!);
    this.renderBar(msg);
    this.flashes.clear();
    this.renderChain();
  }

  /** LP: il numero scende/sale a scatti e compare il danno fluttuante */
  private animateLp(box: HTMLElement, p: 0 | 1) {
    const target = this.duel.lp[p], from = this.shownLp[p];
    if (target === from) return;
    const b = box.querySelector("b")!;
    const diff = target - from;
    const pop = document.createElement("div");
    pop.className = `lp-pop ${diff < 0 ? "minus" : "plus"}`;
    pop.textContent = `${diff > 0 ? "+" : "−"}${Math.abs(diff)}`;
    box.append(pop);
    box.classList.add(diff < 0 ? "hit" : "heal");
    const t0 = performance.now(), dur = 650;
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / dur);
      b.textContent = String(Math.round(from + diff * (1 - Math.pow(1 - k, 3))));
      if (k < 1 && b.isConnected) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    this.shownLp[p] = target;
  }

  /** catena in corso: anelli numerati al centro del tavolo */
  private renderChain() {
    this.root.querySelector(".chain-view")?.remove();
    if (!this.chain.length) return;
    const v = document.createElement("div");
    v.className = "chain-view";
    v.innerHTML = `<h4>Catena</h4>` + this.chain.map((c, i) =>
      `<div class="link ${c.controller === HUMAN ? "me" : "opp"}"><span class="n">${i + 1}</span><span class="cn" data-code="${c.code}">${escapeHtml(this.duel.name(c.code))}</span></div>`).join("");
    this.fieldEl.append(v);
  }

  private row(cls: string, els: HTMLElement[]) {
    const d = document.createElement("div");
    d.className = `row ${cls}`;
    d.append(...els);
    return d;
  }

  private pile(label: string, cards: HTMLElement[], count: number | null, onClick?: () => void) {
    const d = document.createElement("div");
    d.className = "pile" + (onClick ? " clickable" : "");
    d.append(...(cards.length ? cards : [cardEl(null, this.data)]));
    const l = document.createElement("span");
    l.textContent = count === null ? label : `${label} ${count}`;
    d.append(l);
    if (onClick) d.onclick = onClick;
    return d;
  }

  private cardWithActions(c: CardInfo | null, p: number, loc: OcgLocation, seq: number, hidden: boolean, stats = false) {
    const el = cardEl(c, this.data, hidden, stats);
    const fx = this.flashes.get(key(p, loc, seq));
    if (fx) el.classList.add(fx);
    if (!c) return el;
    if (!hidden) el.onmouseenter = () => this.showDetail(c.code, c);
    const actions = this.actionsByCard.get(key(p, loc, seq));
    if (actions?.length) {
      el.classList.add("actionable");
      el.onclick = (ev) => this.actionMenu(ev, actions);
    }
    return el;
  }

  /** Carte mostrate da un effetto: se le vedi tu, appaiono in sovrimpressione e nel log. */
  private showConfirmed(viewer: number, cards: { code: number; controller: number; location: number; sequence: number }[]) {
    const names = cards.map((c) => `<span class="cn" data-code="${c.code}">${escapeHtml(this.duel.name(c.code))}</span>`).join(", ");
    if (viewer !== HUMAN) { this.log(`Mostri all'avversario: ${names}`); return; }
    const foreign = cards.filter((c) => c.controller !== HUMAN);
    if (!foreign.length) return;
    foreign.forEach((c) => this.revealed.add(revealKey(c)));
    const where = (c: { location: number }) => (c.location === OcgLocation.HAND ? "mano" : c.location === OcgLocation.DECK ? "deck" : "campo");
    this.log(`<b>Carte rivelate</b> (${where(foreign[0])} avversaria): ${names}`);
    document.querySelector(".reveal-overlay")?.remove();
    const ov = document.createElement("div");
    ov.className = "reveal-overlay";
    ov.innerHTML = `<h3>Carte rivelate · ${where(foreign[0])} avversaria</h3><div class="cards"></div><p class="sub">clicca per chiudere</p>`;
    for (const c of foreign) {
      const el = cardEl({ code: c.code, position: 1 }, this.data);
      el.onmouseenter = () => this.showDetail(c.code);
      ov.querySelector(".cards")!.append(el);
    }
    ov.onclick = () => ov.remove();
    document.body.append(ov);
    setTimeout(() => ov.remove(), 6000);
  }

  private showDetail(code: number, info?: CardInfo) {
    this.detailEl.innerHTML = cardDetailHtml(code, this.data, info);
  }

  // ---------------------------------------------------------------- azioni nel turno
  private collectIdleActions(msg: Extract<SelectMessage, { type: OcgMessageType.SELECT_IDLECMD }>) {
    const add = (list: { controller: number; location: number; sequence: number; description?: bigint; code: number }[], action: SelectIdleCMDAction, label: (c: any) => string) =>
      list.forEach((c, index) => this.pushAction(key(c.controller, c.location, c.sequence), { label: label(c), response: { type: OcgResponseType.SELECT_IDLECMD, action, index } }));
    add(msg.summons, SelectIdleCMDAction.SELECT_SUMMON, () => "Evoca");
    add(msg.special_summons, SelectIdleCMDAction.SELECT_SPECIAL_SUMMON, () => "Evocazione Speciale");
    add(msg.monster_sets, SelectIdleCMDAction.SELECT_MONSTER_SET, () => "Posiziona coperto");
    add(msg.spell_sets, SelectIdleCMDAction.SELECT_SPELL_SET, () => "Posiziona coperta");
    add(msg.pos_changes, SelectIdleCMDAction.SELECT_POS_CHANGE, () => "Cambia posizione");
    add(msg.activates, SelectIdleCMDAction.SELECT_ACTIVATE, (c) => `Attiva: ${describe(c.description, this.data, this.duel.name(c.code))}`);
  }

  private collectBattleActions(msg: Extract<SelectMessage, { type: OcgMessageType.SELECT_BATTLECMD }>) {
    msg.attacks.forEach((c, index) => this.pushAction(key(c.controller, c.location, c.sequence), {
      label: c.can_direct ? "Attacca (anche direttamente)" : "Attacca", response: { type: OcgResponseType.SELECT_BATTLECMD, action: SelectBattleCMDAction.SELECT_BATTLE, index },
    }));
    msg.chains.forEach((c, index) => this.pushAction(key(c.controller, c.location, c.sequence), {
      label: `Attiva: ${describe(c.description, this.data, this.duel.name(c.code))}`, response: { type: OcgResponseType.SELECT_BATTLECMD, action: SelectBattleCMDAction.SELECT_CHAIN, index },
    }));
  }

  private pushAction(k: string, a: Action) {
    const list = this.actionsByCard.get(k) ?? [];
    list.push(a);
    this.actionsByCard.set(k, list);
  }

  private actionMenu(ev: MouseEvent, actions: Action[]) {
    ev.stopPropagation();
    document.querySelector(".menu")?.remove();
    const m = document.createElement("div");
    m.className = "menu";
    for (const a of actions) {
      const b = document.createElement("button");
      b.textContent = a.label;
      b.onclick = () => { m.remove(); this.answer(a.response); };
      m.append(b);
    }
    m.style.left = `${ev.clientX}px`;
    m.style.top = `${ev.clientY}px`;
    document.body.append(m);
    // il menu non deve mai uscire dallo schermo (carte sul bordo destro o in basso)
    const r = m.getBoundingClientRect();
    if (r.right > innerWidth - 6) m.style.left = `${Math.max(6, innerWidth - r.width - 6)}px`;
    if (r.bottom > innerHeight - 6) m.style.top = `${Math.max(6, innerHeight - r.height - 6)}px`;
    setTimeout(() => document.addEventListener("click", () => m.remove(), { once: true }));
    // se la finestra cambia dimensione il menu resterebbe nel punto sbagliato (anche fuori dallo schermo)
    addEventListener("resize", () => m.remove(), { once: true });
  }

  private renderBar(msg: SelectMessage | null) {
    this.barEl.innerHTML = "";
    const info = document.createElement("div");
    info.className = "turninfo";
    info.textContent = `Turno ${this.duel.turn} · ${this.duel.turnPlayer === HUMAN ? "tocca a te" : "tocca all'avversario"}`;
    this.barEl.append(info);
    const btn = (label: string, resp: OcgResponse) => {
      const b = document.createElement("button");
      b.textContent = label;
      b.onclick = () => this.answer(resp);
      this.barEl.append(b);
    };
    if (msg?.type === OcgMessageType.SELECT_IDLECMD) {
      if (msg.to_bp) btn("Battle Phase", { type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.TO_BP, index: null });
      if (msg.to_ep) btn("Fine turno", { type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.TO_EP, index: null });
    } else if (msg?.type === OcgMessageType.SELECT_BATTLECMD) {
      if (msg.to_m2) btn("Main Phase 2", { type: OcgResponseType.SELECT_BATTLECMD, action: SelectBattleCMDAction.TO_M2, index: null });
      if (msg.to_ep) btn("Fine turno", { type: OcgResponseType.SELECT_BATTLECMD, action: SelectBattleCMDAction.TO_EP, index: null });
    }
    // telefono: registro e dettagli carta stanno in un pannello a scomparsa
    const info2 = document.createElement("button");
    info2.className = "ghost only-touch";
    info2.textContent = "☰ Info";
    info2.onclick = () => this.root.querySelector(".duel")?.classList.toggle("show-side");
    this.barEl.append(info2);
    const report = document.createElement("button");
    report.className = "ghost";
    report.textContent = "⚑ Segnala mossa";
    report.title = "Salva questa situazione in un file da mandare: l'ultima mossa dell'avversario diventa un caso di prova";
    report.onclick = () => this.saveReport();
    this.barEl.append(report);
    const quit = document.createElement("button");
    quit.className = "ghost";
    quit.textContent = "Abbandona";
    quit.onclick = () => { if (confirm("Abbandonare il duello? Conta come sconfitta.")) this.finish(1, true); };
    this.barEl.append(quit);
  }

  // ---------------------------------------------------------------- richieste al giocatore
  private prompt(msg: SelectMessage) {
    const name = (c: number) => this.duel.name(c);
    switch (msg.type) {
      case OcgMessageType.SELECT_IDLECMD:
      case OcgMessageType.SELECT_BATTLECMD:
        return; // si gioca cliccando le carte e i pulsanti della barra
      case OcgMessageType.SELECT_EFFECTYN:
        return this.ask(describe(msg.description, this.data, name(msg.code)) || `Attivare l'effetto di "${name(msg.code)}"?`, [
          ["Sì", { type: OcgResponseType.SELECT_EFFECTYN, yes: true }], ["No", { type: OcgResponseType.SELECT_EFFECTYN, yes: false }]], msg.code);
      case OcgMessageType.SELECT_YESNO:
        return this.ask(describe(msg.description, this.data), [
          ["Sì", { type: OcgResponseType.SELECT_YESNO, yes: true }], ["No", { type: OcgResponseType.SELECT_YESNO, yes: false }]]);
      case OcgMessageType.SELECT_OPTION:
        return this.ask("Scegli un'opzione", msg.options.map((o, index) => [describe(o, this.data), { type: OcgResponseType.SELECT_OPTION, index }]));
      case OcgMessageType.SELECT_POSITION: {
        const opts: [string, OcgResponse][] = [];
        const labels: [number, string][] = [[1, "Attacco scoperto"], [4, "Difesa scoperta"], [8, "Difesa coperta"], [2, "Attacco coperto"]];
        for (const [p, l] of labels) if (msg.positions & p) opts.push([l, { type: OcgResponseType.SELECT_POSITION, position: p as any }]);
        return this.ask(`Posizione per "${name(msg.code)}"`, opts, msg.code);
      }
      case OcgMessageType.SELECT_CHAIN: {
        const meaningful = msg.forced || this.alwaysAskChain || this.responseWindow || this.chainDepth > 0;
        this.responseWindow = false;
        if (!msg.selects.length || !meaningful) return this.answer({ type: OcgResponseType.SELECT_CHAIN, index: null });
        const opts: [string, OcgResponse][] = msg.selects.map((c, index) => [
          `${name(c.code)}: ${describe(c.description, this.data, name(c.code))}`, { type: OcgResponseType.SELECT_CHAIN, index }]);
        if (!msg.forced) opts.push(["Non attivare nulla", { type: OcgResponseType.SELECT_CHAIN, index: null }]);
        return this.ask(msg.forced ? "Devi attivare un effetto" : "Vuoi attivare una carta o un effetto?", opts);
      }
      case OcgMessageType.SELECT_CARD:
        return this.pickCards("Scegli le carte", msg.selects, msg.min, msg.max, msg.can_cancel,
          (idx) => ({ type: OcgResponseType.SELECT_CARD, indicies: idx }));
      case OcgMessageType.SELECT_TRIBUTE:
        return this.pickCards("Scegli i mostri da offrire come Tributo", msg.selects, 1, msg.max, msg.can_cancel,
          (idx) => ({ type: OcgResponseType.SELECT_TRIBUTE, indicies: idx }));
      case OcgMessageType.SELECT_SUM:
        return this.pickCards(`Scegli carte per un totale di ${msg.select_max ? "almeno " : ""}${msg.amount} (livelli/valori)`, msg.selects, 1, msg.selects.length, false,
          (idx) => ({ type: OcgResponseType.SELECT_SUM, indicies: idx ?? [] }));
      case OcgMessageType.SELECT_UNSELECT_CARD: {
        const all = [...msg.select_cards, ...msg.unselect_cards];
        const opts: [string, OcgResponse][] = all.map((c, index) => [
          `${index >= msg.select_cards.length ? "✓ " : ""}${name(c.code)} (${LOC_NAME[c.location] ?? ""})`, { type: OcgResponseType.SELECT_UNSELECT_CARD, index }]);
        if (msg.can_finish || msg.can_cancel) opts.push([msg.can_finish ? "Fine" : "Annulla", { type: OcgResponseType.SELECT_UNSELECT_CARD, index: null }]);
        return this.ask("Scegli una carta", opts);
      }
      case OcgMessageType.ANNOUNCE_NUMBER:
        return this.ask("Dichiara un numero", msg.options.map((o, i) => [String(o), { type: OcgResponseType.ANNOUNCE_NUMBER, value: i }]));
      default:
        // posizioni sul campo, ordinamenti, segnalini, dichiarazioni rare: per ora scelta automatica
        return this.answer(this.helper.choose(msg, 0));
    }
  }

  private ask(title: string, options: [string, OcgResponse][], code?: number) {
    this.modalEl.innerHTML = `<div class="box"><h2>${escapeHtml(title)}</h2><div class="opts"></div></div>`;
    if (code) this.showDetail(code);
    const box = this.modalEl.querySelector(".opts")!;
    for (const [label, resp] of options) {
      const b = document.createElement("button");
      b.textContent = label;
      b.onclick = () => this.answer(resp);
      box.append(b);
    }
    this.modalEl.classList.remove("hidden");
  }

  private pickCards(title: string, cards: { code: number; controller: number; location: number; sequence: number }[], min: number, max: number,
                    canCancel: boolean, build: (idx: number[] | null) => OcgResponse) {
    const chosen = new Set<number>();
    this.modalEl.innerHTML = `<div class="box wide"><h2>${escapeHtml(title)}</h2><p class="sub">da ${min} a ${max}</p><div class="pick"></div><div class="opts"></div></div>`;
    const grid = this.modalEl.querySelector(".pick")!;
    const ok = document.createElement("button");
    const refresh = () => { ok.disabled = chosen.size < Math.max(min, 1) || chosen.size > max; ok.textContent = `Conferma (${chosen.size})`; };
    cards.forEach((c, i) => {
      const wrap = document.createElement("div");
      wrap.className = "pickitem";
      const info = this.queryCard(c.controller, c.location as OcgLocation, c.sequence) ?? { code: c.code };
      // mai rivelare carte che il giocatore non puo' vedere: mano/deck avversari e carte coperte avversarie
      const onField = (c.location & (OcgLocation.MZONE | OcgLocation.SZONE)) !== 0;
      // le carte in mano/deck dell'avversario tra cui scegliere ti sono state rivelate dall'effetto (es. Trap Dustshoot)
      const hidden = c.controller !== HUMAN && onField && isFaceDown(info.position) && !this.revealed.has(revealKey(c));
      const el = cardEl({ ...info, code: c.code, position: 1 }, this.data, hidden);
      if (!hidden) el.onmouseenter = () => this.showDetail(c.code);
      const lab = document.createElement("span");
      lab.textContent = `${c.controller === HUMAN ? "Tuo" : "Avv."} · ${LOC_NAME[c.location] ?? ""}`;
      wrap.append(el, lab);
      wrap.onclick = () => {
        if (chosen.has(i)) chosen.delete(i);
        else { if (max === 1) { chosen.clear(); grid.querySelectorAll(".sel").forEach((x) => x.classList.remove("sel")); } chosen.add(i); }
        wrap.classList.toggle("sel", chosen.has(i));
        refresh();
      };
      grid.append(wrap);
    });
    ok.onclick = () => this.answer(build([...chosen]));
    const opts = this.modalEl.querySelector(".opts")!;
    opts.append(ok);
    if (canCancel) {
      const c = document.createElement("button");
      c.textContent = "Annulla";
      c.className = "ghost";
      c.onclick = () => this.answer(build(null));
      opts.append(c);
    }
    refresh();
    this.modalEl.classList.remove("hidden");
  }

  private viewPile(title: string, cards: CardInfo[]) {
    this.modalEl.innerHTML = `<div class="box wide"><h2>${escapeHtml(title)} (${cards.length})</h2><div class="pick"></div><div class="opts"></div></div>`;
    const grid = this.modalEl.querySelector(".pick")!;
    for (const c of [...cards].reverse()) {
      const el = cardEl({ ...c, position: 1 }, this.data);
      el.onmouseenter = () => this.showDetail(c.code, c);
      grid.append(el);
    }
    const close = document.createElement("button");
    close.textContent = "Chiudi";
    close.onclick = () => { this.closeModal(); if (this.pending?.player === HUMAN) this.prompt(this.pending); };
    this.modalEl.querySelector(".opts")!.append(close);
    this.modalEl.classList.remove("hidden");
  }

  private closeModal() { this.modalEl.classList.add("hidden"); this.modalEl.innerHTML = ""; }

  private toast(text: string) {
    const t = document.createElement("div");
    t.className = "toast";
    t.textContent = text;
    document.body.append(t);
    setTimeout(() => t.remove(), 2200);
  }

  private finished = false;
  private finish(winner: number, forfeit = false) {
    if (this.finished) return;
    this.finished = true;
    const result = { winner, lp: [...this.duel.lp] as [number, number], turns: this.duel.turn, forfeit };
    this.duel.destroy();
    this.opts.onEnd(result);
  }

  private showEnd() {
    const w = this.duel.winner;
    const title = w === HUMAN ? "Hai vinto!" : w === 1 ? "Hai perso" : "Pareggio";
    this.modalEl.innerHTML = `<div class="box"><h2>${title}</h2><p>${REASONS[this.duel.winReason] ?? ""} · ${this.duel.turn} turni</p><div class="opts"></div></div>`;
    const b = document.createElement("button");
    b.textContent = "Continua";
    b.onclick = () => this.finish(w ?? 2);
    this.modalEl.querySelector(".opts")!.append(b);
    this.modalEl.classList.remove("hidden");
  }
}

function revealKey(c: { controller: number; location: number; sequence: number }) { return `${c.controller}:${c.location}:${c.sequence}`; }
function key(p: number, loc: number, seq: number) { return `${p}:${loc}:${seq}`; }
function isQuick(msg: SelectMessage) {
  return msg.type === OcgMessageType.SELECT_CHAIN && !(msg as any).selects.length;
}
export function mulberry32(a: number) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
