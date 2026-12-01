//! D&D Regel-Assistent – Tauri-Backend.
//!
//! - Fensterzustand merken, globaler Hotkey (Strg+Alt+R) holt die App nach vorn
//! - Nutzerdaten (Szenen, Hausregeln) im Nutzerordner lesen/schreiben
//!
//! REST-API und Ollama-Proxy folgen (siehe docs/UMSETZUNGSPLAN.md).

mod nutzerdaten;

use std::path::PathBuf;
use tauri::{AppHandle, Manager};

fn datenordner(app: &AppHandle) -> Result<PathBuf, String> {
    if let Some(portabel) = std::env::current_exe()
        .ok()
        .and_then(|exe| nutzerdaten::portabler_ordner(&exe))
    {
        return Ok(portabel);
    }
    app.path().app_data_dir().map_err(|e| e.to_string())
}

#[tauri::command]
fn lies_nutzerdatei(app: AppHandle, name: String) -> Result<Option<String>, String> {
    nutzerdaten::lies(&datenordner(&app)?, &name)
}

#[tauri::command]
fn schreibe_nutzerdatei(app: AppHandle, name: String, inhalt: String) -> Result<(), String> {
    nutzerdaten::schreibe(&datenordner(&app)?, &name, &inhalt)
}

#[tauri::command]
fn datenordner_pfad(app: AppHandle) -> Result<String, String> {
    Ok(datenordner(&app)?.to_string_lossy().into_owned())
}

#[tauri::command]
fn oeffne_datenordner(app: AppHandle) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let ordner = datenordner(&app)?;
    std::fs::create_dir_all(&ordner).map_err(|e| e.to_string())?;
    app.opener()
        .open_path(ordner.to_string_lossy(), None::<&str>)
        .map_err(|e| e.to_string())
}

#[cfg(desktop)]
mod hotkey {
    use tauri::{App, Emitter, Manager};
    use tauri_plugin_global_shortcut::{
        Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState,
    };

    /// Registriert Strg+Alt+R. Ist die Kombination schon belegt, läuft die App ohne Hotkey weiter.
    pub fn einrichten(app: &App) -> tauri::Result<()> {
        let kuerzel = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyR);
        app.handle().plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(move |app, shortcut, event| {
                    if shortcut == &kuerzel
                        && event.state() == ShortcutState::Pressed
                        && let Some(fenster) = app.get_webview_window("main")
                    {
                        let _ = fenster.unminimize();
                        let _ = fenster.show();
                        let _ = fenster.set_focus();
                        let _ = fenster.emit("fokus-suche", ());
                    }
                })
                .build(),
        )?;
        if let Err(fehler) = app.global_shortcut().register(kuerzel) {
            eprintln!("Globaler Hotkey Strg+Alt+R nicht verfügbar: {fehler}");
        }
        Ok(())
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .invoke_handler(tauri::generate_handler![
            lies_nutzerdatei,
            schreibe_nutzerdatei,
            datenordner_pfad,
            oeffne_datenordner
        ])
        .setup(|_app| {
            #[cfg(desktop)]
            hotkey::einrichten(_app)?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Fehler beim Start des Regel-Assistenten");
}
