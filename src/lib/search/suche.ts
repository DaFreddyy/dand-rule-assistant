import MiniSearch, { type Query, type SearchResult } from "minisearch";
import type { Kategorie, Regel, Sprache } from "$lib/types";
import { normalisiere, titelSuffixe, tokenisiere } from "./normalisierung";

/** Kategorie-Präfixe in der Eingabe, z. B. „z: verg“ oder „c: pois“. */
const PRAEFIXE: Record<Sprache, Record<string, Kategorie | "haus">> = {
  de: {
    z: "zustand",
    a: "aktion",
    m: "mechanik",
    zb: "zauber",
    r: "ausruestung",
    mg: "magisch",
    w: "waffenmeisterschaft",
    k: "kreatur",
    kl: "klasse",
    he: "herkunft",
    t: "talent",
    h: "haus",
  },
  en: {
    c: "zustand",
    a: "aktion",
    m: "mechanik",
    s: "zauber",
    e: "ausruestung",
    mi: "magisch",
    w: "waffenmeisterschaft",
    cr: "kreatur",
    cl: "klasse",
    o: "herkunft",
    f: "talent",
    h: "haus",
  },
};

export type Filter = Kategorie | "haus" | null;

/** Nur hier wird der komplette Fließtext indiziert; sonst Titel, Kurzfassung und Werte (spart ~⅔ Aufbauzeit). */
const VOLLTEXT_KATEGORIEN = new Set<string>([
  "zustand",
  "aktion",
  "mechanik",
  "waffenmeisterschaft",
  "sonstiges",
]);
/** Charakteroptionen werden am Tisch seltener gesucht als Regeln und Gegenstände – leicht zurückstufen. */
const KATEGORIE_GEWICHT: Record<string, number> = {
  klasse: 0.5,
  herkunft: 0.8,
  talent: 0.8,
};
/** Zauberlisten und Klassen-Übersichten wiederholen nur Namen anderer Karten – Werte nicht indizieren. */
const SAMMELKARTE = /^srd521:(class|spell-list)\//;
const KOPF_FELDER = ["titel", "aliase", "fremdtitel", "tags", "titelTeile"];
const TEXT_FELDER = ["kurzfassung", "details"];

export interface Treffer {
  id: string;
  titel: string;
  kategorie: Kategorie;
  unterkategorie?: string;
  haus: boolean;
  /** Zauber: Konzentration / Ritual */
  konzentration?: boolean;
  ritual?: boolean;
  score: number;
  /** normalisierte Suchbegriffe, die getroffen haben (für Hervorhebung) */
  begriffe: string[];
}

interface Dokument {
  id: string;
  titel: string;
  aliase: string;
  fremdtitel: string;
  tags: string;
  kurzfassung: string;
  details: string;
  titelTeile: string;
  kategorie: Kategorie;
  unterkategorie?: string;
  haus: boolean;
  konzentration?: boolean;
  ritual?: boolean;
}

export interface SuchOptionen {
  filter?: Filter;
  limit?: number;
  /** IDs, die leicht bevorzugt werden (z. B. gepinnte Regeln der aktiven Szene) */
  bevorzugt?: Set<string>;
}

export class RegelSuche {
  private _index: MiniSearch<Dokument> | null = null;
  private titelNorm = new Map<string, string>();
  private gewicht = new Map<string, number>();

  constructor(
    readonly sprache: Sprache,
    private regeln: Regel[],
    /** Titel derselben IDs in der anderen Sprache (für sprachübergreifende Suche) */
    private fremdtitel: Map<string, string> = new Map(),
    private synonyme: Record<string, string[]> = {},
  ) {}

  /** Baut den Index beim ersten Gebrauch (oder vorab per `vorbereiten()` im Leerlauf). */
  private get index(): MiniSearch<Dokument> {
    if (this._index) return this._index;
    const proc = (t: string) => normalisiere(t, this.sprache);
    const index = new MiniSearch<Dokument>({
      fields: [
        "titel",
        "aliase",
        "fremdtitel",
        "tags",
        "kurzfassung",
        "details",
        "titelTeile",
      ],
      storeFields: [
        "titel",
        "kategorie",
        "unterkategorie",
        "haus",
        "konzentration",
        "ritual",
      ],
      tokenize: tokenisiere,
      processTerm: proc,
      searchOptions: { processTerm: proc },
    });
    index.addAll(
      this.regeln.map((r) => {
        this.titelNorm.set(r.id, this.normText(r.titel));
        if (KATEGORIE_GEWICHT[r.kategorie])
          this.gewicht.set(r.id, KATEGORIE_GEWICHT[r.kategorie]);
        return {
          id: r.id,
          titel: r.titel,
          aliase: (r.aliase ?? []).join(" · "),
          fremdtitel: this.fremdtitel.get(r.id) ?? "",
          tags: (r.tags ?? []).join(" "),
          kurzfassung: r.kurzfassung.join(" "),
          // Werteblöcke von Kreaturen (Zahlenkolonnen) würden jede Suche verwässern
          details: VOLLTEXT_KATEGORIEN.has(r.kategorie)
            ? (r.details ?? "")
            : SAMMELKARTE.test(r.id)
              ? ""
              : (r.mechanik ?? []).map((m) => m.effekt).join(" "),
          titelTeile: titelSuffixe(r.titel).join(" "),
          kategorie: r.kategorie,
          unterkategorie: r.unterkategorie,
          haus: r.quelle.typ === "custom",
          konzentration: r.daten?.konzentration === true,
          ritual: r.daten?.ritual === true,
        };
      }),
    );
    this._index = index;
    return index;
  }

