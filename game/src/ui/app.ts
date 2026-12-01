/**
 * Guscio del gioco: titolo, inizio fase (5 bustine), mappa, negozio, mercante, deck editor,
 * dialoghi e duelli della campagna. Tutta la logica di stato passa da SaveManager.
 */
import type { OcgCoreSync } from "ocgcore-wasm";
import type { LoadedPhase } from "../engine/data";
import { validateDeck } from "../engine/deck";
import { addToCollection, openPack, type PhasePacks, type Rarity } from "../engine/packs";
import type { Deck } from "../engine/types";
import { autoBuild, rarityIndex } from "../game/deckbuilder";
import { isUnlocked, nextTournamentOpponent, opponentDeck, type Campaign, type Character, type Location } from "../game/campaign";
import { LOSS_CONSOLATION, SINGLE_PRICE, winReward } from "../game/economy";
import { SaveManager } from "../game/save";
import { cardDetailHtml, cardEl, cleanName, escapeHtml } from "./cards";
import { DuelScreen } from "./game";

const EXTRA = 0x40 | 0x2000 | 0x800000 | 0x4000000;
const RARITY_LABEL: Record<Rarity, string> = { common: "Comune", rare: "Rara", super: "Super Rara", ultra: "Ultra Rara" };

export interface GameContent {
  core: OcgCoreSync;
  data: LoadedPhase;
  packs: PhasePacks;
  campaign: Campaign;
  characters: Record<string, Character>;
  refs: Record<string, Deck>;
}

export class GameApp {
  private save = new SaveManager();
  private rarity: Record<number, Rarity>;
  private limits: Record<number, number>;

  constructor(private root: HTMLElement, private c: GameContent) {
    this.rarity = rarityIndex(c.packs);
    this.limits = Object.fromEntries(Object.entries(c.data.pool).map(([k, e]) => [k, e.limit]));
    this.title();
  }

  private get progress() { return this.save.phase(this.c.data.phase.id); }
  private rand = Math.random;

  // ================================================================ utilita' UI
  private screen(html: string, cls = "") {
    this.root.innerHTML = `<div class="screen ${cls}">${html}</div>`;
    return this.root.firstElementChild as HTMLElement;
  }
  private on(sel: string, fn: () => void) {
    this.root.querySelectorAll<HTMLElement>(sel).forEach((el) => (el.onclick = fn));
  }
  private portrait(id: string, big = false) {
    const ch = this.c.characters[id];
    const wrap = document.createElement("div");
    wrap.className = `portrait${big ? " big" : ""}`;
    wrap.style.setProperty("--c", ch?.color ?? "#8a7f70");
    const initials = (ch?.name || "?").split(" ").map((w) => w[0]).join("").slice(0, 2);
    wrap.innerHTML = `<span>${escapeHtml(initials)}</span>`;
    // asset sostituibile: public/characters/<id>.png (se manca resta il segnaposto)
    const img = new Image();
    img.onload = () => { wrap.innerHTML = ""; wrap.append(img); };
    img.src = `${import.meta.env.BASE_URL}${ch?.portrait ?? `characters/${id}.png`}`;
    return wrap;
  }
  private hud() {
    return `<div class="hud"><span class="chapter">${escapeHtml(this.c.campaign.title)} · ${escapeHtml(this.c.campaign.subtitle)}</span>
      <span class="money">🪙 ${this.save.data.money}</span>
      <button data-act="map" class="ghost">Mappa</button><button data-act="deck" class="ghost">Il mio mazzo</button></div>`;
  }
  private bindHud() {
    this.on('[data-act="map"]', () => this.map());
    this.on('[data-act="deck"]', () => this.deckEditor());
  }

  // ================================================================ titolo
  private title() {
    const has = this.save.hasSave() && this.progress.started;
    this.screen(`<div class="title-screen">
      <h1>YGO Format Saga</h1><p class="sub">Un'avventura attraverso le epoche del gioco</p>
      ${has ? `<button data-act="continue">Continua</button>` : ""}
      <button data-act="new" class="${has ? "ghost" : ""}">Nuova partita</button>
      <p class="fine">Fan game non ufficiale · Yu-Gi-Oh! è un marchio di Shueisha e Konami</p></div>`, "center");
    this.on('[data-act="continue"]', () => this.map());
    this.on('[data-act="new"]', () => {
      if (has && !confirm("Iniziare una nuova partita? Il salvataggio attuale verra' cancellato.")) return;
      this.save.reset();
      this.save.data.money = this.c.campaign.startMoney;
      this.save.persist();
      this.dialogue(this.c.campaign.intro, () => this.choosePacks());
    });
  }

