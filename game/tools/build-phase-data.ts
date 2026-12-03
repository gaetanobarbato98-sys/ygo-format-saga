/**
 * Prepara i dati di una fase per il gioco (browser e Node):
 *   public/data/<fase>/cards.json   dati di tutte le carte (servono anche token ecc.)
 *   public/data/<fase>/pool.json    card pool della fase con limiti della banlist + testi
 *   public/data/<fase>/scripts.json script Lua necessari (base + carte del pool)
 *
 * Uso: npx tsx tools/build-phase-data.ts goat
 */
import { DatabaseSync } from "node:sqlite";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseLflist } from "../src/engine/lflist.ts";
import type { CardRow, PhaseConfig, PoolEntry } from "../src/engine/types.ts";

const ROOT = resolve(import.meta.dirname, "../..");
const VENDOR = join(ROOT, "vendor");
const phaseId = process.argv[2] ?? "goat";
const phase: PhaseConfig = JSON.parse(readFileSync(join(ROOT, "data/phases", `${phaseId}.json`), "utf-8"));

// --- carte -----------------------------------------------------------------
const cards: Record<number, CardRow> = {};
const texts: Record<number, { name: string; desc: string; strs: string[] }> = {};
for (const dbPath of phase.databases) {
  const db = new DatabaseSync(join(VENDOR, dbPath), { readOnly: true });
  const stmt = db.prepare(
    "select d.id, d.alias, d.setcode, d.type, d.atk, d.def, d.level, d.race, d.attribute, t.name, t.desc, " +
      Array.from({ length: 16 }, (_, i) => `t.str${i + 1}`).join(", ") + " " +
      "from datas d left join texts t on t.id = d.id",
  );
  stmt.setReadBigInts(true); // setcode e race possono superare 2^53
  for (const b of stmt.all() as any[]) {
    const r = { ...b, id: Number(b.id), alias: Number(b.alias), atk: Number(b.atk), def: Number(b.def) };
    if (cards[r.id]) continue; // il primo database in lista ha la precedenza (es. versioni GOAT)
    const setcode = BigInt(r.setcode);
    const setcodes = [0, 1, 2, 3].map((i) => Number((setcode >> BigInt(16 * i)) & 0xffffn)).filter((s) => s);
    const level = Number(r.level);
    const isLink = (Number(r.type) & 0x4000000) !== 0;
    cards[r.id] = {
      code: r.id, alias: r.alias, setcodes, type: Number(r.type),
      level: level & 0xff, lscale: (level >>> 24) & 0xff, rscale: (level >>> 16) & 0xff,
      attribute: Number(r.attribute), race: String(r.race),
      attack: r.atk, defense: isLink ? 0 : r.def, link_marker: isLink ? r.def : 0,
      name: r.name ?? String(r.id),
    };
    const strs = Array.from({ length: 16 }, (_, i) => (b[`str${i + 1}`] as string) ?? "");
    while (strs.length && !strs[strs.length - 1]) strs.pop();
    texts[r.id] = { name: r.name ?? String(r.id), desc: r.desc ?? "", strs };
  }
  db.close();
}

// --- card pool e banlist -----------------------------------------------------
const lf = parseLflist(readFileSync(join(VENDOR, phase.lflist.file), "utf-8"), phase.lflist.section);
if (!lf) throw new Error(`sezione ${phase.lflist.section} non trovata`);
// pool_from_decks: il card pool giocabile e' solo l'insieme delle carte dei mazzi di riferimento
// (le uniche che escono dalle bustine o dalle Leggende); la whitelist completa resta solo come controllo.
let deckCodes: Set<number> | null = null;
if (phase.pool_from_decks) {
  deckCodes = new Set();
  const refDir = join(ROOT, "decks", phaseId, "ref");
  for (const f of readdirSync(refDir).filter((f) => f.endsWith(".ydk")))
    for (const l of readFileSync(join(refDir, f), "utf-8").split(/\r?\n/)) if (/^\d+$/.test(l.trim())) deckCodes.add(Number(l.trim()));
}
const pool: Record<number, PoolEntry> = {};
for (const [code, limit] of Object.entries(lf.limits)) {
  const c = cards[Number(code)];
  if (!c) { if (!deckCodes) console.warn(`carta ${code} della banlist non presente nei database`); continue; }
  if (deckCodes && !deckCodes.has(c.code)) continue;
  pool[c.code] = { code: c.code, limit, desc: texts[c.code]?.desc ?? "" };
}

