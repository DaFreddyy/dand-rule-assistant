import type { Sprache } from "$lib/types";

const STOPPWOERTER: Record<Sprache, Set<string>> = {
  de: new Set(
    "der die das den dem des ein eine einen einem einer und oder zu im in mit von für bei auf ist sind wird werden du dich dir deine deinen sie es als an aus nicht kann".split(
      " ",
    ),
  ),
  en: new Set(
    "the a an and or to of in on at for with by is are be you your it its as from that this can not".split(
      " ",
    ),
  ),
};

/** Entfernt Diakritika (ä→a, é→e) und vereinheitlicht ß. */
function ohneDiakritika(wort: string): string {
  return wort
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/ß/g, "ss");
}

/**
 * Normalisiert ein Wort für Index und Suche – IMMER symmetrisch, damit
 * „äh“, „ae“ und „a“ gleich behandelt werden.
 * Gibt `null` zurück, wenn das Wort nicht indexiert werden soll.
 */
export function normalisiere(
  wort: string,
  sprache: Sprache,
  stoppwoerter = true,
): string | null {
  let w = ohneDiakritika(wort.toLowerCase());
  if (sprache === "de") {
    // Umschreibungen ae/oe/ue wie Umlaute behandeln
    w = w.replace(/ae/g, "a").replace(/oe/g, "o").replace(/ue/g, "u");
  } else {
    // Einfacher Plural-Stemmer: attacks → attack, throws → throw (nicht: ss, us, is)
    if (w.length > 3 && w.endsWith("s") && !/(ss|us|is)$/.test(w))
      w = w.slice(0, -1);
  }
  if (stoppwoerter && STOPPWOERTER[sprache].has(w)) return null;
  return w || null;
}

/** Zerlegt Text in Wörter (Buchstaben/Ziffern, Bindestriche trennen). */
export function tokenisiere(text: string): string[] {
  return text.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

/**
 * Suffixe eines Titelworts ab 4 Zeichen – so findet „angriff“ per Präfixsuche
 * auch „Gelegenheitsangriff“ (deutsche Komposita).
 */
export function titelSuffixe(titel: string): string[] {
  const teile: string[] = [];
  for (const wort of tokenisiere(titel)) {
    const w = wort.toLowerCase();
    for (let i = 1; i <= w.length - 4; i++) teile.push(w.slice(i));
  }
  return teile;
}
