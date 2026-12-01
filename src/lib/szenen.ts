import type { Sprache } from "./types";

export const MAX_PINS = 6;
export const MAX_SZENEN = 9; // per Alt+S → 1–9 erreichbar

export interface Szene {
  name: string;
  ids: string[];
  /** Mitgelieferte Vorlage (nicht löschbar, Name in beiden Sprachen) */
  namen?: Record<Sprache, string>;
}

export interface SzenenDatei {
  version: 1;
  /** aktuell angeheftete Regeln (Reihenfolge = Taste 1–6) */
  aktiv: string[];
  /** eigene, gespeicherte Szenen */
  szenen: Szene[];
}

export const LEERE_SZENEN: SzenenDatei = { version: 1, aktiv: [], szenen: [] };

export const VORLAGEN: Szene[] = [
  {
    name: "Kampf im Dunkeln",
    namen: { de: "Kampf im Dunkeln", en: "Fighting in the Dark" },
    ids: [
      "srd521:rule/darkness",
      "srd521:rule/heavily-obscured",
      "srd521:rule/lightly-obscured",
      "srd521:condition/blinded",
      "srd521:rule/darkvision",
      "srd521:action/hide",
    ],
  },
  {
    name: "Unterwasser",
    namen: { de: "Unterwasser", en: "Underwater" },
    ids: [
      "srd521:rule/swimming",
      "srd521:rule/swim-speed",
      "srd521:hazard/suffocation",
      "srd521:rule/difficult-terrain",
    ],
  },
  {
    name: "Kampfbeginn",
    namen: { de: "Kampfbeginn", en: "Start of Combat" },
    ids: [
      "srd521:rule/initiative",
      "srd521:rule/surprise",
      "srd521:rule/opportunity-attacks",
      "srd521:action/ready",
      "srd521:action/dodge",
      "srd521:action/disengage",
    ],
  },
  {
    name: "Am Abgrund",
    namen: { de: "Klettern & Stürzen", en: "Climbing & Falling" },
    ids: [
      "srd521:rule/climbing",
      "srd521:hazard/falling",
      "srd521:rule/jumping",
      "srd521:rule/difficult-terrain",
    ],
  },
  {
    name: "Sterben & Heilen",
    namen: { de: "Sterben & Heilen", en: "Dying & Healing" },
    ids: [
      "srd521:rule/death-saving-throw",
      "srd521:condition/unconscious",
      "srd521:rule/stable",
      "srd521:rule/healing",
      "srd521:rule/hit-point-dice",
    ],
  },
  {
    name: "Rast",
    namen: { de: "Rast & Erholung", en: "Resting" },
    ids: [
      "srd521:rule/short-rest",
      "srd521:rule/long-rest",
      "srd521:condition/exhaustion",
      "srd521:rule/hit-point-dice",
    ],
  },
];

export function szenenName(szene: Szene, sprache: Sprache): string {
  return szene.namen?.[sprache] ?? szene.name;
}

/**
 * Heftet eine Regel an oder löst sie. Ab dem 7. Pin wird der älteste verdrängt.
 * Gibt die neue Liste und ggf. die verdrängte ID zurück.
 */
export function pinUmschalten(
  pins: string[],
  id: string,
): { pins: string[]; verdraengt?: string } {
  if (pins.includes(id)) return { pins: pins.filter((p) => p !== id) };
  const neu = [...pins, id];
  if (neu.length <= MAX_PINS) return { pins: neu };
  return { pins: neu.slice(1), verdraengt: neu[0] };
}

/** Speichert die aktuellen Pins als Szene (gleicher Name überschreibt). */
export function szeneSpeichern(
  szenen: Szene[],
  name: string,
  ids: string[],
): Szene[] {
  const sauber = name.trim().slice(0, 40);
  if (!sauber || !ids.length) return szenen;
  const ohne = szenen.filter(
    (s) => s.name.toLowerCase() !== sauber.toLowerCase(),
  );
  return [...ohne, { name: sauber, ids: ids.slice(0, MAX_PINS) }].slice(
    -MAX_SZENEN,
  );
}

/**
 * Prüft eine gelesene Datei defensiv: unbekannte IDs fliegen raus, Längen werden begrenzt.
 * So kann eine von Hand bearbeitete oder veraltete Datei die App nie blockieren.
 */
export function bereinige(
  roh: unknown,
  istGueltig: (id: string) => boolean,
): SzenenDatei {
  if (!roh || typeof roh !== "object") return { ...LEERE_SZENEN };
  const d = roh as Partial<SzenenDatei>;
  const ids = (liste: unknown) =>
    Array.isArray(liste)
      ? [
          ...new Set(
            liste.filter(
              (x): x is string => typeof x === "string" && istGueltig(x),
            ),
          ),
        ].slice(0, MAX_PINS)
      : [];
  const szenen = Array.isArray(d.szenen)
    ? d.szenen
        .filter(
          (s): s is Szene =>
            !!s && typeof s.name === "string" && s.name.trim() !== "",
        )
        .map((s) => ({ name: s.name.trim().slice(0, 40), ids: ids(s.ids) }))
        .filter((s) => s.ids.length > 0)
        .slice(-MAX_SZENEN)
    : [];
  return { version: 1, aktiv: ids(d.aktiv), szenen };
}