  // ================================================================ dialoghi
  private dialogue(lines: { who: string; text: string }[], done: () => void) {
    let i = 0;
    const show = () => {
      if (i >= lines.length) return done();
      const l = lines[i];
      const ch = this.c.characters[l.who];
      const s = this.screen(`<div class="dialogue"><div class="who"></div><div class="bubble">
        ${ch?.name ? `<b>${escapeHtml(ch.name)}</b>` : ""}<p>${escapeHtml(l.text)}</p><button data-act="next">Avanti ›</button></div></div>`, "center");
      if (ch?.name) s.querySelector(".who")!.append(this.portrait(l.who, true));
      this.on('[data-act="next"]', () => { i++; show(); });
    };
    show();
  }

  // ================================================================ inizio fase: 5 bustine
  private choosePacks() {
    const counts: Record<string, number> = Object.fromEntries(this.c.packs.packs.map((p) => [p.id, 0]));
    const render = () => {
      const total = Object.values(counts).reduce((a, b) => a + b, 0);
      this.screen(`<h2>Scegli le tue 5 bustine iniziali</h2>
        <p class="sub">Ogni bustina ha 10 carte di tutti i mazzi più forti del ${this.c.data.phase.year}. Nessuna bustina ti dà un mazzo completo da sola.</p>
        <div class="packs">${this.c.packs.packs.map((p) => `
          <div class="pack pack-${p.id}"><div class="art"></div><h3>${escapeHtml(p.name)}</h3><p>${p.cards.length} carte diverse</p>
          <div class="counter"><button data-minus="${p.id}" class="ghost">−</button><b>${counts[p.id]}</b><button data-plus="${p.id}">+</button></div></div>`).join("")}
        </div><p class="sub">Scelte: ${total} / 5</p><button data-act="open" ${total === 5 ? "" : "disabled"}>Apri le bustine</button>`, "center");
      this.root.querySelectorAll<HTMLElement>("[data-plus]").forEach((b) => (b.onclick = () => { if (total < 5) { counts[b.dataset.plus!]++; render(); } }));
      this.root.querySelectorAll<HTMLElement>("[data-minus]").forEach((b) => (b.onclick = () => { if (counts[b.dataset.minus!] > 0) { counts[b.dataset.minus!]--; render(); } }));
      this.on('[data-act="open"]', () => {
        const ids = Object.entries(counts).flatMap(([id, n]) => Array(n).fill(id));
        this.openPacks(ids, () => {
          const pr = this.progress;
          pr.started = true;
          pr.deck = autoBuild("Il mio mazzo", pr.collection, this.c.data, Object.values(this.c.refs), this.rarity);
          this.save.persist();
          this.dialogue([{ who: "nico", text: "Fatto il mazzo? Ti ho preparato una lista con le tue carte: puoi cambiarla quando vuoi da 'Il mio mazzo'. Ci vediamo in giro!" }], () => this.map());
        }, true);
      });
    };
    render();
  }

  private openPacks(ids: string[], done: () => void, free = false) {
    const pr = this.progress;
    const opened: { pack: string; cards: { code: number; rarity: Rarity }[]; refund: number }[] = [];
    for (const id of ids) {
      const def = this.c.packs.packs.find((p) => p.id === id)!;
      if (!free) this.save.data.money -= def.price;
      const r = openPack(def, pr.collection, this.limits, this.rand, this.c.packs.duplicateRefund);
      addToCollection(pr.collection, r.cards);
      this.save.data.money += r.refund;
      opened.push({ pack: def.name, cards: r.cards, refund: r.refund });
    }
    this.save.persist();
    const s = this.screen(`<h2>Bustine aperte</h2><div class="reveal"></div><div class="detail-inline"></div><button data-act="ok">Continua</button>`);
    const box = s.querySelector(".reveal")!;
    const detail = s.querySelector(".detail-inline")!;
    let delay = 0;
    for (const o of opened) {
      const row = document.createElement("div");
      row.className = "reveal-row";
      row.innerHTML = `<h4>${escapeHtml(o.pack)}${o.refund ? ` · doppioni convertiti: +${o.refund} 🪙` : ""}</h4>`;
      const grid = document.createElement("div");
      grid.className = "reveal-grid";
      for (const card of [...o.cards].sort((a, b) => rank(a.rarity) - rank(b.rarity))) {
        const el = cardEl({ code: card.code, position: 1 }, this.c.data);
        el.classList.add("rarity-" + card.rarity, "flip-in");
        el.style.animationDelay = `${(delay += 40)}ms`;
        el.title = RARITY_LABEL[card.rarity];
        el.onmouseenter = () => (detail.innerHTML = cardDetailHtml(card.code, this.c.data) + `<p class="rar">${RARITY_LABEL[card.rarity]}</p>`);
        grid.append(el);
      }
      row.append(grid);
      box.append(row);
    }
    this.on('[data-act="ok"]', done);
  }

