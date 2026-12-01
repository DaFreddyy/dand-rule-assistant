import { describe, expect, it } from "vitest";
import {
  MAX_PINS,
  VORLAGEN,
  bereinige,
  pinUmschalten,
  szeneSpeichern,
} from "$lib/szenen";
import { ladeRegelwerke } from "$lib/daten";

describe("Pins", () => {
  it("heftet an und löst wieder", () => {
    const a = pinUmschalten([], "x").pins;
    expect(a).toEqual(["x"]);
    expect(pinUmschalten(a, "x").pins).toEqual([]);
  });

  it("verdrängt ab dem 7. Pin den ältesten", () => {
    const voll = ["1", "2", "3", "4", "5", "6"];
    const erg = pinUmschalten(voll, "7");
    expect(erg.pins).toEqual(["2", "3", "4", "5", "6", "7"]);
    expect(erg.verdraengt).toBe("1");
    expect(erg.pins.length).toBe(MAX_PINS);
  });
});

describe("Szenen", () => {
  it("speichert, überschreibt gleichen Namen, ignoriert Leeres", () => {
    let s = szeneSpeichern([], "Dunkel", ["a"]);
    s = szeneSpeichern(s, " dunkel ", ["b", "c"]);
    expect(s).toEqual([{ name: "dunkel", ids: ["b", "c"] }]);
    expect(szeneSpeichern(s, "   ", ["a"])).toBe(s);
    expect(szeneSpeichern(s, "Neu", [])).toBe(s);
  });

  it("bereinigt kaputte oder veraltete Dateien", () => {
    const gueltig = (id: string) => id.startsWith("ok:");
    expect(bereinige(null, gueltig)).toEqual({
      version: 1,
      aktiv: [],
      szenen: [],
    });
    expect(bereinige("Unsinn", gueltig).aktiv).toEqual([]);
    const d = bereinige(
      {
        aktiv: ["ok:a", "alt:b", "ok:a", 5, "ok:c"],
        szenen: [
          { name: "Gut", ids: ["ok:x", "alt:y"] },
          { name: "Leer", ids: ["alt:z"] },
          { name: "", ids: ["ok:x"] },
          { ids: ["ok:x"] },
        ],
      },
      gueltig,
    );
    expect(d.aktiv).toEqual(["ok:a", "ok:c"]);
    expect(d.szenen).toEqual([{ name: "Gut", ids: ["ok:x"] }]);
  });

  it("alle Vorlagen verweisen auf existierende Regeln in beiden Sprachen", () => {
    const werke = ladeRegelwerke();
    for (const v of VORLAGEN) {
      expect(v.ids.length).toBeLessThanOrEqual(MAX_PINS);
      for (const id of v.ids) {
        expect(werke.de.regeln.has(id), `${v.name}: ${id} (DE)`).toBe(true);
        expect(werke.en.regeln.has(id), `${v.name}: ${id} (EN)`).toBe(true);
      }
    }
  });
});
