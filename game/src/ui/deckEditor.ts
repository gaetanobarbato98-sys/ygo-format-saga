/**
 * Deck editor in stile giochi ufficiali (Master Duel / Legacy of the Duelist):
 * a sinistra la carta grande, al centro il mazzo come griglia di immagini, a destra la collezione
 * con ricerca, filtri, ordinamenti e indicatori di copie e banlist.
 *
 * Comandi: clic su una carta della collezione = aggiungi · clic su una carta del mazzo = togli
 *          trascina tra collezione e mazzo · passa sopra = dettaglio.
 */
import type { LoadedPhase } from "../engine/data";
import { validateDeck } from "../engine/deck";
import type { Collection, Rarity } from "../engine/packs";
import type { Deck } from "../engine/types";
import { autoBuild } from "../game/deckbuilder";
import { cardDetailHtml, cardEl, cleanName, escapeHtml } from "./cards";

const T = { MONSTER: 1, SPELL: 2, TRAP: 4, EXTRA: 0x40 | 0x2000 | 0x800000 | 0x4000000 };
const RARITY_ORDER: Record<Rarity, number> = { ultra: 0, super: 1, rare: 2, common: 3 };
const RARITY_LABEL: Record<Rarity, string> = { common: "Comune", rare: "Rara", super: "Super Rara", ultra: "Ultra Rara" };
const REF_LABEL: Record<string, string> = {
  goat_control: "Goat Control", chaos_turbo: "Chaos Turbo", chaos_control: "Chaos Control", warrior: "Warrior",
  flip_control: "Flip Control", reasoning_gate: "Reasoning Gate", chaos_recruiter: "Chaos Recruiter", monarch: "Monarch",
  burn: "Burn", earth_aggro: "Earth Aggro",
};

export interface DeckEditorOptions {
  host: HTMLElement;
  data: LoadedPhase;
  rarity: Record<number, Rarity>;
  collection: Collection;
  decks: Deck[];
  active: number;
  refs: Record<string, Deck>;
  onSave: (decks: Deck[], active: number) => void;
  toast: (t: string) => void;
}

export class DeckEditor {
  private decks: Deck[];
  private cur: number;
  private filter = "all";
  private sort = "type";
  private query = "";
  private onlyFree = false;
  private dirty = false;
  private detailCode = 0;
  private el: Record<string, HTMLElement> = {};

  constructor(private o: DeckEditorOptions) {
    this.decks = o.decks.length ? o.decks.map(clone) : [{ name: "Il mio mazzo", main: [], extra: [] }];
    this.cur = Math.min(o.active, this.decks.length - 1);
    this.build();
    this.render();
  }

  private get deck() { return this.decks[this.cur]; }
  private card(c: number) { return this.o.data.cards[c]; }
  private isExtra(c: number) { return (this.card(c).type & T.EXTRA) !== 0; }
  private kind(c: number) { const t = this.card(c).type; return this.isExtra(c) ? "x" : t & T.MONSTER ? "m" : t & T.SPELL ? "s" : "t"; }
  private inDeck(c: number) { return this.deck.main.concat(this.deck.extra).filter((x) => x === c).length; }
  private limit(c: number) { return this.o.data.pool[c]?.limit ?? 0; }
  private free(c: number) { return Math.min(this.o.collection[c] ?? 0, this.limit(c)) - this.inDeck(c); }

