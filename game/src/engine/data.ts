/** Caricamento dei dati di fase nel browser + risoluzione dei testi degli effetti. */
import type { PhaseData } from "./types";

export interface Strings {
  system: Record<number, string>;
  cards: Record<number, string[]>;
}

export interface LoadedPhase extends PhaseData {
  strings: Strings;
  /** codice carta -> id dell'immagine (le versioni GOAT/pre-errata usano l'immagine originale) */
  images: Record<number, number>;
}

export class MissingImagesError extends Error {}

export async function loadPhase(id: string, base = import.meta.env.BASE_URL): Promise<LoadedPhase> {
  const get = async (f: string) => {
    const res = await fetch(`${base}data/${id}/${f}`);
    if (!res.ok) throw new Error(`impossibile caricare ${f}: ${res.status}`);
    return res.json();
  };
  const [pool, cards, scripts, strings] = await Promise.all([get("pool.json"), get("cards.json"), get("scripts.json"), get("strings.json")]);
  // le immagini delle carte sono obbligatorie: niente segnaposto per chi gioca
  const res = await fetch(`${base}cards/manifest.json`);
  if (!res.ok) throw new MissingImagesError("Immagini delle carte non trovate. Lancia: npm run images");
  const images = await res.json();
  return { phase: pool.phase, whitelist: pool.whitelist, pool: pool.pool, cards, scripts, strings, images };
}

/** Converte una "description" del core (codice<<20 | indice) nel testo leggibile. */
export function describe(desc: bigint | number, data: LoadedPhase, fallbackName?: string): string {
  const d = BigInt(desc);
  const code = Number(d >> 20n);
  const idx = Number(d & 0xfffffn);
  let text: string | undefined;
  if (code === 0) text = data.strings.system[idx];
  else text = data.strings.cards[code]?.[idx] || (data.cards[code] ? `Effetto di "${data.cards[code].name}"` : undefined);
  text ??= fallbackName ? `Effetto di "${fallbackName}"` : `opzione ${idx}`;
  return text.replace("%ls", fallbackName ?? "").trim();
}
