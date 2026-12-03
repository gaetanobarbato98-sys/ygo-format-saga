/**
 * Bot di test: risponde sempre in modo valido, con preferenze semplici.
 * Serve a stressare motore e dati; l'AI vera degli avversari arriva in M3.
 */
import {
  cardMatchesOpcode,
  OcgLocation,
  OcgMessageType,
  OcgResponseType,
  SelectBattleCMDAction,
  SelectIdleCMDAction,
  type OcgCardData,
  type OcgResponse,
} from "ocgcore-wasm";
import type { SelectMessage } from "../engine/duel";

export interface Agent {
  choose(msg: SelectMessage, attempt: number): OcgResponse;
  onNewTurn?(): void;
  /** riceve gli eventi del duello (evocazioni, attacchi, suggerimenti del core...) */
  observe?(event: import("ocgcore-wasm").OcgMessage): void;
}

function combos(n: number, k: number): number[][] {
  const out: number[][] = [];
  const rec = (start: number, acc: number[]) => {
    if (acc.length === k) { out.push(acc.slice()); return; }
    for (let i = start; i < n; i++) { acc.push(i); rec(i + 1, acc); acc.pop(); if (out.length > 5000) return; }
  };
  rec(0, []);
  return out;
}

export class RandomBot implements Agent {
  private actionsThisTurn = 0;
  constructor(private rand: () => number, private allCards: () => OcgCardData[] = () => []) {}

  onNewTurn() { this.actionsThisTurn = 0; }

