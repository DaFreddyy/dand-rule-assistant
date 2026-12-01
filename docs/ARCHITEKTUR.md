# D&D Regel-Assistent – Architektur

> Ziel: Jede Regel in **< 3 Sekunden** finden, mitten in der Session, ohne Maus, ohne Internet.
> Auslieferung: **Windows-.exe** (Installer + portable Einzeldatei).
> Datenbasis: **SRD 5.2.1 Deutsch und Englisch** (CC-BY-4.0, Regeln 2024/„5.5e“), umschaltbar, + eigene Hausregeln.

---

## 1. Tech-Stack

| Schicht               | Wahl                                                                           | Warum                                                                                                                                                                                         |
| --------------------- | ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Desktop-Hülle         | **Tauri 2**                                                                    | Erzeugt eine native Windows-.exe (~10 MB statt ~100 MB bei Electron). Nutzt das in Windows 10/11 vorhandene WebView2. Das Frontend wird **in die .exe eingebettet**, die Regeldaten also mit. |
| Frontend              | **Svelte 5 (SvelteKit, SPA)**                                                  | Kleines Bundle, sehr schnelles Rendern langer Trefferlisten.                                                                                                                                  |
| Suche                 | **MiniSearch** (Web Worker)                                                    | BM25, Präfix + Fuzzy, Feld-Boosting. Zwei vorberechnete Indizes (DE, EN), Umschalten ohne Wartezeit.                                                                                          |
| Backend (in der .exe) | **Rust** (Tauri-Commands + kleiner **axum**-HTTP-Server auf `127.0.0.1`)       | Hausregeln lesen/schreiben, Szenen speichern, REST-API fürs Kampagnen-Studio, Proxy zu Ollama. Wenig Logik, daher überschaubarer Rust-Anteil.                                                 |
| Datenformat           | **JSON** + JSON Schema 2020-12 (Ajv im Build, `jsonschema`-Crate zur Laufzeit) | Lesbar, versionierbar, gemeinsam mit dem Kampagnen-Studio.                                                                                                                                    |
| SRD-Import            | **Python-Skripte** (PyMuPDF) unter `tools/`                                    | Läuft nur zur Entwicklungszeit, nicht in der .exe.                                                                                                                                            |
| Build/Release         | **GitHub Actions** (`windows-latest` + `tauri-action`)                         | Jeder Git-Tag `v*` baut automatisch `Regel-Assistent_x.y.z_x64-setup.exe` und die portable `Regel-Assistent.exe` als GitHub-Release.                                                          |
| Tests                 | Vitest (Suche, Daten), Playwright (Tastatur-Flows), `cargo test` (Backend)     |                                                                                                                                                                                               |

**Bewusste Abwägung:** Electron würde den TypeScript-Server unverändert übernehmen, wäre aber 10× größer und langsamer beim Start. Tauri kostet etwas Rust. Das Backend ist aber klein (Dateien, ein paar HTTP-Routen), und Startzeit zählt am Spieltisch.

### Was der Nutzer bekommt

- **`Regel-Assistent_x.y.z_x64-setup.exe`**: Installer mit Startmenü-Eintrag. Installation pro Benutzer, keine Admin-Rechte nötig. WebView2 ist in Windows 10/11 vorhanden. Falls es fehlt, lädt der Installer es einmalig nach.
- **`Regel-Assistent.exe` (portabel)**: Doppelklick und los, z. B. vom USB-Stick. Liegt neben der .exe ein Ordner `daten/`, landen Hausregeln dort (portabler Modus). Sonst landen sie in `%APPDATA%\dand-rule-assistant\`.
- Kaltstart bis zur Suchbereitschaft: **< 1 s**.

### Entwicklung

```bash
npm install
npm run tauri dev      # Fenster mit Hot-Reload
npm run tauri build    # lokale .exe (unter Windows)
```

Die Entwicklung im Browser (`npm run dev`) bleibt möglich. Das Backend wird dann durch einen Mock ersetzt.

---

## 2. Zwei Sprachen – Konzept

### Grundsatz: eine Regel = eine ID, mehrere Sprachfassungen

```
srd521:condition/poisoned
   ├─ de: „Vergiftet“   (data/srd/de/zustaende.json)
   └─ en: „Poisoned“    (data/srd/en/zustaende.json)
