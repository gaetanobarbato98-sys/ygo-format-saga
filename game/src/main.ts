import "@fontsource/cinzel/700.css"; // carattere del tavolo (incluso nel gioco: funziona anche offline)
import createCore from "ocgcore-wasm";
import { loadPhase, MissingImagesError } from "./engine/data";
import { enableTouchZoom } from "./ui/cards";
import { parseYdk } from "./engine/deck";
import type { Deck } from "./engine/types";
import { GameApp } from "./ui/app";
import "./ui/style.css";

const app = document.querySelector<HTMLDivElement>("#app")!;
const BASE = import.meta.env.BASE_URL;
const json = (p: string) => fetch(`${BASE}${p}`).then((r) => { if (!r.ok) throw new Error(`${p}: ${r.status}`); return r.json(); });

async function main() {
  app.innerHTML = `<div class="loading">Caricamento del motore e delle carte…</div>`;
  const phase = "goat";
  const [core, data, packs, campaign, characters] = await Promise.all([
    createCore({ sync: true }), loadPhase(phase), json(`data/${phase}/packs.json`),
    json(`campaign/${phase}.json`), json(`campaign/${phase}.characters.json`),
  ]);
  const refNames = new Set<string>();
  for (const ch of Object.values(characters) as any[]) {
    if (ch?.deck?.ref) refNames.add(ch.deck.ref);
    if (ch?.deck?.prefer) refNames.add(ch.deck.prefer);
  }
  const refs: Record<string, Deck> = {};
  await Promise.all([...refNames].map(async (n) => {
    refs[n] = parseYdk(await (await fetch(`${BASE}decks/${phase}/ref/${n}.ydk`)).text(), n);
  }));
  enableTouchZoom(data);
  const game = new GameApp(app, { core, data, packs, campaign, characters, refs });
  if (location.hash.includes("debug")) (window as any).__game = game; // solo per i test automatici
}

main().catch((e) => {
  console.error(e);
  app.innerHTML = e instanceof MissingImagesError
    ? `<div class="loading"><div><h2>Mancano le immagini delle carte</h2><p>Esegui <code>npm run images</code> nella cartella <code>game</code> e ricarica la pagina.</p></div></div>`
    : `<pre class="err">${e?.stack ?? e}</pre>`;
});
