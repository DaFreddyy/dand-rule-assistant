/**
 * Lokale REST-API für das Kampagnen-Studio (DM-Assistent).
 *
 * Das Rust-Backend nimmt HTTP-Anfragen auf 127.0.0.1 entgegen, prüft Host/Origin/CORS
 * und leitet sie hierher weiter. So antwortet die API mit exakt derselben Suche,
 * denselben Hausregeln und demselben Sprach-Fallback wie die Oberfläche.
 * Beschreibung: docs/api.yaml · Beispiele: docs/INTEGRATION.md
 */
import type { Regelwerk } from "./daten";
import { MAX_PINS, VORLAGEN, type Szene } from "./szenen";
import type { Filter } from "./search/suche";
import type { Kategorie, Regel, Sprache } from "./types";

export const SCHEMA_VERSION = "1.2.0";
export const DEEPLINK_SCHEMA = "dndregel";

export interface ApiAnfrage {
  methode: string;
  /** z. B. "/api/rules/srd521:condition/poisoned" (bereits URL-dekodiert) */
  pfad: string;
  query: Record<string, string>;
  body?: unknown;
}

export interface ApiAntwort {
  status: number;
  body: unknown;
}

export interface ApiKontext {
  werke: Record<Sprache, Regelwerk>;
  /** aktuelle UI-Sprache – Standard, wenn `lang` fehlt */
  sprache: Sprache;
  version: string;
  pins: string[];
  eigeneSzenen: Szene[];
  oeffne: (id: string, sprache?: Sprache) => void;
  setzePins: (ids: string[]) => void;
}

const KATEGORIEN = new Set<string>([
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
  "haus",
]);

const ok = (body: unknown): ApiAntwort => ({ status: 200, body });
const fehler = (status: number, meldung: string): ApiAntwort => ({
  status,
  body: { fehler: meldung },
});

export function deeplink(id: string): string {
  return `${DEEPLINK_SCHEMA}://open/${id}`;
}

function kurz(r: Regel) {
  return {
    id: r.id,
    titel: r.titel,
    kategorie: r.kategorie,
    ...(r.unterkategorie ? { unterkategorie: r.unterkategorie } : {}),
    haus: r.quelle.typ === "custom",
    ...(r.fallbackSprache ? { fallbackSprache: r.fallbackSprache } : {}),
  };
}

function leseSprache(
  q: Record<string, string>,
  standard: Sprache,
): Sprache | ApiAntwort {
  const lang = q.lang ?? standard;
  return lang === "de" || lang === "en"
    ? lang
    : fehler(400, "lang muss „de“ oder „en“ sein");
}

function leseKategorie(q: Record<string, string>): Filter | ApiAntwort {
  if (!q.kategorie) return null;
  return KATEGORIEN.has(q.kategorie)
    ? (q.kategorie as Kategorie | "haus")
    : fehler(400, `unbekannte Kategorie „${q.kategorie}“`);
}

function zahl(wert: string | undefined, standard: number, max: number): number {
  const n = Number(wert);
  return Number.isFinite(n) && n > 0 ? Math.min(Math.floor(n), max) : standard;
}

const istAntwort = (x: unknown): x is ApiAntwort =>
  typeof x === "object" && x !== null && "status" in x && "body" in x;

