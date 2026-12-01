//! Nutzerdaten (Szenen, Hausregeln) als JSON-Dateien im Nutzerordner.
//!
//! - Portabler Modus: Liegt neben der .exe ein Ordner `daten`, wird dieser benutzt.
//! - Sonst: App-Datenordner (%APPDATA%\de.dafreddyy.regelassistent).
//! - Nur freigegebene Dateinamen; Schreiben atomar (temp + rename).
//! - Hausregel-Dateien bekommen vor jedem Überschreiben ein Backup (die letzten 20 bleiben).

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

pub const ERLAUBT: &[&str] = &[
    "szenen.json",
    "custom_rules.de.json",
    "custom_rules.en.json",
];
const MAX_BACKUPS: usize = 20;

pub fn pruefe_name(name: &str) -> Result<(), String> {
    if ERLAUBT.contains(&name) {
        Ok(())
    } else {
        Err(format!("Datei nicht erlaubt: {name}"))
    }
}

/// `daten`-Ordner neben der .exe, falls vorhanden.
pub fn portabler_ordner(exe: &Path) -> Option<PathBuf> {
    let ordner = exe.parent()?.join("daten");
    ordner.is_dir().then_some(ordner)
}

pub fn lies(ordner: &Path, name: &str) -> Result<Option<String>, String> {
    pruefe_name(name)?;
    match fs::read_to_string(ordner.join(name)) {
        Ok(inhalt) => Ok(Some(inhalt)),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("{name} konnte nicht gelesen werden: {e}")),
    }
}

pub fn schreibe(ordner: &Path, name: &str, inhalt: &str) -> Result<(), String> {
    pruefe_name(name)?;
    serde_json::from_str::<serde_json::Value>(inhalt)
        .map_err(|e| format!("{name}: kein gültiges JSON ({e})"))?;
    fs::create_dir_all(ordner).map_err(|e| e.to_string())?;
    let ziel = ordner.join(name);

    if name.starts_with("custom_rules") && ziel.exists() {
        sichere(ordner, name, &ziel)?;
    }

    let temp = ordner.join(format!("{name}.tmp"));
    fs::write(&temp, inhalt).map_err(|e| format!("{name} konnte nicht geschrieben werden: {e}"))?;
    fs::rename(&temp, &ziel).map_err(|e| format!("{name} konnte nicht ersetzt werden: {e}"))?;
    Ok(())
}

fn sichere(ordner: &Path, name: &str, ziel: &Path) -> Result<(), String> {
    let backup = ordner.join("backup");
    fs::create_dir_all(&backup).map_err(|e| e.to_string())?;
    let stempel = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or_default();
    fs::copy(ziel, backup.join(format!("{name}.{stempel:015}")))
        .map_err(|e| format!("Backup von {name} fehlgeschlagen: {e}"))?;
    raeume_auf(&backup, name, MAX_BACKUPS);
    Ok(())
}

/// Löscht die ältesten Backups von `name`, bis höchstens `behalten` übrig sind.
pub fn raeume_auf(backup: &Path, name: &str, behalten: usize) {
    let praefix = format!("{name}.");
    let Ok(eintraege) = fs::read_dir(backup) else {
        return;
    };
    let mut dateien: Vec<PathBuf> = eintraege
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|p| {
            p.file_name()
                .and_then(|n| n.to_str())
                .is_some_and(|n| n.starts_with(&praefix))
        })
        .collect();
    dateien.sort(); // Zeitstempel sind nullgefüllt → lexikografisch = chronologisch
    let zu_viele = dateien.len().saturating_sub(behalten);
    for alt in dateien.into_iter().take(zu_viele) {
        let _ = fs::remove_file(alt);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tempordner(name: &str) -> PathBuf {
        let p =
            std::env::temp_dir().join(format!("regelassistent-test-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&p);
        fs::create_dir_all(&p).unwrap();
        p
    }

    #[test]
    fn nur_erlaubte_namen() {
        assert!(pruefe_name("szenen.json").is_ok());
        assert!(pruefe_name("../geheim.json").is_err());
        assert!(pruefe_name("einstellungen.json").is_err());
    }

    #[test]
    fn schreiben_und_lesen() {
        let o = tempordner("rw");
        assert_eq!(lies(&o, "szenen.json").unwrap(), None);
        schreibe(&o, "szenen.json", r#"{"version":1}"#).unwrap();
        assert_eq!(
            lies(&o, "szenen.json").unwrap().as_deref(),
            Some(r#"{"version":1}"#)
        );
        assert!(!o.join("szenen.json.tmp").exists());
    }

    #[test]
    fn ungueltiges_json_wird_abgelehnt() {
        let o = tempordner("json");
        assert!(schreibe(&o, "szenen.json", "{kaputt").is_err());
        assert!(!o.join("szenen.json").exists());
    }

    #[test]
    fn backups_nur_fuer_hausregeln_und_begrenzt() {
        let o = tempordner("backup");
        for i in 0..25 {
            schreibe(&o, "custom_rules.de.json", &format!(r#"{{"i":{i}}}"#)).unwrap();
            schreibe(&o, "szenen.json", "{}").unwrap();
            std::thread::sleep(std::time::Duration::from_millis(2));
        }
        let backups: Vec<_> = fs::read_dir(o.join("backup")).unwrap().collect();
        assert_eq!(backups.len(), MAX_BACKUPS);
        assert!(backups.iter().all(|b| {
            b.as_ref()
                .unwrap()
                .file_name()
                .to_string_lossy()
                .starts_with("custom_rules.de.json.")
        }));
    }
}
