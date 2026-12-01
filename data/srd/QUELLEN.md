# Quellen der SRD-Daten

Die Dateien in `data/srd/` werden von `tools/srd-import/` erzeugt – **nicht von Hand bearbeiten**.
Kuratierte Kurzfassungen, Mechanik-Tabellen, Beispiele, Aliase und Tags liegen in
`tools/srd-import/kuratiert/{de,en}.json` und überstehen jeden Neu-Import.

| Sprache | Offizielles Original                                     | Markdown-Fassung (Import-Quelle)                                              | Stand                       |
| ------- | -------------------------------------------------------- | ----------------------------------------------------------------------------- | --------------------------- |
| EN      | `SRD_CC_v5.2.1.pdf` (Wizards of the Coast, Mai 2025)     | [oldmanumby/dnd.srd.5.2.1](https://github.com/oldmanumby/dnd.srd.5.2.1)       | `af537072cc95` (2026-06-19) |
| DE      | `DE_SRD_CC_v5.2.1.pdf` (Wizards of the Coast, Dez. 2025) | [netzrenner/dnd.srd.5.2.1-de](https://github.com/netzrenner/dnd.srd.5.2.1-de) | `c157f2173d8b` (2026-08-02) |

Beide PDFs: https://www.dndbeyond.com/srd · Lizenz: CC-BY-4.0.
Die DE↔EN-Zuordnung stammt aus `notes-german/translation_map.yaml` der deutschen Fassung.
Waffen werden über (Gruppe, Schaden, Schadensart, Meisterschaft, Kosten) zugeordnet, Rüstungen über
ihre Tabellenposition (mit RK-Gegenprüfung), Waffeneigenschaften und Meisterschaften über eine feste
Namensliste im Importer.

| Datei                        | Inhalt                                                                                                        | Einträge je Sprache |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------- | ------------------- |
| `regelglossar.json`          | Zustände, Aktionen, Grundmechaniken                                                                           | 154                 |
| `zauber.json`                | alle Zauber mit Grad, Schule, Komponenten, Konzentration, Ritual, Klassen                                     | 338                 |
| `ausruestung.json`           | 38 Waffen, 10 Waffeneigenschaften, 13 Rüstungen, 81 Abenteurerausrüstung, 25 Werkzeuge                        | 167                 |
| `waffenmeisterschaften.json` | 8 Meisterschaften inkl. Waffenliste                                                                           | 8                   |
| `magische_gegenstaende.json` | magische Gegenstände mit Art, Seltenheit, Einstimmung                                                         | 257                 |
| `kreaturen.json`             | Monster und Tiere mit Werten und Aktionen                                                                     | 327                 |
| `klassen.json`               | 12 Klassen, Klassen- und Unterklassenmerkmale, Unterklassen, Zauberlisten, Metamagie, Schauerliche Anrufungen | 302                 |
| `herkunft.json`              | 9 Spezies, 4 Hintergründe                                                                                     | 13                  |
| `talente.json`               | Herkunfts-, allgemeine, Kampfstil-Talente und Epische Gaben                                                   | 17                  |

## Neu importieren

```bash
git clone --depth 1 https://github.com/oldmanumby/dnd.srd.5.2.1 /tmp/srd-en
git clone --depth 1 https://github.com/netzrenner/dnd.srd.5.2.1-de /tmp/srd-de
pip install pyyaml
python3 tools/srd-import/import_srd.py --en /tmp/srd-en --de /tmp/srd-de
npm run validate
```

## Bekannte Lücken und Korrekturen

Belegte Fehler der Markdown-Quellen korrigiert der Importer (`KORREKTUREN` in `import_srd.py`),
jeweils gegengeprüft mit der anderen Sprachfassung. Außerdem: englische Silbentrennung aus dem PDF
(„crea- ture“), Feldnamen ohne Fettdruck und Absätze ohne Umbruch werden automatisch bereinigt.

- **Summon Dragon (EN)**: Die Datei fehlt; der Text steckt als Zitatblock am Ende von
  `Suggestion.md` → wird dort herausgelöst (und aus _Suggestion_ entfernt).
- **Dragon Slayer (EN)**: Vor der Kopfzeile steht ein Absatz aus _Dust of Sneezing_ → entfernt.
- **Cubic Gate, Potion of Poison (EN)**: Kopfzeile fehlt → Seltenheit aus der deutschen Fassung.
- **Vorpal Sword (EN)** und **Gepackt halten (DE)**: Volltext abgebrochen → Karte zeigt
  „⚠ Quelltext unvollständig – siehe andere Sprache (Alt+L)“ (automatisch bei < 35 % Textlänge).
- **Ancient Blue Dragon, Werewolf, Winter Wolf (EN)**: Wertekasten fehlt bzw. Datei leer → Kreatur
  fehlt vorerst in beiden Sprachen.
- **Shield (EN)**: In der Quelle fehlt „_Magic Missile_“ am Satzende → korrigiert
  (deutsch: „… keinen Schaden durch Magisches Geschoss“).
- **Glyph of Warding (EN)**: Ein Wort am Satzende fehlt in der Quelle; Volltext unverändert übernommen.

- **Gepackt halten (DE)**: Der Markdown-Fassung fehlen die Unterabschnitte „Zustand Gepackt“,
  „Ein Griff pro Hand“ und „Befreien“, die im englischen Original stehen. Die kuratierte
  Kurzfassung deckt die Regeln ab; der Volltext ist unvollständig.

### Charakteroptionen (Klassen, Herkunft, Talente)

- Klassen werden an ihrer Gliederung (##/###) zwischen DE und EN zugeordnet. Optionen (Metamagie,
  Schauerliche Anrufungen) und Merkmale derselben Stufe stehen je Sprache alphabetisch – sie werden
  über gemeinsame Fachbegriffe (Zauber, Glossar), Zahlen und Textlänge gepaart; zwei Metamagie-Optionen
  sind fest zugeordnet (`FESTE_PAARE`).
- Zauberlisten nennen einzelne Zauber anders als die Zauberkarten der DE-Fassung („Fliegen“/„Flug“,
  „Springen“/„Sprung“, „Verwünschen“/„Verwünschung“) – die Listennamen sind als Aliase kuratiert.
  Die DE-Zauberkarte „Leicht“ heißt korrekt „Licht“ (so in allen Zauberlisten).
- Die EN-Zauberlisten enthalten einige Zauber, die nicht im SRD stehen (z. B. _Friends_, _Feign Death_);
  sie bleiben als Text ohne Verweis.
