//! D&D Regel-Assistent – Tauri-Backend.
//!
//! Phase 3: Fensterzustand merken, globaler Hotkey (Strg+Alt+R) holt die App nach vorn.
//! Hausregeln, Szenen, REST-API und Ollama-Proxy folgen (siehe docs/UMSETZUNGSPLAN.md).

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
        .setup(|_app| {
            #[cfg(desktop)]
            hotkey::einrichten(_app)?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Fehler beim Start des Regel-Assistenten");
}