```

- IDs sind **sprachneutral** (englischer Slug, da das englische SRD das Original ist). Links aus dem Kampagnen-Studio funktionieren daher in beiden Sprachen.
- Jede Sprache liegt in eigenen Dateien. Ein SRD-Update einer Sprache berührt die andere nicht.
- Beim Sprachwechsel (`Strg+L` oder der Schalter `DE | EN` oben) bleiben **die offene Karte und die Pins erhalten**. Es wird nur die Fassung getauscht.
- Die UI-Texte (Buttons, Hilfe) wechseln mit, über eine einfache `i18n/de.json` / `en.json`.
- **Gegenseite anzeigen**: `Alt+L` blendet auf der Detailkarte die andere Sprachfassung darunter ein. Das hilft, wenn Spieler das englische Buch nutzen.

### Suche über Sprachgrenzen

Beim Build wird jedem Eintrag der **Titel der anderen Sprache** als niedrig gewichtetes Suchfeld (`fremdtitel`) mitgegeben. Im deutschen Modus findet „poisoned“ also _Vergiftet_, im englischen Modus findet „vergiftet“ _Poisoned_. Englische Aliase müssen dafür nicht mehr von Hand gepflegt werden.

### Zuordnung DE ↔ EN beim Import

Das ist der aufwändigste Teil der Datenaufbereitung, weil die deutsche Fassung anders alphabetisch sortiert ist (z. B. Zauber):

1. **Regelglossar, Zustände, Aktionen**: gleiche Struktur und Reihenfolge der Abschnitte → automatische Zuordnung über Position + Abschnittsüberschrift.
2. **Zauber**: Abgleich über strukturelle Merkmale (Grad, Schule, Zeitaufwand, Reichweite, Komponenten, Wirkungsdauer). Das ist fast immer eindeutig, Mehrdeutiges kommt in eine Prüfliste.
3. **Ausrüstung, Waffenmeisterschaften**: über Tabellenzeilen (Kosten, Gewicht, Schaden).
4. Ergebnis ist `data/srd/id-map.csv` (`id;titel_en;titel_de;status`). Die Datei wird einmal manuell geprüft und ist danach die feste Grundlage für alle späteren Importe.

Fehlt ein Eintrag in einer Sprache, zeigt die App die vorhandene Fassung mit dem Badge „nur EN“ bzw. „nur DE“.

---

## 3. Suche im Detail

### Ziel-Latenz

- Tastendruck bis zur gerenderten Trefferliste: **< 30 ms** (p95)
- Beide Indizes werden beim Build vorberechnet (`MiniSearch.toJSON()`) und in die .exe eingebettet.

### Index-Felder & Gewichtung

| Feld           | Boost | Inhalt                                       |
| -------------- | ----- | -------------------------------------------- |
| `titel`        | 5     | „Vergiftet“                                  |
| `aliase`       | 4     | Synonyme, Abkürzungen („Gift“, „AoO“)        |
| `fremdtitel`   | 3     | Titel in der anderen Sprache („Poisoned“)    |
| `tags`         | 2     | „kampf“, „dunkelheit“                        |
| `kurzfassung`  | 1.5   | Stichpunkte                                  |
| `details`      | 1     | Volltext                                     |
| `titelNgramme` | 0.5   | 3-Gramme des Titels (für deutsche Komposita) |

Zusätzlich wirkt ein Dokument-Boost: ein exakter Titeltreffer zählt ×2, gepinnte Einträge ×1.3.

### Sprachspezifische Normalisierung

- **DE**: Kleinschreibung, ä→a, ö→o, ü→u, ß→ss. Die Eingaben „ae/oe/ue“ werden zusätzlich gemappt. Titel-N-Gramme sorgen für Komposita: „angriff“ findet *Gelegenheits*angriff.
- **EN**: Kleinschreibung, einfacher Plural-Stemmer (attacks → attack).
- **Präfix** ist immer aktiv: „verg“, „konz“, „gelegenheits“, „deck“, „conc“, „opport“.
- **Fuzzy** ab 4 Zeichen (Editierdistanz 0.2 × Wortlänge): „vergiftt“ findet Vergiftet, „concentraton“ findet Concentration.
- **Synonyme**: `data/synonyme.de.json` und `data/synonyme.en.json` werden bei der Abfrage expandiert.

### Filter

Mit einem Präfix in der Eingabe (`z:` Zustand, `a:` Aktion, `m:` Mechanik, `zb:` Zauber, `r:` Ausrüstung, `w:` Waffenmeisterschaft, `h:` Hausregeln) oder mit den Chips. Im englischen Modus funktionieren auch `c: a: m: s: e: w: h:`.

---

## 4. JSON-Datenmodell

Das vollständige Schema liegt in [`schema/rule.schema.json`](../schema/rule.schema.json), echte Daten in [`data/srd/`](../data/srd/) (Herkunft: [`data/srd/QUELLEN.md`](../data/srd/QUELLEN.md)).

### Dateien

```
data/
  srd/
    id-map.csv               # feste Zuordnung ID ↔ Titel DE/EN
    de/ regelglossar.json       # Zustände, Aktionen, Grundmechaniken (154 Einträge)
        zauber.json ausruestung.json waffenmeisterschaften.json   # Phase 6
    en/ (gleiche Dateinamen)
    QUELLEN.md                 # Herkunft, Import-Anleitung, bekannte Lücken
  synonyme.de.json
  synonyme.en.json
  custom_rules.example.de.json  # Vorlage, echte Hausregeln liegen im Nutzerordner
