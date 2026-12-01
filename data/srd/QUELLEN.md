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

## Neu importieren

```bash
git clone --depth 1 https://github.com/oldmanumby/dnd.srd.5.2.1 /tmp/srd-en
git clone --depth 1 https://github.com/netzrenner/dnd.srd.5.2.1-de /tmp/srd-de
pip install pyyaml
python3 tools/srd-import/import_glossary.py --en /tmp/srd-en --de /tmp/srd-de
npm run validate
```

## Bekannte Lücken in der Quelle

- **Gepackt halten (DE)**: Der Markdown-Fassung fehlen die Unterabschnitte „Zustand Gepackt“,
  „Ein Griff pro Hand“ und „Befreien“, die im englischen Original stehen. Die kuratierte
  Kurzfassung deckt die Regeln ab; der Volltext ist unvollständig.
