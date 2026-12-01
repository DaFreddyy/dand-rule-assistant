import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

export type Sprache = "de" | "en";

export interface Befund {
  datei: string;
  art: "fehler" | "warnung";
  meldung: string;
}

export interface Ergebnis {
  dateien: number;
  eintraege: Record<Sprache, number>;
  befunde: Befund[];
  /** IDs, die nur in einer Sprache vorkommen (je Datenquelle) */
  paritaet: { nurDe: string[]; nurEn: string[] };
}

interface Datei {
  schemaVersion: string;
  quelle: string;
  sprache: Sprache;
  eintraege: { id: string; verweise?: string[]; ueberschreibt?: string }[];
}

function jsonDateien(ordner: string): string[] {
  return readdirSync(ordner).flatMap((name) => {
    const pfad = join(ordner, name);
    if (statSync(pfad).isDirectory()) return jsonDateien(pfad);
    return name.endsWith(".json") && !name.startsWith("synonyme") ? [pfad] : [];
  });
}

/** Prüft alle Regel-Dateien unter `datenOrdner` gegen das Schema. */
export function validiere(
  wurzel: string,
  datenOrdner = join(wurzel, "data"),
): Ergebnis {
  const schema = JSON.parse(
    readFileSync(join(wurzel, "schema/rule.schema.json"), "utf8"),
  );
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  addFormats(ajv);
  const pruefe = ajv.compile(schema);

  const befunde: Befund[] = [];
  const eintraege: Record<Sprache, number> = { de: 0, en: 0 };
  // Gruppe = Ordner + Dateiname ohne Sprachkennung → Parität je Datenquelle
  const idsJeGruppe = new Map<string, Record<Sprache, Set<string>>>();
  const alleIds = new Set<string>();
  const verweise: { datei: string; von: string; nach: string }[] = [];
  const dateien = jsonDateien(datenOrdner);

  for (const pfad of dateien) {
    const datei = relative(wurzel, pfad);
    let daten: Datei;
    try {
      daten = JSON.parse(readFileSync(pfad, "utf8"));
    } catch (e) {
      befunde.push({
        datei,
        art: "fehler",
        meldung: `kein gültiges JSON: ${(e as Error).message}`,
      });
      continue;
    }
    if (!pruefe(daten)) {
      for (const f of pruefe.errors ?? []) {
        befunde.push({
          datei,
          art: "fehler",
          meldung: `${f.instancePath || "/"} ${f.message}`,
        });
      }
      continue;
    }
    const gruppe = datei
      .replace(/[/\\](de|en)[/\\]/, "/*/")
      .replace(/\.(de|en)\.json$/, ".*.json");
    const proSprache = idsJeGruppe.get(gruppe) ?? {
      de: new Set<string>(),
      en: new Set<string>(),
    };
    idsJeGruppe.set(gruppe, proSprache);

    for (const e of daten.eintraege) {
      eintraege[daten.sprache]++;
      if (proSprache[daten.sprache].has(e.id)) {
        befunde.push({ datei, art: "fehler", meldung: `doppelte ID ${e.id}` });
      }
      proSprache[daten.sprache].add(e.id);
      alleIds.add(e.id);
      for (const nach of [
        ...(e.verweise ?? []),
        ...(e.ueberschreibt ? [e.ueberschreibt] : []),
      ]) {
        verweise.push({ datei, von: e.id, nach });
      }
    }
  }

  // Verweise auf (noch) nicht vorhandene Regeln sind während des Aufbaus nur Warnungen.
  for (const v of verweise) {
    if (!alleIds.has(v.nach)) {
      befunde.push({
        datei: v.datei,
        art: "warnung",
        meldung: `${v.von} verweist auf unbekannte ID ${v.nach}`,
      });
    }
  }

  const nurDe: string[] = [];
  const nurEn: string[] = [];
  for (const [gruppe, ids] of idsJeGruppe) {
    if (gruppe.includes("custom_rules")) continue; // Hausregeln dürfen einsprachig sein
    for (const id of ids.de) if (!ids.en.has(id)) nurDe.push(id);
    for (const id of ids.en) if (!ids.de.has(id)) nurEn.push(id);
  }

  return {
    dateien: dateien.length,
    eintraege,
    befunde,
    paritaet: { nurDe, nurEn },
  };
}
