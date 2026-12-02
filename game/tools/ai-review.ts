/**
 * Revisore automatico dell'AI: gioca tante partite AI contro AI e segnala le mosse sospette,
 * cosi' gli errori si trovano senza dover giocare centinaia di partite a mano.
 *
 * Due tipi di controllo:
 *  1. buon senso: regole che un giocatore umano riconosce subito (attacco suicida, letale mancato,
 *     Pot of Greed lasciato in mano, distruggere le proprie carte quando c'erano bersagli avversari...)
 *  2. seconda opinione: in alcune scelte un'analisi piu' profonda (piu' simulazioni, tutte le mosse)
 *     rivaluta la mossa fatta; se un'alternativa era molto migliore, la mossa viene segnalata.
 *
 *   npx tsx tools/ai-review.ts goat [--games 40] [--second 0.25] [--out review.md]
 */
import createCore, { OcgLocation, OcgMessageType, OcgResponseType, SelectBattleCMDAction, SelectIdleCMDAction, type OcgResponse } from "ocgcore-wasm";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { DuelSession, toCoreCard, type CardView, type SelectMessage } from "../src/engine/duel.ts";
import { parseYdk } from "../src/engine/deck.ts";
import { SmartBot } from "../src/ai/smartBot.ts";
import type { PhaseData } from "../src/engine/types.ts";

const args = process.argv.slice(2);
const flag = (n: string, d: string) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const phaseId = args[0] ?? "goat";
const GAMES = Number(flag("--games", "40"));
const SECOND = Number(flag("--second", "0.2")); // frazione di scelte da rivalutare in profondita'
const REGRET = Number(flag("--regret", "1.0")); // differenza di valore (~1 carta) oltre cui una mossa e' un errore
const OUT = flag("--out", "");
const SEED = Number(flag("--seed", "1000"));

const pub = resolve(import.meta.dirname, "../public");
const J = (f: string) => JSON.parse(readFileSync(join(pub, f), "utf-8"));
const p = J(`data/${phaseId}/pool.json`);
const data: PhaseData = { phase: p.phase, whitelist: p.whitelist, pool: p.pool, cards: J(`data/${phaseId}/cards.json`), scripts: J(`data/${phaseId}/scripts.json`) };
const refDir = join(pub, `decks/${phaseId}/ref`);
const metaDecks = readdirSync(refDir).filter((f) => f.endsWith(".ydk")).map((f) => parseYdk(readFileSync(join(refDir, f), "utf-8"), f.replace(".ydk", "")));
const allCards = Object.values(data.cards).map(toCoreCard);
const core = await createCore({ sync: true });

let s = SEED;
const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
function mulberry(a: number) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

interface Finding { kind: string; text: string; game: string; turn: number; field: string }
const findings: Finding[] = [];

const NEG_HINTS = new Set([502, 503, 504, 505, 507]); // distruggi, bandisci, al cimitero, in mano, nel deck
const DRAW = new Set(["Pot of Greed", "Graceful Charity", "Delinquent Duo", "Upstart Goblin"]);

function fieldText(d: DuelSession, me: 0 | 1) {
  const side = (pl: 0 | 1) => {
    const mon = d.query(pl, OcgLocation.MZONE, me).slice(0, 5).filter(Boolean).map((c) => {
      const v = c as CardView;
      if (!v.code) return "[coperto]";
      return `${d.name(v.code)} ${v.attack}/${v.defense}${v.position & 0xc ? " dif" : ""}${v.position & 0xa ? " cop" : ""}`;
    });
    const st = d.query(pl, OcgLocation.SZONE, me).slice(0, 6).filter(Boolean).map((c) => (c as CardView).code ? d.name((c as CardView).code) : "[M/T coperta]");
    const hand = pl === me ? d.query(pl, OcgLocation.HAND).filter(Boolean).map((c) => d.name((c as CardView).code)) : [`${d.count(pl, OcgLocation.HAND)} carte`];
    return `LP ${d.lp[pl]} | mostri: ${mon.join(", ") || "-"} | M/T: ${st.join(", ") || "-"} | mano: ${hand.join(", ")}`;
  };
  return `AI: ${side(me)}\n    avv: ${side((1 - me) as 0 | 1)}`;
}

function describe(d: DuelSession, msg: SelectMessage, r: OcgResponse): string {
  if (msg.type === OcgMessageType.SELECT_IDLECMD && r.type === OcgResponseType.SELECT_IDLECMD) {
    const A = SelectIdleCMDAction;
    const pick = (list: { code: number }[]) => (r.index !== null && list[r.index] ? d.name(list[r.index].code) : "?");
    switch (r.action) {
      case A.SELECT_SUMMON: return `evoca ${pick(msg.summons)}`;
      case A.SELECT_SPECIAL_SUMMON: return `evoca speciale ${pick(msg.special_summons)}`;
      case A.SELECT_MONSTER_SET: return `copre ${pick(msg.monster_sets)}`;
      case A.SELECT_SPELL_SET: return `posiziona ${pick(msg.spell_sets)}`;
      case A.SELECT_ACTIVATE: return `attiva ${pick(msg.activates)}`;
      case A.SELECT_POS_CHANGE: return `cambia posizione a ${pick(msg.pos_changes)}`;
      case A.TO_BP: return "va in Battle Phase";
      case A.TO_EP: return "passa il turno";
    }
  }
  return JSON.stringify(r);
}