  /** Index jetzt aufbauen (z. B. im Leerlauf), damit die erste Suche sofort antwortet. */
  vorbereiten(): void {
    void this.index;
  }

  get anzahl(): number {
    return this.index.documentCount;
  }

  private normText(text: string): string {
    return tokenisiere(text)
      .map((w) => normalisiere(w, this.sprache, false))
      .join(" ");
  }

  /** Trennt ein Kategorie-Präfix („z: verg“) von der eigentlichen Suche. */
  zerlegeEingabe(eingabe: string): { text: string; filter: Filter } {
    const m = eingabe.match(/^\s*([a-z]{1,2}):\s*(.*)$/i);
    const kat = m ? PRAEFIXE[this.sprache][m[1].toLowerCase()] : undefined;
    return kat ? { text: m![2], filter: kat } : { text: eingabe, filter: null };
  }

  suche(eingabe: string, optionen: SuchOptionen = {}): Treffer[] {
    const { text, filter: praefixFilter } = this.zerlegeEingabe(eingabe);
    const filter = praefixFilter ?? optionen.filter ?? null;
    const limit = optionen.limit ?? 50;
    const woerter = tokenisiere(text);

    // Leere Suche mit Filter: alle Einträge der Kategorie alphabetisch
    if (woerter.length === 0) {
      if (!filter) return [];
      return this.alle()
        .filter((t) => passt(t, filter))
        .sort((a, b) => a.titel.localeCompare(b.titel, this.sprache))
        .slice(0, limit);
    }

    // Kopf-Felder: Präfix + Fuzzy (Tippfehler im Titel sind häufig und billig zu prüfen).
    // Text-Felder: exakt bzw. Präfix ab 5 Zeichen, kein Fuzzy (teuer, kaum Nutzen).
    const begriff = (wort: string): Query => ({
      combineWith: "OR",
      queries: [
        {
          queries: [wort],
          fields: KOPF_FELDER,
          prefix: true,
          fuzzy: wort.length >= 4 ? 0.2 : false,
        },
        {
          queries: [wort],
          fields: TEXT_FELDER,
          prefix: wort.length >= 5,
          fuzzy: false,
        },
      ],
    });
    const teilQuery = (wort: string): Query => {
      const n = normalisiere(wort, this.sprache, false) ?? wort.toLowerCase();
      const alternativen = this.synonyme[n];
      return alternativen
        ? { combineWith: "OR", queries: [wort, ...alternativen].map(begriff) }
        : begriff(wort);
    };
    const anfrageNorm = this.normText(text);
    const bevorzugt = optionen.bevorzugt;

    const ausfuehren = (combineWith: "AND" | "OR") =>
      this.index.search(
        { combineWith, queries: woerter.map(teilQuery) },
        {
          maxFuzzy: 2,
          weights: { fuzzy: 0.45, prefix: 0.75 },
          boost: {
            titel: 5,
            aliase: 4,
            fremdtitel: 3,
            tags: 2,
            kurzfassung: 1.5,
            details: 1,
            titelTeile: 0.5,
          },
          filter: filter
            ? (r) => passt(r as unknown as Treffer, filter)
            : undefined,
          boostDocument: (id) => {
            let faktor = 1;
            const titel = this.titelNorm.get(id as string) ?? "";
            // exakter Titel zählt voll, sonst Charakteroptionen leicht zurückstufen
            if (titel === anfrageNorm) faktor *= 3;
            else if (titel.startsWith(anfrageNorm))
              faktor *= 1.5 * (this.gewicht.get(id as string) ?? 1);
            else faktor *= this.gewicht.get(id as string) ?? 1;
            if (bevorzugt?.has(id as string)) faktor *= 1.3;
            return faktor;
          },
        },
      );

    let ergebnisse: SearchResult[] = ausfuehren("AND");
    if (ergebnisse.length === 0 && woerter.length > 1)
      ergebnisse = ausfuehren("OR");

    return ergebnisse.slice(0, limit).map((r) => ({
      id: r.id as string,
      titel: r.titel as string,
      kategorie: r.kategorie as Kategorie,
      unterkategorie: r.unterkategorie as string | undefined,
      haus: r.haus as boolean,
      konzentration: r.konzentration as boolean,
      ritual: r.ritual as boolean,
      score: r.score,
      begriffe: r.terms,
    }));
  }

  private alle(): Treffer[] {
    // MiniSearch hat keine „alle Dokumente“-API → Wildcard-Suche
    return this.index.search(MiniSearch.wildcard).map((r) => ({
      id: r.id as string,
      titel: r.titel as string,
      kategorie: r.kategorie as Kategorie,
      unterkategorie: r.unterkategorie as string | undefined,
      haus: r.haus as boolean,
      score: 0,
      begriffe: [],
    }));
  }
}

function passt(
  t: Pick<Treffer, "kategorie" | "haus">,
  filter: Filter,
): boolean {
  if (!filter) return true;
  return filter === "haus" ? t.haus : t.kategorie === filter;
}
