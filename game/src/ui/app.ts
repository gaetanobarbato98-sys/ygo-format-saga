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
import { LOSS_CONSOLATION, REMATCH_SHARE, SINGLE_PRICE, winReward } from "../game/economy";
import { AiWorkerClient } from "../ai/aiClient";
import { SaveManager } from "../game/save";
import { cardDetailHtml, cardEl, cleanName, escapeHtml } from "./cards";
import { DuelScreen } from "./game";
import { DeckEditor } from "./deckEditor";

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
    this.settleInterrupted();
    document.body.classList.toggle("no-anim", !!this.save.data.settings.noAnim);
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
      <button data-act="map" class="ghost">Mappa</button><button data-act="shopnav" class="ghost">Negozio</button><button data-act="deck" class="ghost">Il mio mazzo</button><button data-act="settings" class="ghost" title="Impostazioni">⚙</button></div>`;
  }
  private bindHud() {
    this.on('[data-act="map"]', () => this.map());
    this.on('[data-act="deck"]', () => this.deckEditor());
    this.on('[data-act="settings"]', () => this.settings());
    this.on('[data-act="shopnav"]', () => this.shop());
  }

  // ================================================================ titolo
  private title() {
    const has = this.save.hasSave() && this.progress.started;
    this.screen(`<div class="title-screen">
      <h1>YGO Format Saga</h1><p class="sub">Un'avventura attraverso le epoche del gioco</p>
      ${has ? `<button data-act="continue">Continua</button>` : ""}
      <button data-act="new" class="${has ? "ghost" : ""}">Nuova partita</button>
      <button data-act="settings" class="ghost">Impostazioni e salvataggi</button>
      <p class="fine">Fan game non ufficiale · Yu-Gi-Oh! è un marchio di Shueisha e Konami</p></div>`, "center");
    this.on('[data-act="continue"]', () => this.map());
    this.on('[data-act="settings"]', () => this.settings(() => this.title()));
    this.on('[data-act="new"]', () => {
      if (has && !confirm("Iniziare una nuova partita? Il salvataggio attuale verra' cancellato.")) return;
      this.save.reset();
      this.save.data.money = this.c.campaign.startMoney;
      this.save.persist();
      this.dialogue(this.c.campaign.intro, () => this.choosePacks());
    });
  }

  /** Impostazioni: velocita' dell'avversario, risposte, animazioni, salvataggio da esportare/importare. */
  private settings(back?: () => void) {
    const st = this.save.data.settings;
    const box = document.createElement("div");
    box.className = "modal";
    const speed = (v: number, l: string) => `<label><input type="radio" name="spd" value="${v}" ${st.aiSpeedMs === v ? "checked" : ""}> ${l}</label>`;
    box.innerHTML = `<div class="box settings"><h2>Impostazioni</h2>
      <h4>Velocita' dell'avversario</h4><div class="row">${speed(600, "Lenta")}${speed(280, "Normale")}${speed(80, "Veloce")}</div>
      <h4>Risposte</h4><label><input type="checkbox" name="ask" ${st.alwaysAskChain ? "checked" : ""}> Chiedimi sempre se voglio rispondere (anche nei momenti meno importanti)</label>
      <h4>Grafica</h4><label><input type="checkbox" name="anim" ${st.noAnim ? "checked" : ""}> Riduci le animazioni</label>
      <h4>Salvataggio</h4><p class="sub">Per spostare la partita tra PC e telefono: esporta il file da un dispositivo e importalo sull'altro.</p>
      <div class="row"><button data-s="export" class="ghost">Esporta salvataggio</button><button data-s="import" class="ghost">Importa salvataggio</button>
      <input type="file" accept=".json,application/json" hidden></div>
      <div class="opts"><button data-s="close">Fatto</button></div></div>`;
    document.body.append(box);
    const close = () => { box.remove(); (back ?? (() => this.map()))(); };
    box.querySelectorAll<HTMLInputElement>("input[name=spd]").forEach((r) => (r.onchange = () => { st.aiSpeedMs = Number(r.value); this.save.persist(); }));
    (box.querySelector("input[name=ask]") as HTMLInputElement).onchange = (e) => { st.alwaysAskChain = (e.target as HTMLInputElement).checked; this.save.persist(); };
    (box.querySelector("input[name=anim]") as HTMLInputElement).onchange = (e) => {
      st.noAnim = (e.target as HTMLInputElement).checked; this.save.persist();
      document.body.classList.toggle("no-anim", !!st.noAnim);
    };
    (box.querySelector('[data-s="export"]') as HTMLElement).onclick = () => {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([this.save.exportText()], { type: "application/json" }));
      a.download = `ygo-format-saga-salvataggio-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    };
    const file = box.querySelector("input[type=file]") as HTMLInputElement;
    (box.querySelector('[data-s="import"]') as HTMLElement).onclick = () => file.click();
    file.onchange = async () => {
      const f = file.files?.[0];
      if (!f) return;
      if (!confirm("Importare questo salvataggio? Quello attuale su questo dispositivo verra' sostituito.")) return;
      const err = this.save.importText(await f.text());
      if (err) { alert(err); return; }
      document.body.classList.toggle("no-anim", !!this.save.data.settings.noAnim);
      box.remove();
      this.toast("Salvataggio importato.");
      this.title();
    };
    (box.querySelector('[data-s="close"]') as HTMLElement).onclick = close;
  }

  /**
   * Duello lasciato a meta' (pagina ricaricata o chiusa): conta come sconfitta, senza premio.
   * Altrimenti basterebbe ricaricare la pagina per non perdere mai (e non uscire mai dal torneo).
   */
  private settleInterrupted() {
    const pr = this.progress;
    const a = pr.activeDuel;
    if (!a) return;
    delete pr.activeDuel;
    pr.losses++;
    if (pr.match?.opp === a.opp) delete pr.match; // sfida leggendaria persa
    const loc = this.c.campaign.locations.find((l) => l.id === a.loc);
    if (loc?.tournament) pr.tourney = [];
    this.save.persist();
    const name = this.c.characters[a.opp]?.name ?? "l'avversario";
    setTimeout(() => this.toast(`Il duello contro ${name} è stato interrotto: conta come sconfitta${loc?.tournament ? " e il torneo ricomincia" : ""}.`), 300);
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
    const path = camp.locations.filter((l) => !l.offPath);
    path.forEach((loc, i) => {
      const next = path[i + 1];
      if (next) svg.innerHTML += `<line x1="${loc.x}" y1="${loc.y}" x2="${next.x}" y2="${next.y}" />`;
    });
    for (const loc of camp.locations) {
      const unlocked = isUnlocked(loc.unlock, pr, camp);
      const done = loc.opponents.length > 0 && loc.opponents.every((o) => pr.beaten.includes(o));
      const node = document.createElement("button");
      node.className = `node ${unlocked ? "open" : "locked"} ${done ? "done" : ""} ${loc.tournament ? "boss" : ""} ${loc.shop ? "shop" : ""} ${loc.legend ? "legend" : ""}`;
      node.style.left = `clamp(64px, ${loc.x}%, calc(100% - 64px))`; // le etichette non escono dai bordi
      node.style.top = `${loc.y}%`;
      node.innerHTML = `<span class="dot">${unlocked ? (done ? "✓" : loc.shop ? "🛒" : loc.tournament ? "🏆" : loc.legend ? "★" : "⚔") : "🔒"}</span><span class="lbl">${escapeHtml(loc.name)}</span>`;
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
      ${merchantOpen ? `<button data-act="merchant" class="ghost">Il mercante di singole</button>` : loc.shop ? `<p class="sub">Il mercante di singole arriverà più avanti nella storia.</p>` : ""}
      ${loc.tournament ? `<p class="sub">${next ? `Si gioca in ordine e senza sconfitte: una partita persa e si riparte dal primo turno. Turno ${(pr.tourney?.length ?? 0) + 1} di ${loc.opponents.length}.` : "Torneo vinto!"}</p>` : ""}
      <div class="opponents"></div>`;
    const list = panel.querySelector(".opponents")!;
    for (const id of loc.opponents) {
      const ch = this.c.characters[id];
      const beaten = loc.tournament ? !!pr.tourney?.includes(id) : pr.beaten.includes(id);
      const available = !loc.tournament ? true : next ? id === next : true;
      const row = document.createElement("div");
      row.className = `opp ${beaten ? "beaten" : ""} ${available ? "" : "waiting"}`;
      row.append(this.portrait(id));
      const info = document.createElement("div");
      info.innerHTML = `<b>${escapeHtml(ch.name)}</b>${ch.boss ? ` <span class="tag">BOSS</span>` : ""}${ch.legend ? ` <span class="tag legend">LEGGENDA</span>` : ""}<br><span class="sub">${escapeHtml(ch.title)}${beaten ? " · battuto ✓" : ""}${ch.prize && !beaten ? ` · in palio ${escapeHtml(ch.prize)}` : ""}${pr.match?.opp === id ? ` · sfida ${pr.match.w}-${pr.match.l}` : ""}</span>`;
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
    const s = this.screen(`${this.hud()}<h2>La Bustina d'Oro · bustine</h2><p class="sub">Le bustine sono per categoria: per completare un mazzo serve un po' di tutto.</p>
      <div class="packs">${this.c.packs.packs.map((p) => `<div class="pack pack-${p.id}"><div class="art"></div><h3>${escapeHtml(p.name)}</h3>
        <p>${p.cards.length} carte · ${p.price} 🪙</p><button data-buy="${p.id}" ${this.save.data.money >= p.price ? "" : "disabled"}>Compra</button></div>`).join("")}</div>
      ${isUnlocked(this.c.campaign.merchant.unlock, this.progress, this.c.campaign) ? `<button data-act="merchant" class="ghost">Vai dal mercante di singole</button>` : ""}`, "with-hud center");
    this.bindHud();
    this.on('[data-act="merchant"]', () => this.merchant());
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
    if (!pr.decks?.length) { pr.decks = pr.deck ? [pr.deck] : []; pr.activeDeck = 0; }
    this.screen(`${this.hud()}<div class="de-host"></div>`, "with-hud editor-screen");
    this.bindHud();
    new DeckEditor({
      host: this.root.querySelector(".de-host") as HTMLElement,
      data: this.c.data, rarity: this.rarity, collection: pr.collection, refs: this.c.refs,
      decks: pr.decks, active: pr.activeDeck ?? 0,
      onSave: (decks, active) => { pr.decks = decks; pr.activeDeck = active; pr.deck = decks[active]; this.save.persist(); },
      toast: (t) => this.toast(t),
    });
  }

  // ================================================================ duelli della campagna
  private challenge(id: string, loc: Location) {
    const pr = this.progress;
    const ch = this.c.characters[id];
    if (!pr.deck || validateDeck(pr.deck, this.c.data).length) { this.toast("Prima prepara un mazzo legale."); return this.deckEditor(); }
    const m = ch.match && pr.match?.opp === id ? pr.match : null;
    const line = m && (m.w || m.l) ? (ch.dialogue?.next ?? "Non e' ancora finita.") : (ch.dialogue?.intro ?? "Duelliamo!");
    const matchInfo = ch.match ? `<p class="sub">Sfida al meglio di ${ch.match} duelli${m ? ` · ora ${m.w}-${m.l}` : ""}${ch.prize && !pr.beaten.includes(id) ? ` · in palio: <b>${escapeHtml(ch.prize)}</b> (solo qui)` : ""}</p>` : "";
    const s = this.screen(`<div class="dialogue"><div class="who"></div><div class="bubble ${ch.legend ? "legend" : ""}"><b>${escapeHtml(ch.name)}</b> <span class="sub">${escapeHtml(ch.title)}</span>
      <p>${escapeHtml(line)}</p>${matchInfo}<button data-act="go">Duella!</button> <button data-act="back" class="ghost">${m && (m.w || m.l) ? "Ritirati (conta come sconfitta)" : "Non ora"}</button></div></div>`, "center");
    s.querySelector(".who")!.append(this.portrait(id, true));
    this.on('[data-act="back"]', () => {
      if (m && (m.w || m.l)) { delete pr.match; pr.losses++; this.save.persist(); this.toast("Ti sei ritirato dalla sfida."); }
      this.map();
    });
    let started = false;
    this.on('[data-act="go"]', () => {
      if (started) return; // doppio clic su "Duella!"
      started = true;
      pr.activeDuel = { opp: id, loc: loc.id };
      this.save.persist();
      const opp = opponentDeck(id, ch, this.c.data, this.c.packs, this.c.refs);
      const seed = BigInt(Math.floor(Math.random() * 2 ** 31)) + 1n;
      new DuelScreen(this.root, this.c.core, this.c.data, [pr.deck!, opp], seed, {
        opponentName: ch.name, opponentColor: ch.color, noise: ch.ai?.noise ?? 0,
        aiLevel: ch.ai?.level, metaDecks: Object.values(this.c.refs), aiClient: this.aiClient(),
        alwaysAskChain: this.save.data.settings.alwaysAskChain, aiDelayMs: this.save.data.settings.aiSpeedMs,
        onEnd: (r) => this.afterDuel(id, loc, r.winner, r.lp[0], r.forfeit || r.turns < 4),
        autoplay: location.hash.includes("autoplay"),
      });
    });
  }

  private worker: AiWorkerClient | null | undefined;
  /** un solo Web Worker per l'AI, creato al primo duello che ne ha bisogno */
  private aiClient(): AiWorkerClient | null {
    if (this.worker === undefined) {
      try { this.worker = typeof Worker !== "undefined" ? new AiWorkerClient(this.c.data) : null; } catch { this.worker = null; }
    }
    return this.worker;
  }

  private afterDuel(id: string, loc: Location, winner: number, lpLeft: number, noConsolation = false) {
    const pr = this.progress;
    delete pr.activeDuel;
    const ch = this.c.characters[id];
    // sfida al meglio di N: finche' non e' decisa si torna a duellare (niente premi a meta')
    if (ch.match && ch.match > 1) {
      const need = Math.ceil(ch.match / 2);
      const m = pr.match?.opp === id ? pr.match : { opp: id, w: 0, l: 0 };
      if (winner === 0) m.w++; else m.l++;
      if (m.w < need && m.l < need) {
        pr.match = m;
        if (winner === 0) pr.wins++; else pr.losses++;
        this.save.persist();
        const s = this.screen(`<div class="dialogue"><div class="who"></div><div class="bubble legend"><b>${escapeHtml(ch.name)}</b>
          <p>${escapeHtml(winner === 0 ? (m.w === m.l ? "Siamo pari. Il prossimo decide tutto." : "Non male. Ma la sfida e' al meglio di " + ch.match + ".") : (m.w === m.l ? "Siamo pari. Il prossimo decide tutto." : "Questo e' mio. Ne vuoi ancora?"))}</p>
          <p class="reward">Sfida: ${m.w} - ${m.l}</p>
          <button data-act="ok">Prossimo duello</button></div></div>`, "center");
        s.querySelector(".who")!.append(this.portrait(id, true));
        this.on('[data-act="ok"]', () => this.challenge(id, loc));
        return;
      }
      delete pr.match;
      winner = m.w >= need ? 0 : 1;
      noConsolation = true;
    }
    const won = winner === 0;
    const first = won && !pr.beaten.includes(id);
    // la rivincita contro un avversario gia' battuto paga meta'
    const base = (ch.reward ?? 150) * (first ? 1 : REMATCH_SHARE);
    // abbandonare (o perdere in 3 turni) non paga: niente soldi facili con Sfida -> Abbandona
    const gain = won ? winReward(base, lpLeft) : noConsolation ? 0 : LOSS_CONSOLATION;
    this.save.data.money += gain;
    if (won) { pr.wins++; if (first) pr.beaten.push(id); } else pr.losses++;
    // carta esclusiva del Duellante Leggendario
    let prizeName = "";
    if (first && ch.prize) {
      const code = Object.keys(this.c.data.pool).map(Number).find((c) => cleanName(this.c.data.cards[c]?.name ?? "") === ch.prize);
      if (code) { pr.collection[code] = (pr.collection[code] ?? 0) + 1; prizeName = ch.prize; }
    }
    // torneo: si avanza solo vincendo di fila, una sconfitta fa ricominciare dal primo turno
    let tourneyReset = false;
    if (loc.tournament) {
      if (won) pr.tourney = [...(pr.tourney ?? []).filter((x) => x !== id), id];
      else { tourneyReset = true; pr.tourney = []; }
    }
    this.refreshMerchant();
    const bossBeaten = won && ch.boss && (!loc.tournament || loc.opponents.every((o) => pr.tourney?.includes(o)));
    if (bossBeaten) pr.completed = true;
    this.save.persist();
    const s = this.screen(`<div class="dialogue"><div class="who"></div><div class="bubble"><b>${escapeHtml(ch.name)}</b>
      <p>${escapeHtml((won ? ch.dialogue?.win : ch.dialogue?.lose) ?? "")}</p>
      <p class="reward">${won ? "Vittoria" : "Sconfitta"} · +${gain} 🪙</p>
      ${prizeName ? `<p class="reward prize">Hai ottenuto <b>${escapeHtml(prizeName)}</b>! Questa carta non esce nelle bustine.</p>` : ""}
      ${tourneyReset ? `<p class="sub">Sei fuori dal torneo: per riprovare dovrai ripartire dal primo turno.</p>` : ""}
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
