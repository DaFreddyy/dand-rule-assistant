//! Lokale REST-API (nur 127.0.0.1) für das Kampagnen-Studio.
//!
//! Dieser Teil ist absichtlich unabhängig von Tauri: Er prüft Host, Origin, CORS und
//! Inhaltstyp und reicht gültige Anfragen über eine „Brücke“ an das Frontend weiter,
//! das sie mit derselben Logik wie die Oberfläche beantwortet (src/lib/api.ts).
//!
//! Schutz vor Webseiten im Browser des Nutzers:
//! - bindet nur an 127.0.0.1, Host-Header muss 127.0.0.1/localhost:<port> sein (DNS-Rebinding)
//! - Origin (falls gesendet) nur von localhost/127.0.0.1 bzw. Tauri-Apps
//! - POST nur mit `Content-Type: application/json` → Browser müssen Preflight senden

use std::collections::HashMap;
use std::future::Future;
use std::pin::Pin;
use std::sync::Arc;

use axum::Router;
use axum::body::{Body, Bytes};
use axum::extract::State;
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, Uri, header};
use axum::response::{IntoResponse, Response};
use serde::Serialize;
use serde_json::{Value, json};

pub const STANDARD_PORT: u16 = 5174;
const MAX_BODY: usize = 64 * 1024;

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Anfrage {
    pub methode: String,
    pub pfad: String,
    pub query: HashMap<String, String>,
    pub body: Option<Value>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Antwort {
    pub status: u16,
    pub body: Value,
}

#[derive(Debug, Clone, PartialEq)]
pub enum BrueckenFehler {
    /** Frontend hat nicht rechtzeitig geantwortet */
    Zeitueberschreitung,
    /** Fenster (noch) nicht bereit */
    NichtBereit,
}

pub type BrueckenFuture = Pin<Box<dyn Future<Output = Result<Antwort, BrueckenFehler>> + Send>>;
pub type Bruecke = Arc<dyn Fn(Anfrage) -> BrueckenFuture + Send + Sync>;

#[derive(Clone)]
struct Zustand {
    port: u16,
    bruecke: Bruecke,
    schema: Arc<str>,
}

pub fn router(port: u16, bruecke: Bruecke, schema: &str) -> Router {
    Router::new().fallback(alles).with_state(Zustand {
        port,
        bruecke,
        schema: Arc::from(schema),
    })
}

/// Startet den Server; kehrt nur bei Fehlern zurück (z. B. Port belegt).
pub async fn starte(port: u16, bruecke: Bruecke, schema: &str) -> std::io::Result<()> {
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", port)).await?;
    axum::serve(listener, router(port, bruecke, schema)).await
}

pub fn host_erlaubt(host: Option<&str>, port: u16) -> bool {
    match host {
        Some(h) => h == format!("127.0.0.1:{port}") || h == format!("localhost:{port}"),
        None => false,
    }
}

pub fn origin_erlaubt(origin: &str) -> bool {
    let ohne_port = |rest: &str| rest.split(':').next().unwrap_or("").to_string();
    if origin == "tauri://localhost" {
        return true;
    }
    for schema in ["http://", "https://"] {
        if let Some(rest) = origin.strip_prefix(schema) {
            let host = ohne_port(rest);
            let port_ok = rest
                .split_once(':')
                .map(|(_, p)| !p.is_empty() && p.chars().all(|c| c.is_ascii_digit()))
                .unwrap_or(true);
            return port_ok
                && matches!(host.as_str(), "localhost" | "127.0.0.1" | "tauri.localhost");
        }
    }
    false
}

fn json_antwort(status: StatusCode, body: Value, origin: Option<&str>) -> Response {
    let mut r = (status, axum::Json(body)).into_response();
    if let Some(o) = origin.and_then(|o| HeaderValue::from_str(o).ok()) {
        r.headers_mut()
            .insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, o);
        r.headers_mut()
            .insert(header::VARY, HeaderValue::from_static("Origin"));
    }
    r
}

fn fehler(status: StatusCode, meldung: &str, origin: Option<&str>) -> Response {
    json_antwort(status, json!({ "fehler": meldung }), origin)
}

fn query_lesen(uri: &Uri) -> HashMap<String, String> {
    uri.query()
        .map(|q| {
            url::form_urlencoded::parse(q.as_bytes())
                .into_owned()
                .collect()
        })
        .unwrap_or_default()
}

