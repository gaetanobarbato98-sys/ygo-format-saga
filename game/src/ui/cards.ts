/** Rendering delle carte (grafica di fallback senza immagini) e testi descrittivi. */
import type { LoadedPhase } from "../engine/data";

export interface CardInfo {
  code: number;
  position?: number;
  attack?: number;
  defense?: number;
  level?: number;
  type?: number;
}

const T = { MONSTER: 0x1, SPELL: 0x2, TRAP: 0x4, NORMAL: 0x10, EFFECT: 0x20, FUSION: 0x40, RITUAL: 0x80, SPIRIT: 0x200, UNION: 0x400, GEMINI: 0x800, TUNER: 0x1000, SYNCHRO: 0x2000, TOKEN: 0x4000, QUICK: 0x10000, CONT: 0x20000, EQUIP: 0x40000, FIELD: 0x80000, COUNTER: 0x100000, FLIP: 0x200000, TOON: 0x400000, XYZ: 0x800000, PENDULUM: 0x1000000, LINK: 0x4000000 };
const ATTR: Record<number, string> = { 1: "TERRA", 2: "ACQUA", 4: "FUOCO", 8: "VENTO", 16: "LUCE", 32: "OSCURITÀ", 64: "DIVINO" };

export function frameClass(type: number): string {
  if (type & T.TOKEN) return "token";
  if (type & T.SPELL) return "spell";
  if (type & T.TRAP) return "trap";
  if (type & T.FUSION) return "fusion";
  if (type & T.RITUAL) return "ritual";
  if (type & T.SYNCHRO) return "synchro";
  if (type & T.XYZ) return "xyz";
  if (type & T.LINK) return "link";
  if (type & T.NORMAL) return "normal";
  return "effect";
}

export function typeLine(type: number, attribute = 0): string {
  if (type & T.SPELL) {
    const sub = type & T.QUICK ? "Rapida" : type & T.CONT ? "Continua" : type & T.EQUIP ? "Equipaggiamento" : type & T.FIELD ? "Terreno" : type & T.RITUAL ? "Rituale" : "Normale";
    return `Carta Magia ${sub}`;
  }
  if (type & T.TRAP) return `Carta Trappola ${type & T.CONT ? "Continua" : type & T.COUNTER ? "Contro" : "Normale"}`;
  const tags = [
    type & T.FUSION && "Fusione", type & T.RITUAL && "Rituale", type & T.SYNCHRO && "Synchro", type & T.XYZ && "Xyz",
    type & T.LINK && "Link", type & T.FLIP && "Scoprimento", type & T.SPIRIT && "Spirito", type & T.TOON && "Toon",
    type & T.UNION && "Unione", type & T.GEMINI && "Gemello", type & T.TUNER && "Tuner",
    type & T.NORMAL ? "Normale" : type & T.TOKEN ? "Token" : "Effetto",
  ].filter(Boolean);
  return `Mostro ${tags.join(" / ")}${ATTR[attribute] ? ` · ${ATTR[attribute]}` : ""}`;
}

export function isFaceDown(pos?: number) { return pos !== undefined && (pos & 0xa) !== 0; }
export function isDefense(pos?: number) { return pos !== undefined && (pos & 0xc) !== 0; }

const BASE = import.meta.env.BASE_URL;
export function imageUrl(code: number, data: LoadedPhase, big = false) {
  const id = data.images[code] ?? data.cards[code]?.alias ?? code;
  return `${BASE}cards/${big ? "" : "small/"}${id}.jpg`;
}

/** Retro delle carte (scaricato con le immagini); se manca resta il retro disegnato in CSS. */
function backImg(): HTMLElement {
  const img = document.createElement("img");
  img.className = "back-img";
  img.src = `${BASE}cards/back.jpg`;
  img.alt = "";
  img.draggable = false;
  img.onerror = () => { const e = document.createElement("div"); e.className = "emblem"; img.replaceWith(e); };
  return img;
}

/** Crea l'elemento DOM di una carta. `hidden` = coperta e non visibile a chi guarda.
 *  `stats` = mostra ATK/DEF attuali sopra l'immagine (mostri sul terreno). */
