/** Dünne Schicht über die Tauri-APIs – im Browser (npm run dev) passiert einfach nichts. */

export function istTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function setzeImmerImVordergrund(an: boolean): Promise<void> {
  if (!istTauri()) return;
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  await getCurrentWindow().setAlwaysOnTop(an);
}

/** Ruft `rueckruf` auf, wenn der globale Hotkey (Strg+Alt+R) gedrückt wurde. Gibt eine Abmeldefunktion zurück. */
export function aufGlobalenHotkey(rueckruf: () => void): () => void {
  let abmelden: (() => void) | undefined;
  let beendet = false;
  import("@tauri-apps/api/event").then(({ listen }) =>
    listen("fokus-suche", rueckruf).then((fn) => {
      if (beendet) fn();
      else abmelden = fn;
    }),
  );
  return () => {
    beendet = true;
    abmelden?.();
  };
}

/** Öffnet den Nutzerordner (Hausregeln, Szenen, Backups) im Explorer. */
export async function oeffneDatenordner(): Promise<void> {
  if (!istTauri()) return;
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("oeffne_datenordner");
}

/** Abonniert ein Tauri-Ereignis; gibt eine Abmeldefunktion zurück (auch wenn das Abo noch lädt). */
function abonniere<T>(
  ereignis: string,
  rueckruf: (nutzlast: T) => void,
  danach?: () => void,
): () => void {
  let abmelden: (() => void) | undefined;
  let beendet = false;
  import("@tauri-apps/api/event").then(({ listen }) =>
    listen<T>(ereignis, (e) => rueckruf(e.payload)).then((fn) => {
      if (beendet) fn();
      else {
        abmelden = fn;
        danach?.();
      }
    }),
  );
  return () => {
    beendet = true;
    abmelden?.();
  };
}

/**
 * Beantwortet Anfragen der lokalen REST-API (siehe src/lib/api.ts).
 * Meldet dem Backend erst nach erfolgreichem Abo „bereit“.
 */
export function aufApiAnfragen(
  beantworte: (
    anfrage: import("./api").ApiAnfrage,
  ) => import("./api").ApiAntwort,
): () => void {
  if (!istTauri()) return () => {};
  return abonniere<{ id: number; anfrage: import("./api").ApiAnfrage }>(
    "api-anfrage",
    async ({ id, anfrage }) => {
      const { invoke } = await import("@tauri-apps/api/core");
      let antwort: import("./api").ApiAntwort;
      try {
        antwort = beantworte(anfrage);
      } catch (fehler) {
        antwort = { status: 500, body: { fehler: String(fehler) } };
      }
      await invoke("api_antwort", {
        id,
        status: antwort.status,
        body: antwort.body,
      });
    },
    async () => {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("api_bereit");
    },
  );
}

/** Deep Links: zuerst die Start-Links abholen, dann neue Links während der Laufzeit. */
export function aufDeeplinks(rueckruf: (url: string) => void): () => void {
  if (!istTauri()) return () => {};
  import("@tauri-apps/api/core").then(({ invoke }) =>
    invoke<string[]>("start_links").then((links) => links.forEach(rueckruf)),
  );
  return abonniere<string[]>("deep-link", (urls) => urls.forEach(rueckruf));
}

export async function apiInfo(): Promise<{
  port: number;
  aktiv: boolean;
  url: string;
} | null> {
  if (!istTauri()) return null;
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke("api_info");
}

/** Öffnet eine Web-Adresse im Standardbrowser. */
export async function oeffneUrl(url: string): Promise<void> {
  if (!istTauri()) {
    window.open(url, "_blank", "noopener");
    return;
  }
  const { openUrl } = await import("@tauri-apps/plugin-opener");
  await openUrl(url);
}