  // ------------------------------------------------------------------ struttura
  private build() {
    const refOpts = Object.keys(this.o.refs).filter((r) => REF_LABEL[r]).map((r) => `<option value="${r}">${REF_LABEL[r]}</option>`).join("");
    this.o.host.innerHTML = `
      <div class="de">
        <aside class="de-detail"><p class="sub">Passa sopra una carta per vederla qui (sul telefono: tienila premuta).</p></aside>
        <section class="de-deck">
          <div class="de-top">
            <select class="de-slot"></select>
            <input class="de-name" maxlength="30">
            <button class="ghost sm" data-a="new" title="Nuovo mazzo vuoto">＋ Nuovo</button>
            <button class="ghost sm" data-a="dup" title="Duplica questo mazzo">Duplica</button>
            <button class="ghost sm" data-a="del" title="Elimina questo mazzo">Elimina</button>
          </div>
          <div class="de-stats"></div>
          <div class="de-zone main" data-zone="main"><div class="de-grid"></div></div>
          <div class="de-label">Extra Deck</div>
          <div class="de-zone extra" data-zone="extra"><div class="de-grid"></div></div>
          <div class="de-status"></div>
          <div class="de-actions">
            <label class="sub">Costruisci per me:
              <select class="de-arch"><option value="">mazzo più vicino</option>${refOpts}</select></label>
            <button class="ghost" data-a="auto">Costruisci</button>
            <button class="ghost" data-a="clear">Svuota</button>
            <button data-a="save">Salva e usa questo mazzo</button>
          </div>
        </section>
        <section class="de-coll" data-zone="coll">
          <input type="search" class="de-search" placeholder="Cerca nome o testo…">
          <div class="de-filters">
            <button data-f="all">Tutte</button><button data-f="m">Mostri</button><button data-f="s">Magie</button><button data-f="t">Trappole</button><button data-f="x">Extra</button>
          </div>
          <div class="de-sortrow">
            <select class="de-sort">
              <option value="type">Ordina: tipo</option><option value="name">Nome</option><option value="atk">ATK</option>
              <option value="def">DEF</option><option value="level">Livello</option><option value="rarity">Rarità</option>
            </select>
            <label class="sub"><input type="checkbox" class="de-free"> solo disponibili</label>
          </div>
          <div class="de-cgrid"></div>
        </section>
      </div>`;
    const q = (s: string) => this.o.host.querySelector(s) as HTMLElement;
    this.el = { detail: q(".de-detail"), slot: q(".de-slot"), name: q(".de-name"), stats: q(".de-stats"), main: q(".de-zone.main .de-grid"),
      extra: q(".de-zone.extra .de-grid"), status: q(".de-status"), coll: q(".de-cgrid"), arch: q(".de-arch") };
    (this.el.slot as HTMLSelectElement).onchange = (e) => { this.cur = Number((e.target as HTMLSelectElement).value); this.render(); };
    (this.el.name as HTMLInputElement).oninput = (e) => { this.deck.name = (e.target as HTMLInputElement).value || "Mazzo"; this.dirty = true; this.renderSlots(); };
    q(".de-search").oninput = (e) => { this.query = (e.target as HTMLInputElement).value.toLowerCase(); this.renderCollection(); };
    (q(".de-sort") as HTMLSelectElement).onchange = (e) => { this.sort = (e.target as HTMLSelectElement).value; this.renderCollection(); };
    (q(".de-free") as HTMLInputElement).onchange = (e) => { this.onlyFree = (e.target as HTMLInputElement).checked; this.renderCollection(); };
    this.o.host.querySelectorAll<HTMLElement>("[data-f]").forEach((b) => (b.onclick = () => { this.filter = b.dataset.f!; this.renderCollection(); }));
    this.o.host.querySelectorAll<HTMLElement>("[data-a]").forEach((b) => (b.onclick = () => this.action(b.dataset.a!)));
    // trascinamento: collezione -> mazzo aggiunge, mazzo -> collezione toglie
    for (const zone of this.o.host.querySelectorAll<HTMLElement>("[data-zone]")) {
      zone.ondragover = (e) => { e.preventDefault(); zone.classList.add("drop"); };
      zone.ondragleave = () => zone.classList.remove("drop");
      zone.ondrop = (e) => {
        e.preventDefault(); zone.classList.remove("drop");
        const [from, code] = (e.dataTransfer?.getData("text/plain") ?? "").split(":");
        if (!code) return;
        if (from === "coll" && zone.dataset.zone !== "coll") this.add(Number(code));
        if (from === "deck" && zone.dataset.zone === "coll") this.remove(Number(code));
      };
    }
  }