async fn alles(
    State(z): State<Zustand>,
    methode: Method,
    uri: Uri,
    kopf: HeaderMap,
    body: Bytes,
) -> Response {
    let host = kopf.get(header::HOST).and_then(|h| h.to_str().ok());
    if !host_erlaubt(host, z.port) {
        return fehler(StatusCode::FORBIDDEN, "Host nicht erlaubt", None);
    }
    let origin = kopf.get(header::ORIGIN).and_then(|o| o.to_str().ok());
    if let Some(o) = origin
        && !origin_erlaubt(o)
    {
        return fehler(StatusCode::FORBIDDEN, "Origin nicht erlaubt", None);
    }

    if methode == Method::OPTIONS {
        let mut r = Response::new(Body::empty());
        *r.status_mut() = StatusCode::NO_CONTENT;
        let h = r.headers_mut();
        if let Some(o) = origin.and_then(|o| HeaderValue::from_str(o).ok()) {
            h.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, o);
        }
        h.insert(
            header::ACCESS_CONTROL_ALLOW_METHODS,
            HeaderValue::from_static("GET, POST, OPTIONS"),
        );
        h.insert(
            header::ACCESS_CONTROL_ALLOW_HEADERS,
            HeaderValue::from_static("content-type"),
        );
        h.insert(
            header::ACCESS_CONTROL_MAX_AGE,
            HeaderValue::from_static("600"),
        );
        return r;
    }

    let pfad = percent_decode(uri.path());
    if !pfad.starts_with("/api/") && pfad != "/api" {
        return fehler(StatusCode::NOT_FOUND, "nur /api/…", origin);
    }
    if methode != Method::GET && methode != Method::POST {
        return fehler(StatusCode::METHOD_NOT_ALLOWED, "nur GET und POST", origin);
    }

    if pfad == "/api/schema" {
        return match serde_json::from_str::<Value>(&z.schema) {
            Ok(s) => json_antwort(StatusCode::OK, s, origin),
            Err(_) => fehler(StatusCode::INTERNAL_SERVER_ERROR, "Schema defekt", origin),
        };
    }

    let mut json_body = None;
    if methode == Method::POST {
        let ist_json = kopf
            .get(header::CONTENT_TYPE)
            .and_then(|c| c.to_str().ok())
            .is_some_and(|c| c.starts_with("application/json"));
        if !ist_json {
            return fehler(
                StatusCode::UNSUPPORTED_MEDIA_TYPE,
                "POST nur mit Content-Type: application/json",
                origin,
            );
        }
        if body.len() > MAX_BODY {
            return fehler(StatusCode::PAYLOAD_TOO_LARGE, "Anfrage zu groß", origin);
        }
        match serde_json::from_slice::<Value>(&body) {
            Ok(v) => json_body = Some(v),
            Err(e) => {
                return fehler(
                    StatusCode::BAD_REQUEST,
                    &format!("kein gültiges JSON: {e}"),
                    origin,
                );
            }
        }
    }

    let anfrage = Anfrage {
        methode: methode.to_string(),
        pfad,
        query: query_lesen(&uri),
        body: json_body,
    };
    match (z.bruecke)(anfrage).await {
        Ok(a) => json_antwort(
            StatusCode::from_u16(a.status).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR),
            a.body,
            origin,
        ),
        Err(BrueckenFehler::Zeitueberschreitung) => fehler(
            StatusCode::GATEWAY_TIMEOUT,
            "Regel-Assistent antwortet nicht",
            origin,
        ),
        Err(BrueckenFehler::NichtBereit) => fehler(
            StatusCode::SERVICE_UNAVAILABLE,
            "Regel-Assistent startet noch",
            origin,
        ),
    }
}

