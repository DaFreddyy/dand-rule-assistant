#!/usr/bin/env python3
"""Importiert das SRD 5.2.1 (DE + EN) in das Datenmodell der App.

Inhalte: Regelglossar, Zauber, Waffen (+ Eigenschaften, Meisterschaften), Rüstungen,
Abenteurerausrüstung, Werkzeug, magische Gegenstände, Monster und Tiere.

Quellen (Markdown-Fassungen der offiziellen PDFs, siehe data/srd/QUELLEN.md):
  EN: https://github.com/oldmanumby/dnd.srd.5.2.1
  DE: https://github.com/netzrenner/dnd.srd.5.2.1-de  (aus DE_SRD_CC_v5.2.1.pdf übertragen)

Aufruf:
  python3 tools/srd-import/import_srd.py --en <pfad-en-repo> --de <pfad-de-repo>

Erzeugt data/srd/{de,en}/{regelglossar,zauber,ausruestung,waffenmeisterschaften,
magische_gegenstaende,kreaturen}.json. Kuratierte Felder (Kurzfassung, Mechanik,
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
    m = re.match(r"^(.+?(?<!\d)[.!?])(?=\s+[A-ZÄÖÜ\"„(]|\s*$)", geschuetzt, re.S)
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
    # Reste kaputter Kursivschrift aus der Quelle („*Gate: … Gate* ,“)
    text = text.replace("*", "")
    return re.sub(r"\s+([,.;:])", r"\1", text)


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


REIHENFOLGE = ["id", "titel", "kategorie", "unterkategorie", "aliase", "tags", "kurzfassung",
               "mechanik", "beispiele", "details", "verweise", "daten", "quelle"]

Paar = dict[str, dict]  # {"de": eintrag, "en": eintrag}


def quelle(sprache: str, abschnitt: dict[str, str]) -> dict:
    werk = QUELLE[sprache]["werk"]
    return {"typ": "srd", "werk": werk, "abschnitt": abschnitt[sprache], "version": "5.2.1", "lizenz": "CC-BY-4.0"}


def paare_aus_karte(karte: dict, teilpfad: str) -> list[tuple[str, str]]:
    return sorted(
        (e["en"].removeprefix("en/"), e["de"].removeprefix("de/"))
        for e in karte["entries"]
        if teilpfad in e.get("en", "") and e.get("de")
    )


# ---------------------------------------------------------------- Regelglossar


def importiere_glossar(en: Path, de: Path, karte: dict) -> list[Paar]:
    paare = paare_aus_karte(karte, "/Rules_Glossary_Each/")
    if not paare:
        raise SystemExit("Keine Glossar-Einträge in translation_map.yaml gefunden.")

    eintraege = []
    stamm_zu_id: dict[str, str] = {}
    for en_rel, de_rel in paare:
        en_stamm, en_tag = stamm_und_tag(Path(en_rel).name)
        typ, kategorie = TAGS.get(en_tag or "", ("rule", "mechanik"))
        eintrag_id = f"srd521:{typ}/{slug(en_stamm)}"
        if eintrag_id in stamm_zu_id.values():
            raise ValueError(f"ID doppelt: {eintrag_id}")
        stamm_zu_id[Path(de_rel).name.removesuffix(".md")] = eintrag_id
        stamm_zu_id[Path(en_rel).name.removesuffix(".md")] = eintrag_id
        eintraege.append((eintrag_id, en_stamm, kategorie, en_rel, de_rel))

    roh: dict[str, dict[str, tuple[str, str, str | None]]] = {"de": {}, "en": {}}
    verweise_je_id: dict[str, list[str]] = {}
    for eintrag_id, _, _, en_rel, de_rel in eintraege:
        verweise_je_id[eintrag_id] = []
        for sprache, repo, rel in (("en", en, en_rel), ("de", de, de_rel)):
            ueberschrift, body = lies_eintrag(repo / rel)
            body, verweise = links_aufloesen(body, stamm_zu_id)
            for v in verweise:  # Verweise sind sprachneutral → Vereinigung beider Sprachen
                if v != eintrag_id and v not in verweise_je_id[eintrag_id]:
                    verweise_je_id[eintrag_id].append(v)
            m = re.match(r"^(.*?)\s*\[(.+)\]$", ueberschrift)
            titel, tag = (m.group(1), m.group(2)) if m else (ueberschrift, None)
            roh[sprache][eintrag_id] = (titel, body, tag)

    ergebnis: list[Paar] = []
    for eintrag_id, en_stamm, kategorie, _, _ in eintraege:
        paar: Paar = {}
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
            e["quelle"] = quelle(sprache, {"de": "Regelglossar", "en": "Rules Glossary"})
            paar[sprache] = e
        ergebnis.append(paar)
    return ergebnis


# ---------------------------------------------------------------- Zauber

SCHULEN_DE = {  # Tabelle „Die Schulen der Magie“ im deutschen SRD
    "abjuration": "Bannmagie", "conjuration": "Beschwörungsmagie", "divination": "Erkenntnismagie",
    "enchantment": "Verzauberungsmagie", "evocation": "Hervorrufungsmagie", "illusion": "Illusionsmagie",
    "necromancy": "Nekromantie", "transmutation": "Verwandlungsmagie",
}
SCHULEN_EN = ["Abjuration", "Conjuration", "Divination", "Enchantment", "Evocation", "Illusion", "Necromancy", "Transmutation"]
FELDER = {
    "en": {"zeit": "Casting Time", "reichweite": "Range", "komponenten": "Components", "dauer": "Duration"},
    "de": {"zeit": "Zeitaufwand", "reichweite": "Reichweite", "komponenten": "Komponenten", "dauer": "Wirkungsdauer"},
}
ZAUBER_TEXTE = {
    "de": {"grad": "Grad", "trick": "Zaubertrick", "zeit": "Zeitaufwand", "reichweite": "Reichweite",
           "komponenten": "Komponenten", "dauer": "Wirkungsdauer", "ritual": "Ritual", "konz": "Konzentration",
           "klassen": "Klassen"},
    "en": {"grad": "Level", "trick": "Cantrip", "zeit": "Casting Time", "reichweite": "Range",
           "komponenten": "Components", "dauer": "Duration", "ritual": "Ritual", "konz": "Concentration",
           "klassen": "Classes"},
}


def absaetze_zusammenfuegen(body: str) -> list[str]:
    """PDF-Artefakte: Absätze, die mitten im Satz umbrechen, wieder verbinden."""
    teile: list[str] = []
    for a in absaetze(body):
        if (teile and not re.search(r"[.!?:)\"”*|]$", teile[-1]) and not teile[-1].startswith(("*", "|", "#"))
                and re.match(r"^[a-zäöüß0-9]", a)):
            teile[-1] = f"{teile[-1]} {a}"
        else:
            teile.append(a)
    return teile


# Belegte Fehler in den Markdown-Quellen (gegengeprüft mit der jeweils anderen Sprachfassung).
# Format: (Sprache, "Ordner/Dateiname") → [(falsch, richtig)]
KORREKTUREN: dict[tuple[str, str], list[tuple[str, str]]] = {
    ("en", "Spells_Each/Shield.md"): [
        ("*Magic Missile*spell", "*Magic Missile* spell"),
        ("you take no damage from .", "you take no damage from *Magic Missile*."),
    ],
}
FELD_NAMEN = "Casting Time|Range|Components|Duration|Zeitaufwand|Reichweite|Komponenten|Wirkungsdauer"
TRENN_AUSNAHMEN = {"or", "and", "to", "nor", "but", "through"}


def bereinige_quelle(body: str, sprache: str, pfad: Path) -> str:
    dateiname = f"{pfad.parent.name}/{pfad.name}"
    for falsch, richtig in KORREKTUREN.get((sprache, dateiname), []):
        if falsch not in body:
            print(f"Warnung: Korrektur für {dateiname} greift nicht mehr – Quelle geändert?", file=sys.stderr)
        body = body.replace(falsch, richtig)
    # Feldzeilen ohne Fettdruck („Casting Time: …“) wie die übrigen behandeln
    body = re.sub(rf"^({FELD_NAMEN}):\s*", r"**\1:** ", body, flags=re.M)
    # „***Label.***“ mitten im Absatz → eigener Absatz
    body = re.sub(r"(?<=\S)\*\*\*(?=[A-ZÄÖÜ])", "\n\n***", body)
    if sprache == "en":
        # Silbentrennung aus dem PDF („crea- ture“), aber nicht „one- or two-handed“
        body = re.sub(
            r"\b([a-z]+)- ([a-z]{2,})\b",
            lambda m: m.group(0) if m.group(2) in TRENN_AUSNAHMEN else m.group(1) + m.group(2),
            body,
        )
    return body


# In der EN-Quelle steckt „Summon Dragon“ als Zitatblock am Ende von „Suggestion.md“.
EINGEBETTET = {"Summon_Dragon.md": ("Suggestion.md", "> # Summon Dragon")}


def zauber_quelltext(repo: Path, rel: str, sprache: str) -> str | None:
    """Liest eine Zauberdatei; trennt eingebettete fremde Zauber ab bzw. rettet sie."""
    pfad = repo / rel
    if sprache == "en":
        for ziel, (traeger, marke) in EINGEBETTET.items():
            if pfad.name == traeger and pfad.exists():
                return pfad.read_text(encoding="utf-8").split("\n" + marke)[0]
            if pfad.name == ziel and not pfad.exists():
                t = (pfad.parent / traeger).read_text(encoding="utf-8")
                if marke not in t:
                    return None
                teil = t[t.index(marke):]
                # Zitatzeichen entfernen; der mitgelieferte Wertekasten bleibt im Volltext
                zeilen = [re.sub(r"^>\s?", "", z) for z in teil.splitlines()]
                # offene Klammer über Leerzeilen hinweg wieder zusammenführen („…image of a / dragon…)“)
                erg: list[str] = []
                for z in zeilen:
                    if erg and erg[-1].count("(") > erg[-1].count(")"):
                        if not z.strip():
                            continue
                        erg[-1] = f"{erg[-1]} {z.strip()}"
                    else:
                        erg.append(z)
                return "\n".join(erg)
    return pfad.read_text(encoding="utf-8") if pfad.exists() else None


def parse_zauber(pfad: Path, sprache: str, text: str | None = None) -> dict:
    if text is None:
        titel, body = lies_eintrag(pfad)
    else:
        m = re.match(r"^#\s+(.+?)\n(.*)$", text.replace("\r\n", "\n").strip(), re.S)
        titel, body = m.group(1).strip(), m.group(2).strip()
    body = bereinige_quelle(body, sprache, pfad)
    teile = absaetze_zusammenfuegen(body)
    kopf = teile[0].strip("*").strip()
    m = re.match(r"^(.*?)\s*\((.*)\)$", kopf)
    art, klassen = (m.group(1), [k.strip() for k in m.group(2).split(",")]) if m else (kopf, [])
    felder: dict[str, str] = {}
    beschreibung: list[str] = []
    for a in teile[1:]:
        fm = re.match(r"^\*\*(.+?):\*\*\s*(.*)$", a, re.S)
        if fm and not beschreibung:
            felder[fm.group(1).strip()] = re.sub(r"\s+", " ", fm.group(2)).strip()
        else:
            beschreibung.append(a)
    return {"titel": titel, "art": art, "klassen": klassen, "felder": felder, "beschreibung": beschreibung}


def zauber_eintrag(z: dict, sprache: str, eintrag_id: str, grad: int, schule_code: str) -> dict:
    f, tx = FELDER[sprache], ZAUBER_TEXTE[sprache]
    zeit = z["felder"].get(f["zeit"], "")
    reichweite = z["felder"].get(f["reichweite"], "")
    komp_roh = z["felder"].get(f["komponenten"], "")
    dauer = z["felder"].get(f["dauer"], "")
    km = re.match(r"^([^(]*)(?:\((.*)\))?\s*$", komp_roh, re.S)
    komponenten = [k.strip() for k in (km.group(1) if km else komp_roh).split(",") if k.strip() in ("V", "S", "G", "M")]
    material = km.group(2).strip() if km and km.group(2) else None
    konzentration = dauer.lower().startswith(("concentration", "konzentration"))
    ritual = "ritual" in zeit.lower()

    if sprache == "de":
        schule = SCHULEN_DE[schule_code]
    else:
        schule = next((s for s in SCHULEN_EN if s in z["art"]), z["art"])
    grad_text = tx["trick"] if grad == 0 else f"{tx['grad']} {grad}"

    # Kurzfassung: die ersten Sätze der Wirkung + Zusatz-Labels (höhere Grade, Verbesserung)
    punkte: list[str] = []
    # nur der Zaubertext, nicht ein mitgelieferter Wertekasten (beginnt mit einer Überschrift)
    ende = next((i for i, a in enumerate(z["beschreibung"]) if a.startswith("#")), len(z["beschreibung"]))
    eigener_text = z["beschreibung"][:ende]
    fliesstext = [a for a in eigener_text if not a.startswith(("***", "**", "|", "-"))]
    rest = " ".join(ohne_markdown(a) for a in fliesstext[:2])
    while rest and len(punkte) < 3:
        satz = erster_satz(rest)
        punkte.append(kuerzen(satz))
        rest = rest[len(satz):].strip()
    for a in eigener_text:
        lm = re.match(r"^\*\*\*(.+?)\*\*\*\s*(.*)$", a, re.S)
        if lm:
            punkte.append(kuerzen(f"{lm.group(1).strip().rstrip('.')}: {erster_satz(ohne_markdown(lm.group(2)))}"))
    mechanik = [
        {"betrifft": tx["grad"] if grad else tx["trick"], "effekt": f"{grad_text} · {schule}"},
        {"betrifft": tx["zeit"], "effekt": zeit},
        {"betrifft": tx["reichweite"], "effekt": reichweite},
        {"betrifft": tx["komponenten"], "effekt": komp_roh},
        {"betrifft": tx["dauer"], "effekt": dauer},
    ]
    if z["klassen"]:
        mechanik.append({"betrifft": tx["klassen"], "effekt": ", ".join(z["klassen"])})
    daten = {"grad": grad, "schule": schule, "schuleCode": schule_code, "zeitaufwand": zeit,
             "reichweite": reichweite, "komponenten": komponenten, "wirkungsdauer": dauer,
             "konzentration": konzentration, "ritual": ritual, "klassen": z["klassen"]}
    if material:
        daten["material"] = material
    tags = [t for t in ([("konzentration" if sprache == "de" else "concentration")] if konzentration else [])
            + (["ritual"] if ritual else [])]
    e = {
        "id": eintrag_id,
        "titel": z["titel"],
        "kategorie": "zauber",
        "unterkategorie": f"{grad_text} · {schule}",
        "tags": tags,
        "kurzfassung": punkte[:MAX_PUNKTE] or ["(siehe Volltext)"],
        "mechanik": mechanik,
        "details": "\n\n".join(z["beschreibung"]),
        "daten": daten,
        "quelle": quelle(sprache, {"de": "Zauber", "en": "Spells"}),
    }
    if not tags:
        del e["tags"]
    return e


def importiere_zauber(en: Path, de: Path, karte: dict) -> tuple[list[Paar], list[str]]:
    ergebnis: list[Paar] = []
    fehlend: list[str] = []
    for en_rel, de_rel in paare_aus_karte(karte, "/Spells_Each/"):
        text_en = zauber_quelltext(en, en_rel, "en")
        if text_en is None or not (de / de_rel).exists():
            fehlend.append(f"{en_rel} ↔ {de_rel}")
            continue
        z_en = parse_zauber(en / en_rel, "en", text_en)
        z_de = parse_zauber(de / de_rel, "de")
        gm = re.match(r"^Level (\d) (\w+)", z_en["art"])
        grad = int(gm.group(1)) if gm else 0
        schule_code = next(s for s in SCHULEN_EN if s in z_en["art"]).lower()
        eintrag_id = f"srd521:spell/{slug(z_en['titel'])}"
        ergebnis.append({
            "en": zauber_eintrag(z_en, "en", eintrag_id, grad, schule_code),
            "de": zauber_eintrag(z_de, "de", eintrag_id, grad, schule_code),
        })
    return ergebnis, fehlend


# ---------------------------------------------------------------- Waffen, Eigenschaften, Meisterschaften

EIGENSCHAFTEN = {  # EN-Überschrift → DE-Überschrift
    "Ammunition": "Geschosse", "Finesse": "Finesse", "Heavy": "Schwer", "Light": "Leicht",
    "Loading": "Laden", "Range": "Fernkampfreichweite", "Reach": "Nahkampfreichweite",
    "Thrown": "Wurfwaffe", "Two-Handed": "Zweihändig", "Versatile": "Vielseitig",
}
# Begriffe in der Tabellenspalte „Eigenschaften“, die anders heißen als die Überschrift
EIGENSCHAFT_IN_TABELLE = {"Weitreichend": "Reach", "Reichweite": "Range"}
MEISTERSCHAFTEN = {
    "Cleave": "Spalten", "Graze": "Streifen", "Nick": "Einkerben", "Push": "Stoßen",
    "Sap": "Auslaugen", "Slow": "Verlangsamen", "Topple": "Umstoßen", "Vex": "Plagen",
}
SCHADENSART = {"Hieb": "Slashing", "Stich": "Piercing", "Wucht": "Bludgeoning"}
MUENZE = {"GM": "GP", "SM": "SP", "KM": "CP", "EM": "EP", "PM": "PP"}
TEXTE_AUSR = {
    "de": {"schaden": "Schaden", "eig": "Eigenschaften", "meist": "Meisterschaft", "gewicht": "Gewicht",
           "kosten": "Kosten", "rk": "RK", "staerke": "Stärke", "heim": "Heimlichkeit", "anlegen": "An-/Ablegen",
           "waffeneig": "Waffeneigenschaft", "meisterschaft": "Waffenmeisterschaft", "waffen": "Waffen mit dieser Meisterschaft"},
    "en": {"schaden": "Damage", "eig": "Properties", "meist": "Mastery", "gewicht": "Weight",
           "kosten": "Cost", "rk": "AC", "staerke": "Strength", "heim": "Stealth", "anlegen": "Don/Doff",
           "waffeneig": "Weapon Property", "meisterschaft": "Weapon Mastery", "waffen": "Weapons with this mastery"},
}


def abschnitte(text: str, ebene: int) -> dict[str, str]:
    """Überschrift der gegebenen Ebene → Text bis zur nächsten Überschrift gleicher oder höherer Ebene."""
    erg: dict[str, str] = {}
    muster = re.compile(rf"^#{{{ebene}}}\s+(.+?)\s*$", re.M)
    treffer = list(muster.finditer(text))
    for i, m in enumerate(treffer):
        ende = treffer[i + 1].start() if i + 1 < len(treffer) else len(text)
        stopp = re.search(rf"^#{{1,{ebene}}}\s", text[m.end():ende], re.M)
        inhalt = text[m.end(): m.end() + stopp.start()] if stopp else text[m.end():ende]
        erg[m.group(1)] = inhalt.strip()
    return erg


def tabelle(text: str, erste_spalte: str) -> list[tuple[str, list[str]]]:
    """Zeilen einer Markdown-Tabelle als (gruppe, zellen); Gruppenzeilen sind kursiv/fett ohne weitere Zellen."""
    zeilen = [z for z in text.splitlines() if z.startswith("|")]
    erg: list[tuple[str, list[str]]] = []
    gruppe = ""
    for z in zeilen:
        zellen = [c.strip() for c in z.strip().strip("|").split("|")]
        roh0 = zellen[0].strip("*").strip()
        if roh0 == erste_spalte or set(zellen[0]) <= set(":- "):
            continue
        if all(not c for c in zellen[1:]):
            gruppe = roh0
            continue
        erg.append((gruppe, [c.strip("*").strip() for c in zellen]))
    return erg


def kosten_schluessel(kosten: str) -> str:
    k = kosten.replace(".", "").replace(",", "").strip()
    for de_m, en_m in MUENZE.items():
        k = k.replace(de_m, en_m)
    return k


def importiere_waffen(en: Path, de: Path) -> tuple[list[Paar], list[Paar], list[Paar]]:
    t_en = (en / "06_Equipment/Equipment_Each/Weapons.md").read_text(encoding="utf-8")
    t_de = (de / "06_Ausrüstung/Equipment_Each/Waffen.md").read_text(encoding="utf-8")
    eig_en, eig_de = abschnitte(t_en, 4), abschnitte(t_de, 4)
    abschnitt = {"de": "Ausrüstung – Waffen", "en": "Equipment – Weapons"}

    eigenschaften: list[Paar] = []
    for en_name, de_name in EIGENSCHAFTEN.items():
        eid = f"srd521:property/{slug(en_name)}"
        paar: Paar = {}
        for sprache, name, text in (("en", en_name, eig_en[en_name]), ("de", de_name, eig_de[de_name])):
            text = re.split(r"^#{4,5}\s", text, flags=re.M)[0].strip()
            paar[sprache] = {"id": eid, "titel": name, "kategorie": "ausruestung",
                             "unterkategorie": TEXTE_AUSR[sprache]["waffeneig"], "kurzfassung": kurzfassung(text),
                             "details": text, "quelle": quelle(sprache, abschnitt)}
            alias = [k for k, v in EIGENSCHAFT_IN_TABELLE.items() if v == en_name] if sprache == "de" else []
            if alias:
                paar[sprache]["aliase"] = alias
        eigenschaften.append(paar)

    meister: dict[str, Paar] = {}
    for en_name, de_name in MEISTERSCHAFTEN.items():
        mid = f"srd521:mastery/{slug(en_name)}"
        paar = {}
        for sprache, name, text in (("en", en_name, eig_en[en_name]), ("de", de_name, eig_de[de_name])):
            text = re.split(r"^#{4,5}\s|^\*\*(?:Weapons|Waffen)\*\*", text, flags=re.M)[0].strip()
            paar[sprache] = {"id": mid, "titel": name, "kategorie": "waffenmeisterschaft",
                             "unterkategorie": TEXTE_AUSR[sprache]["meisterschaft"],
                             "kurzfassung": kurzfassung(text), "details": text,
                             "daten": {"waffen": []}, "quelle": quelle(sprache, abschnitt)}
        meister[en_name] = paar

    zeilen_en = tabelle(t_en, "Name")
    zeilen_de = tabelle(t_de, "Name")
    gruppen_en = list(dict.fromkeys(g for g, _ in zeilen_en))
    gruppen_de = list(dict.fromkeys(g for g, _ in zeilen_de))
    if len(gruppen_en) != len(gruppen_de):
        raise ValueError("Waffen: Gruppen passen nicht zusammen")

    def schluessel_en(gruppe: str, z: list[str]) -> tuple:
        wuerfel, art = z[1].split(" ", 1) if " " in z[1] else (z[1], "")
        return gruppen_en.index(gruppe), wuerfel, art, z[3], kosten_schluessel(z[5])

    def schluessel_de(gruppe: str, z: list[str]) -> tuple:
        wuerfel, art = z[1].split(" ", 1) if " " in z[1] else (z[1], "")
        meist_en = next(k for k, v in MEISTERSCHAFTEN.items() if v == z[3])
        return gruppen_de.index(gruppe), wuerfel.replace("W", "d"), SCHADENSART.get(art, art), meist_en, kosten_schluessel(z[5])

    de_index = {schluessel_de(g, z): (g, z) for g, z in zeilen_de}
    if len(de_index) != len(zeilen_de):
        raise ValueError("Waffen: DE-Schlüssel nicht eindeutig")

    def eig_verweise(eig_text: str, sprache: str) -> list[str]:
        ids = []
        for teil in re.split(r",\s*(?![^()]*\))", eig_text):
            name = teil.split("(")[0].strip()
            en_name = name if sprache == "en" else next((k for k, v in EIGENSCHAFTEN.items() if v == name), EIGENSCHAFT_IN_TABELLE.get(name))
            if en_name in EIGENSCHAFTEN:
                ids.append(f"srd521:property/{slug(en_name)}")
            if "(" in teil and ("Range" in teil or "Reichweite" in teil):
                ids.append("srd521:property/range")
        return list(dict.fromkeys(ids))

    waffen: list[Paar] = []
    for g_en, z_en in zeilen_en:
        k = schluessel_en(g_en, z_en)
        if k not in de_index:
            raise ValueError(f"Waffe ohne DE-Gegenstück: {z_en[0]} {k}")
        g_de, z_de = de_index[k]
        wid = f"srd521:weapon/{slug(z_en[0])}"
        mid = f"srd521:mastery/{slug(z_en[3])}"
        meister[z_en[3]]["en"]["daten"]["waffen"].append(wid)
        meister[z_en[3]]["de"]["daten"]["waffen"].append(wid)
        paar = {}
        for sprache, gruppe, z in (("en", g_en, z_en), ("de", g_de, z_de)):
            tx = TEXTE_AUSR[sprache]
            eig = z[2] if z[2] not in ("-", "−") else ""
            meist_text = meister[z_en[3]][sprache]["kurzfassung"][0]
            punkte = [f"{tx['schaden']}: {z[1]}"]
            if eig:
                punkte.append(f"{tx['eig']}: {eig}")
            punkte.append(kuerzen(f"{tx['meist']} {z[3]}: {meist_text}"))
            punkte.append(f"{tx['gewicht']}: {z[4]} · {tx['kosten']}: {z[5]}")
            paar[sprache] = {
                "id": wid, "titel": z[0], "kategorie": "ausruestung", "unterkategorie": gruppe,
                "kurzfassung": punkte,
                "mechanik": [{"betrifft": tx["schaden"], "effekt": z[1]},
                             {"betrifft": tx["eig"], "effekt": eig or "–"},
                             {"betrifft": tx["meist"], "effekt": z[3]},
                             {"betrifft": tx["gewicht"], "effekt": z[4]},
                             {"betrifft": tx["kosten"], "effekt": z[5]}],
                "verweise": eig_verweise(eig, sprache) + [mid],
                "daten": {"typ": gruppe, "schaden": z[1], "eigenschaften": [e.strip() for e in re.split(r",\s*(?![^()]*\))", eig) if e.strip()],
                          "meisterschaft": mid, "gewicht": z[4], "kosten": z[5]},
                "quelle": quelle(sprache, abschnitt),
            }
        waffen.append(paar)
    return waffen, eigenschaften, list(meister.values())


def importiere_ruestungen(en: Path, de: Path) -> list[Paar]:
    t_en = (en / "06_Equipment/Equipment_Each/Armor.md").read_text(encoding="utf-8")
    t_de = (de / "06_Ausrüstung/Equipment_Each/Rüstung.md").read_text(encoding="utf-8")
    zeilen_en, zeilen_de = tabelle(t_en, "Armor"), tabelle(t_de, "Rüstung")
    if len(zeilen_en) != len(zeilen_de):
        raise ValueError("Rüstungen: unterschiedliche Anzahl")
    abschnitt = {"de": "Ausrüstung – Rüstung", "en": "Equipment – Armor"}
    erg: list[Paar] = []
    for (g_en, z_en), (g_de, z_de) in zip(zeilen_en, zeilen_de):
        if re.sub(r"\D", "", z_en[1])[:2] != re.sub(r"\D", "", z_de[1])[:2]:
            raise ValueError(f"Rüstungen: RK passt nicht – {z_en[0]} / {z_de[0]}")
        rid = f"srd521:armor/{slug(z_en[0])}"
        paar: Paar = {}
        for sprache, gruppe, z in (("en", g_en, z_en), ("de", g_de, z_de)):
            tx = TEXTE_AUSR[sprache]
            gm = re.match(r"^(.*?)\s*\((.*)\)$", gruppe)
            typ, anlegen = (gm.group(1), gm.group(2)) if gm else (gruppe, "")
            leer = lambda x: x in ("-", "−", "")  # noqa: E731
            punkte = [f"{tx['rk']}: {z[1]}"]
            if not leer(z[2]):
                punkte.append(f"{tx['staerke']}: {z[2]}")
            if not leer(z[3]):
                punkte.append(f"{tx['heim']}: {z[3]}")
            if anlegen:
                punkte.append(f"{tx['anlegen']}: {anlegen}")
            punkte.append(f"{tx['gewicht']}: {z[4]} · {tx['kosten']}: {z[5]}")
            daten = {"typ": typ, "ruestungsklasse": z[1], "gewicht": z[4], "kosten": z[5]}
            if not leer(z[2]):
                daten["staerke"] = z[2]
            if not leer(z[3]):
                daten["heimlichkeit"] = z[3]
            if anlegen:
                daten["anlegen"] = anlegen
            paar[sprache] = {"id": rid, "titel": z[0], "kategorie": "ausruestung", "unterkategorie": typ,
                             "kurzfassung": punkte,
                             "mechanik": [{"betrifft": tx["rk"], "effekt": z[1]},
                                          {"betrifft": tx["staerke"], "effekt": z[2]},
                                          {"betrifft": tx["heim"], "effekt": z[3]},
                                          {"betrifft": tx["gewicht"], "effekt": z[4]},
                                          {"betrifft": tx["kosten"], "effekt": z[5]}],
                             "daten": daten, "quelle": quelle(sprache, abschnitt)}
        erg.append(paar)
    return erg


def importiere_gegenstaende(en: Path, de: Path, karte: dict) -> list[Paar]:
    """Abenteurerausrüstung und Werkzeug – je eine Datei pro Gegenstand, Zuordnung über translation_map."""
    erg: list[Paar] = []
    for teil, typ, unter in (("/Adventuring_Gear_Each/", "item", {"de": "Abenteurerausrüstung", "en": "Adventuring Gear"}),
                             ("/Tools_Each/", "tool", {"de": "Werkzeug", "en": "Tool"})):
        for en_rel, de_rel in paare_aus_karte(karte, teil):
            if not (en / en_rel).exists() or not (de / de_rel).exists():
                continue
            paar: Paar = {}
            for sprache, repo, rel in (("en", en, en_rel), ("de", de, de_rel)):
                titel_roh, body = lies_eintrag(repo / rel)
                body = bereinige_quelle(body, sprache, Path(rel))
                m = re.match(r"^(.*?)\s*\(([^)]*)\)$", titel_roh)
                titel, kosten = (m.group(1), m.group(2)) if m else (titel_roh, "")
                daten: dict = {"typ": unter[sprache]}
                if kosten:
                    daten["kosten"] = kosten
                gw = re.search(r"\*\*(?:Weight|Gewicht):\*\*\s*(.+)", body)
                if gw:
                    daten["gewicht"] = gw.group(1).strip()
                at = re.search(r"\*\*(?:Ability|Attribut):\*\*\s*(.+)", body)
                if at:
                    daten["attribut"] = at.group(1).strip()
                punkte = kurzfassung(body)
                if kosten:
                    punkte = (punkte + [f"{TEXTE_AUSR[sprache]['kosten']}: {kosten}"])[:MAX_PUNKTE]
                en_titel = re.sub(r"\s*\(.*\)$", "", lies_eintrag(en / en_rel)[0])
                paar[sprache] = {"id": f"srd521:{typ}/{slug(en_titel)}", "titel": titel, "kategorie": "ausruestung",
                                 "unterkategorie": unter[sprache], "kurzfassung": punkte, "details": body,
                                 "daten": daten,
                                 "quelle": quelle(sprache, {"de": "Ausrüstung – " + unter["de"], "en": "Equipment – " + unter["en"]})}
            erg.append(paar)
    return erg


# ---------------------------------------------------------------- Magische Gegenstände

SELTENHEIT = {  # Code → Erkennungsmuster je Sprache (längere zuerst prüfen)
    "very-rare": ("very rare", "sehr selten"),
    "uncommon": ("uncommon", "ungewöhnlich"),
    "common": ("common", "gewöhnlich"),
    "rare": ("rare", "selten"),
    "legendary": ("legendary", "legendär"),
    "artifact": ("artifact", "artefakt"),
    "varies": ("rarity varies", "seltenheit variiert"),
}


def seltenheit_code(kopf: str) -> str | None:
    k = kopf.lower()
    if "varies" in k or "variiert" in k:
        return "varies"
    for code, muster in SELTENHEIT.items():
        if any(re.search(rf"(^|[ ,]){re.escape(m)}($|[ ,(])", k) for m in muster):
            return code
    return None


def importiere_magische(en: Path, de: Path, karte: dict) -> list[Paar]:
    erg: list[Paar] = []
    for en_rel, de_rel in paare_aus_karte(karte, "/Magic_Items_Each/"):
        if not (en / en_rel).exists() or not (de / de_rel).exists():
            continue
        en_titel = lies_eintrag(en / en_rel)[0]
        mid = f"srd521:magic/{slug(en_titel)}"
        paar: Paar = {}
        for sprache, repo, rel in (("en", en, en_rel), ("de", de, de_rel)):
            titel, body = lies_eintrag(repo / rel)
            body = bereinige_quelle(body, sprache, Path(rel))
            teile = absaetze_zusammenfuegen(body)
            kopf_index = next((i for i, a in enumerate(teile[:3])
                               if re.match(r"^\*[^*].*\*$", a) and "," in a or re.match(r"^\*(Potion|Trank|Ring|Wand|Zauberstab|Rod|Stab|Staff|Scroll|Schriftrolle)[^*]*\*$", a)), None)
            if kopf_index:
                print(f"Hinweis: {rel}: {kopf_index} fremde(r) Absatz/Absätze vor der Kopfzeile entfernt", file=sys.stderr)
            kopf = teile[kopf_index].strip("*").strip() if kopf_index is not None else ""
            rest = "\n\n".join(teile[kopf_index + 1:] if kopf_index is not None else teile)
            einstimmung = bool(re.search(r"attunement|einstimmung", kopf, re.I))
            em = re.search(r"\(([^()]*(?:Attunement|Einstimmung)[^()]*)\)", kopf, re.I)
            art = re.split(r",", kopf)[0].strip() if kopf else ""
            code = seltenheit_code(kopf)
            seltenheit = ""
            if code:
                for m in SELTENHEIT[code]:
                    mm = re.search(re.escape(m), kopf, re.I)
                    if mm:
                        seltenheit = kopf[mm.start():mm.end()]
                        break
            punkte = kurzfassung(rest)[:4]
            if einstimmung:
                punkte.append(kuerzen(em.group(1) if em else ("Einstimmung erforderlich" if sprache == "de" else "Requires Attunement")))
            daten: dict = {"art": art, "seltenheit": seltenheit, "einstimmung": einstimmung}
            if code:
                daten["seltenheitCode"] = code
            if em:
                daten["einstimmungText"] = em.group(1)
            unter = ", ".join(x for x in (art.split(" (")[0], seltenheit) if x)
            paar[sprache] = {
                "id": mid, "titel": titel, "kategorie": "magisch", "unterkategorie": unter or ("Magic Item" if sprache == "en" else "Magischer Gegenstand"),
                "kurzfassung": punkte or ["(siehe Volltext)"], "details": rest, "daten": daten,
                "quelle": quelle(sprache, {"de": "Magische Gegenstände", "en": "Magic Items"}),
            }
        # Fehlt einer Sprache die Kopfzeile, Seltenheit aus der anderen übernehmen
        for s1, s2 in (("en", "de"), ("de", "en")):
            if "seltenheitCode" not in paar[s1]["daten"] and "seltenheitCode" in paar[s2]["daten"]:
                code = paar[s2]["daten"]["seltenheitCode"]
                paar[s1]["daten"]["seltenheitCode"] = code
                paar[s1]["daten"]["seltenheit"] = SELTENHEIT[code][0 if s1 == "en" else 1]
                paar[s1]["unterkategorie"] = paar[s1]["daten"]["seltenheit"].capitalize() if s1 == "en" else paar[s1]["daten"]["seltenheit"]
        erg.append(paar)
    return erg


# ---------------------------------------------------------------- Monster und Tiere

KREATUR_FELDER = {
    "en": {"rk": "AC", "tp": "HP", "bew": "Speed", "ini": "Initiative", "hg": "CR", "sinne": "Senses",
           "sprachen": "Languages", "fert": "Skills", "res": "Resistances", "imm": "Immunities",
           "anf": "Vulnerabilities", "ausr": "Gear"},
    "de": {"rk": "RK", "tp": "TP", "bew": "Bewegungsrate", "ini": "Initiative", "hg": "HG", "sinne": "Sinne",
           "sprachen": "Sprachen", "fert": "Fertigkeiten", "res": "Resistenzen", "imm": "Immunitäten",
           "anf": "Anfälligkeiten", "ausr": "Ausrüstung"},
}
KREATUR_TEXTE = {
    "de": {"attribute": "Attribute", "abschnitte": {"Merkmale": "Merkmale", "Aktionen": "Aktionen",
           "Bonusaktionen": "Bonusaktionen", "Reaktionen": "Reaktionen", "Legendäre Aktionen": "Legendäre Aktionen"}},
    "en": {"attribute": "Abilities", "abschnitte": {"Traits": "Traits", "Actions": "Actions",
           "Bonus Actions": "Bonus Actions", "Reactions": "Reactions", "Legendary Actions": "Legendary Actions"}},
}


def hg_wert(hg: str) -> float | None:
    m = re.match(r"^\s*(\d+)(?:/(\d+))?", hg)
    if not m:
        return None
    return int(m.group(1)) / int(m.group(2)) if m.group(2) else float(m.group(1))


def parse_kreatur(pfad: Path, sprache: str) -> dict:
    titel, body = lies_eintrag(pfad)
    body = bereinige_quelle(body, sprache, pfad)
    kopf_text, _, rest = body.partition("\n## ")
    rest = "## " + rest if rest else ""
    zeilen = kopf_text.splitlines()
    typ = next((z.strip("* ").strip() for z in zeilen if z.startswith("*") and not z.startswith("**")), "")
    # Felder: „**Label** Wert“ – Tabellenzeilen ausgenommen, Zeilen zusammenführen
    flach = " ".join(z for z in zeilen if not z.startswith("|") and not (z.startswith("*") and not z.startswith("**")))
    felder: dict[str, str] = {}
    for m in re.finditer(r"\*\*([^*]+?)\*\*\s*([^*]*)", flach):
        label, wert = m.group(1).strip(), m.group(2).strip().rstrip(";")
        if label and wert:
            felder[label] = wert
    attribute: dict[str, int] = {}
    attr_text: list[str] = []
    for z in zeilen:
        if z.startswith("|"):
            for zm in re.finditer(r"\*\*([A-Za-zÄÖÜäöü]{3})\s+(\d+)\*\*\s*\|\s*([^|]+?)\s*\|", z):
                attribute[zm.group(1)] = int(zm.group(2))
                attr_text.append(f"{zm.group(1).upper()} {zm.group(2)} ({zm.group(3).strip()})")
    abschnitte_namen: dict[str, list[str]] = {}
    for am in re.finditer(r"^## (.+?)\n(.*?)(?=^## |\Z)", rest, re.S | re.M):
        namen = [n.strip().rstrip(".") for n in re.findall(r"^\*\*\*(.+?)\*\*\*", am.group(2), re.M)
                 if not n.strip().endswith(":")]
        abschnitte_namen[am.group(1).strip()] = namen
    return {"titel": titel, "typ": typ, "felder": felder, "attribute": attribute, "attr_text": attr_text,
            "abschnitte": abschnitte_namen, "details": body}


def kreatur_eintrag(k: dict, sprache: str, kid: str, herkunft: str) -> dict:
    f, tx = KREATUR_FELDER[sprache], KREATUR_TEXTE[sprache]
    g = lambda schluessel: k["felder"].get(f[schluessel], "")  # noqa: E731
    punkte = [" · ".join(x for x in (f"{f['rk']} {g('rk')}", f"{f['tp']} {g('tp')}", f"{f['bew']} {g('bew')}") if x.split(" ", 1)[1:] and x.split(" ", 1)[1])]
    punkte.append(f"{f['hg']} {g('hg')} · {f['ini']} {g('ini')}")
    if k["typ"]:
        punkte.append(k["typ"])
    for schluessel in ("imm", "res", "anf"):
        if g(schluessel):
            punkte.append(kuerzen(f"{f[schluessel]}: {g(schluessel)}"))
    for abschnitt, namen in k["abschnitte"].items():
        if namen and abschnitt in tx["abschnitte"]:
            punkte.append(kuerzen(f"{abschnitt}: {', '.join(namen)}"))
    mechanik = [{"betrifft": f[s], "effekt": g(s)} for s in ("rk", "tp", "bew", "ini") if g(s)]
    if k["attr_text"]:
        mechanik.append({"betrifft": tx["attribute"], "effekt": " · ".join(k["attr_text"])})
    mechanik += [{"betrifft": f[s], "effekt": g(s)} for s in ("fert", "res", "imm", "anf", "ausr", "sinne", "sprachen", "hg") if g(s)]
    daten: dict = {"typ": k["typ"], "ruestungsklasse": g("rk"), "trefferpunkte": g("tp"), "bewegungsrate": g("bew"),
                   "initiative": g("ini"), "hg": g("hg").split(" ")[0], "attribute": k["attribute"], "quelle": herkunft}
    wert = hg_wert(g("hg"))
    if wert is not None:
        daten["hgWert"] = wert
    return {
        "id": kid, "titel": k["titel"], "kategorie": "kreatur", "unterkategorie": k["typ"].split(",")[0],
        "kurzfassung": [p for p in punkte if p][:8], "mechanik": mechanik, "details": k["details"], "daten": daten,
        "quelle": quelle(sprache, {"de": "Monster" if herkunft == "monster" else "Tiere",
                                   "en": "Monsters" if herkunft == "monster" else "Animals"}),
    }


def importiere_kreaturen(en: Path, de: Path, karte: dict) -> tuple[list[Paar], list[str]]:
    erg: list[Paar] = []
    fehlend: list[str] = []
    for teil, typ, herkunft in (("/Monsters_Each/", "monster", "monster"), ("/Animals_Each/", "animal", "tier")):
        for en_rel, de_rel in paare_aus_karte(karte, teil):
            if not (en / en_rel).exists() or not (de / de_rel).exists():
                fehlend.append(f"{en_rel} ↔ {de_rel}")
                continue
            k_en, k_de = parse_kreatur(en / en_rel, "en"), parse_kreatur(de / de_rel, "de")
            if not k_en["felder"].get("AC") or not k_de["felder"].get("RK"):
                fehlend.append(f"{en_rel} (kein Wertekasten)")
                continue
            kid = f"srd521:{typ}/{slug(k_en['titel'])}"
            erg.append({"en": kreatur_eintrag(k_en, "en", kid, herkunft), "de": kreatur_eintrag(k_de, "de", kid, herkunft)})
    return erg, fehlend


# ---------------------------------------------------------------- Ausgabe


UNVOLLSTAENDIG = {
    "de": "⚠ Quelltext unvollständig – siehe englische Fassung (Alt+L)",
    "en": "⚠ Source text incomplete – see German version (Alt+L)",
}


def markiere_unvollstaendige(paare: list[Paar]) -> list[str]:
    """Ist eine Sprachfassung deutlich kürzer als die andere (< 35 %), Hinweis in die Kurzfassung."""
    gemeldet = []
    for paar in paare:
        for s1, s2 in (("de", "en"), ("en", "de")):
            a, b = len(paar[s1].get("details", "")), len(paar[s2].get("details", ""))
            if b > 200 and a < 0.35 * b:
                k = paar[s1]["kurzfassung"]
                paar[s1]["kurzfassung"] = (k[:7] if len(k) >= 8 else k) + [UNVOLLSTAENDIG[s1]]
                gemeldet.append(f"{paar[s1]['id']} ({s1}: {a} von {b} Zeichen)")
    return gemeldet


def kuratiere(paare: list[Paar], kuratiert: dict[str, dict]) -> dict[str, list[dict]]:
    aus: dict[str, list[dict]] = {"de": [], "en": []}
    for paar in paare:
        for sprache in ("de", "en"):
            e = dict(paar[sprache])
            for feld, wert in kuratiert[sprache].get(e["id"], {}).items():
                e[feld] = wert
            aus[sprache].append({k: e[k] for k in REIHENFOLGE if k in e})
    return aus


def schreibe(name: str, inhalt: dict[str, list[dict]]) -> None:
    for sprache in ("de", "en"):
        ziel = WURZEL / "data/srd" / sprache / f"{name}.json"
        ziel.parent.mkdir(parents=True, exist_ok=True)
        datei = {"schemaVersion": SCHEMA_VERSION, "quelle": "srd-5.2.1", "sprache": sprache, "eintraege": inhalt[sprache]}
        ziel.write_text(json.dumps(datei, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"{name}.json: {len(inhalt['de'])} Einträge je Sprache")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--en", type=Path, required=True, help="Pfad zum EN-Markdown-Repo")
    ap.add_argument("--de", type=Path, required=True, help="Pfad zum DE-Markdown-Repo")
    args = ap.parse_args()

    karte = yaml.safe_load((args.de / "notes-german/translation_map.yaml").read_text(encoding="utf-8"))
    kuratiert = {
        s: json.loads((KURATIERT / f"{s}.json").read_text(encoding="utf-8")) if (KURATIERT / f"{s}.json").exists() else {}
        for s in ("de", "en")
    }

    glossar = importiere_glossar(args.en, args.de, karte)
    zauber, fehlende_zauber = importiere_zauber(args.en, args.de, karte)
    waffen, eigenschaften, meisterschaften = importiere_waffen(args.en, args.de)
    for paar in meisterschaften:  # Meisterschaft → „Siehe auch“: alle Waffen damit
        for sprache in ("de", "en"):
            paar[sprache]["verweise"] = list(paar[sprache]["daten"]["waffen"])
    ruestungen = importiere_ruestungen(args.en, args.de)
    gegenstaende = importiere_gegenstaende(args.en, args.de, karte)
    magische = importiere_magische(args.en, args.de, karte)
    kreaturen, fehlende_kreaturen = importiere_kreaturen(args.en, args.de, karte)

    alle = glossar + zauber + waffen + eigenschaften + meisterschaften + ruestungen + gegenstaende + magische + kreaturen
    for hinweis in markiere_unvollstaendige(alle):
        print(f"Unvollständig markiert: {hinweis}", file=sys.stderr)
    ids = [p["de"]["id"] for p in alle]
    doppelt = {i for i in ids if ids.count(i) > 1}
    if doppelt:
        raise SystemExit(f"Doppelte IDs: {sorted(doppelt)}")
    unbekannt = {i for s in kuratiert.values() for i in s} - set(ids)
    if unbekannt:
        print(f"Warnung: kuratierte IDs ohne Eintrag: {sorted(unbekannt)}", file=sys.stderr)

    schreibe("regelglossar", kuratiere(glossar, kuratiert))
    schreibe("zauber", kuratiere(zauber, kuratiert))
    schreibe("ausruestung", kuratiere(waffen + eigenschaften + ruestungen + gegenstaende, kuratiert))
    schreibe("waffenmeisterschaften", kuratiere(meisterschaften, kuratiert))
    schreibe("magische_gegenstaende", kuratiere(magische, kuratiert))
    schreibe("kreaturen", kuratiere(kreaturen, kuratiert))
    for f in fehlende_zauber + fehlende_kreaturen:
        print(f"Übersprungen (Datei fehlt in einer Sprache): {f}", file=sys.stderr)
    print(f"Quellen: EN {git_stand(args.en)[:12]} · DE {git_stand(args.de)[:12]}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
