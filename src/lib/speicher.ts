import { istTauri } from "./tauri";

/**
 * Nutzerdaten (Szenen, später Hausregeln) – in der .exe als Datei im Nutzerordner
 * (%APPDATA%\de.dafreddyy.regelassistent bzw. „daten\“ neben der portablen .exe),
 * im Browser (npm run dev) als Fallback im localStorage.
 */
export type NutzerDatei =
  "szenen.json" | "custom_rules.de.json" | "custom_rules.en.json";

const PRAEFIX = "regel-assistent.datei.";

export async function ladeJson(name: NutzerDatei): Promise<unknown> {
  try {
    if (istTauri()) {
      const { invoke } = await import("@tauri-apps/api/core");
      const inhalt = await invoke<string | null>("lies_nutzerdatei", { name });
      return inhalt ? JSON.parse(inhalt) : null;
    }
    const inhalt = localStorage.getItem(PRAEFIX + name);
    return inhalt ? JSON.parse(inhalt) : null;
  } catch (fehler) {
    console.error(`Konnte ${name} nicht lesen:`, fehler);
    return null;
  }
}

export async function speichereJson(
  name: NutzerDatei,
  wert: unknown,
): Promise<void> {
  const inhalt = JSON.stringify(wert, null, 2);
  try {
    if (istTauri()) {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("schreibe_nutzerdatei", { name, inhalt });
      return;
    }
    localStorage.setItem(PRAEFIX + name, inhalt);
  } catch (fehler) {
    console.error(`Konnte ${name} nicht speichern:`, fehler);
  }
}

export async function datenordner(): Promise<string | null> {
  if (!istTauri()) return null;
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<string>("datenordner_pfad");
}
