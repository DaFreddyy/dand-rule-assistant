import de from "../../i18n/de.json";
import en from "../../i18n/en.json";
import type { Sprache } from "./types";

export type { Sprache };

const texte: Record<Sprache, Record<string, string>> = { de, en };

/** Liefert den UI-Text für einen Schlüssel; fällt auf DE und dann auf den Schlüssel zurück. */
export function t(sprache: Sprache, schluessel: string): string {
  return texte[sprache][schluessel] ?? texte.de[schluessel] ?? schluessel;
}
