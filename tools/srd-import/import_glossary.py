#!/usr/bin/env python3
"""Importiert das Regelglossar des SRD 5.2.1 (DE + EN) in das Datenmodell der App.

Quellen (Markdown-Fassungen der offiziellen PDFs, siehe data/srd/QUELLEN.md):
  EN: https://github.com/oldmanumby/dnd.srd.5.2.1
  DE: https://github.com/netzrenner/dnd.srd.5.2.1-de  (aus DE_SRD_CC_v5.2.1.pdf übertragen)

Aufruf:
  python3 tools/srd-import/import_glossary.py --en <pfad-en-repo> --de <pfad-de-repo>

Erzeugt data/srd/{de,en}/regelglossar.json. Kuratierte Felder (Kurzfassung, Mechanik,
Beispiele, Aliase, Tags) aus tools/srd-import/kuratiert/{de,en}.json überschreiben die
automatisch erzeugten Werte, damit ein erneuter Import keine Handarbeit verliert.
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

import yaml

WURZEL = Path(__file__).resolve().parents[2]
KURATIERT = Path(__file__).resolve().parent / "kuratiert"
SCHEMA_VERSION = "1.1.0"

# EN-Tag im Dateinamen → (ID-Typ, Kategorie)
TAGS = {
    "Condition": ("condition", "zustand"),
    "Action": ("action", "aktion"),
    "Area_of_Effect": ("area", "mechanik"),
    "Hazard": ("hazard", "mechanik"),
    "Attitude": ("attitude", "mechanik"),
}
# Einträge ohne Tag, die am Tisch als Aktion nachgeschlagen werden
SONDER_KATEGORIE = {"Opportunity_Attacks": ("aktion", {"de": "Reaktion", "en": "Reaction"})}

QUELLE = {
    "de": {"werk": "Systemreferenzdokument 5.2.1 (DE)", "abschnitt": "Regelglossar"},
    "en": {"werk": "System Reference Document 5.2.1 (EN)", "abschnitt": "Rules Glossary"},
}

MAX_PUNKTE = 6
MAX_LAENGE = 160


def slug(text: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return re.sub(r"-+", "-", s)


def stamm_und_tag(dateiname: str) -> tuple[str, str | None]:
    """'Poisoned_[Condition].md' → ('Poisoned', 'Condition')"""
    stamm = dateiname.removesuffix(".md")
    m = re.match(r"^(.*?)_\[(.+)\]$", stamm)
    return (m.group(1), m.group(2)) if m else (stamm, None)


# ---------------------------------------------------------------- Text-Helfer

ABKUERZUNGEN = ["z. B.", "d. h.", "u. a.", "z.B.", "d.h.", "ca.", "bzw.", "evtl.", "ggf.", "usw.", "e.g.", "i.e.", "etc."]


def erster_satz(text: str) -> str:
    geschuetzt = text
    for i, a in enumerate(ABKUERZUNGEN):
        geschuetzt = geschuetzt.replace(a, f"\x00{i}\x00")
    m = re.match(r"^(.+?[.!?])(?=\s+[A-ZÄÖÜ\"„(]|\s*$)", geschuetzt, re.S)
    satz = m.group(1) if m else geschuetzt
    for i, a in enumerate(ABKUERZUNGEN):
        satz = satz.replace(f"\x00{i}\x00", a)
    return satz.strip()


def kuerzen(text: str, laenge: int = MAX_LAENGE) -> str:
    text = re.sub(r"\s+", " ", text).strip()
    if len(text) <= laenge:
        return text
    schnitt = text[: laenge - 1].rsplit(" ", 1)[0].rstrip(",;:")
    return schnitt + "…"


def ohne_markdown(text: str) -> str:
    text = re.sub(r"\*\*(.+?)\*\*", r"\1", text)
    text = re.sub(r"(?<!\*)\*(?!\*)(.+?)(?<!\*)\*(?!\*)", r"\1", text)
    text = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", text)
    return text


# Label ohne Fettdruck, z. B. „Ability Checks and Attacks Affected. You have …“
KLEINWOERTER = r"(?:and|or|of|the|a|an|to|in|on|at|for|with|und|oder|der|die|das|im|am|zu|mit)"
LABEL_OHNE_FETT = re.compile(
    rf"^([A-ZÄÖÜ][\w'’-]*(?: (?:[A-ZÄÖÜ][\w'’-]*|{KLEINWOERTER})){{1,6}})\. (.+)$", re.S
)


SIEHE_AUCH = re.compile(r"^(Siehe auch|See also)\b", re.I)


def absaetze(body: str) -> list[str]:
    return [a.strip() for a in re.split(r"\n\s*\n", body) if a.strip()]


def kurzfassung(body: str) -> list[str]:
    """Stichpunkte aus „**Label.** Text“-Absätzen, sonst die ersten Sätze."""
    punkte: list[str] = []
    einleitung: list[str] = []
    for absatz in absaetze(body):
        if absatz.startswith(("|", "#", ">")):
            continue
        m = re.match(r"^\*\*(.+?)\*\*\s*(.*)$", absatz, re.S) or LABEL_OHNE_FETT.match(absatz)
        if m:
            label = ohne_markdown(m.group(1)).strip().rstrip(".:")
            rest = ohne_markdown(m.group(2)).strip()
            punkte.append(kuerzen(f"{label}: {erster_satz(rest)}" if rest else label))
        elif absatz.startswith(("- ", "* ")):
            for zeile in absatz.splitlines():
                zeile = re.sub(r"^\s*[-*]\s+", "", zeile).strip()
                if not zeile:
                    continue
                lm = re.match(r"^\*\*(.+?)\*\*\s*(.*)$", zeile)
                if lm:
                    label = ohne_markdown(lm.group(1)).strip().rstrip(".:")
                    rest = ohne_markdown(lm.group(2)).strip()
                    punkte.append(kuerzen(f"{label}: {erster_satz(rest)}" if rest else label))
                else:
                    punkte.append(kuerzen(ohne_markdown(zeile)))
        elif not punkte:
            einleitung.append(ohne_markdown(absatz))

    punkte = [p for p in punkte if not SIEHE_AUCH.match(p)]
    if not punkte:
        saetze: list[str] = []
        rest = " ".join(einleitung)
        while rest and len(saetze) < 2:
            satz = erster_satz(rest)
            if not SIEHE_AUCH.match(satz):
                saetze.append(kuerzen(satz))
            rest = rest[len(satz):].strip()
        return saetze or ["(siehe Volltext)"]

    # Einleitung voranstellen, wenn sie eine echte Regel enthält (nicht nur „…folgende Effekte:“)
    if einleitung:
        satz = erster_satz(einleitung[0])
        if not re.search(r"(folgende[rns]?|following)\s+(\w+\s+)?(Effekte?|effects?)", satz, re.I):
            punkte.insert(0, kuerzen(satz))
    return punkte[:MAX_PUNKTE]


# ---------------------------------------------------------------- Links (DE)

WIKILINK = re.compile(r"\[\[([^\]|]+)(?:\|([^\]]+))?\]\]")


def links_aufloesen(text: str, stamm_zu_id: dict[str, str]) -> tuple[str, list[str]]:
    """Ersetzt [[ziel|label]] durch label und sammelt Verweise auf Glossar-Einträge."""
    verweise: list[str] = []

    def ersetze(m: re.Match[str]) -> str:
        ziel, label = m.group(1), m.group(2)
        datei = ziel.split("#")[0].split("/")[-1]
        if datei in stamm_zu_id and stamm_zu_id[datei] not in verweise:
            verweise.append(stamm_zu_id[datei])
        return label or datei.replace("_", " ")

    return WIKILINK.sub(ersetze, text), verweise


# ---------------------------------------------------------------- Import


def lies_eintrag(pfad: Path) -> tuple[str, str]:
    text = pfad.read_text(encoding="utf-8").replace("\r\n", "\n")
    m = re.match(r"^#\s+(.+?)\n(.*)$", text, re.S)
    if not m:
        raise ValueError(f"keine H1-Überschrift in {pfad}")
    return m.group(1).strip(), m.group(2).strip()


def git_stand(repo: Path) -> str:
    try:
        return subprocess.check_output(["git", "-C", str(repo), "rev-parse", "HEAD"], text=True).strip()
    except Exception:
        return "unbekannt"


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--en", type=Path, required=True, help="Pfad zum EN-Markdown-Repo")
    ap.add_argument("--de", type=Path, required=True, help="Pfad zum DE-Markdown-Repo")
    args = ap.parse_args()

    karte = yaml.safe_load((args.de / "notes-german/translation_map.yaml").read_text(encoding="utf-8"))
    paare = [
        (e["en"].removeprefix("en/"), e["de"].removeprefix("de/"))
        for e in karte["entries"]
        if "/Rules_Glossary_Each/" in e.get("en", "") and e.get("de")
    ]
    if not paare:
        print("Keine Glossar-Einträge in translation_map.yaml gefunden.", file=sys.stderr)
        return 1

    # Pass 1: IDs festlegen
    eintraege = []
    stamm_zu_id: dict[str, str] = {}
    for en_rel, de_rel in sorted(paare):
        en_stamm, en_tag = stamm_und_tag(Path(en_rel).name)
        typ, kategorie = TAGS.get(en_tag or "", ("rule", "mechanik"))
        eintrag_id = f"srd521:{typ}/{slug(en_stamm)}"
        if eintrag_id in stamm_zu_id.values():
            raise ValueError(f"ID doppelt: {eintrag_id}")
        stamm_zu_id[Path(de_rel).name.removesuffix(".md")] = eintrag_id
        stamm_zu_id[Path(en_rel).name.removesuffix(".md")] = eintrag_id
        eintraege.append((eintrag_id, en_stamm, en_tag, kategorie, en_rel, de_rel))

    kuratiert = {
        s: json.loads((KURATIERT / f"{s}.json").read_text(encoding="utf-8")) if (KURATIERT / f"{s}.json").exists() else {}
        for s in ("de", "en")
    }

    # Pass 2: Inhalte je Sprache
    ausgabe: dict[str, list[dict]] = {"de": [], "en": []}
    verweise_je_id: dict[str, list[str]] = {}
    roh: dict[str, dict[str, tuple[str, str, str | None]]] = {"de": {}, "en": {}}
    for eintrag_id, en_stamm, en_tag, kategorie, en_rel, de_rel in eintraege:
        for sprache, repo, rel in (("en", args.en, en_rel), ("de", args.de, de_rel)):
            ueberschrift, body = lies_eintrag(repo / rel)
            body, verweise = links_aufloesen(body, stamm_zu_id)
            verweise = [v for v in verweise if v != eintrag_id]
            verweise_je_id.setdefault(eintrag_id, [])
            for v in verweise:  # Verweise sind sprachneutral → Vereinigung beider Sprachen
                if v not in verweise_je_id[eintrag_id]:
                    verweise_je_id[eintrag_id].append(v)
            m = re.match(r"^(.*?)\s*\[(.+)\]$", ueberschrift)
            titel, tag = (m.group(1), m.group(2)) if m else (ueberschrift, None)
            roh[sprache][eintrag_id] = (titel, body, tag)

    for eintrag_id, en_stamm, en_tag, kategorie, _, _ in eintraege:
        for sprache in ("de", "en"):
            titel, body, tag = roh[sprache][eintrag_id]
            e: dict = {"id": eintrag_id, "titel": titel, "kategorie": kategorie}
            unterkategorie = tag.replace("_", " ") if tag else None
            if en_stamm in SONDER_KATEGORIE:
                e["kategorie"], namen = SONDER_KATEGORIE[en_stamm]
                unterkategorie = namen[sprache]
            if unterkategorie:
                e["unterkategorie"] = unterkategorie
            e["kurzfassung"] = kurzfassung(body)
            e["details"] = body
            if verweise_je_id[eintrag_id]:
                e["verweise"] = verweise_je_id[eintrag_id]
            e["quelle"] = {"typ": "srd", **QUELLE[sprache], "version": "5.2.1", "lizenz": "CC-BY-4.0"}

            # Kuratierte Felder haben Vorrang
            for feld, wert in kuratiert[sprache].get(eintrag_id, {}).items():
                e[feld] = wert
            # Feldreihenfolge wie im Schema
            reihenfolge = ["id", "titel", "kategorie", "unterkategorie", "aliase", "tags", "kurzfassung",
                           "mechanik", "beispiele", "details", "verweise", "quelle"]
            ausgabe[sprache].append({k: e[k] for k in reihenfolge if k in e})

    unbekannt = {i for s in kuratiert.values() for i in s} - {e[0] for e in eintraege}
    if unbekannt:
        print(f"Warnung: kuratierte IDs ohne Glossar-Eintrag: {sorted(unbekannt)}", file=sys.stderr)

    for sprache in ("de", "en"):
        ziel = WURZEL / "data/srd" / sprache / "regelglossar.json"
        ziel.parent.mkdir(parents=True, exist_ok=True)
        inhalt = {"schemaVersion": SCHEMA_VERSION, "quelle": "srd-5.2.1", "sprache": sprache, "eintraege": ausgabe[sprache]}
        ziel.write_text(json.dumps(inhalt, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"{ziel.relative_to(WURZEL)}: {len(ausgabe[sprache])} Einträge")

    print(f"Quellen: EN {git_stand(args.en)[:12]} · DE {git_stand(args.de)[:12]}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
