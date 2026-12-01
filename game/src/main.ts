import createCore from "ocgcore-wasm";
import { loadPhase, type LoadedPhase } from "./engine/data";
import { parseYdk, validateDeck } from "./engine/deck";
import type { Deck } from "./engine/types";
import { DuelScreen } from "./ui/game";
import "./ui/style.css";

const app = document.querySelector<HTMLDivElement>("#app")!;

async function main() {
  app.innerHTML = `<div class="loading">Caricamento del motore e delle carte…</div>`;
  const [core, data, index] = await Promise.all([
    createCore({ sync: true }),
    loadPhase("goat"),
    fetch(`${import.meta.env.BASE_URL}decks/index.json`).then((r) => r.json()),
  ]);
  const decks: Deck[] = await Promise.all(index.goat.map(async (d: { file: string; name: string }) =>
    parseYdk(await (await fetch(`${import.meta.env.BASE_URL}decks/goat/${d.file}`)).text(), d.name)));
  showMenu(core, data, decks);
}

function showMenu(core: Awaited<ReturnType<typeof createCore>>, data: LoadedPhase, decks: Deck[]) {
  const opts = decks.map((d, i) => `<option value="${i}">${d.name}</option>`).join("");
  app.innerHTML = `
    <div class="menu-screen">
      <h1>YGO Format Saga</h1>
      <p class="era">Capitolo 1 · ${data.phase.name}</p>
      <p class="sub">Prototipo M0: duello contro il bot di test, regole e banlist del 2005.</p>
      <label>Il tuo mazzo <select id="d0">${opts}</select></label>
      <label>Mazzo avversario <select id="d1">${opts}</select></label>
      <div id="err" class="err"></div>
      <button id="go">Inizia il duello</button>
    </div>`;
  (app.querySelector("#d1") as HTMLSelectElement).value = String(Math.min(1, decks.length - 1));
  app.querySelector<HTMLButtonElement>("#go")!.onclick = () => {
    const d0 = decks[Number((app.querySelector("#d0") as HTMLSelectElement).value)];
    const d1 = decks[Number((app.querySelector("#d1") as HTMLSelectElement).value)];
    const errors = [...validateDeck(d0, data), ...validateDeck(d1, data)];
    if (errors.length) { app.querySelector("#err")!.textContent = errors.join(" · "); return; }
    const seed = BigInt(Math.floor(Math.random() * 2 ** 31)) + 1n;
    new DuelScreen(app, core, data, [d0, d1], seed, () => showMenu(core, data, decks));
  };
}

main().catch((e) => { app.innerHTML = `<pre class="err">${e?.stack ?? e}</pre>`; console.error(e); });