// --- script ---------------------------------------------------------------
const scriptDirs = phase.script_dirs.map((d) => join(VENDOR, d));
const findScript = (name: string) => {
  for (const d of scriptDirs) { const p = join(d, name); if (existsSync(p)) return readFileSync(p, "utf-8"); }
  return null;
};
const scripts: Record<string, string> = {};
const queue: string[] = readdirSync(join(VENDOR, "CardScripts")).filter((f) => f.endsWith(".lua"));
for (const code of Object.keys(pool)) {
  queue.push(`c${code}.lua`);
  const alias = cards[Number(code)].alias;
  if (alias) queue.push(`c${alias}.lua`);
}
const missing: string[] = [];
while (queue.length) {
  const name = queue.pop()!;
  if (scripts[name] !== undefined) continue;
  const src = findScript(name);
  if (src === null) { missing.push(name); scripts[name] = ""; continue; }
  scripts[name] = src;
  // dipendenze: Duel.LoadScript("x.lua") e riferimenti a cXXXX in script condivisi
  for (const m of src.matchAll(/LoadScript\(\s*"([^"]+)"/g)) queue.push(m[1]);
}
for (const k of Object.keys(scripts)) if (scripts[k] === "") delete scripts[k];

// --- stringhe: di sistema (italiano sopra inglese) + stringhe degli effetti delle carte ---
const system: Record<number, string> = {};
for (const f of ["Distribution/config/strings.conf", "Distribution/config/languages/Italiano/strings.conf"]) {
  const p = join(VENDOR, f);
  if (!existsSync(p)) continue;
  for (const m of readFileSync(p, "utf-8").matchAll(/^!system (\d+) (.*)$/gm)) system[Number(m[1])] = m[2].trim();
}
const cardStrings: Record<number, string[]> = {};
for (const code of Object.keys(pool)) if (texts[Number(code)]?.strs.length) cardStrings[Number(code)] = texts[Number(code)].strs;

const out = join(ROOT, "game/public/data", phaseId);
mkdirSync(out, { recursive: true });
// con pool_from_decks si tengono solo i dati delle carte del pool, dei loro alias e di quelle citate dagli script (token ecc.)
let cardsOut = cards;
if (deckCodes) {
  const keep = new Set<number>();
  for (const code of Object.keys(pool)) { keep.add(Number(code)); if (cards[Number(code)].alias) keep.add(cards[Number(code)].alias); }
  for (const src of Object.values(scripts)) for (const m of src.matchAll(/\b(\d{4,9})\b/g)) if (cards[Number(m[1])]) keep.add(Number(m[1]));
  cardsOut = Object.fromEntries([...keep].map((c) => [c, cards[c]]));
  const unk = [...deckCodes].filter((c) => !pool[c]);
  if (unk.length) console.warn(`carte dei mazzi fuori dalla whitelist: ${unk.join(", ")}`);
}
writeFileSync(join(out, "cards.json"), JSON.stringify(cardsOut));
writeFileSync(join(out, "pool.json"), JSON.stringify({ phase, whitelist: lf.whitelist, pool }));
writeFileSync(join(out, "scripts.json"), JSON.stringify(scripts));
writeFileSync(join(out, "strings.json"), JSON.stringify({ system, cards: cardStrings }));
const size = (f: string) => (readFileSync(join(out, f)).length / 1e6).toFixed(1) + " MB";
console.log(`${phase.name}: ${Object.keys(cardsOut).length} carte, pool ${Object.keys(pool).length}, ` +
  `script ${Object.keys(scripts).length} (mancanti ${missing.filter((m) => m.startsWith("c")).length})`);
console.log(`  cards.json ${size("cards.json")}, pool.json ${size("pool.json")}, scripts.json ${size("scripts.json")}`);
