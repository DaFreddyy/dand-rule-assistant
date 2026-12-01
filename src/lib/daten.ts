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
  /** SRD-ID → Hausregeln, die sie ergänzen oder ersetzen */
  hausregelnZu: Map<string, Regel[]>;
}

export type Hausregeln = Record<Sprache, Regel[]>;
const KEINE: Hausregeln = { de: [], en: [] };

function srdDerSprache(sprache: Sprache): Regel[] {
  return Object.values(dateien)
    .filter((d) => d.sprache === sprache)
    .flatMap((d) => d.eintraege);
}

/** Hausregeln einer Sprache + die nur in der anderen Sprache vorhandenen (als Fallback markiert). */
function hausregelnFuer(sprache: Sprache, haus: Hausregeln): Regel[] {
  const andere: Sprache = sprache === "de" ? "en" : "de";
  const eigene = new Set(haus[sprache].map((r) => r.id));
  return [
    ...haus[sprache],
    ...haus[andere]
      .filter((r) => !eigene.has(r.id))
      .map((r) => ({ ...r, fallbackSprache: andere })),
  ];
}

/** Baut die Regelwerke beider Sprachen inkl. Hausregeln und sprachübergreifender Titel. */
export function ladeRegelwerke(
  haus: Hausregeln = KEINE,
): Record<Sprache, Regelwerk> {
  const liste = {
    de: [...srdDerSprache("de"), ...hausregelnFuer("de", haus)],
    en: [...srdDerSprache("en"), ...hausregelnFuer("en", haus)],
  };
  const titel = (l: Regel[]) =>
    new Map(l.filter((r) => !r.fallbackSprache).map((r) => [r.id, r.titel]));
  const titelDe = titel(liste.de);
  const titelEn = titel(liste.en);

  const werk = (
    sprache: Sprache,
    regeln: Regel[],
    fremd: Map<string, string>,
  ): Regelwerk => {
    const hausregelnZu = new Map<string, Regel[]>();
    for (const r of regeln) {
      if (r.ueberschreibt)
        hausregelnZu.set(r.ueberschreibt, [
          ...(hausregelnZu.get(r.ueberschreibt) ?? []),
          r,
        ]);
    }
    return {
      sprache,
      regeln: new Map(regeln.map((r) => [r.id, r])),
      suche: new RegelSuche(sprache, regeln, fremd, SYNONYME[sprache]),
      hausregelnZu,
    };
  };
  return {
    de: werk("de", liste.de, titelEn),
    en: werk("en", liste.en, titelDe),
  };
}
