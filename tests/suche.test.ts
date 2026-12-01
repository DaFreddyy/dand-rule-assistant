import { describe, expect, it } from "vitest";
import { ladeRegelwerke } from "$lib/daten";
import { RegelSuche } from "$lib/search/suche";
import type { Regel } from "$lib/types";
import faelle from "./search-cases.json";

const werke = ladeRegelwerke();

describe.each(["de", "en"] as const)("Suche %s", (sprache) => {
  const suche = werke[sprache].suche;

  it("hat alle Regeln geladen", () => {
    expect(suche.anzahl).toBeGreaterThanOrEqual(154);
  });

  it.each(faelle[sprache])("„%s“ → %s ganz oben", (eingabe, erwartet) => {
    const treffer = suche.suche(eingabe);
    expect(
      treffer[0]?.id,
      treffer
        .slice(0, 3)
        .map((t) => t.titel)
        .join(", "),
    ).toBe(erwartet);
  });

  it("Kategorie-Präfix filtert", () => {
    const praefix = sprache === "de" ? "z:" : "c:";
    const treffer = suche.suche(`${praefix} `);
    expect(treffer.length).toBe(15);
    expect(treffer.every((t) => t.kategorie === "zustand")).toBe(true);
  });

  it("leere Suche ohne Filter liefert nichts", () => {
    expect(suche.suche("   ")).toEqual([]);
  });
});

describe("Leistung", () => {
  it("p95 < 10 ms bei 5000 Einträgen (realistische Wortverteilung)", () => {
    // Deterministischer Pseudo-Zufall, damit der Test stabil ist
    let saat = 42;
    const zufall = () =>
      (saat = (saat * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
    const silben =
      "an ge riff be we gung zau ber scha den ret tung wurf vor teil nach re ak tion tref fer punk te".split(
        " ",
      );
    const wort = () =>
      Array.from(
        { length: 2 + Math.floor(zufall() * 3) },
        () => silben[Math.floor(zufall() * silben.length)],
      ).join("");
    const vokabular = Array.from({ length: 3000 }, wort);
    const text = (n: number) =>
      Array.from(
        { length: n },
        () => vokabular[Math.floor(zufall() * vokabular.length)],
      ).join(" ");
    const regeln: Regel[] = Array.from({ length: 5000 }, (_, i) => ({
      id: `test:rule/r${i}`,
      titel: text(2),
      kategorie: "mechanik",
      kurzfassung: [text(12), text(12)],
      details: text(120),
      quelle: { typ: "srd" },
    }));
    const suche = new RegelSuche("de", regeln);
    const eingaben = [
      "an",
      "ang",
      "beweg",
      "zaub",
      "schadn",
      "rett vort",
      "reakt",
      "trefferp",
      "akt",
      "nachteil",
    ];
    const zeiten: number[] = [];
    for (let runde = 0; runde < 20; runde++) {
      for (const e of eingaben) {
        const start = performance.now();
        suche.suche(e, { limit: 50 });
        zeiten.push(performance.now() - start);
      }
    }
    zeiten.sort((a, b) => a - b);
    const p95 = zeiten[Math.floor(zeiten.length * 0.95)];
    console.log(`Suche p95: ${p95.toFixed(2)} ms`);
    expect(p95).toBeLessThan(10);
  });
});