const t0 = performance.now();
let decisions = 0, analyzed = 0;
for (let g = 0; g < GAMES; g++) {
  const a = metaDecks[Math.floor(rnd() * metaDecks.length)];
  let b = metaDecks[Math.floor(rnd() * metaDecks.length)];
  if (b === a) b = metaDecks[(metaDecks.indexOf(a) + 1) % metaDecks.length];
  const seed = BigInt(SEED + g);
  const duel = new DuelSession(core, data, [a, b], seed, mulberry(SEED + g));
  const look = { metaDecks, samples: 3, candidates: 7 };
  const bots = [0, 1].map((pl) => new SmartBot(pl as 0 | 1, duel, mulberry(SEED * 7 + g * 13 + pl), 0, () => allCards, true, look));
  const gname = `${a.name} vs ${b.name} (seed ${seed})`;
  let attempt = 0, last: SelectMessage | null = null;
  let pendingAttack: { atk: number; name: string; me: 0 | 1 } | null = null;
  while (true) {
    const st = duel.advance();
    let hint = 0;
    for (const e of st.events) {
      bots.forEach((x) => x.observe(e));
      if (e.type === OcgMessageType.NEW_TURN) bots.forEach((x) => x.onNewTurn());
      if (e.type === OcgMessageType.HINT && e.hint_type === 3) hint = Number(e.hint);
    }
    if (st.winner !== null || duel.turn > 60) break;
    attempt = st.retry ? attempt + 1 : 0;
    const m: SelectMessage = (st.pending ?? last)!; last = m;
    const me = m.player as 0 | 1, opp = (1 - me) as 0 | 1;
    const r = bots[me].choose(m, attempt);
    const flag = (kind: string, text: string) => findings.push({ kind, text, game: gname, turn: duel.turn, field: fieldText(duel, me) });
    if (attempt === 0) {
      decisions++;
      const oppMon = duel.query(opp, OcgLocation.MZONE, me).slice(0, 5).filter(Boolean) as CardView[];
      const myMon = duel.query(me, OcgLocation.MZONE, me).slice(0, 5).filter(Boolean) as CardView[];
      const faceUp = (c: CardView) => (c.position & 0x5) !== 0;
      const oppBestAtk = Math.max(0, ...oppMon.filter((c) => faceUp(c) && !(c.position & 0xc)).map((c) => c.attack));

      // --- turno dell'AI: scelte principali
      if (m.type === OcgMessageType.SELECT_IDLECMD && r.type === OcgResponseType.SELECT_IDLECMD) {
        const A = SelectIdleCMDAction;
        if (r.action === A.TO_EP) {
          const draw = m.activates.find((c) => DRAW.has(duel.name(c.code)) && c.location === OcgLocation.HAND);
          if (draw) flag("pesca non usata", `passa con ${duel.name(draw.code)} attivabile in mano`);
        }
        if (r.action === A.SELECT_ACTIVATE && r.index !== null && duel.name(m.activates[r.index].code) === "Heavy Storm") {
          const fromField = m.activates[r.index].location === OcgLocation.SZONE ? 1 : 0;
          const mine = duel.query(me, OcgLocation.SZONE).slice(0, 6).filter(Boolean).length - fromField;
          const theirs = duel.query(opp, OcgLocation.SZONE).slice(0, 6).filter(Boolean).length;
          if (mine >= theirs) flag("Heavy Storm in perdita", `Heavy Storm con ${mine} M/T proprie contro ${theirs} avversarie`);
        }
        if (r.action === A.SELECT_POS_CHANGE && r.index !== null) {
          const c = m.pos_changes[r.index];
          const v = myMon.find((x) => x.sequence === c.sequence);
          if (v && faceUp(v) && v.position & 0xc && oppBestAtk > v.attack && ((duel.data.cards[v.code]?.type ?? 0) & 0x4000 || v.attack < 1000))
            flag("mostro debole in attacco", `${duel.name(v.code)} (${v.attack}) messo in attacco contro un ${oppBestAtk}`);
        }
        // seconda opinione: rivaluta una parte delle scelte con un'analisi piu' larga e piu' campioni
        if (rnd() < SECOND && (m.summons.length + m.activates.length + m.monster_sets.length + m.special_summons.length) > 0) {
          analyzed++;
          const judge = new SmartBot(me, duel, mulberry(g * 31 + duel.turn), 0, () => allCards, true, { metaDecks, samples: 8, candidates: 14 });
          const ranked = judge.analyzeIdle(m, [r]);
          const key = JSON.stringify(r);
          const mine = ranked.find((x) => JSON.stringify(x.resp) === key);
          if (mine && ranked.length && ranked[0].v - mine.v > REGRET)
            flag("mossa debole (seconda opinione)", `ha scelto "${describe(duel, m, r)}" (${mine.v.toFixed(2)}), meglio "${describe(duel, m, ranked[0].resp)}" (${ranked[0].v.toFixed(2)})`);
        }
      }
      // --- battaglia
      if (m.type === OcgMessageType.SELECT_BATTLECMD && r.type === OcgResponseType.SELECT_BATTLECMD) {
        if (r.action === SelectBattleCMDAction.SELECT_BATTLE && r.index !== null) {
          const at = myMon.find((x) => x.sequence === m.attacks[r.index!].sequence);
          if (at) pendingAttack = { atk: at.attack, name: duel.name(at.code), me };
        } else if (m.attacks.length && oppMon.length === 0) {
          const dmg = m.attacks.reduce((s, x) => s + (myMon.find((y) => y.sequence === x.sequence)?.attack ?? 0), 0);
          flag(dmg >= duel.lp[opp] ? "letale mancato" : "attacco diretto mancato", `campo avversario vuoto, ${m.attacks.length} attacchi possibili (${dmg} danni), LP avversario ${duel.lp[opp]}`);
        }
      }
      // --- scelta delle carte
      if (m.type === OcgMessageType.SELECT_CARD && r.type === OcgResponseType.SELECT_CARD) {
        const picked = (r.indicies ?? []).map((i) => m.selects[i]);
        if (pendingAttack && pendingAttack.me === me && picked.length === 1 && picked[0].location === OcgLocation.MZONE && picked[0].controller === opp) {
          const t = oppMon.find((x) => x.sequence === picked[0].sequence);
          if (t && faceUp(t)) {
            const wall = t.position & 0xc ? t.defense : t.attack;
            if (pendingAttack.atk < wall) flag("attacco suicida", `${pendingAttack.name} (${pendingAttack.atk}) attacca ${duel.name(t.code)} (${wall})`);
          }
          pendingAttack = null;
        } else if (NEG_HINTS.has(hint)) {
          const oppAvail = m.selects.some((c) => c.controller === opp);
          const own = picked.filter((c) => c.controller === me && c.location !== OcgLocation.HAND && c.location !== OcgLocation.DECK);
          if (oppAvail && own.length && picked.length <= 1)
            flag("colpisce le proprie carte", `con suggerimento ${hint} sceglie ${own.map((c) => duel.name(c.code)).join(", ")} invece di una carta avversaria`);
        }
      }
      if (m.type !== OcgMessageType.SELECT_CARD && m.type !== OcgMessageType.SELECT_BATTLECMD && m.type !== OcgMessageType.SELECT_CHAIN) pendingAttack = null;
    }
    duel.respond(r);
  }
  // partite bloccate: deck esaurito o durata enorme = qualcuno non riesce (o non vuole) chiudere
  if (duel.winReason === 2 || duel.turn > 45) {
    const me = (duel.winner === 0 || duel.winner === 1 ? 1 - duel.winner : 0) as 0 | 1;
    findings.push({ kind: "partita bloccata", text: `${duel.winReason === 2 ? "finita per deck esaurito" : "oltre 45 turni"} al turno ${duel.turn}`, game: gname, turn: duel.turn, field: fieldText(duel, me) });
  }
  for (const b of bots) for (const t of b.audit.tributeLoss) findings.push({ kind: "tributo in perdita", text: t, game: gname, turn: 0, field: "" });
  duel.destroy();
  process.stderr.write(`\rpartite ${g + 1}/${GAMES} · segnalazioni ${findings.length}   `);
}
process.stderr.write("\n");

const byKind = new Map<string, Finding[]>();
for (const f of findings) byKind.set(f.kind, [...(byKind.get(f.kind) ?? []), f]);
let md = `# Revisione automatica AI (${phaseId})\n\n${GAMES} partite, ${decisions} decisioni, ${analyzed} rivalutate in profondita', ${((performance.now() - t0) / 1000).toFixed(0)} s\n\n`;
for (const [k, list] of [...byKind].sort((x, y) => y[1].length - x[1].length)) md += `- **${k}**: ${list.length}\n`;
for (const [k, list] of byKind) {
  md += `\n## ${k} (${list.length})\n`;
  for (const f of list.slice(0, 12)) md += `\n- ${f.game}, turno ${f.turn}: ${f.text}\n${f.field ? "  ```\n    " + f.field + "\n  ```\n" : ""}`;
}
if (OUT) writeFileSync(OUT, md);
console.log(md.split("\n## ")[0]);
