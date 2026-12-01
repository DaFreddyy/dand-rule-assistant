import { beforeEach, describe, expect, it } from "vitest";
import { beantworte, leseDeeplink, type ApiKontext } from "$lib/api";
import { ladeRegelwerke } from "$lib/daten";
import type { Regel, Sprache } from "$lib/types";

const haus: Regel = {
  id: "custom:rule/patzer",
  titel: "Patzer",
  kategorie: "mechanik",
  kurzfassung: ["Natürliche 1: Waffe fällt"],
  ueberschreibt: "srd521:rule/critical-hit",
  quelle: { typ: "custom" },
};
const werke = ladeRegelwerke({ de: [haus], en: [] });

let geoeffnet: { id: string; sprache?: Sprache }[];
let pins: string[];
const kontext = (): ApiKontext => ({
  werke,
  sprache: "de",
  version: "9.9.9",
  pins,
  eigeneSzenen: [{ name: "Gruft", ids: ["srd521:rule/darkness"] }],
  oeffne: (id, sprache) => geoeffnet.push({ id, sprache }),
  setzePins: (ids) => (pins = ids),
});
const frage = (
  methode: string,
  pfad: string,
  query: Record<string, string> = {},
  body?: unknown,
) => beantworte({ methode, pfad, query, body }, kontext());

beforeEach(() => {
  geoeffnet = [];
  pins = [];
});

describe("API", () => {
  it("health", () => {
    const a = frage("GET", "/api/health");
    expect(a.status).toBe(200);
    expect(a.body).toMatchObject({
      app: "dand-rule-assistant",
      version: "9.9.9",
      sprachen: ["de", "en"],
    });
  });

  it("eine Regel in beiden Sprachen, mit Link und Hausregel-Hinweis", () => {
    const de = frage("GET", "/api/rules/srd521:rule/critical-hit");
    expect(de.status).toBe(200);
    expect(de.body).toMatchObject({
      titel: "Kritischer Treffer",
      sprache: "de",
      link: "dndregel://open/srd521:rule/critical-hit",
      hausregeln: [{ id: "custom:rule/patzer", titel: "Patzer", haus: true }],
    });
    const en = frage("GET", "/api/rules/srd521:condition/poisoned", {
      lang: "en",
    });
    expect(en.body).toMatchObject({ titel: "Poisoned", sprache: "en" });
  });

  it("Hausregel ohne Übersetzung → Fallback wird gemeldet", () => {
    const a = frage("GET", "/api/rules/custom:rule/patzer", { lang: "en" });
    expect(a.body).toMatchObject({
      titel: "Patzer",
      sprache: "de",
      fallbackSprache: "de",
    });
  });

  it("Liste, gefiltert und per ids", () => {
    const z = frage("GET", "/api/rules", { kategorie: "zustand" }).body as {
      kategorie: string;
    }[];
    expect(z).toHaveLength(15);
    expect(z.every((r) => r.kategorie === "zustand")).toBe(true);
    const ids = frage("GET", "/api/rules", {
      ids: "srd521:spell/fireball,gibts:nicht/x",
      lang: "en",
    }).body;
    expect(ids).toEqual([
      expect.objectContaining({
        id: "srd521:spell/fireball",
        titel: "Fireball",
        kategorie: "zauber",
      }),
    ]);
  });

  it("Suche wie in der Oberfläche", () => {
    const t = frage("GET", "/api/search", { q: "verg", limit: "3" }).body as {
      id: string;
    }[];
    expect(t[0].id).toBe("srd521:condition/poisoned");
    expect(t.length).toBeLessThanOrEqual(3);
    const k = frage("GET", "/api/search", {
      q: "wolf",
      kategorie: "kreatur",
      lang: "en",
    }).body as {
      kategorie: string;
    }[];
    expect(k.every((x) => x.kategorie === "kreatur")).toBe(true);
  });

  it("Regel öffnen", () => {
    expect(
      frage("POST", "/api/open", {}, { id: "srd521:rule/cover", lang: "en" })
        .status,
    ).toBe(200);
    expect(geoeffnet).toEqual([{ id: "srd521:rule/cover", sprache: "en" }]);
    expect(frage("POST", "/api/open", {}, { id: "gibts:nicht/x" }).status).toBe(
      404,
    );
    expect(frage("GET", "/api/open").status).toBe(405);
  });

  it("aktive Szene setzen: unbekannte IDs ignoriert, max. 6", () => {
    const ids = [
      "srd521:rule/darkness",
      "gibts:nicht/x",
      "srd521:condition/blinded",
      "srd521:rule/darkness",
      ...[
        "srd521:rule/cover",
        "srd521:action/hide",
        "srd521:action/dodge",
        "srd521:rule/initiative",
        "srd521:rule/surprise",
      ],
    ];
    const a = frage("POST", "/api/scenes/aktiv", {}, { ids });
    expect(a.body).toMatchObject({ ignoriert: ["gibts:nicht/x"] });
    expect(pins).toHaveLength(6);
    expect(pins[0]).toBe("srd521:rule/darkness");
    expect(frage("GET", "/api/scenes").body).toMatchObject({
      szenen: [{ name: "Gruft" }],
    });
  });

  it("verständliche Fehler", () => {
    expect(frage("GET", "/api/rules/gibts:nicht/x").status).toBe(404);
    expect(frage("GET", "/api/rules", { lang: "fr" }).status).toBe(400);
    expect(frage("GET", "/api/rules", { kategorie: "drachen" }).status).toBe(
      400,
    );
    expect(frage("GET", "/api/search").status).toBe(400);
    expect(frage("POST", "/api/scenes/aktiv", {}, { ids: "x" }).status).toBe(
      400,
    );
    expect(frage("GET", "/api/gibtsnicht").status).toBe(404);
  });
});

describe("Deep Links", () => {
  it("öffnen, mit Sprache, kodiert", () => {
    expect(leseDeeplink("dndregel://open/srd521:condition/poisoned")).toEqual({
      aktion: "oeffnen",
      id: "srd521:condition/poisoned",
    });
    expect(
      leseDeeplink("dndregel://open/srd521%3Aspell%2Ffireball/?lang=en"),
    ).toEqual({
      aktion: "oeffnen",
      id: "srd521:spell/fireball",
      sprache: "en",
    });
  });
  it("suchen und Unsinn", () => {
    expect(leseDeeplink("dndregel://suche/Feuer%20ball")).toEqual({
      aktion: "suchen",
      text: "Feuer ball",
    });
    expect(leseDeeplink("https://example.com/open/x")).toBeNull();
    expect(leseDeeplink("dndregel://open/")).toBeNull();
    expect(leseDeeplink("dndregel://open/%E0%A4%A")).toBeNull();
  });
});
