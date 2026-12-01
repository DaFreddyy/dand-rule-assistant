import type { Regel, RegelDatei, Sprache } from "./types";
import { RegelSuche } from "./search/suche";
import synonymeDe from "../../data/synonyme.de.json";
import synonymeEn from "../../data/synonyme.en.json";

// Alle mitgelieferten SRD-Dateien werden zur Build-Zeit eingebettet.
const dateien = import.meta.glob<RegelDatei>("../../data/srd/*/*.json", {
  eager: true,
  import: "default",
});

const SYNONYME: Record<Sprache, Record<string, string[]>> = {
  de: synonymeDe,
  en: synonymeEn,
};

export interface Regelwerk {
  sprache: Sprache;
  regeln: Map<string, Regel>;
  suche: RegelSuche;
}

function regelnDerSprache(sprache: Sprache): Regel[] {
  return Object.values(dateien)
    .filter((d) => d.sprache === sprache)
    .flatMap((d) => d.eintraege);
}

/** Baut die Regelwerke beider Sprachen inkl. sprachübergreifender Titel. */
export function ladeRegelwerke(): Record<Sprache, Regelwerk> {
  const roh = { de: regelnDerSprache("de"), en: regelnDerSprache("en") };
  const titel = (liste: Regel[]) => new Map(liste.map((r) => [r.id, r.titel]));
  const titelDe = titel(roh.de);
  const titelEn = titel(roh.en);
  return {
    de: {
      sprache: "de",
      regeln: new Map(roh.de.map((r) => [r.id, r])),
      suche: new RegelSuche("de", roh.de, titelEn, SYNONYME.de),
    },
    en: {
      sprache: "en",
      regeln: new Map(roh.en.map((r) => [r.id, r])),
      suche: new RegelSuche("en", roh.en, titelDe, SYNONYME.en),
    },
  };
}
