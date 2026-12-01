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
