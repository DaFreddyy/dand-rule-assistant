//! D&D Regel-Assistent – Tauri-Backend.
//!
//! - Fensterzustand merken, globaler Hotkey (Strg+Alt+R) holt die App nach vorn
//! - Nutzerdaten (Szenen, Hausregeln) im Nutzerordner lesen/schreiben
//! - Lokale REST-API für das Kampagnen-Studio (127.0.0.1:5174) – siehe api.rs, docs/api.yaml
//! - Deep Links `dndregel://open/<id>` öffnen Regeln in der laufenden Instanz

mod api;
mod nutzerdaten;

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::{Value, json};
use tauri::{AppHandle, Emitter, Manager};
use tokio::sync::oneshot;

const SCHEMA: &str = include_str!("../../schema/rule.schema.json");

// ---------------------------------------------------------------- Fenster

fn nach_vorn(app: &AppHandle) {
    if let Some(fenster) = app.get_webview_window("main") {
        let _ = fenster.unminimize();
        let _ = fenster.show();
        let _ = fenster.set_focus();
    }
}

// ---------------------------------------------------------------- Nutzerdaten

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

// ---------------------------------------------------------------- REST-API ↔ Frontend

#[derive(Default)]
struct ApiZustand {
    naechste: AtomicU64,
    offen: Mutex<HashMap<u64, oneshot::Sender<api::Antwort>>>,
    /// Frontend hat seinen Listener registriert
    bereit: AtomicBool,
    /// Server läuft (false, wenn der Port belegt war)
    aktiv: AtomicBool,
    port: u16,
}

#[tauri::command]
fn api_antwort(zustand: tauri::State<'_, Arc<ApiZustand>>, id: u64, status: u16, body: Value) {
    let sender = zustand.offen.lock().ok().and_then(|mut o| o.remove(&id));
    if let Some(tx) = sender {
        let _ = tx.send(api::Antwort { status, body });
    }
}

#[tauri::command]
fn api_bereit(zustand: tauri::State<'_, Arc<ApiZustand>>) {
    zustand.bereit.store(true, Ordering::SeqCst);
}

#[tauri::command]
fn api_info(zustand: tauri::State<'_, Arc<ApiZustand>>) -> Value {
    json!({
        "port": zustand.port,
        "aktiv": zustand.aktiv.load(Ordering::SeqCst),
        "url": format!("http://127.0.0.1:{}/api", zustand.port),
    })
}

fn bruecke(app: AppHandle, z: Arc<ApiZustand>) -> api::Bruecke {
    Arc::new(move |anfrage: api::Anfrage| {
        let app = app.clone();
        let z = z.clone();
        Box::pin(async move {
            if !z.bereit.load(Ordering::SeqCst) {
                return Err(api::BrueckenFehler::NichtBereit);
            }
            let id = z.naechste.fetch_add(1, Ordering::SeqCst);
            let (tx, rx) = oneshot::channel();
            if let Ok(mut offen) = z.offen.lock() {
                offen.insert(id, tx);
            }
            let oeffnen = anfrage.pfad == "/api/open";
            if app
                .emit_to(
                    "main",
                    "api-anfrage",
                    json!({ "id": id, "anfrage": anfrage }),
                )
                .is_err()
            {
                if let Ok(mut offen) = z.offen.lock() {
                    offen.remove(&id);
                }
                return Err(api::BrueckenFehler::NichtBereit);
            }
            match tokio::time::timeout(Duration::from_secs(3), rx).await {
                Ok(Ok(antwort)) => {
                    if oeffnen && antwort.status == 200 {
                        nach_vorn(&app);
                    }
                    Ok(antwort)
                }
                _ => {
                    if let Ok(mut offen) = z.offen.lock() {
                        offen.remove(&id);
                    }
                    Err(api::BrueckenFehler::Zeitueberschreitung)
                }
            }
        })
    })
}

fn starte_api(app: &tauri::App) {
    let port = std::env::var("REGEL_ASSISTENT_PORT")
        .ok()
        .and_then(|p| p.parse().ok())
        .unwrap_or(api::STANDARD_PORT);
    let zustand = Arc::new(ApiZustand {
        port,
        aktiv: AtomicBool::new(true),
        ..Default::default()
    });
    app.manage(zustand.clone());
    let b = bruecke(app.handle().clone(), zustand.clone());
    tauri::async_runtime::spawn(async move {
        if let Err(fehler) = api::starte(port, b, SCHEMA).await {
            zustand.aktiv.store(false, Ordering::SeqCst);
            eprintln!("REST-API auf 127.0.0.1:{port} nicht verfügbar: {fehler}");
        }
    });
}

// ---------------------------------------------------------------- Deep Links

#[derive(Default)]
struct StartLinks(Mutex<Vec<String>>);

/// Links, mit denen die App gestartet wurde (einmalig abholen).
#[tauri::command]
fn start_links(links: tauri::State<'_, StartLinks>) -> Vec<String> {
    links
        .0
        .lock()
        .map(|mut l| std::mem::take(&mut *l))
        .unwrap_or_default()
}

#[cfg(desktop)]
fn richte_deep_links_ein(app: &tauri::App) {
    use tauri_plugin_deep_link::DeepLinkExt;
    // Unter Windows/Linux auch für die portable .exe registrieren (Installer macht es ohnehin)
    #[cfg(any(windows, target_os = "linux"))]
    if let Err(fehler) = app.deep_link().register_all() {
        eprintln!("Deep-Link-Schema konnte nicht registriert werden: {fehler}");
    }
    if let Ok(Some(urls)) = app.deep_link().get_current()
        && let Some(links) = app.try_state::<StartLinks>()
        && let Ok(mut l) = links.0.lock()
    {
        l.extend(urls.iter().map(|u| u.to_string()));
    }
    let handle = app.handle().clone();
    app.deep_link().on_open_url(move |event| {
        let urls: Vec<String> = event.urls().iter().map(|u| u.to_string()).collect();
        nach_vorn(&handle);
        let _ = handle.emit_to("main", "deep-link", urls);
    });
}

// ---------------------------------------------------------------- Hotkey

#[cfg(desktop)]
mod hotkey {
    use tauri::{App, Emitter};
    use tauri_plugin_global_shortcut::{
        Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState,
    };

    /// Registriert Strg+Alt+R. Ist die Kombination schon belegt, läuft die App ohne Hotkey weiter.
    pub fn einrichten(app: &App) -> tauri::Result<()> {
        let kuerzel = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyR);
        app.handle().plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(move |app, shortcut, event| {
                    if shortcut == &kuerzel && event.state() == ShortcutState::Pressed {
                        super::nach_vorn(app);
                        let _ = app.emit_to("main", "fokus-suche", ());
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
    let mut builder = tauri::Builder::default();
    #[cfg(desktop)]
    {
        // Muss das erste Plugin sein: Ein zweiter Start (z. B. per Deep Link) landet in dieser Instanz.
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            nach_vorn(app);
        }));
    }
    builder
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .manage(StartLinks::default())
        .invoke_handler(tauri::generate_handler![
            lies_nutzerdatei,
            schreibe_nutzerdatei,
            datenordner_pfad,
            oeffne_datenordner,
            api_antwort,
            api_bereit,
            api_info,
            start_links
        ])
        .setup(|app| {
            starte_api(app);
            #[cfg(desktop)]
            {
                richte_deep_links_ein(app);
                hotkey::einrichten(app)?;
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Fehler beim Start des Regel-Assistenten");
}
