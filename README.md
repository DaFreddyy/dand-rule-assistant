# Regel-Assistent (5E-kompatibel)

Blitzschnelle Regel-Nachschlage-App für Spielleitungen als Windows-.exe: 5E-kompatibel (Regeln 2024), SRD 5.2.1 auf Deutsch und Englisch, umschaltbar.
Jede Regel in unter 3 Sekunden finden, nur über die Tastatur, ohne Internet.

**Status:** v0.7.0 – 1252 Einträge je Sprache, Pins & Szenen, Hausregeln, Schnittstelle zum Kampagnen-Studio, eigenes Symbol, Update-Prüfung. Siehe:

- [docs/ARCHITEKTUR.md](docs/ARCHITEKTUR.md): Tech-Stack, Suche, Datenmodell, UI, API, optionaler LLM-Chat
- [docs/UMSETZUNGSPLAN.md](docs/UMSETZUNGSPLAN.md): Phasen, MVP zuerst
- [docs/INTEGRATION.md](docs/INTEGRATION.md): Anbindung des Kampagnen-Studios (Deep Links, REST-API, Client-Code)
- [schema/rule.schema.json](schema/rule.schema.json): JSON-Schema für Regeleinträge (gemeinsam mit dem Kampagnen-Studio genutzt)
- [data/srd/](data/srd/): SRD 5.2.1 DE + EN (1584 Einträge je Sprache, seit Dezember 2026 inkl. Klassen, Spezies, Hintergründe, Talente), Herkunft in [QUELLEN.md](data/srd/QUELLEN.md)

> **Rolle seit Dezember 2026:** Das Regel-Nachschlagen ist in den [DM-Assistenten](https://github.com/DaFreddyy/dand-dm-assistant) integriert (Modul „Regeln“, `Alt+R`, `#`-Verweise, Hausregeln pro Kampagne).
> Dieses Repo bleibt die **Datenquelle**: Import, Bereinigung, Kuratierung und Tests der Regeldaten (`tools/srd-import`, `data/srd`, `schema/`, Suchfälle).
> Der DM-Assistent übernimmt sie mit `pnpm sync:rules <pfad-zu-diesem-repo>`. Die eigenständige App bleibt als leichtes Zusatzwerkzeug auf Stand v0.7.0, ohne aktive Weiterentwicklung.

## Download

Fertige Versionen liegen unter [Releases](https://github.com/DaFreddyy/dand-rule-assistant/releases): ein Installer und eine portable `.exe` für Windows 10/11.

## Entwickeln

```bash
npm install
npm run dev          # nur Frontend im Browser (http://localhost:1420)
npm run tauri dev    # Desktop-Fenster (braucht Rust + Tauri-Voraussetzungen)
npm run validate     # Regeldaten gegen das Schema prüfen
npm test             # Tests
```

Release bauen: Version in `package.json`, `src-tauri/tauri.conf.json` und `src-tauri/Cargo.toml` erhöhen, dann `git tag vX.Y.Z && git push --tags`. GitHub Actions baut die .exe-Dateien und legt einen Release-Entwurf an.

## Lizenz der Regeltexte

This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.

Eigene Hausregeln liegen im Nutzerordner (`%APPDATA%\dand-rule-assistant\` bzw. `daten\` neben der portablen .exe) und nicht im Repo.
