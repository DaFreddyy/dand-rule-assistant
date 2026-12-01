# D&D Regel-Assistent

Blitzschnelle Regel-Nachschlage-App für Dungeon Master als Windows-.exe: D&D 5e (Regeln 2024), SRD 5.2.1 auf Deutsch und Englisch, umschaltbar.
Jede Regel in unter 3 Sekunden finden, nur über die Tastatur, ohne Internet.

**Status:** Planung. Siehe:

- [docs/ARCHITEKTUR.md](docs/ARCHITEKTUR.md): Tech-Stack, Suche, Datenmodell, UI, API, optionaler LLM-Chat
- [docs/UMSETZUNGSPLAN.md](docs/UMSETZUNGSPLAN.md): Phasen, MVP zuerst
- [schema/rule.schema.json](schema/rule.schema.json): JSON-Schema für Regeleinträge (gemeinsam mit dem Kampagnen-Studio genutzt)
- [data/beispiele/](data/beispiele/): Beispieleinträge

## Lizenz der Regeltexte

This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.

Eigene Hausregeln liegen im Nutzerordner (`%APPDATA%\dand-rule-assistant\` bzw. `daten\` neben der portablen .exe) und nicht im Repo.