  // ================================================================ mappa
  private map() {
    const pr = this.progress;
    if (!pr.started) return this.choosePacks();
    const camp = this.c.campaign;
    const s = this.screen(`${this.hud()}<div class="map"><svg class="paths"></svg></div><aside class="loc-panel"><p class="sub">Scegli un luogo sulla mappa.</p></aside>`, "with-hud map-screen");
    this.bindHud();
    const mapEl = s.querySelector(".map") as HTMLElement;
    const svg = s.querySelector("svg")!;
    svg.setAttribute("viewBox", "0 0 100 100");
    svg.setAttribute("preserveAspectRatio", "none");
    camp.locations.forEach((loc, i) => {
      const next = camp.locations[i + 1];
      if (next) svg.innerHTML += `<line x1="${loc.x}" y1="${loc.y}" x2="${next.x}" y2="${next.y}" />`;
    });
    for (const loc of camp.locations) {
      const unlocked = isUnlocked(loc.unlock, pr, camp);
      const done = loc.opponents.every((o) => pr.beaten.includes(o));
      const node = document.createElement("button");
      node.className = `node ${unlocked ? "open" : "locked"} ${done ? "done" : ""} ${loc.tournament ? "boss" : ""}`;
      node.style.left = `${loc.x}%`;
      node.style.top = `${loc.y}%`;
      node.innerHTML = `<span class="dot">${unlocked ? (done ? "✓" : loc.shop ? "🛒" : loc.tournament ? "🏆" : "⚔") : "🔒"}</span><span class="lbl">${escapeHtml(loc.name)}</span>`;
      node.onclick = () => unlocked ? this.locationPanel(loc) : this.toast("Luogo ancora chiuso: batti più avversari.");
      mapEl.append(node);
    }
    if (pr.completed) this.toast("Capitolo completato! Puoi rigiocare i duelli liberamente.");
  }

  private locationPanel(loc: Location) {
    const pr = this.progress;
    const panel = this.root.querySelector(".loc-panel") as HTMLElement;
    const merchantOpen = this.c.campaign.merchant.location === loc.id && isUnlocked(this.c.campaign.merchant.unlock, pr, this.c.campaign);
    const next = loc.tournament ? nextTournamentOpponent(loc, pr) : null;
    panel.innerHTML = `<h2>${escapeHtml(loc.name)}</h2><p class="sub">${escapeHtml(loc.desc)}</p>
      ${loc.shop ? `<button data-act="shop">Compra bustine</button>` : ""}
      ${merchantOpen ? `<button data-act="merchant" class="ghost">Il mercante di singole</button>` : ""}
      ${loc.tournament ? `<p class="sub">${next ? "Si gioca in ordine: vinci per passare al turno successivo." : "Torneo vinto!"}</p>` : ""}
      <div class="opponents"></div>`;
    const list = panel.querySelector(".opponents")!;
    for (const id of loc.opponents) {
      const ch = this.c.characters[id];
      const beaten = pr.beaten.includes(id);
      const available = !loc.tournament || id === next || beaten;
      const row = document.createElement("div");
      row.className = `opp ${beaten ? "beaten" : ""} ${available ? "" : "waiting"}`;
      row.append(this.portrait(id));
      const info = document.createElement("div");
      info.innerHTML = `<b>${escapeHtml(ch.name)}</b>${ch.boss ? ` <span class="tag">BOSS</span>` : ""}<br><span class="sub">${escapeHtml(ch.title)}${beaten ? " · battuto ✓" : ""}</span>`;
      row.append(info);
      const btn = document.createElement("button");
      btn.textContent = beaten ? "Rivincita" : "Sfida";
      btn.disabled = !available;
      btn.onclick = () => this.challenge(id, loc);
      row.append(btn);
      list.append(row);
    }
    this.on('[data-act="shop"]', () => this.shop());
    this.on('[data-act="merchant"]', () => this.merchant());
  }

