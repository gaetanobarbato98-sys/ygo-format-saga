/**
 * Scarica le immagini delle carte necessarie a una fase da YGOPRODeck (una volta sola, con pausa
 * tra le richieste, come chiede la loro guida: niente link diretti dal gioco).
 *
 *   npx tsx tools/fetch-images.ts goat            # scarica cio' che manca
 *   npx tsx tools/fetch-images.ts goat --check    # verifica soltanto (esce con errore se manca qualcosa)
 *
 * Output (non versionato): public/cards/<id>.jpg (grande), public/cards/small/<id>.jpg (piccola)
 *                          public/cards/manifest.json  { codice_carta: id_immagine }
 * Le carte con ID speciali (versioni GOAT / pre-errata) usano l'immagine della carta originale (alias).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";

const phaseId = process.argv[2] ?? "goat";
const checkOnly = process.argv.includes("--check");
const delayMs = Number(process.argv[process.argv.indexOf("--delay") + 1]) || 150;
const pub = resolve(import.meta.dirname, "../public");
const dataDir = join(pub, "data", phaseId);
const outDir = join(pub, "cards");
mkdirSync(join(outDir, "small"), { recursive: true });

const cards = JSON.parse(readFileSync(join(dataDir, "cards.json"), "utf-8"));
const scripts: Record<string, string> = JSON.parse(readFileSync(join(dataDir, "scripts.json"), "utf-8"));
const packs = JSON.parse(readFileSync(join(dataDir, "packs.json"), "utf-8"));

// Solo le carte che possono comparire a schermo: quelle delle bustine, dei mazzi avversari
// (mazzi di riferimento) e i token che queste carte creano. Il card pool legale completo
// serve solo per i controlli di legalita', non ha bisogno di immagini.
const needed = new Set<number>();
for (const p of packs.packs) for (const c of p.cards) needed.add(c.code);
const refDir = join(pub, "decks", phaseId, "ref");
if (existsSync(refDir)) for (const f of readdirSync(refDir).filter((f) => f.endsWith(".ydk")))
  for (const line of readFileSync(join(refDir, f), "utf-8").split(/\r?\n/)) if (/^\d+$/.test(line.trim())) needed.add(Number(line.trim()));
const TOKEN = 0x4000;
for (const code of [...needed]) {
  // molti script creano i token con un codice calcolato (es. id+1 per Ojama Trio)
  for (let d = 1; d <= 4; d++) if (cards[code + d] && cards[code + d].type & TOKEN) needed.add(code + d);
  const src = scripts[`c${code}.lua`];
  if (!src) continue;
  for (const m of src.matchAll(/\b(\d{5,9})\b/g)) {
    const c = Number(m[1]);
    if (cards[c] && cards[c].type & TOKEN) needed.add(c);
  }
}
const imageId = (code: number) => {
  let c = code, hops = 0;
  while (cards[c]?.alias && hops++ < 3) c = cards[c].alias;
  return c;
};
// retro delle carte: preso dalla grafica di YGOPro inclusa in ProjectIgnis/Distribution (gia' scaricata in vendor/)
const backFile = join(outDir, "back.jpg");
if (!existsSync(backFile) && !checkOnly) {
  const dist = resolve(import.meta.dirname, "../../vendor/Distribution");
  for (const src of ["skin/YGOPro Percy/textures/cover.jpg", "textures/cover.png"]) {
    try {
      const buf = execFileSync("git", ["-C", dist, "show", `HEAD:${src}`], { maxBuffer: 20 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
      if (buf.length > 1000) { writeFileSync(backFile, buf); console.log(`Retro delle carte: ${src}`); break; }
    } catch { /* si prova il successivo; senza retro il gioco usa quello disegnato */ }
  }
}
const manifest: Record<number, number> = {};
for (const c of needed) manifest[c] = imageId(c);
const ids = [...new Set(Object.values(manifest))];
const missing = ids.filter((id) => !existsSync(join(outDir, `${id}.jpg`)) || !existsSync(join(outDir, "small", `${id}.jpg`)));
writeFileSync(join(outDir, "manifest.json"), JSON.stringify(manifest));
console.log(`${phaseId}: ${needed.size} carte, ${ids.length} immagini diverse, mancanti ${missing.length}`);

if (checkOnly) {
  if (missing.length) {
    console.error(`Immagini mancanti (${missing.length}): ${missing.slice(0, 30).map((id) => `${id} ${cards[id]?.name ?? ""}`).join(", ")}${missing.length > 30 ? "…" : ""}`);
    console.error(`Lancia: npx tsx tools/fetch-images.ts ${phaseId}`);
    process.exit(1);
  }
  process.exit(0);
}

if (!missing.length) process.exit(0);

// indirizzi ufficiali delle immagini presi dall'API (una sola chiamata, salvata in cache)
const apiCache = join(outDir, "ygoprodeck-cardinfo.json");
if (!existsSync(apiCache)) {
  console.log("Scarico l'elenco carte da YGOPRODeck (una volta)…");
  const res = await fetch("https://db.ygoprodeck.com/api/v7/cardinfo.php");
  if (!res.ok) throw new Error(`API YGOPRODeck: HTTP ${res.status}`);
  writeFileSync(apiCache, await res.text());
}
const api = JSON.parse(readFileSync(apiCache, "utf-8")).data as { id: number; card_images: { id: number; image_url: string; image_url_small: string }[] }[];
const urls = new Map<number, { big: string; small: string }>();
for (const card of api) for (const img of card.card_images) urls.set(img.id, { big: img.image_url, small: img.image_url_small });

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function download(url: string, file: string) {
  for (let attempt = 1; attempt <= 4; attempt++) {
    const res = await fetch(url);
    if (res.ok) { writeFileSync(file, Buffer.from(await res.arrayBuffer())); return true; }
    if (res.status === 404) return false;
    await sleep(1000 * attempt * attempt); // rallenta se il server protesta
  }
  return false;
}

let done = 0;
const failed: number[] = [];
for (const id of missing) {
  const u = urls.get(id);
  if (!u) { failed.push(id); continue; }
  const okBig = existsSync(join(outDir, `${id}.jpg`)) || await download(u.big, join(outDir, `${id}.jpg`));
  await sleep(delayMs);
  const okSmall = existsSync(join(outDir, "small", `${id}.jpg`)) || await download(u.small, join(outDir, "small", `${id}.jpg`));
  await sleep(delayMs);
  if (!okBig || !okSmall) failed.push(id);
  if (++done % 50 === 0) console.log(`  ${done}/${missing.length}`);
}
console.log(`Scaricate ${done - failed.length} immagini.`);
if (failed.length) {
  console.error(`Non trovate su YGOPRODeck (${failed.length}): ${failed.map((id) => `${id} ${cards[id]?.name ?? ""}`).join(", ")}`);
  process.exit(1);
}