fn percent_decode(pfad: &str) -> String {
    percent_encoding::percent_decode_str(pfad)
        .decode_utf8_lossy()
        .into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::Request;
    use http_body_util::BodyExt;
    use tower::ServiceExt;

    fn echo() -> Bruecke {
        Arc::new(|a: Anfrage| {
            Box::pin(async move {
                if a.pfad == "/api/langsam" {
                    return Err(BrueckenFehler::Zeitueberschreitung);
                }
                Ok(Antwort {
                    status: 200,
                    body: serde_json::to_value(&a).unwrap(),
                })
            })
        })
    }

    async fn rufe(req: Request<Body>) -> (StatusCode, HeaderMap, Value) {
        let r = router(5174, echo(), r#"{"title":"Schema"}"#)
            .oneshot(req)
            .await
            .unwrap();
        let (teile, body) = r.into_parts();
        let bytes = body.collect().await.unwrap().to_bytes();
        let json = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
        (teile.status, teile.headers, json)
    }

    fn get(uri: &str) -> axum::http::request::Builder {
        Request::get(uri).header("host", "127.0.0.1:5174")
    }

    #[test]
    fn host_und_origin() {
        assert!(host_erlaubt(Some("127.0.0.1:5174"), 5174));
        assert!(host_erlaubt(Some("localhost:5174"), 5174));
        assert!(!host_erlaubt(Some("evil.example:5174"), 5174));
        assert!(!host_erlaubt(Some("127.0.0.1:9999"), 5174));
        assert!(!host_erlaubt(None, 5174));
        for ok in [
            "http://localhost:5173",
            "http://127.0.0.1",
            "tauri://localhost",
            "http://tauri.localhost",
        ] {
            assert!(origin_erlaubt(ok), "{ok}");
        }
        for nein in [
            "https://evil.example",
            "http://localhost.evil.example",
            "http://127.0.0.1.nip.io",
            "http://localhost:80abc",
            "null",
        ] {
            assert!(!origin_erlaubt(nein), "{nein}");
        }
    }

    #[test]
    fn pfad_dekodieren() {
        assert_eq!(
            percent_decode("/api/rules/srd521%3Acondition%2Fpoisoned"),
            "/api/rules/srd521:condition/poisoned"
        );
        assert_eq!(
            percent_decode("/api/rules/srd521:spell/fireball"),
            "/api/rules/srd521:spell/fireball"
        );
    }

    #[tokio::test]
    async fn get_wird_weitergereicht() {
        let (s, _, b) = rufe(
            get("/api/search?q=feuer%20ball&lang=de")
                .body(Body::empty())
                .unwrap(),
        )
        .await;
        assert_eq!(s, StatusCode::OK);
        assert_eq!(b["pfad"], "/api/search");
        assert_eq!(b["query"]["q"], "feuer ball");
        assert_eq!(b["methode"], "GET");
    }

    #[tokio::test]
    async fn fremder_host_und_origin_abgelehnt() {
        let (s, _, _) = rufe(
            Request::get("/api/health")
                .header("host", "evil.example")
                .body(Body::empty())
                .unwrap(),
        )
        .await;
        assert_eq!(s, StatusCode::FORBIDDEN);
        let (s, h, _) = rufe(
            get("/api/health")
                .header("origin", "https://evil.example")
                .body(Body::empty())
                .unwrap(),
        )
        .await;
        assert_eq!(s, StatusCode::FORBIDDEN);
        assert!(h.get(header::ACCESS_CONTROL_ALLOW_ORIGIN).is_none());
    }

    #[tokio::test]
    async fn cors_fuer_localhost() {
        let (s, h, _) = rufe(
            Request::options("/api/open")
                .header("host", "127.0.0.1:5174")
                .header("origin", "http://localhost:5173")
                .body(Body::empty())
                .unwrap(),
        )
        .await;
        assert_eq!(s, StatusCode::NO_CONTENT);
        assert_eq!(
            h[header::ACCESS_CONTROL_ALLOW_ORIGIN],
            "http://localhost:5173"
        );
        let (s, h, _) = rufe(
            get("/api/health")
                .header("origin", "http://localhost:5173")
                .body(Body::empty())
                .unwrap(),
        )
        .await;
        assert_eq!(s, StatusCode::OK);
        assert_eq!(
            h[header::ACCESS_CONTROL_ALLOW_ORIGIN],
            "http://localhost:5173"
        );
    }

    #[tokio::test]
    async fn post_nur_als_json() {
        let post = || Request::post("/api/open").header("host", "127.0.0.1:5174");
        let (s, _, _) = rufe(
            post()
                .header("content-type", "text/plain")
                .body(Body::from("{}"))
                .unwrap(),
        )
        .await;
        assert_eq!(s, StatusCode::UNSUPPORTED_MEDIA_TYPE);
        let (s, _, _) = rufe(
            post()
                .header("content-type", "application/json")
                .body(Body::from("{kaputt"))
                .unwrap(),
        )
        .await;
        assert_eq!(s, StatusCode::BAD_REQUEST);
        let (s, _, b) = rufe(
            post()
                .header("content-type", "application/json; charset=utf-8")
                .body(Body::from(r#"{"id":"srd521:rule/cover"}"#))
                .unwrap(),
        )
        .await;
        assert_eq!(s, StatusCode::OK);
        assert_eq!(b["body"]["id"], "srd521:rule/cover");
    }

    #[tokio::test]
    async fn schema_zeitueberschreitung_und_fremde_pfade() {
        let (s, _, b) = rufe(get("/api/schema").body(Body::empty()).unwrap()).await;
        assert_eq!((s, b["title"].as_str()), (StatusCode::OK, Some("Schema")));
        let (s, _, _) = rufe(get("/api/langsam").body(Body::empty()).unwrap()).await;
        assert_eq!(s, StatusCode::GATEWAY_TIMEOUT);
        let (s, _, _) = rufe(get("/index.html").body(Body::empty()).unwrap()).await;
        assert_eq!(s, StatusCode::NOT_FOUND);
        let (s, _, _) = rufe(
            Request::delete("/api/open")
                .header("host", "127.0.0.1:5174")
                .body(Body::empty())
                .unwrap(),
        )
        .await;
        assert_eq!(s, StatusCode::METHOD_NOT_ALLOWED);
    }
}
