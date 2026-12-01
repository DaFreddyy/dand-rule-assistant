export type Sprache = "de" | "en";

export type Kategorie =
  | "zustand"
  | "aktion"
  | "mechanik"
  | "zauber"
  | "ausruestung"
  | "magisch"
  | "waffenmeisterschaft"
  | "kreatur"
  | "klasse"
  | "herkunft"
  | "talent"
  | "sonstiges";

export interface MechanikZeile {
  betrifft: string;
  effekt: string;
  bedingung?: string;
}

export interface Quelle {
  typ: "srd" | "custom";
  werk?: string;
  version?: string;
  abschnitt?: string;
  seite?: number;
  lizenz?: string;
  autor?: string;
}

/** Ein Regeleintrag in einer Sprache (entspricht schema/rule.schema.json). */
export interface Regel {
  id: string;
  titel: string;
  kategorie: Kategorie;
  unterkategorie?: string;
  aliase?: string[];
  tags?: string[];
  kurzfassung: string[];
  mechanik?: MechanikZeile[];
  beispiele?: string[];
  details?: string;
  verweise?: string[];
  ueberschreibt?: string;
  ueberschreibModus?: "ersetzt" | "ergaenzt";
  daten?: Record<string, unknown>;
  quelle: Quelle;
  geaendert?: string;
  /** nur zur Laufzeit: Hausregel liegt nur in dieser anderen Sprache vor */
  fallbackSprache?: Sprache;
}

export interface RegelDatei {
  schemaVersion: string;
  quelle: string;
  sprache: Sprache;
  eintraege: Regel[];
}