  // ================================================================ negozio e mercante
  private shop() {
    const s = this.screen(`${this.hud()}<h2>Il Covo del Duellante · bustine</h2><p class="sub">Le bustine sono per categoria: per completare un mazzo serve un po' di tutto.</p>
      <div class="packs">${this.c.packs.packs.map((p) => `<div class="pack pack-${p.id}"><div class="art"></div><h3>${escapeHtml(p.name)}</h3>
        <p>${p.cards.length} carte · ${p.price} 🪙</p><button data-buy="${p.id}" ${this.save.data.money >= p.price ? "" : "disabled"}>Compra</button></div>`).join("")}</div>`, "with-hud center");
    this.bindHud();
    s.querySelectorAll<HTMLElement>("[data-buy]").forEach((b) => (b.onclick = () => this.openPacks([b.dataset.buy!], () => this.shop())));
  }

  private refreshMerchant() {
    const pr = this.progress;
    const all = this.c.packs.packs.flatMap((p) => p.cards).filter((c) => c.rarity !== "common" && (pr.collection[c.code] ?? 0) < (this.limits[c.code] ?? 0));
    const stock: { code: number; rarity: string }[] = [];
    while (stock.length < this.c.campaign.merchant.stock && all.length) stock.push(all.splice(Math.floor(this.rand() * all.length), 1)[0]);
    pr.merchant = stock;
  }

  private merchant() {
    const pr = this.progress;
    if (!pr.merchant.length) { this.refreshMerchant(); this.save.persist(); }
    const s = this.screen(`${this.hud()}<h2>Il mercante di singole</h2><p class="sub">"Ho proprio la carta che ti manca. Il prezzo? Beh... è una carta rara." Le scorte cambiano dopo ogni duello.</p>
      <div class="merchant"></div><div class="detail-inline"></div>`, "with-hud center");
    this.bindHud();
    const box = s.querySelector(".merchant")!;
    const detail = s.querySelector(".detail-inline")!;
    pr.merchant.forEach((item, i) => {
      const price = SINGLE_PRICE[item.rarity as Rarity];
      const wrap = document.createElement("div");
      wrap.className = "pickitem";
      const el = cardEl({ code: item.code, position: 1 }, this.c.data);
      el.classList.add("rarity-" + item.rarity);
      el.onmouseenter = () => (detail.innerHTML = cardDetailHtml(item.code, this.c.data));
      const b = document.createElement("button");
      b.textContent = `${price} 🪙`;
      b.disabled = this.save.data.money < price;
      b.onclick = () => {
        this.save.data.money -= price;
        addToCollection(pr.collection, [item]);
        pr.merchant.splice(i, 1);
        this.save.persist();
        this.toast(`${cleanName(this.c.data.cards[item.code].name)} aggiunta alla collezione`);
        this.merchant();
      };
      wrap.append(el, b);
      box.append(wrap);
    });
    if (!pr.merchant.length) box.innerHTML = `<p class="sub">Ho finito la merce. Torna dopo il prossimo duello.</p>`;
  }