  private action(a: string) {
    switch (a) {
      case "new": this.decks.push({ name: `Mazzo ${this.decks.length + 1}`, main: [], extra: [] }); this.cur = this.decks.length - 1; break;
      case "dup": this.decks.push({ ...clone(this.deck), name: `${this.deck.name} (copia)` }); this.cur = this.decks.length - 1; break;
      case "del":
        if (this.decks.length === 1) return this.o.toast("Serve almeno un mazzo.");
        if (!confirm(`Eliminare "${this.deck.name}"?`)) return;
        this.decks.splice(this.cur, 1); this.cur = Math.max(0, this.cur - 1); break;
      case "clear": this.deck.main = []; this.deck.extra = []; break;
      case "auto": {
        const arch = (this.el.arch as HTMLSelectElement).value;
        const d = autoBuild(this.deck.name, this.o.collection, this.o.data, Object.values(this.o.refs), this.o.rarity, arch ? this.o.refs[arch] : undefined);
        this.deck.main = d.main; this.deck.extra = d.extra;
        this.o.toast(arch ? `Mazzo costruito attorno a ${REF_LABEL[arch]} con le tue carte` : "Mazzo costruito con le tue carte migliori");
        break;
      }
      case "save": {
        const errs = validateDeck(this.deck, this.o.data);
        if (errs.length) return this.o.toast("Il mazzo non è legale: correggilo prima di usarlo.");
        this.o.onSave(this.decks.map(clone), this.cur);
        this.dirty = false;
        return this.o.toast(`"${this.deck.name}" salvato: lo userai nei prossimi duelli`);
      }
    }
    this.dirty = true;
    this.render();
  }

  private add(c: number) {
    if (this.free(c) <= 0) return this.o.toast(this.inDeck(c) >= this.limit(c) ? `Limite della banlist: ${this.limit(c)} copia/e` : "Non hai altre copie di questa carta");
    if (this.isExtra(c)) { if (this.deck.extra.length >= 15) return this.o.toast("Extra Deck pieno (15)"); this.deck.extra.push(c); }
    else { if (this.deck.main.length >= 60) return this.o.toast("Main Deck pieno (60)"); this.deck.main.push(c); }
    this.dirty = true;
    this.render();
  }

  private remove(c: number) {
    const list = this.isExtra(c) ? this.deck.extra : this.deck.main;
    const i = list.lastIndexOf(c);
    if (i >= 0) list.splice(i, 1);
    this.dirty = true;
    this.render();
  }

  // ------------------------------------------------------------------ rendering
  private render() {
    this.renderSlots();
    (this.el.name as HTMLInputElement).value = this.deck.name;
    this.renderDeck();
    this.renderCollection();
  }

  private renderSlots() {
    (this.el.slot as HTMLSelectElement).innerHTML = this.decks.map((d, i) => `<option value="${i}" ${i === this.cur ? "selected" : ""}>${escapeHtml(d.name)}</option>`).join("");
  }

  private sortDeck(list: number[]) {
    const order = { m: 0, s: 1, t: 2, x: 3 } as Record<string, number>;
    return [...list].sort((a, b) => order[this.kind(a)] - order[this.kind(b)] || (this.card(b).level - this.card(a).level) ||
      cleanName(this.card(a).name).localeCompare(cleanName(this.card(b).name)));
  }

  private tile(c: number, from: "deck" | "coll") {
    const el = cardEl({ code: c, position: 1 }, this.o.data);
    el.classList.add("rarity-" + (this.o.rarity[c] ?? "common"));
    el.draggable = true;
    el.ondragstart = (e) => e.dataTransfer?.setData("text/plain", `${from}:${c}`);
    el.onmouseenter = () => this.detail(c);
    const lim = this.limit(c);
    if (lim === 1 || lim === 2) {
      const b = document.createElement("span");
      b.className = `lim lim${lim}`;
      b.textContent = String(lim);
      b.title = lim === 1 ? "Limitata" : "Semi-Limitata";
      el.append(b);
    }
    return el;
  }