  private pick<T>(arr: T[]): T { return arr[Math.floor(this.rand() * arr.length)]; }
  private sample(n: number, k: number) {
    const idx = Array.from({ length: n }, (_, i) => i);
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(this.rand() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
    return idx.slice(0, k);
  }

  choose(msg: SelectMessage, attempt: number): OcgResponse {
    switch (msg.type) {
      case OcgMessageType.SELECT_IDLECMD: {
        this.actionsThisTurn++;
        const weighted: [SelectIdleCMDAction, number, number][] = [
          [SelectIdleCMDAction.SELECT_SUMMON, msg.summons.length, 6],
          [SelectIdleCMDAction.SELECT_SPECIAL_SUMMON, msg.special_summons.length, 5],
          [SelectIdleCMDAction.SELECT_ACTIVATE, msg.activates.length, 4],
          [SelectIdleCMDAction.SELECT_MONSTER_SET, msg.monster_sets.length, 3],
          [SelectIdleCMDAction.SELECT_SPELL_SET, msg.spell_sets.length, 2],
          [SelectIdleCMDAction.SELECT_POS_CHANGE, msg.pos_changes.length, 1],
        ];
        const pool: [SelectIdleCMDAction, number][] = [];
        if (this.actionsThisTurn < 12 && attempt < 5)
          for (const [action, n, w] of weighted) for (let i = 0; i < n; i++) for (let k = 0; k < w; k++) pool.push([action, i]);
        if (pool.length && this.rand() < 0.85) {
          const [action, index] = this.pick(pool);
          return { type: OcgResponseType.SELECT_IDLECMD, action, index };
        }
        return { type: OcgResponseType.SELECT_IDLECMD, action: msg.to_bp ? SelectIdleCMDAction.TO_BP : SelectIdleCMDAction.TO_EP, index: null };
      }
      case OcgMessageType.SELECT_BATTLECMD: {
        if (msg.attacks.length && attempt < 3)
          return { type: OcgResponseType.SELECT_BATTLECMD, action: SelectBattleCMDAction.SELECT_BATTLE, index: Math.floor(this.rand() * msg.attacks.length) };
        const action = msg.to_m2 && (this.rand() < 0.5 || !msg.to_ep) ? SelectBattleCMDAction.TO_M2 : SelectBattleCMDAction.TO_EP;
        return { type: OcgResponseType.SELECT_BATTLECMD, action, index: null };
      }
      case OcgMessageType.SELECT_EFFECTYN:
        return { type: OcgResponseType.SELECT_EFFECTYN, yes: attempt === 0 };
      case OcgMessageType.SELECT_YESNO:
        return { type: OcgResponseType.SELECT_YESNO, yes: attempt === 0 && this.rand() < 0.7 };
      case OcgMessageType.SELECT_OPTION:
        return { type: OcgResponseType.SELECT_OPTION, index: Math.floor(this.rand() * msg.options.length) };
      case OcgMessageType.SELECT_CHAIN: {
        if (!msg.selects.length) return { type: OcgResponseType.SELECT_CHAIN, index: null };
        if (msg.forced || (attempt === 0 && this.rand() < 0.4))
          return { type: OcgResponseType.SELECT_CHAIN, index: Math.floor(this.rand() * msg.selects.length) };
        return { type: OcgResponseType.SELECT_CHAIN, index: null };
      }
      case OcgMessageType.SELECT_CARD: {
        const n = msg.selects.length;
        const k = Math.min(Math.max(msg.min, 1), n, msg.max);
        if (k === 0 && msg.can_cancel) return { type: OcgResponseType.SELECT_CARD, indicies: null };
        return { type: OcgResponseType.SELECT_CARD, indicies: this.sample(n, k) };
      }
      case OcgMessageType.SELECT_UNSELECT_CARD: {
        if ((msg.can_finish || msg.can_cancel) && (msg.select_cards.length === 0 || attempt > 0))
          return { type: OcgResponseType.SELECT_UNSELECT_CARD, index: null };
        const total = msg.select_cards.length + msg.unselect_cards.length;
        const index = msg.select_cards.length ? Math.floor(this.rand() * msg.select_cards.length) : Math.floor(this.rand() * total);
        return { type: OcgResponseType.SELECT_UNSELECT_CARD, index };
      }
      case OcgMessageType.SELECT_TRIBUTE: {
        const n = msg.selects.length;
        for (let size = 1; size <= Math.min(n, msg.max); size++)
          for (const c of combos(n, size))
            if (c.reduce((s, i) => s + msg.selects[i].release_param, 0) >= msg.min)
              return { type: OcgResponseType.SELECT_TRIBUTE, indicies: c };
        return { type: OcgResponseType.SELECT_TRIBUTE, indicies: msg.can_cancel ? null : [0] };
      }
      case OcgMessageType.SELECT_SUM: {
        // Nel messaggio del core il byte che ocgcore-wasm chiama "select_max" vale 1 quando la carta usa
        // SelectWithSumGreater (somma >= amount, es. Machina Fortress) e 0 per la somma esatta con
        // min..max carte (es. rituali). Vedi playerop.cpp, MSG_SELECT_SUM.
        const atLeast = !!msg.select_max;
        const vals = (a: number) => { const lo = a & 0xffff, hi = a >>> 16; return hi && hi !== lo ? [lo, hi] : [lo]; };
        const ok = (amounts: number[]) => {
          let totals = new Set([0]);
          for (const a of amounts) totals = new Set([...totals].flatMap((t) => vals(a).map((v) => t + v)));
          return atLeast ? Math.max(...totals) >= msg.amount : totals.has(msg.amount);
        };
        const must = msg.selects_must.map((s) => s.amount);
        const n = msg.selects.length;
        const lower = atLeast ? 1 : Math.max(msg.min - must.length, 1);
        const upper = atLeast ? n : Math.min(n, (msg.max || n) - must.length);
        for (let size = lower; size <= upper; size++)
          for (const c of combos(n, size))
            if (ok([...must, ...c.map((i) => msg.selects[i].amount)])) return { type: OcgResponseType.SELECT_SUM, indicies: c };
        return { type: OcgResponseType.SELECT_SUM, indicies: Array.from({ length: n }, (_, i) => i) };
      }
      case OcgMessageType.SELECT_PLACE:
      case OcgMessageType.SELECT_DISFIELD: {
        const places: { player: number; location: OcgLocation; sequence: number }[] = [];
        const candidates: { player: number; location: OcgLocation; sequence: number; bit: number }[] = [];
        for (const [owner, base] of [[msg.player, 0], [1 - msg.player, 16]] as const) {
          for (let s = 0; s < 7; s++) candidates.push({ player: owner, location: OcgLocation.MZONE, sequence: s, bit: 1 << (base + s) });
          for (let s = 0; s < 8; s++) candidates.push({ player: owner, location: OcgLocation.SZONE, sequence: s, bit: 1 << (base + 8 + s) });
        }
        let used = msg.field_mask;
        for (const c of attempt ? candidates.sort(() => this.rand() - 0.5) : candidates) {
          if (places.length === msg.count) break;
          if (!(used & c.bit)) { places.push({ player: c.player, location: c.location, sequence: c.sequence }); used |= c.bit; }
        }
        return msg.type === OcgMessageType.SELECT_PLACE
          ? { type: OcgResponseType.SELECT_PLACE, places }
          : { type: OcgResponseType.SELECT_DISFIELD, places };
      }
      case OcgMessageType.SELECT_POSITION: {
        for (const p of [0x1, 0x8, 0x4, 0x2]) if (msg.positions & p) return { type: OcgResponseType.SELECT_POSITION, position: p as any };
        return { type: OcgResponseType.SELECT_POSITION, position: 0x1 };
      }
      case OcgMessageType.SELECT_COUNTER: {
        let left = msg.count;
        const counters = msg.cards.map((c) => { const t = Math.min(c.count, left); left -= t; return t; });
        return { type: OcgResponseType.SELECT_COUNTER, counters };
      }
      case OcgMessageType.SORT_CARD:
      case OcgMessageType.SORT_CHAIN:
        return { type: OcgResponseType.SORT_CARD, order: null };
      case OcgMessageType.ROCK_PAPER_SCISSORS:
        return { type: OcgResponseType.ROCK_PAPER_SCISSORS, value: (1 + Math.floor(this.rand() * 3)) as 1 | 2 | 3 };
      case OcgMessageType.ANNOUNCE_RACE: {
        const bits: bigint[] = [];
        for (let i = 0n; i < 64n; i++) if (BigInt(msg.available) & (1n << i)) bits.push(1n << i);
        return { type: OcgResponseType.ANNOUNCE_RACE, races: this.sample(bits.length, msg.count).map((i) => bits[i]) as any };
      }
      case OcgMessageType.ANNOUNCE_ATTRIB: {
        const bits: number[] = [];
        for (let i = 0; i < 32; i++) if (msg.available & (1 << i)) bits.push(1 << i);
        return { type: OcgResponseType.ANNOUNCE_ATTRIB, attributes: this.sample(bits.length, msg.count).map((i) => bits[i]) as any };
      }
      case OcgMessageType.ANNOUNCE_NUMBER:
        return { type: OcgResponseType.ANNOUNCE_NUMBER, value: Math.floor(this.rand() * msg.options.length) };
      case OcgMessageType.ANNOUNCE_CARD: {
        const valid = this.allCards().filter((c) => cardMatchesOpcode(c, msg.opcodes));
        return { type: OcgResponseType.ANNOUNCE_CARD, card: valid.length ? this.pick(valid).code : 0 };
      }
    }
    throw new Error(`messaggio di scelta non gestito: ${(msg as any).type}`);
  }
}
