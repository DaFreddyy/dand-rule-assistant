import type { Kategorie, Regel, RegelDatei, Sprache } from "./types";

export const KATEGORIEN: Kategorie[] = [
  "zustand",
  "aktion",
  "mechanik",
  "zauber",
  "ausruestung",
  "magisch",
  "waffenmeisterschaft",
  "kreatur",
  "klasse",
  "herkunft",
  "talent",
  "sonstiges",
];

/** ID-Typ je Kategorie – wie beim SRD englisch und sprachneutral. */
const ID_TYP: Record<Kategorie, string> = {
  zustand: "condition",
  aktion: "action",
  mechanik: "rule",
  zauber: "spell",
  ausruestung: "item",
  magisch: "magic",
  waffenmeisterschaft: "mastery",
  kreatur: "creature",
  klasse: "class",
  herkunft: "origin",
  talent: "feat",
  sonstiges: "rule",
};

const ID_MUSTER = /^[a-z0-9]+:[a-z-]+\/[a-z0-9-]+$/;
export const MAX_KURZFASSUNG = 8;
export const MAX_PUNKT_LAENGE = 160;

export function leereDatei(sprache: Sprache): RegelDatei {
  return { schemaVersion: "1.2.0", quelle: "custom", sprache, eintraege: [] };
}

export function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

/** Neue, eindeutige ID für eine Hausregel. Bestehende IDs ändern sich beim Umbenennen nicht. */
export function neueId(
  titel: string,
  kategorie: Kategorie,
  vergeben: (id: string) => boolean,
): string {
  const basis = `custom:${ID_TYP[kategorie]}/${slug(titel) || "regel"}`;
  let id = basis;
  for (let n = 2; vergeben(id); n++) id = `${basis}-${n}`;
  return id;
}

const istText = (x: unknown): x is string => typeof x === "string";
const textListe = (x: unknown) => Array.isArray(x) && x.every(istText);

/**
 * Prüft einen Hausregel-Eintrag (leichtgewichtig, ohne Ajv – die App läuft mit strenger CSP).
 * Gibt eine Liste verständlicher Fehlermeldungen zurück; leer = gültig.
 */
export function pruefeEintrag(e: unknown): string[] {
  const f: string[] = [];
  if (!e || typeof e !== "object") return ["Eintrag ist kein Objekt"];
  const r = e as Record<string, unknown>;
  if (!istText(r.id) || !ID_MUSTER.test(r.id))
    f.push(`ungültige ID „${String(r.id)}“ (Muster: custom:rule/mein-slug)`);
  else if (r.id.startsWith("srd"))
    f.push(`ID „${r.id}“: der Namensraum „srd…“ ist für das SRD reserviert`);
  if (!istText(r.titel) || !r.titel.trim()) f.push("Titel fehlt");
  else if (r.titel.length > 80) f.push("Titel ist länger als 80 Zeichen");
  if (!KATEGORIEN.includes(r.kategorie as Kategorie))
    f.push(`unbekannte Kategorie „${String(r.kategorie)}“`);
  if (!textListe(r.kurzfassung) || !(r.kurzfassung as string[]).length)
    f.push("Kurzfassung braucht mindestens einen Stichpunkt");
  else {
    const k = r.kurzfassung as string[];
    if (k.length > MAX_KURZFASSUNG)
      f.push(`Kurzfassung hat mehr als ${MAX_KURZFASSUNG} Stichpunkte`);
    if (k.some((p) => p.length > MAX_PUNKT_LAENGE))
      f.push(`ein Stichpunkt ist länger als ${MAX_PUNKT_LAENGE} Zeichen`);
  }
  for (const feld of ["aliase", "tags", "beispiele", "verweise"] as const) {
    if (r[feld] !== undefined && !textListe(r[feld]))
      f.push(`„${feld}“ muss eine Liste von Texten sein`);
  }
  if (
    r.tags !== undefined &&
    textListe(r.tags) &&
    (r.tags as string[]).some((t) => !/^[a-z0-9äöüß-]+$/.test(t))
  )
    f.push(
      "Tags dürfen nur Kleinbuchstaben, Ziffern und Bindestriche enthalten",
    );
  if (r.details !== undefined && !istText(r.details))
    f.push("„details“ muss Text sein");
  if (
    r.ueberschreibt !== undefined &&
    (!istText(r.ueberschreibt) || !ID_MUSTER.test(r.ueberschreibt))
  )
    f.push("„ueberschreibt“ muss eine Regel-ID sein");
  if (
    r.ueberschreibModus !== undefined &&
    r.ueberschreibModus !== "ersetzt" &&
    r.ueberschreibModus !== "ergaenzt"
  )
    f.push("„ueberschreibModus“ muss „ersetzt“ oder „ergaenzt“ sein");
  const q = r.quelle as Record<string, unknown> | undefined;
  if (!q || q.typ !== "custom") f.push("„quelle.typ“ muss „custom“ sein");
  return f;
}

