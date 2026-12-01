import { describe, expect, it } from "vitest";
import {
  ausFormular,
  einfuegen,
  ladeHausregeln,
  neueId,
  pruefeEintrag,
  slug,
  zuFormular,
} from "$lib/hausregeln";
import { ladeRegelwerke } from "$lib/daten";
import type { Regel } from "$lib/types";

const regel = (
  id: string,
  titel: string,
  extra: Partial<Regel> = {},
): Regel => ({
  id,
  titel,
  kategorie: "mechanik",
  kurzfassung: ["Punkt"],
  quelle: { typ: "custom" },
  ...extra,
});

describe("IDs", () => {
  it("Slug mit Umlauten", () => {
    expect(slug("Kritische Fehlschläge & Patzer!")).toBe(
      "kritische-fehlschlaege-patzer",
    );
  });
  it("eindeutig, mit Kategorie-Typ", () => {
    const vergeben = new Set(["custom:rule/patzer"]);
    expect(neueId("Patzer", "mechanik", (id) => vergeben.has(id))).toBe(
      "custom:rule/patzer-2",
    );
    expect(neueId("Gift", "zustand", () => false)).toBe(
      "custom:condition/gift",
    );
  });
});

describe("Prüfung", () => {
  it("akzeptiert gültige Hausregel", () => {
    expect(pruefeEintrag(regel("custom:rule/a", "A"))).toEqual([]);
  });
  it("meldet typische Fehler verständlich", () => {
    const f = pruefeEintrag({
      id: "srd521:rule/x",
      titel: "",
      kategorie: "quatsch",
      kurzfassung: [],
      quelle: { typ: "srd" },
    });
    expect(f.join(" | ")).toMatch(/reserviert/);
    expect(f.join(" | ")).toMatch(/Titel fehlt/);
    expect(f.join(" | ")).toMatch(/Kategorie/);
    expect(f.join(" | ")).toMatch(/Kurzfassung/);
    expect(f.join(" | ")).toMatch(/quelle\.typ/);
  });
  it("Datei laden: ungültige und doppelte Einträge werden übersprungen, nicht die ganze Datei", () => {
    const erg = ladeHausregeln({
      eintraege: [
        regel("custom:rule/a", "A"),
        { id: "kaputt" },
        regel("custom:rule/a", "A doppelt"),
      ],
    });
    expect(erg.eintraege.map((r) => r.titel)).toEqual(["A"]);
    expect(erg.fehler.map((f) => f.id)).toEqual(["kaputt", "custom:rule/a"]);
    expect(ladeHausregeln(null)).toEqual({ eintraege: [], fehler: [] });
    expect(ladeHausregeln("Unsinn").fehler.length).toBe(1);
  });
});

describe("Formular", () => {
  it("Hin- und Rückweg erhält die Inhalte", () => {
    const r = ausFormular(
      {
        titel: " Patzer ",
        kategorie: "mechanik",
        kurzfassung: "- Natürliche 1: Waffe fällt\n\n• Nur im Nahkampf",
        beispiele: "",
        details: "",
        tags: "Kampf, Würfel",
        aliase: "Fumble, Fehlschlag",
        ueberschreibt: "srd521:rule/critical-hit",
        ueberschreibModus: "ergaenzt",
      },
      "custom:rule/patzer",
    );
    expect(r.titel).toBe("Patzer");
    expect(r.kurzfassung).toEqual([
      "Natürliche 1: Waffe fällt",
      "Nur im Nahkampf",
    ]);
    expect(r.tags).toEqual(["kampf", "wuerfel"]);
    expect(r.aliase).toEqual(["Fumble", "Fehlschlag"]);
    expect(pruefeEintrag(r)).toEqual([]);
    expect(zuFormular(r).kurzfassung).toBe(
      "Natürliche 1: Waffe fällt\nNur im Nahkampf",
    );
  });
  it("einfuegen ersetzt bei gleicher ID", () => {
    const a = [regel("custom:rule/a", "A")];
    expect(
      einfuegen(a, regel("custom:rule/a", "A2")).map((r) => r.titel),
    ).toEqual(["A2"]);
    expect(einfuegen(a, regel("custom:rule/b", "B")).length).toBe(2);
  });
});

describe("Hausregeln im Regelwerk", () => {
  const werke = ladeRegelwerke({
    de: [
      regel("custom:rule/patzer", "Patzer", {
        ueberschreibt: "srd521:rule/critical-hit",
        aliase: ["Fumble"],
      }),
    ],
    en: [regel("custom:rule/nur-en", "Only English")],
  });
  it("sind auffindbar und als Hausregel markiert", () => {
    const t = werke.de.suche.suche("patz");
    expect(t[0].id).toBe("custom:rule/patzer");
    expect(t[0].haus).toBe(true);
    expect(werke.de.suche.suche("h:").map((x) => x.id)).toContain(
      "custom:rule/patzer",
    );
  });
  it("fehlende Übersetzung → Fallback auf die andere Sprache", () => {
    expect(werke.en.regeln.get("custom:rule/patzer")?.fallbackSprache).toBe(
      "de",
    );
    expect(werke.de.regeln.get("custom:rule/nur-en")?.fallbackSprache).toBe(
      "en",
    );
    expect(werke.en.suche.suche("patzer")[0]?.id).toBe("custom:rule/patzer");
  });
  it("SRD-Regel kennt die Hausregel, die sie ergänzt", () => {
    expect(
      werke.de.hausregelnZu.get("srd521:rule/critical-hit")?.map((r) => r.id),
    ).toEqual(["custom:rule/patzer"]);
  });
});