  // ================================================================ deck editor
  private deckEditor() {
    const pr = this.progress;
    const deck: Deck = pr.deck ? { ...pr.deck, main: [...pr.deck.main], extra: [...pr.deck.extra] } : { name: "Il mio mazzo", main: [], extra: [] };
    let filter = "all", query = "";
    const cards = this.c.data.cards;
    const s = this.screen(`${this.hud()}<div class="editor"><section class="coll"><div class="filters">
        <button data-f="all">Tutte</button><button data-f="m">Mostri</button><button data-f="s">Magie</button><button data-f="t">Trappole</button><button data-f="x">Extra</button>
        <input type="search" placeholder="Cerca per nome…"></div><div class="grid"></div></section>
      <section class="deckcol"><div class="deckhead"><h3>Il mio mazzo</h3><span class="count"></span></div><div class="status"></div>
        <div class="decklist"></div><div class="actions"><button data-act="auto" class="ghost">Costruisci per me</button><button data-act="save">Salva mazzo</button></div></section>
      <aside class="detail"></aside></div>`, "with-hud");
    this.bindHud();
    const grid = s.querySelector(".coll .grid")!;
    const list = s.querySelector(".decklist")!;
    const detail = s.querySelector("aside.detail")!;
    const inDeck = (c: number) => deck.main.concat(deck.extra).filter((x) => x === c).length;
    const isExtra = (c: number) => (cards[c].type & EXTRA) !== 0;
    const kind = (c: number) => isExtra(c) ? "x" : cards[c].type & 1 ? "m" : cards[c].type & 2 ? "s" : "t";
    const render = () => {
      grid.innerHTML = "";
      const codes = Object.keys(pr.collection).map(Number).filter((c) => cards[c] && pr.collection[c] > 0)
        .filter((c) => (filter === "all" || kind(c) === filter) && cleanName(cards[c].name).toLowerCase().includes(query))
        .sort((a, b) => kind(a).localeCompare(kind(b)) || cleanName(cards[a].name).localeCompare(cleanName(cards[b].name)));
      for (const c of codes) {
        const free = pr.collection[c] - inDeck(c);
        const w = document.createElement("div");
        w.className = `pickitem ${free > 0 ? "" : "used"}`;
        const el = cardEl({ code: c, position: 1 }, this.c.data);
        el.classList.add("rarity-" + (this.rarity[c] ?? "common"));
        el.onmouseenter = () => (detail.innerHTML = cardDetailHtml(c, this.c.data));
        const lab = document.createElement("span");
        lab.textContent = `${free} / ${pr.collection[c]} disponibili`;
        w.append(el, lab);
        w.onclick = () => {
          if (free <= 0) return;
          if (isExtra(c)) { if (deck.extra.length < 15) deck.extra.push(c); } else if (deck.main.length < 60) deck.main.push(c);
          render();
        };
        grid.append(w);
      }
      // lista del mazzo raggruppata
      list.innerHTML = "";
      const group = (title: string, codes: number[], from: number[]) => {
        if (!codes.length) return;
        const counts = new Map<number, number>();
        codes.forEach((c) => counts.set(c, (counts.get(c) ?? 0) + 1));
        const h = document.createElement("h4");
        h.textContent = `${title} (${codes.length})`;
        list.append(h);
        [...counts].sort((a, b) => cleanName(cards[a[0]].name).localeCompare(cleanName(cards[b[0]].name))).forEach(([c, n]) => {
          const row = document.createElement("div");
          row.className = `deckrow r-${this.rarity[c] ?? "common"}`;
          row.innerHTML = `<b>${n}×</b> ${escapeHtml(cleanName(cards[c].name))}`;
          row.title = "Clicca per togliere una copia";
          row.onmouseenter = () => (detail.innerHTML = cardDetailHtml(c, this.c.data));
          row.onclick = () => { from.splice(from.indexOf(c), 1); render(); };
          list.append(row);
        });
      };
      group("Mostri", deck.main.filter((c) => kind(c) === "m"), deck.main);
      group("Magie", deck.main.filter((c) => kind(c) === "s"), deck.main);
      group("Trappole", deck.main.filter((c) => kind(c) === "t"), deck.main);
      group("Extra Deck", deck.extra, deck.extra);
      s.querySelector(".count")!.textContent = `${deck.main.length} + ${deck.extra.length}`;
      const errs = validateDeck(deck, this.c.data);
      s.querySelector(".status")!.innerHTML = errs.length ? `<span class="err">${errs.map(escapeHtml).join("<br>")}</span>` : `<span class="ok">Mazzo legale per ${escapeHtml(this.c.data.phase.name)} ✓</span>`;
      s.querySelectorAll<HTMLElement>("[data-f]").forEach((b) => b.classList.toggle("active", b.dataset.f === filter));
    };
    s.querySelectorAll<HTMLElement>("[data-f]").forEach((b) => (b.onclick = () => { filter = b.dataset.f!; render(); }));
    (s.querySelector("input") as HTMLInputElement).oninput = (e) => { query = (e.target as HTMLInputElement).value.toLowerCase(); render(); };
    this.on('[data-act="auto"]', () => {
      const d = autoBuild("Il mio mazzo", pr.collection, this.c.data, Object.values(this.c.refs), this.rarity);
      deck.main = d.main; deck.extra = d.extra; render();
    });
    this.on('[data-act="save"]', () => {
      const errs = validateDeck(deck, this.c.data);
      if (errs.length) return this.toast("Il mazzo non è legale: correggilo prima di salvare.");
      pr.deck = deck; this.save.persist(); this.toast("Mazzo salvato");
    });
    render();
  }

