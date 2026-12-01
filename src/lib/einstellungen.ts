const SCHLUESSEL = "regel-assistent.einstellungen";

interface Einstellungen {
  sprache: "de" | "en";
  thema: "dunkel" | "hell";
  zoom: number;
  vordergrund: boolean;
}

function alle(): Partial<Einstellungen> {
  try {
    return JSON.parse(localStorage.getItem(SCHLUESSEL) ?? "{}");
  } catch {
    return {};
  }
}

/** Liest eine gespeicherte Einstellung (Fallback, wenn nichts oder Ungültiges gespeichert ist). */
export function lies<K extends keyof Einstellungen>(
  schluessel: K,
  standard: Einstellungen[K],
): Einstellungen[K] {
  const wert = alle()[schluessel];
  return wert !== undefined && typeof wert === typeof standard
    ? (wert as Einstellungen[K])
    : standard;
}

export function speichere(werte: Partial<Einstellungen>): void {
  try {
    localStorage.setItem(SCHLUESSEL, JSON.stringify({ ...alle(), ...werte }));
  } catch {
    /* Speicher nicht verfügbar – Einstellungen gelten nur für diese Sitzung */
  }
}