export function beantworte(a: ApiAnfrage, k: ApiKontext): ApiAntwort {
  const methode = a.methode.toUpperCase();
  const pfad = a.pfad.replace(/\/+$/, "") || "/";
  const q = a.query ?? {};

  if (pfad === "/api/health") {
    if (methode !== "GET") return fehler(405, "nur GET");
    return ok({
      app: "dand-rule-assistant",
      version: k.version,
      schemaVersion: SCHEMA_VERSION,
      sprachen: ["de", "en"],
      uiSprache: k.sprache,
      eintraege: { de: k.werke.de.regeln.size, en: k.werke.en.regeln.size },
    });
  }

  if (pfad === "/api/rules") {
    if (methode !== "GET") return fehler(405, "nur GET");
    const sprache = leseSprache(q, k.sprache);
    if (istAntwort(sprache)) return sprache;
    const kat = leseKategorie(q);
    if (istAntwort(kat)) return kat;
    const werk = k.werke[sprache];
    let regeln = [...werk.regeln.values()];
    if (q.ids) {
      const ids = q.ids.split(",").map((s) => s.trim());
      regeln = ids
        .map((id) => werk.regeln.get(id))
        .filter((r): r is Regel => !!r);
    }
    if (kat)
      regeln = regeln.filter((r) =>
        kat === "haus" ? r.quelle.typ === "custom" : r.kategorie === kat,
      );
    return ok(regeln.slice(0, zahl(q.limit, 5000, 5000)).map(kurz));
  }

  if (pfad.startsWith("/api/rules/")) {
    if (methode !== "GET") return fehler(405, "nur GET");
    const sprache = leseSprache(q, k.sprache);
    if (istAntwort(sprache)) return sprache;
    const id = pfad.slice("/api/rules/".length);
    const regel = k.werke[sprache].regeln.get(id);
    if (!regel) return fehler(404, `Regel „${id}“ nicht gefunden`);
    const hausregeln = (k.werke[sprache].hausregelnZu.get(id) ?? []).map(kurz);
    return ok({
      ...regel,
      sprache: regel.fallbackSprache ?? sprache,
      hausregeln,
      link: deeplink(id),
    });
  }

  if (pfad === "/api/search") {
    if (methode !== "GET") return fehler(405, "nur GET");
    if (!q.q?.trim()) return fehler(400, "Parameter q fehlt");
    const sprache = leseSprache(q, k.sprache);
    if (istAntwort(sprache)) return sprache;
    const kat = leseKategorie(q);
    if (istAntwort(kat)) return kat;
    const treffer = k.werke[sprache].suche.suche(q.q, {
      filter: kat,
      limit: zahl(q.limit, 10, 50),
    });
    return ok(
      treffer.map((t) => ({
        id: t.id,
        titel: t.titel,
        kategorie: t.kategorie,
        ...(t.unterkategorie ? { unterkategorie: t.unterkategorie } : {}),
        haus: t.haus,
        score: Math.round(t.score * 100) / 100,
      })),
    );
  }

  if (pfad === "/api/open") {
    if (methode !== "POST") return fehler(405, "nur POST");
    const b = (a.body ?? {}) as { id?: unknown; lang?: unknown };
    if (typeof b.id !== "string") return fehler(400, "Feld id fehlt");
    if (b.lang !== undefined && b.lang !== "de" && b.lang !== "en")
      return fehler(400, "lang muss „de“ oder „en“ sein");
    const sprache = (b.lang as Sprache | undefined) ?? k.sprache;
    if (!k.werke[sprache].regeln.has(b.id))
      return fehler(404, `Regel „${b.id}“ nicht gefunden`);
    k.oeffne(b.id, b.lang as Sprache | undefined);
    return ok({ ok: true, id: b.id });
  }

  if (pfad === "/api/scenes") {
    if (methode !== "GET") return fehler(405, "nur GET");
    return ok({
      aktiv: k.pins,
      szenen: k.eigeneSzenen,
      vorlagen: VORLAGEN.map((v) => ({
        name: v.name,
        namen: v.namen,
        ids: v.ids,
      })),
    });
  }

  if (pfad === "/api/scenes/aktiv") {
    if (methode !== "POST") return fehler(405, "nur POST");
    const b = (a.body ?? {}) as { ids?: unknown };
    if (!Array.isArray(b.ids) || !b.ids.every((x) => typeof x === "string"))
      return fehler(400, "Feld ids muss eine Liste von Regel-IDs sein");
    const bekannt = (id: string) =>
      k.werke.de.regeln.has(id) || k.werke.en.regeln.has(id);
    const ids = [...new Set(b.ids as string[])];
    const unbekannt = ids.filter((id) => !bekannt(id));
    const aktiv = ids.filter(bekannt).slice(0, MAX_PINS);
    k.setzePins(aktiv);
    return ok({ aktiv, ...(unbekannt.length ? { ignoriert: unbekannt } : {}) });
  }

  return fehler(404, `unbekannter Pfad ${pfad}`);
}

/** Zerlegt einen Deep Link: dndregel://open/<id>[?lang=en] oder dndregel://suche/<text> */
export function leseDeeplink(
  url: string,
):
  | { aktion: "oeffnen"; id: string; sprache?: Sprache }
  | { aktion: "suchen"; text: string }
  | null {
  const m = url
    .trim()
    .match(
      new RegExp(
        `^${DEEPLINK_SCHEMA}://(open|suche|search)/([^?#]+)(?:\\?([^#]*))?`,
        "i",
      ),
    );
  if (!m) return null;
  let wert: string;
  try {
    wert = decodeURIComponent(m[2]).replace(/\/+$/, "");
  } catch {
    return null;
  }
  if (!wert) return null;
  if (m[1].toLowerCase() === "open") {
    const lang = new URLSearchParams(m[3] ?? "").get("lang");
    return {
      aktion: "oeffnen",
      id: wert,
      ...(lang === "de" || lang === "en" ? { sprache: lang } : {}),
    };
  }
  return { aktion: "suchen", text: wert };
}