export interface Ladeergebnis {
  eintraege: Regel[];
  fehler: { id: string; meldungen: string[] }[];
}

/** Liest eine (evtl. von Hand bearbeitete) Hausregel-Datei; ungültige Einträge werden übersprungen. */
export function ladeHausregeln(roh: unknown): Ladeergebnis {
  if (roh === null || roh === undefined) return { eintraege: [], fehler: [] };
  const d = roh as Partial<RegelDatei>;
  if (typeof roh !== "object" || !Array.isArray(d.eintraege))
    return {
      eintraege: [],
      fehler: [
        { id: "(Datei)", meldungen: ["Datei hat kein Feld „eintraege“"] },
      ],
    };
  const eintraege: Regel[] = [];
  const fehler: Ladeergebnis["fehler"] = [];
  const gesehen = new Set<string>();
  d.eintraege.forEach((e, i) => {
    const meldungen = pruefeEintrag(e);
    const id = (e as Regel)?.id ?? `#${i + 1}`;
    if (!meldungen.length && gesehen.has(id)) meldungen.push("doppelte ID");
    if (meldungen.length) fehler.push({ id: String(id), meldungen });
    else {
      gesehen.add(id);
      eintraege.push(e as Regel);
    }
  });
  return { eintraege, fehler };
}

/** Formularwerte → Regel (Leerzeilen raus, Tags normalisiert). */
export interface Formular {
  titel: string;
  kategorie: Kategorie;
  kurzfassung: string;
  beispiele: string;
  details: string;
  tags: string;
  aliase: string;
  ueberschreibt: string;
  ueberschreibModus: "ergaenzt" | "ersetzt";
}

const zeilen = (text: string) =>
  text
    .split("\n")
    .map((z) => z.replace(/^\s*[-*•]\s*/, "").trim())
    .filter(Boolean);

export function ausFormular(f: Formular, id: string, autor?: string): Regel {
  const tags = f.tags
    .split(/[,\s]+/)
    .map((t) => slug(t))
    .filter(Boolean);
  const aliase = f.aliase
    .split(",")
    .map((a) => a.trim())
    .filter(Boolean);
  const r: Regel = {
    id,
    titel: f.titel.trim(),
    kategorie: f.kategorie,
    kurzfassung: zeilen(f.kurzfassung),
    quelle: { typ: "custom", ...(autor ? { autor } : {}) },
    geaendert: new Date().toISOString(),
  };
  if (aliase.length) r.aliase = aliase;
  if (tags.length) r.tags = [...new Set(tags)];
  const beispiele = zeilen(f.beispiele);
  if (beispiele.length) r.beispiele = beispiele;
  if (f.details.trim()) r.details = f.details.trim();
  if (f.ueberschreibt) {
    r.ueberschreibt = f.ueberschreibt;
    r.ueberschreibModus = f.ueberschreibModus;
  }
  return r;
}

export function zuFormular(r?: Regel): Formular {
  return {
    titel: r?.titel ?? "",
    kategorie: r?.kategorie ?? "mechanik",
    kurzfassung: (r?.kurzfassung ?? []).join("\n"),
    beispiele: (r?.beispiele ?? []).join("\n"),
    details: r?.details ?? "",
    tags: (r?.tags ?? []).join(", "),
    aliase: (r?.aliase ?? []).join(", "),
    ueberschreibt: r?.ueberschreibt ?? "",
    ueberschreibModus: r?.ueberschreibModus ?? "ergaenzt",
  };
}

/** Ersetzt oder ergänzt einen Eintrag (gleiche ID) in einer Liste. */
export function einfuegen(liste: Regel[], regel: Regel): Regel[] {
  const i = liste.findIndex((r) => r.id === regel.id);
  if (i < 0) return [...liste, regel];
  const neu = [...liste];
  neu[i] = regel;
  return neu;
}