```

Hülle jeder Datei:

```json
{ "schemaVersion": "1.1.0", "quelle": "srd-5.2.1", "sprache": "de", "eintraege": [ ... ] }
```

### Ein Eintrag (gekürzt, deutsche Fassung)

```json
{
  "id": "srd521:condition/poisoned",
  "titel": "Vergiftet",
  "kategorie": "zustand",
  "aliase": ["Gift", "Vergiftung"],
  "tags": ["kampf", "zustand", "nachteil"],
  "kurzfassung": ["Nachteil auf Angriffswürfe", "Nachteil auf Attributswürfe"],
  "mechanik": [
    { "betrifft": "Angriffswürfe", "effekt": "Nachteil" },
    { "betrifft": "Attributswürfe", "effekt": "Nachteil" }
  ],
  "beispiele": ["Nach einem Spinnenbiss greift die Kämpferin mit Nachteil an."],
  "details": "Markdown-Volltext aus dem SRD …",
  "verweise": ["srd521:rule/advantage-disadvantage"],
  "quelle": {
    "typ": "srd",
    "werk": "SRD 5.2.1 (DE)",
    "version": "5.2.1",
    "lizenz": "CC-BY-4.0"
  }
}
```

Die englische Fassung hat **dieselbe `id`**, dieselbe `kategorie` und dieselben `daten`. Nur die Textfelder unterscheiden sich.

### ID-Regeln (wichtig fürs Kampagnen-Studio)

- Format `<namespace>:<typ>/<slug>`, z. B. `srd521:action/dodge`, `srd521:spell/fireball` oder `custom:rule/critical-fumbles`. Die Slugs sind englisch und kleingeschrieben.
- **IDs ändern sich nie.** Bei SRD-Updates leitet `data/srd/id-migration.json` alte IDs weiter.
- Hausregeln können SRD-Regeln **ergänzen oder ersetzen** (`"ueberschreibt": "srd521:rule/concentration"`). Die UI zeigt die Hausregel mit Badge und klappt das Original darunter auf.

### Kategorie-spezifische Daten

Zauber, Ausrüstung und Waffenmeisterschaften haben strukturierte Felder unter `daten`, je Kategorie per Schema geprüft. Diese Felder sind sprachneutral oder sprachspezifisch beschriftet (z. B. Schule „Hervorrufung“ / „Evocation“). Für den Import-Abgleich werden sie zusätzlich normiert (`schuleCode: "evocation"`).

---

## 5. UI/UX-Konzept

```
┌────────────────────────────────────────────────────────────────────────────┐
│ 🔍 [ verg█                                                ]  DE|EN  ☾  ?   │  ← Fokus beim Start
│  Alle · Zustände · Aktionen · Mechanik · Zauber · Ausrüstung · Meister. · Haus │
├────────────────────────────────────────────────────────────────────────────┤
│ 📌 AKTIVE SZENE: [1 Dunkelsicht] [2 Verschleiert] [3 Blind] [4 Verstecken] [+] │
├──────────────────────────────┬─────────────────────────────────────────────┤
│ ▸ Vergiftet        Zustand   │  VERGIFTET                Zustand  📌  EN ↔ │
│   Gift (Schaden)   Mechanik  │  ─────────────────────────────────────────  │
│   Gegengift        Ausrüst.  │  • Nachteil auf Angriffswürfe               │
│                              │  • Nachteil auf Attributswürfe              │
│                              │  MECHANIK                                   │
│                              │  Angriffswürfe ........ Nachteil            │
│                              │  Attributswürfe ....... Nachteil            │
│                              │  BEISPIEL  Nach einem Spinnenbiss …         │
│                              │  ▸ Volltext (SRD)                           │
│                              │  Siehe auch: Vorteil & Nachteil             │
│                              │  Quelle: SRD 5.2.1 DE, S. xx · CC-BY-4.0    │
└──────────────────────────────┴─────────────────────────────────────────────┘
```

- **Zwei Spalten**: Links die Treffer, rechts die Karte. Der erste Treffer ist automatisch ausgewählt, also tippen → lesen.
- **Detailkarte** in fester Reihenfolge: Kurzfassung → Mechanik → Beispiel → Volltext (eingeklappt) → Verweise → Quelle.
- **Keine Menüs, keine Modals** im Spielmodus. Die Einstellungen (Sprache, Theme, Schriftgröße, Datenordner öffnen) liegen in einer Seitenleiste hinter `?`/⚙.
- Bei schmalem Fenster (< 900 px) liegt alles untereinander.
- **Kontrast**: Dunkler Modus als Standard (≥ 15:1), heller Modus ≥ 12:1. Schrift Atkinson Hyperlegible (eingebettet), 17 px, Zoom wird gespeichert. Kategorien sind immer über Farbe **und** Text markiert.
- **Fenster**: Option „Immer im Vordergrund“ und ein globaler Hotkey (`Strg+Alt+R`), der die App aus jeder anderen Anwendung heraus in den Vordergrund holt, mit Fokus in der Suche. So geht's auch, wenn nebenher eine Karte oder ein VTT offen ist.

### Tastatur

| Taste                                   | Aktion                                        |
| --------------------------------------- | --------------------------------------------- |
| beliebiges Zeichen                      | tippt immer in die Suche                      |
| `Strg+K` / `/`                          | Suche fokussieren + markieren                 |
| `↑` `↓` / `Enter`                       | Treffer wählen / Volltext öffnen              |
| `Esc`                                   | Suche leeren → Volltext schließen             |
| `Strg+P` (oder `P` bei leerer Suche)    | Karte pinnen/lösen                            |
| `Alt+1…6` (oder `1–6` bei leerer Suche) | Pin öffnen                                    |
| `Alt+Shift+1…8`                         | Kategorie-Filter                              |
| `Strg+L`                                | Sprache DE ↔ EN                               |
| `Alt+L`                                 | Andere Sprachfassung auf der Karte einblenden |
| `Strg+N`                                | Neue Hausregel                                |
| `Strg+J`                                | Regel-Chat (optional)                         |
| `Strg+Alt+R` (global)                   | App aus dem Hintergrund holen                 |
| `?`                                     | Shortcut-Übersicht                            |

### Aktive Szene (Pins)

- 3–6 Pins. Ab dem 7. Pin wird der älteste verdrängt, mit „Rückgängig“-Toast.
- **Szenen-Presets** wie „Kampf im Dunkeln“ oder „Unterwasser“ lassen sich speichern und laden. Pins speichern IDs, sind also sprachunabhängig.

---

## 6. Hausregeln & Nutzerdaten

- **Speicherort**: `%APPDATA%\dand-rule-assistant\` (installiert) oder `daten\` neben der .exe (portabel). Der Button „Datenordner öffnen“ führt direkt dorthin.
  ```
  custom_rules.de.json    custom_rules.en.json    szenen.json    einstellungen.json    backup/
  ```
- Hausregeln werden **in der Sprache angelegt, in der man gerade arbeitet**. Die Übersetzung ist optional: Eine Hausregel mit derselben ID in der anderen Datei ist die zweite Fassung. Fehlt sie, erscheint die vorhandene Fassung mit Badge.
- Formular in der Seitenleiste (`Strg+N`) mit den Feldern Titel, Kategorie, Tags, Kurzfassung, Details (Markdown) und optional „ergänzt/ersetzt SRD-Regel“ mit Auto-Suggest.
- Das Rust-Backend prüft gültiges JSON, schreibt atomar (temp + rename) und hält 20 Backups je Hausregel-Datei (`backup\`). Wer die Dateien direkt im Editor bearbeitet: Die App lädt sie neu, sobald man ins Fenster zurückkehrt. Ungültige Einträge erscheinen als Warnung in der Fußzeile (mit Details) und werden übersprungen, statt die App zu blockieren.
- Updates der App (neue .exe) ersetzen nur die eingebetteten SRD-Daten. **Hausregeln werden nie angefasst.**

---

## 7. Schnittstelle zum Kampagnen-Studio (DM-Assistent)

1. **Dateien**: Das Studio kann die JSON-Dateien aus dem Repo (`data/srd/**`) selbst einbinden und gegen `schema/rule.schema.json` validieren. Das funktioniert auch ohne laufende Regel-App.
2. **Lokale REST-API**, solange die .exe läuft (`http://127.0.0.1:5174/api`, Port in den Einstellungen änderbar):

| Methode         | Pfad                                   | Zweck                                                                |
| --------------- | -------------------------------------- | -------------------------------------------------------------------- |
| GET             | `/api/rules?kategorie=zustand&lang=de` | Liste (Kernfelder)                                                   |
| GET             | `/api/rules/:id?lang=en`               | Ein Eintrag inkl. Hausregel-Overlay, Fallback auf die andere Sprache |
| GET             | `/api/search?q=verg&lang=de&limit=5`   | Dieselbe Suche wie in der UI                                         |
| GET/PUT         | `/api/scenes/:name`                    | Szenen-Presets                                                       |
| POST            | `/api/open` `{ "id": "…" }`            | Holt die Regel-App in den Vordergrund und öffnet die Karte           |
| POST            | `/api/scenes/aktiv` `{ "ids": [...] }` | Setzt die aktive Szene (z. B. beim Start einer Begegnung)            |
| POST/PUT/DELETE | `/api/custom/:id?lang=de`              | Hausregeln                                                           |
| GET             | `/api/schema`                          | JSON-Schema                                                          |

- **Deep-Link-Protokoll**: Die .exe registriert `dndregel://open/srd521:condition/poisoned`. So kann das Studio Regeln auch verlinken, wenn es eine reine Web-App ist.
- Die API bindet nur an `127.0.0.1`. CORS ist nur für den konfigurierten Origin des Studios offen.

---

## 8. Optional: Lokales LLM mit RAG („Regel-Chat“)

> Ergänzung, kein Ersatz. Die Sofortsuche bleibt der Hauptweg.

```
Frage (+ Verlauf) ─► Query-Umschreibung ─► Hybrid-Retrieval (BM25 + Vektor, RRF) in der aktiven Sprache
                 ◄── Antwort nur aus Kontext, mit [ID]-Zitaten → klickbare Regel-Chips
```

- **Runtime**: [Ollama](https://ollama.com), separat installiert. Die .exe fragt `localhost:11434` über das Rust-Backend an. Ist Ollama nicht erreichbar, ist der Chat ausgeblendet.
- **Modelle**: kleines mehrsprachiges Instruct-Modell der 3–8B-Klasse (Kandidaten z. B. Qwen3 oder Gemma 3, vor der Umsetzung gegen aktuelle Benchmarks für Deutsch prüfen). Embeddings z. B. mit `bge-m3`, das mehrsprachig ist: Deutsche Fragen finden auch englische Chunks.
- **Antwortsprache** folgt der UI-Sprache. Das Retrieval darf beide Sprachen nutzen, die Zitate verweisen auf IDs.
- **Multiturn**: Die letzten 6 Runden bleiben im Kontext. Folgefragen werden in eigenständige Suchanfragen umgeschrieben.
- Hausregeln, die überschreiben, werden im Prompt als vorrangig markiert.
- **Qualität**: Eval-Set von 40 Fragen (DE + EN) mit Soll-IDs, Ziel Recall@6 ≥ 90 %, keine Antwort ohne Zitat.

---

## 9. Projektstruktur

```
dand-rule-assistant/
├─ src/                 # Svelte-Frontend (lib/search, lib/i18n, lib/components)
├─ src-tauri/           # Rust: Commands, axum-API, Datei-IO, Hotkey, Deep-Link
├─ data/                # Regeldaten (eingebettet beim Build)
├─ i18n/de.json en.json # UI-Texte
├─ schema/rule.schema.json
├─ tools/
│  ├─ srd-import/       # PDF → Rohtext → Einträge → Zuordnung DE↔EN (Python)
│  ├─ build-index.ts    # vorberechnete MiniSearch-Indizes je Sprache
│  └─ validate.ts       # Schema, eindeutige IDs, Verweise, DE/EN-Vollständigkeit
├─ tests/search-cases.de.json, search-cases.en.json, e2e/
├─ .github/workflows/   # ci.yml, release.yml (Windows-.exe)
└─ docs/
```

---

## 10. Lizenz & Namensnennung

Beide SRD-Fassungen stehen unter CC-BY-4.0. Die App zeigt unter `?` die Namensnennung **in beiden Sprachen** (wörtlich aus dem jeweiligen SRD übernommen), und jede SRD-Karte nennt Werk, Sprache und Seite. Eigene Kurzfassungen und Beispiele sind als eigene Formulierung gekennzeichnet, `details` enthält den SRD-Text. Inhalte aus Kaufbüchern gehören nicht in `data/srd/`. Wer sie privat nutzen möchte, legt sie als Hausregel im Nutzerordner ab, nie im öffentlichen Repo.
