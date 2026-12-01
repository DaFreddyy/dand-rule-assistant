/**
 * Update-Prüfung – nur auf Knopfdruck, nie automatisch (die App bleibt offline-tauglich).
 * Fragt die neueste veröffentlichte Version auf GitHub ab.
 */
export const RELEASES_API =
  "https://api.github.com/repos/DaFreddyy/dand-rule-assistant/releases/latest";
export const RELEASES_SEITE =
  "https://github.com/DaFreddyy/dand-rule-assistant/releases";

export type UpdateErgebnis =
  | { status: "aktuell"; neueste: string }
  | { status: "neuer"; neueste: string; url: string }
  | { status: "keine" } // noch nichts veröffentlicht
  | { status: "fehler"; meldung: string };

/** Vergleicht Versionen wie „0.6.0“ / „v1.2.10“: >0, wenn a neuer ist. */
export function vergleicheVersion(a: string, b: string): number {
  const teile = (v: string) =>
    v
      .replace(/^v/i, "")
      .split(/[.-]/)
      .slice(0, 3)
      .map((x) => parseInt(x, 10) || 0);
  const [x, y] = [teile(a), teile(b)];
  for (let i = 0; i < 3; i++)
    if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
}

export async function pruefeUpdate(
  aktuell: string,
  abruf: typeof fetch = fetch,
): Promise<UpdateErgebnis> {
  try {
    const r = await abruf(RELEASES_API, {
      headers: { accept: "application/vnd.github+json" },
      signal: AbortSignal.timeout(6000),
    });
    if (r.status === 404) return { status: "keine" };
    if (!r.ok)
      return { status: "fehler", meldung: `GitHub antwortet mit ${r.status}` };
    const daten = (await r.json()) as { tag_name?: string; html_url?: string };
    const neueste = (daten.tag_name ?? "").replace(/^v/i, "");
    if (!neueste) return { status: "keine" };
    return vergleicheVersion(neueste, aktuell) > 0
      ? { status: "neuer", neueste, url: daten.html_url ?? RELEASES_SEITE }
      : { status: "aktuell", neueste };
  } catch (e) {
    return {
      status: "fehler",
      meldung: e instanceof Error ? e.message : String(e),
    };
  }
}