  // ================================================================ duelli della campagna
  private challenge(id: string, loc: Location) {
    const pr = this.progress;
    const ch = this.c.characters[id];
    if (!pr.deck || validateDeck(pr.deck, this.c.data).length) { this.toast("Prima prepara un mazzo legale."); return this.deckEditor(); }
    const s = this.screen(`<div class="dialogue"><div class="who"></div><div class="bubble"><b>${escapeHtml(ch.name)}</b> <span class="sub">${escapeHtml(ch.title)}</span>
      <p>${escapeHtml(ch.dialogue?.intro ?? "Duelliamo!")}</p><button data-act="go">Duella!</button> <button data-act="back" class="ghost">Non ora</button></div></div>`, "center");
    s.querySelector(".who")!.append(this.portrait(id, true));
    this.on('[data-act="back"]', () => this.map());
    this.on('[data-act="go"]', () => {
      const opp = opponentDeck(id, ch, this.c.data, this.c.packs, this.c.refs);
      const seed = BigInt(Math.floor(Math.random() * 2 ** 31)) + 1n;
      new DuelScreen(this.root, this.c.core, this.c.data, [pr.deck!, opp], seed, {
        opponentName: ch.name, opponentColor: ch.color, noise: ch.ai?.noise ?? 0,
        alwaysAskChain: this.save.data.settings.alwaysAskChain, aiDelayMs: this.save.data.settings.aiSpeedMs,
        onEnd: (r) => this.afterDuel(id, loc, r.winner, r.lp[0]),
      });
    });
  }

  private afterDuel(id: string, loc: Location, winner: number, lpLeft: number) {
    const pr = this.progress;
    const ch = this.c.characters[id];
    const won = winner === 0;
    const first = won && !pr.beaten.includes(id);
    // la rivincita contro un avversario gia' battuto paga meta'
    const base = (ch.reward ?? 150) * (first ? 1 : 0.5);
    const gain = won ? winReward(base, lpLeft) : LOSS_CONSOLATION;
    this.save.data.money += gain;
    if (won) { pr.wins++; if (first) pr.beaten.push(id); } else pr.losses++;
    this.refreshMerchant();
    const bossBeaten = won && ch.boss;
    if (bossBeaten) pr.completed = true;
    this.save.persist();
    const s = this.screen(`<div class="dialogue"><div class="who"></div><div class="bubble"><b>${escapeHtml(ch.name)}</b>
      <p>${escapeHtml((won ? ch.dialogue?.win : ch.dialogue?.lose) ?? "")}</p>
      <p class="reward">${won ? "Vittoria" : "Sconfitta"} · +${gain} 🪙</p>
      <button data-act="ok">${bossBeaten ? "Fine capitolo" : "Torna alla mappa"}</button></div></div>`, "center");
    s.querySelector(".who")!.append(this.portrait(id, true));
    this.on('[data-act="ok"]', () => bossBeaten ? this.chapterEnd() : this.map());
  }

  private chapterEnd() {
    const pr = this.progress;
    const s = this.screen(`<h2>Capitolo completato: sei il campione del Regionale 2005!</h2>
      <p class="sub">Scegli una carta della tua collezione come cimelio di questa epoca. Resterà nella tua vetrina per sempre.</p>
      <div class="reveal-grid relics"></div><p class="sub">Prossimo capitolo: Edison 2010 — in arrivo.</p>`, "center");
    const grid = s.querySelector(".relics")!;
    for (const c of Object.keys(pr.collection).map(Number).filter((c) => this.rarity[c] === "ultra" || this.rarity[c] === "super")) {
      const el = cardEl({ code: c, position: 1 }, this.c.data);
      el.classList.add("rarity-" + this.rarity[c]);
      el.onclick = () => { this.save.data.relics[this.c.data.phase.id] = c; this.save.persist(); this.toast("Cimelio salvato"); this.map(); };
      grid.append(el);
    }
  }

  private toast(text: string) {
    const t = document.createElement("div");
    t.className = "toast";
    t.textContent = text;
    document.body.append(t);
    setTimeout(() => t.remove(), 2400);
  }
}

function rank(r: Rarity) { return { ultra: 0, super: 1, rare: 2, common: 3 }[r]; }