export function cardEl(info: CardInfo | null, data: LoadedPhase, hidden = false, stats = false): HTMLElement {
  const el = document.createElement("div");
  el.className = "card";
  if (!info) { el.classList.add("empty"); return el; }
  const row = data.cards[info.code];
  const faceDown = isFaceDown(info.position);
  if (isDefense(info.position)) el.classList.add("defense");
  if (hidden || !row) { el.classList.add("back"); el.append(backImg()); return el; }
  if (faceDown) el.classList.add("facedown-own");
  el.dataset.code = String(info.code); // per lo zoom col dito (tenere premuto)
  const type = info.type ?? row.type;
  const isMonster = (type & T.MONSTER) !== 0;
  el.classList.add("img", frameClass(type));
  const img = document.createElement("img");
  img.src = imageUrl(info.code, data);
  img.alt = cleanName(row.name);
  img.draggable = false;
  img.onerror = () => console.error(`immagine mancante per ${info.code} ${row.name}`);
  el.append(img);
  // nostra carta coperta: si vede cosa e', ma col retro nell'angolo e la scritta "coperta"
  if (faceDown) {
    const mark = document.createElement("div");
    mark.className = "fd-mark";
    mark.append(backImg());
    el.append(mark);
  }
  if (stats && isMonster && !faceDown) {
    const atk = info.attack ?? row.attack, def = info.defense ?? row.defense;
    const b = document.createElement("div");
    b.className = "stat-badge" + (atk !== row.attack ? (atk > row.attack ? " up" : " down") : "");
    b.textContent = `${fmt(atk)} / ${fmt(def)}`;
    el.append(b);
  }
  return el;
}

function fmt(n: number) { return n < 0 ? "?" : String(n); }

/** Nome da mostrare: senza i suffissi tecnici del database (GOAT, Pre-Errata). */
export function cleanName(name: string) {
  return name.replace(/\s*\((GOAT|Pre-Errata)\)$/i, "");
}

export function escapeHtml(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}

export function cardDetailHtml(code: number, data: LoadedPhase, extra?: CardInfo): string {
  const row = data.cards[code];
  if (!row) return "";
  const desc = data.pool[code]?.desc ?? "";
  const isMonster = (row.type & T.MONSTER) !== 0;
  const atk = extra?.attack ?? row.attack, def = extra?.defense ?? row.defense;
  const limit = data.pool[code]?.limit;
  const limitTxt = limit === 1 ? " · Limitata" : limit === 2 ? " · Semi-Limitata" : "";
  const preErrata = /\((GOAT|Pre-Errata)\)$/i.test(row.name) ? " · testo pre-errata" : "";
  return `<img class="detail-img" src="${imageUrl(code, data, true)}" alt="">
    <h3>${escapeHtml(cleanName(row.name))}</h3>
    <div class="tl">${typeLine(row.type, row.attribute)}${isMonster && row.level ? ` · Liv. ${row.level}` : ""}${limitTxt}${preErrata}</div>
    ${isMonster ? `<div class="atkdef">ATK ${fmt(atk)} / DEF ${fmt(def)}</div>` : ""}
    <p>${escapeHtml(desc).replace(/\n/g, "<br>")}</p>`;
}

/**
 * Touch (telefono/tablet): tenendo premuta una carta per mezzo secondo si apre la carta ingrandita col testo.
 * Sul PC non cambia nulla (il dettaglio compare passando col mouse).
 */
export function enableTouchZoom(data: LoadedPhase) {
  let timer = 0, fired = false, startX = 0, startY = 0;
  const close = () => document.querySelector(".zoom")?.remove();
  document.addEventListener("pointerdown", (ev) => {
    if (ev.pointerType === "mouse") return;
    const card = (ev.target as HTMLElement).closest?.(".card[data-code]") as HTMLElement | null;
    fired = false;
    if (!card) return;
    startX = ev.clientX; startY = ev.clientY;
    timer = window.setTimeout(() => {
      fired = true;
      close();
      const code = Number(card.dataset.code);
      const z = document.createElement("div");
      z.className = "zoom";
      z.innerHTML = `<div class="zoom-box"><div class="zoom-text">${cardDetailHtml(code, data)}</div><button class="ghost">Chiudi</button></div>`;
      z.onclick = close;
      document.body.append(z);
      navigator.vibrate?.(15);
    }, 450);
  }, { passive: true });
  const cancel = () => clearTimeout(timer);
  document.addEventListener("pointerup", cancel, { passive: true });
  document.addEventListener("pointercancel", cancel, { passive: true });
  document.addEventListener("pointermove", (ev) => { if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > 12) cancel(); }, { passive: true });
  // dopo una pressione lunga il "click" non deve anche aprire il menu della carta
  document.addEventListener("click", (ev) => { if (fired) { fired = false; ev.stopPropagation(); ev.preventDefault(); } }, true);
  document.addEventListener("contextmenu", (ev) => { if ((ev.target as HTMLElement).closest?.(".card")) ev.preventDefault(); });
}
