import { describe, expect, it } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validiere } from "../tools/validate-lib";

const wurzel = join(__dirname, "..");

function eintrag(id: string, titel: string) {
  return {
    id,
    titel,
    kategorie: "zustand",
    kurzfassung: ["x"],
    quelle: { typ: "srd" },
  };
}
function datei(sprache: "de" | "en", eintraege: object[]) {
  return JSON.stringify({
    schemaVersion: "1.1.0",
    quelle: "test",
    sprache,
    eintraege,
  });
}
function tempDaten(dateien: Record<string, string>) {
  const ordner = mkdtempSync(join(tmpdir(), "regeln-"));
  for (const [name, inhalt] of Object.entries(dateien)) {
    mkdirSync(join(ordner, name, ".."), { recursive: true });
    writeFileSync(join(ordner, name), inhalt);
  }
  return ordner;
}

describe("Datenvalidierung", () => {
  it("die mitgelieferten Daten sind gültig und DE/EN vollständig", () => {
    const erg = validiere(wurzel);
    expect(erg.befunde.filter((b) => b.art === "fehler")).toEqual([]);
    expect(erg.paritaet).toEqual({ nurDe: [], nurEn: [] });
    expect(erg.eintraege.de).toBeGreaterThan(0);
  });

  it("meldet fehlende Sprachfassungen", () => {
    const ordner = tempDaten({
      "srd/de/z.json": datei("de", [
        eintrag("srd521:condition/a", "A"),
        eintrag("srd521:condition/b", "B"),
      ]),
      "srd/en/z.json": datei("en", [eintrag("srd521:condition/a", "A")]),
    });
    expect(validiere(wurzel, ordner).paritaet.nurDe).toEqual([
      "srd521:condition/b",
    ]);
  });

  it("meldet doppelte IDs und Schemafehler", () => {
    const ordner = tempDaten({
      "srd/de/z.json": datei("de", [
        eintrag("srd521:condition/a", "A"),
        eintrag("srd521:condition/a", "A2"),
      ]),
      "srd/en/z.json": datei("en", [{ id: "KEINE GUELTIGE ID", titel: "A" }]),
    });
    const fehler = validiere(wurzel, ordner).befunde.filter(
      (b) => b.art === "fehler",
    );
    expect(fehler.some((b) => b.meldung.includes("doppelte ID"))).toBe(true);
    expect(fehler.some((b) => b.datei.includes("en"))).toBe(true);
  });
});
