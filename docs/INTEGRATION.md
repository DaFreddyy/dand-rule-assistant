# Integration mit dem Kampagnen-Studio (DM-Assistent)

> **Stand Dezember 2026:** Der DM-Assistent bettet die Regeldaten selbst ein (Weg 3, JSON-Dateien) und
> braucht die laufende Regel-App nicht mehr. Synchronisiert wird mit `pnpm sync:rules` im DM-Assistenten;
> gemeinsam bleiben die IDs, das Schema und die Suchfälle (`tests/search-cases.json`).
> Deep Links und REST-API unten gelten weiter für die eigenständige App (v0.7.0).

Der Regel-Assistent bietet drei Wege, auf Regeln zu verweisen. Alle nutzen dieselben **stabilen,
sprachneutralen IDs** (`srd521:condition/poisoned`, `srd521:spell/fireball`, `custom:rule/patzer` …).

| Weg                                      | Braucht laufende App?         | Wofür                                            |
| ---------------------------------------- | ----------------------------- | ------------------------------------------------ |
| **Deep Link** `dndregel://open/<id>`     | nein – startet sie bei Bedarf | Links in jeder App, auch in Notizen/Markdown     |
| **REST-API** `http://127.0.0.1:5174/api` | ja                            | Suche, Regeltexte anzeigen, Szene setzen         |
| **JSON-Dateien** `data/srd/**` + Schema  | nein                          | Regeln direkt im Studio einbetten/offline nutzen |

---

## 1. Deep Links

```
dndregel://open/srd521:condition/poisoned          → Karte öffnen (aktuelle App-Sprache)
dndregel://open/srd521:spell/fireball?lang=en      → Karte öffnen und auf Englisch umschalten
dndregel://suche/Feuerball                          → Suche mit diesem Text
```

- Funktioniert, sobald die App einmal gestartet wurde (der Installer registriert das Schema sofort,
  die portable .exe beim ersten Start).
- Läuft die App schon, landet der Link in **derselben Instanz**, das Fenster kommt nach vorn.
- In HTML einfach als Link: `<a href="dndregel://open/srd521:rule/cover">Deckung</a>`.
  Der Browser fragt beim ersten Mal, ob er die App öffnen darf.

## 2. REST-API

Vollständige Beschreibung: [`api.yaml`](api.yaml) (OpenAPI 3.1).

| Methode | Pfad                                    | Zweck                                          |
| ------- | --------------------------------------- | ---------------------------------------------- |
| GET     | `/api/health`                           | Läuft die App? Version, Anzahl Regeln          |
| GET     | `/api/rules?kategorie=zustand&lang=de`  | Liste (Kernfelder), optional `ids=a,b,c`       |
| GET     | `/api/rules/{id}?lang=en`               | Eine Regel vollständig + `hausregeln` + `link` |
| GET     | `/api/search?q=verg&lang=de&limit=5`    | Dieselbe Suche wie in der App                  |
| POST    | `/api/open` `{"id": "…", "lang": "en"}` | Regel öffnen, Fenster nach vorn                |
| GET     | `/api/scenes`                           | Pins, eigene Szenen, Vorlagen                  |
| POST    | `/api/scenes/aktiv` `{"ids": [...]}`    | Aktive Szene setzen (max. 6)                   |
| GET     | `/api/schema`                           | JSON-Schema der Einträge                       |

Fehler kommen immer als `{"fehler": "…"}` mit passendem Status (400, 404, 405, 415, 503, 504).
`503` heißt „App startet noch“ – kurz warten und erneut versuchen.

### Beispiel: Client in TypeScript (für den DM-Assistenten)

```ts
const BASIS = "http://127.0.0.1:5174/api";

export interface RegelKurz {
  id: string;
  titel: string;
  kategorie: string;
  unterkategorie?: string;
  haus: boolean;
}

async function api<T>(pfad: string, init?: RequestInit): Promise<T | null> {
  try {
    const r = await fetch(BASIS + pfad, {
      ...init,
      headers: { "content-type": "application/json", ...init?.headers },
      signal: AbortSignal.timeout(2000),
    });
    return r.ok ? ((await r.json()) as T) : null;
  } catch {
    return null; // App läuft nicht → Studio funktioniert trotzdem, nur ohne Live-Regeln
  }
}

export const regelAssistent = {
  laeuft: async () =>
    (await api<{ app: string }>("/health"))?.app === "dand-rule-assistant",
  suche: (q: string, lang: "de" | "en" = "de") =>
    api<RegelKurz[]>(`/search?q=${encodeURIComponent(q)}&lang=${lang}&limit=8`),
  regel: (id: string, lang: "de" | "en" = "de") =>
    api<Record<string, unknown>>(`/rules/${id}?lang=${lang}`),
  oeffne: (id: string) =>
    api("/open", { method: "POST", body: JSON.stringify({ id }) }),
  setzeSzene: (ids: string[]) =>
    api("/scenes/aktiv", { method: "POST", body: JSON.stringify({ ids }) }),
};

// Fallback ohne laufende App: Deep Link öffnet sie
export const regelLink = (id: string) => `dndregel://open/${id}`;
```

### Beispiel: Begegnung startet → passende Regeln anheften

```ts
// Im Studio gespeichert, z. B. an einer Begegnung:
const begegnung = {
  name: "Gruft der Schatten",
  regeln: ["srd521:rule/darkness", "srd521:condition/blinded"],
};
await regelAssistent.setzeSzene(begegnung.regeln);
```

### Schnelltest in PowerShell

```powershell
Invoke-RestMethod http://127.0.0.1:5174/api/health
Invoke-RestMethod "http://127.0.0.1:5174/api/search?q=verg"
Invoke-RestMethod -Method Post -ContentType application/json -Body '{"id":"srd521:rule/cover"}' http://127.0.0.1:5174/api/open
Start-Process "dndregel://open/srd521:spell/fireball"
```

## 3. JSON-Dateien direkt

- `data/srd/{de,en}/*.json` – Hülle `{schemaVersion, quelle, sprache, eintraege}`, Einträge laut
  [`schema/rule.schema.json`](../schema/rule.schema.json).
- Gleiche `id` in `de/` und `en/` = Sprachfassungen derselben Regel.
- IDs ändern sich nie; spätere SRD-Versionen bekommen eine Weiterleitungstabelle.
- Hausregeln liegen beim Nutzer (`%APPDATA%\de.dafreddyy.regelassistent\custom_rules.{de,en}.json`
  bzw. `daten\` neben der portablen .exe), nicht im Repo.

## Empfehlung für das Studio

Im Studio nur **IDs** speichern (z. B. an NPCs, Begegnungen, Orten). Angezeigt wird:

1. Läuft die App (`/api/health`): Titel/Kurzfassung live per `/api/rules/{id}` holen, Klick → `/api/open`.
2. Sonst: Titel aus den eingebetteten JSON-Dateien, Klick → Deep Link `dndregel://open/{id}`.
