/**
 * Converte liste in testo ("3 Nome Carta" sotto #main/#extra/#side) in .ydk,
 * cercando i nomi nel card pool della fase. Segnala i nomi non trovati.
 *   npx tsx tools/txt2ydk.ts edison ../decks/edison/ref
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const [phaseId, dir] = process.argv.slice(2);
const dataDir = resolve(import.meta.dirname, "../public/data", phaseId);
const pool = JSON.parse(readFileSync(join(dataDir, "pool.json"), "utf-8")).pool as Record<string, unknown>;
const cards = JSON.parse(readFileSync(join(dataDir, "cards.json"), "utf-8")) as Record<string, { name: string; alias: number }>;
const norm = (n: string) => n.toLowerCase().replace(/\s*\((goat|pre-errata)\)$/i, "").replace(/[‘’]/g, "'").trim();
const byName = new Map<string, number>();
// prima le carte del pool (codice "vero" della fase), poi le altre solo per i messaggi d'errore
for (const code of Object.keys(pool)) {
  const c = cards[code];
  const k = norm(c.name);
  if (!byName.has(k) || cards[byName.get(k)!].alias) byName.set(k, Number(code));
}
let missing = 0;
for (const f of readdirSync(dir).filter((f) => f.endsWith(".txt")).sort()) {
  const out: string[] = ["#created by ygo-format-saga txt2ydk"];
  for (const raw of readFileSync(join(dir, f), "utf-8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("//")) continue;
    if (line.startsWith("#")) { out.push(line === "#side" ? "!side" : line); continue; }
    const m = line.match(/^(\d+)\s+(.+)$/);
    if (!m) { console.log(`${f}: riga non capita: ${line}`); missing++; continue; }
    const code = byName.get(norm(m[2]));
    if (code === undefined) { console.log(`${f}: non nel card pool di ${phaseId}: ${m[2]}`); missing++; continue; }
    for (let i = 0; i < Number(m[1]); i++) out.push(String(code));
  }
  writeFileSync(join(dir, f.replace(/\.txt$/, ".ydk")), out.join("\n") + "\n");
}
process.exit(missing ? 1 : 0);
