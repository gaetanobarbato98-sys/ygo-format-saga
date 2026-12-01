/** Parser dei file .lflist.conf (formato EDOPro). */
export interface Lflist {
  whitelist: boolean;
  limits: Record<number, number>;
}

export function parseLflist(text: string, section: string): Lflist | null {
  let inside = false;
  let found = false;
  const out: Lflist = { whitelist: false, limits: {} };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("!")) {
      inside = line.slice(1).trim() === section;
      found ||= inside;
      continue;
    }
    if (!inside || !line || line.startsWith("#")) continue;
    if (line.startsWith("$whitelist")) { out.whitelist = true; continue; }
    const m = line.match(/^(\d+)\s+(-?\d+)/);
    if (m) out.limits[Number(m[1])] = Number(m[2]);
  }
  return found ? out : null;
}
