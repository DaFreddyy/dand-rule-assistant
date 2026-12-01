# Umsetzungsplan – MVP zuerst

Jede Phase endet mit etwas, das **am echten Spieltisch testbar** ist. Ab Phase 3 entsteht bei jedem Schritt eine lauffähige Windows-.exe.

---

## Phase 0 – Fundament (1 Tag) ✅

- Tauri-2-Projekt mit Svelte 5 + TS (`npm create tauri-app`), npm-Workspaces nicht nötig
- Prettier, svelte-check, Vitest, `cargo clippy`
- **GitHub Actions**:
  - `ci.yml`: Lint, Tests, Datenvalidierung (Ubuntu)
  - `release.yml`: Bei Tag `v*` auf `windows-latest` mit `tauri-action` → Installer-.exe + portable .exe als GitHub-Release
- `.gitignore` für Nutzerdaten, README mit Lizenzhinweis

**DoD:** Tag `v0.0.1` erzeugt eine .exe, die unter Windows ein leeres Fenster öffnet.

## Phase 1 – Schema & Startdaten DE + EN (1–2 Tage) ✅

- Schema 1.1 finalisieren (Entwurf liegt vor), TS-Typen generieren, Rust-Structs mit `serde`
- `tools/validate.ts`: Schema, eindeutige IDs, auflösbare Verweise, **Paritätsbericht** (welche IDs fehlen in DE bzw. EN)
- **~30 Kern-Einträge je Sprache** per Hand aus den beiden SRD-PDFs: alle Zustände, Standardaktionen, Konzentration, Deckung, Gelegenheitsangriff, Rasten, Rettungswürfe gegen den Tod, Springen
- Grundgerüst `data/srd/id-map.csv`

**DoD:** `npm run validate` grün, 100 % Parität für die 30 Kern-Einträge.

## Phase 2 – Suchkern (1 Tag) ✅

- MiniSearch-Konfiguration je Sprache (Normalisierung, Präfix, Fuzzy, N-Gramme, `fremdtitel`)
- `tools/build-index.ts`: vorberechnete Indizes `index.de.json` / `index.en.json`
- Testfälle mit dem erwarteten Top-1-Treffer:
  - DE: `verg`→Vergiftet · `konz`→Konzentration · `gelegenheits`→Gelegenheitsangriff · `deck`→Deckung · `vergiftt`→Vergiftet · `poisoned`→Vergiftet
  - EN: `pois`→Poisoned · `conc`→Concentration · `opport`→Opportunity Attack · `cov`→Cover · `concentraton`→Concentration · `vergiftet`→Poisoned
- Benchmark: p95 < 10 ms bei 5000 Einträgen

**DoD:** Alle Suchfälle grün.

## Phase 3 – Spieltisch-UI als .exe = **MVP** (2–3 Tage) ✅ v0.1.0

- Suchleiste mit Autofokus, Trefferliste, Detailkarte, Tastatursteuerung
- Sprachumschalter `DE | EN` + `Strg+L` (Karte bleibt offen), UI-Texte i18n
- Dark/Light, eingebettete Schrift, Zoom
- Tauri: Fenstergröße/-position merken, „Immer im Vordergrund“, globaler Hotkey `Strg+Alt+R`
- Playwright-Test für den Kern-Flow

**DoD:** Release `v0.1.0` (.exe) in einer echten Session benutzt. Findings kommen als GitHub-Issues ins Repo.

## Phase 4 – Aktive Szene / Pins (1 Tag) ✅ v0.2.0

- Pin-Leiste, Shortcuts, Verdrängung mit „Rückgängig“
- Szenen-Presets, gespeichert vom Rust-Backend in `szenen.json` im Nutzerordner
- Drei mitgelieferte Presets in DE/EN

**DoD:** Eine Szene ist mit 2 Tastendrücken geladen und übersteht einen Neustart.

## Phase 5 – Hausregeln (2 Tage) ✅ v0.3.0

- Rust: Nutzerordner ermitteln (portabel vs. `%APPDATA%`), CRUD-Commands, Schema-Validierung, atomares Schreiben, Backups, File-Watcher
- UI: Formular in der Seitenleiste, Badge „Hausregel“, Overlay-Logik `ueberschreibt`, Fallback-Badge „nur DE/EN“
- Button „Datenordner öffnen“

**DoD:** Eine Hausregel lässt sich anlegen, ist sofort auffindbar und übersteht ein App-Update (neue .exe) ohne Verlust.

## Phase 6 – Vollständige SRD-Daten DE + EN (4–6 Tage, parallel zu 4/5 möglich) ✅ v0.4.0 · magische Gegenstände, Monster, Tiere ✅ v0.5.0

- `tools/srd-import` (Python, PyMuPDF): beide PDFs → Rohtext je Abschnitt → Einträge
- Automatische DE↔EN-Zuordnung (Position, strukturelle Merkmale), Prüfliste für Mehrdeutiges, `id-map.csv` final
- Reihenfolge: Regelglossar → Zauber → Ausrüstung → Waffenmeisterschaften
- Kuratierte Kurzfassungen und Mechanik für die Top-150 in beiden Sprachen, der Rest mit automatisch erzeugter Kurzfassung (erster Satz) + Volltext

**DoD:** Paritätsbericht ≥ 99 %, alle SRD-Regeln in beiden Sprachen auffindbar.

## Phase 7 – Schnittstelle zum Kampagnen-Studio (1–2 Tage) ✅ v0.6.0

- axum-API laut ARCHITEKTUR §7, OpenAPI-Datei `docs/api.yaml`
- Deep-Link-Protokoll `dndregel://`, `/api/open`, `/api/scenes/aktiv`
- `docs/INTEGRATION.md` mit Beispielen für den DM-Assistenten

**DoD:** Der DM-Assistent öffnet per Link eine Regel in der laufenden .exe.

## Phase 8 – Feinschliff Auslieferung (1 Tag) ✅ v0.7.0 (ohne Code-Signing)

- App-Icon, Versionsanzeige, Hinweis auf neue Version (nur bei Klick prüfen, nie automatisch online)
- Optional Code-Signing, damit Windows SmartScreen nicht warnt. Das kostet ein Zertifikat, ohne Zertifikat erscheint beim ersten Start „Trotzdem ausführen“.

## Phase 9 – Optional: Regel-Chat mit lokalem LLM (3–5 Tage)

- Ollama-Erkennung, Embeddings beim ersten Start berechnen und im Nutzerordner cachen
- Hybrid-Retrieval, Query-Umschreibung, Chat-Panel (`Strg+J`) mit Streaming und Regel-Chips
- Eval-Set DE + EN

---

## Reihenfolge-Logik

Phasen 0–3 ergeben das **MVP als .exe (≈ 1,5 Wochen)**. Danach folgen 4 + 5 (der größte Mehrwert am Tisch), Phase 6 parallel. Phase 7, wenn das Datenmodell sich bewährt hat. Phase 9 zuletzt.
