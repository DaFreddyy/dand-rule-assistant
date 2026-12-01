//! D&D Regel-Assistent – Tauri-Backend.
//!
//! Phase 0: nur das Fenster. Hausregeln, Szenen, REST-API und Ollama-Proxy
//! folgen in späteren Phasen (siehe docs/UMSETZUNGSPLAN.md).

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .run(tauri::generate_context!())
        .expect("Fehler beim Start des Regel-Assistenten");
}
