import { describe, expect, it } from "vitest";
import { pruefeUpdate, vergleicheVersion } from "$lib/update";

const antwort = (status: number, body: unknown) =>
  (async () =>
    new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe("Update-Prüfung", () => {
  it("vergleicht Versionen numerisch", () => {
    expect(vergleicheVersion("0.10.0", "0.9.9")).toBeGreaterThan(0);
    expect(vergleicheVersion("v1.2.3", "1.2.3")).toBe(0);
    expect(vergleicheVersion("1.2.3", "1.3.0")).toBeLessThan(0);
  });

  it("meldet neuere, gleiche und fehlende Versionen", async () => {
    expect(
      await pruefeUpdate(
        "0.6.0",
        antwort(200, { tag_name: "v0.7.0", html_url: "https://x/rel" }),
      ),
    ).toEqual({
      status: "neuer",
      neueste: "0.7.0",
      url: "https://x/rel",
    });
    expect(
      await pruefeUpdate("0.6.0", antwort(200, { tag_name: "v0.6.0" })),
    ).toEqual({
      status: "aktuell",
      neueste: "0.6.0",
    });
    expect(await pruefeUpdate("0.6.0", antwort(404, {}))).toEqual({
      status: "keine",
    });
    expect((await pruefeUpdate("0.6.0", antwort(500, {}))).status).toBe(
      "fehler",
    );
    const offline = (async () => {
      throw new Error("Netzwerk nicht erreichbar");
    }) as unknown as typeof fetch;
    expect(await pruefeUpdate("0.6.0", offline)).toEqual({
      status: "fehler",
      meldung: "Netzwerk nicht erreichbar",
    });
  });
});