  private renderDeck() {
    const d = this.deck;
    const n = (k: string) => d.main.filter((c) => this.kind(c) === k).length;
    this.el.stats.innerHTML = `<b class="${d.main.length >= 40 && d.main.length <= 60 ? "" : "bad"}">Main ${d.main.length}</b>
      <span class="m">Mostri ${n("m")}</span><span class="s">Magie ${n("s")}</span><span class="t">Trappole ${n("t")}</span><b>Extra ${d.extra.length}</b>`;
    for (const [zone, list] of [["main", d.main], ["extra", d.extra]] as const) {
      const grid = this.el[zone];
      grid.innerHTML = "";
      for (const c of this.sortDeck(list)) {
        const el = this.tile(c, "deck");
        el.title = "Clic per togliere";
        el.onclick = () => this.remove(c);
        grid.append(el);
      }
      if (!list.length) grid.innerHTML = `<p class="sub empty-hint">${zone === "main" ? "Clicca o trascina qui le carte della collezione (40–60 carte)" : "Fusioni e altre carte Extra"}</p>`;
    }
    const errs = validateDeck(d, this.o.data);
    this.el.status.innerHTML = errs.length ? `<span class="err">${errs.map(escapeHtml).join(" · ")}</span>` : `<span class="ok">Mazzo legale per ${escapeHtml(this.o.data.phase.name)} ✓${this.dirty ? " · modifiche non salvate" : ""}</span>`;
  }

  private renderCollection() {
    this.o.host.querySelectorAll<HTMLElement>("[data-f]").forEach((b) => b.classList.toggle("active", b.dataset.f === this.filter));
    const pool = this.o.data.pool;
    const codes = Object.keys(this.o.collection).map(Number).filter((c) => this.card(c) && (this.o.collection[c] ?? 0) > 0)
      .filter((c) => this.filter === "all" || this.kind(c) === this.filter)
      .filter((c) => !this.query || cleanName(this.card(c).name).toLowerCase().includes(this.query) || (pool[c]?.desc ?? "").toLowerCase().includes(this.query))
      .filter((c) => !this.onlyFree || this.free(c) > 0);
    const by: Record<string, (a: number, b: number) => number> = {
      type: (a, b) => ({ m: 0, s: 1, t: 2, x: 3 } as any)[this.kind(a)] - ({ m: 0, s: 1, t: 2, x: 3 } as any)[this.kind(b)],
      name: () => 0,
      atk: (a, b) => this.card(b).attack - this.card(a).attack,
      def: (a, b) => this.card(b).defense - this.card(a).defense,
      level: (a, b) => this.card(b).level - this.card(a).level,
      rarity: (a, b) => RARITY_ORDER[this.o.rarity[a] ?? "common"] - RARITY_ORDER[this.o.rarity[b] ?? "common"],
    };
    codes.sort((a, b) => by[this.sort](a, b) || cleanName(this.card(a).name).localeCompare(cleanName(this.card(b).name)));
    const grid = this.el.coll;
    grid.innerHTML = "";
    for (const c of codes) {
      const w = document.createElement("div");
      const free = this.free(c);
      w.className = `de-citem ${free > 0 ? "" : "used"}`;
      const el = this.tile(c, "coll");
      el.title = "Clic per aggiungere al mazzo";
      el.onclick = () => this.add(c);
      const cnt = document.createElement("span");
      cnt.className = "cnt";
      cnt.textContent = `×${Math.max(free, 0)}`;
      el.append(cnt);
      w.append(el);
      grid.append(w);
    }
    if (!codes.length) grid.innerHTML = `<p class="sub">Nessuna carta corrisponde ai filtri.</p>`;
  }

  private detail(c: number) {
    if (this.detailCode === c) return;
    this.detailCode = c;
    const rar = this.o.rarity[c] ?? "common";
    this.el.detail.innerHTML = cardDetailHtml(c, this.o.data) +
      `<div class="de-own"><span class="r-${rar}">${RARITY_LABEL[rar]}</span> · nel mazzo ${this.inDeck(c)} · possedute ${this.o.collection[c] ?? 0}</div>
       <div class="de-dbtn"><button class="sm" data-d="add">＋ Aggiungi</button><button class="sm ghost" data-d="rem">− Togli</button></div>`;
    (this.el.detail.querySelector('[data-d="add"]') as HTMLElement).onclick = () => { this.add(c); this.detailCode = 0; this.detail(c); };
    (this.el.detail.querySelector('[data-d="rem"]') as HTMLElement).onclick = () => { this.remove(c); this.detailCode = 0; this.detail(c); };
  }
}

function clone(d: Deck): Deck { return { name: d.name, main: [...d.main], extra: [...d.extra] }; }
