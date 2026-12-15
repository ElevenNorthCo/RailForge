#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
// The fixture build is opt-in and requires dedicated CI build wiring; ordinary
// production builds compile only the fixed, HTTPS release endpoint.
#[cfg(all(feature = "ci-updater-fixture", not(target_os = "windows")))]
compile_error!("The updater fixture is Windows-only.");
#[cfg(feature = "ci-updater-fixture")]
const _: &str = env!("RAILFORGE_UPDATER_FIXTURE_CI");

use base64::{
    engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD as B64},
    Engine,
};
use jsonwebtoken::{decode, decode_header, jwk::JwkSet, Algorithm, DecodingKey, Validation};
use reqwest::blocking::Client;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    fs,
    sync::Mutex,
    time::{Duration, Instant},
};
use tauri::Manager;
type Error = Box<dyn std::error::Error + Send + Sync>;
static SESSION: Mutex<Option<(String, String)>> = Mutex::new(None);
const API: &str = "https://api.openai.com/v1";
fn random() -> String {
    format!(
        "{}{}",
        uuid::Uuid::new_v4().simple(),
        uuid::Uuid::new_v4().simple()
    )
}
fn http() -> Result<Client, Error> {
    Ok(Client::builder()
        .timeout(Duration::from_secs(180))
        .redirect(reqwest::redirect::Policy::none())
        .build()?)
}
fn normalized_host_id(value: &str) -> Result<String, uuid::Error> {
    // Keep the same installation UUID when migrating older registrations.
    let id = uuid::Uuid::parse_str(value.strip_prefix("urn:uuid:").unwrap_or(value))?;
    Ok(format!("urn:uuid:{id}"))
}

#[cfg(test)]
mod host_id_tests {
    use super::*;

    #[test]
    fn migrates_a_legacy_host_and_keeps_the_uuid_stable() {
        let id = "b35c796e-508f-44d6-9f39-773583edb0b1";
        let expected = "urn:uuid:b35c796e-508f-44d6-9f39-773583edb0b1";
        assert_eq!(normalized_host_id(id).unwrap(), expected);
        assert_eq!(normalized_host_id(expected).unwrap(), expected);
    }

    #[test]
    fn rejects_invalid_stored_host() {
        assert!(normalized_host_id("not-a-uuid").is_err());
    }
}

fn login(app: tauri::AppHandle) -> Result<String, Error> {
    let dir = app.path().app_local_data_dir()?;
    fs::create_dir_all(&dir)?;
    let path = dir.join("registration.json");
    let mut reg: Value = if path.exists() {
        serde_json::from_slice(&fs::read(&path)?)?
    } else {
        json!({"host":format!("urn:uuid:{}", uuid::Uuid::new_v4())})
    };
    let host = normalized_host_id(reg["host"].as_str().ok_or("Missing host")?)?;
    if !path.exists() || reg["host"].as_str() != Some(host.as_str()) {
        reg["host"] = json!(host);
        fs::write(&path, reg.to_string())?;
    }
    let client = reg["client"]
        .as_str()
        .unwrap_or("dynamic_agent_client")
        .to_owned();
    let listener = tiny_http::Server::http("127.0.0.1:0")?;
    let redirect = format!("http://{}/auth/callback", listener.server_addr());
    let (state, nonce, key) = (random(), random(), random());
    let challenge = B64.encode(Sha256::digest(key.as_bytes()));
    let mut url = reqwest::Url::parse("https://auth.openai.com/api/accounts/authorize")?;
    url.query_pairs_mut().extend_pairs([
        ("client_id", client.as_str()),
        ("ext_agent_host_id", host.as_str()),
        ("response_type", "code"),
        ("redirect_uri", &redirect),
        (
            "scope",
            "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct",
        ),
        ("resource", API),
        ("state", &state),
        ("nonce", &nonce),
        ("code_challenge_method", "S256"),
        ("code_challenge", &challenge),
    ]);
    if client == "dynamic_agent_client" {
        url.query_pairs_mut()
            .append_pair("agent_name_hint", "RailForge");
    }
    open::that(url.as_str())?;
    let start = Instant::now();
    let (issued, code) = loop {
        let r = listener
            .recv_timeout(
                Duration::from_secs(300)
                    .checked_sub(start.elapsed())
                    .ok_or("Sign-in timed out")?,
            )?
            .ok_or("Sign-in timed out")?;
        let u = reqwest::Url::parse(&redirect)?.join(r.url())?;
        let q: std::collections::HashMap<_, _> = u.query_pairs().into_owned().collect();
        if u.path() != "/auth/callback" || q.get("state") != Some(&state) {
            let _ = r.respond(tiny_http::Response::empty(400));
            continue;
        }
        r.respond(tiny_http::Response::from_string(
            "Return to RailForge to check your connection. You may close this tab.",
        ))?;
        let id = q.get("client_id").unwrap_or(&client).clone();
        if id == "dynamic_agent_client" || (client != "dynamic_agent_client" && client != id) {
            return Err("Registration incomplete or account mismatch".into());
        }
        break (id, q.get("code").ok_or("No authorization code")?.clone());
    };
    reg["client"] = json!(issued);
    fs::write(&path, reg.to_string())?;
    let h = http()?;
    let t: Value = h
        .post("https://auth.openai.com/api/accounts/oauth/token")
        .form(&[
            ("grant_type", "authorization_code"),
            ("client_id", &issued),
            ("code", &code),
            ("code_verifier", &key),
            ("redirect_uri", &redirect),
            ("resource", API),
        ])
        .send()?
        .error_for_status()?
        .json()?;
    let jwt = t["id_token"].as_str().ok_or("No ID token")?;
    let keys: JwkSet = h
        .get("https://auth.openai.com/.well-known/jwks.json")
        .send()?
        .error_for_status()?
        .json()?;
    let k = keys
        .find(&decode_header(jwt)?.kid.ok_or("No key ID")?)
        .ok_or("Unknown signing key")?;
    let mut v = Validation::new(Algorithm::RS256);
    v.set_audience(&[&issued]);
    v.set_issuer(&["https://auth.openai.com"]);
    v.set_required_spec_claims(&["exp", "iss", "aud", "sub"]);
    let c = decode::<Value>(jwt, &DecodingKey::from_jwk(k)?, &v)?.claims;
    if c["nonce"] != nonce
        || !c["sub"].is_string()
        || (!reg["sub"].is_null() && c["sub"] != reg["sub"])
    {
        return Err("Account verification failed".into());
    }
    if !t["scope"]
        .as_str()
        .unwrap_or("")
        .split_whitespace()
        .any(|s| s == "chatgpt.tokens.use.direct")
    {
        return Err("Allow ChatGPT plan usage during sign-in".into());
    }
    reg["sub"] = c["sub"].clone();
    fs::write(path, reg.to_string())?;
    let token = t["access_token"].as_str().ok_or("Missing access token")?;
    let m: Value = h
        .get(format!("{API}/models"))
        .bearer_auth(token)
        .send()?
        .error_for_status()?
        .json()?;
    let model = m["models"]
        .as_array()
        .ok_or("No catalog")?
        .iter()
        .find(|x| {
            x["visibility"] == "list"
                && x["slug"].as_str().is_some_and(|s| s.starts_with("gpt-"))
                && x["input_modalities"]
                    .as_array()
                    .is_none_or(|a| a.iter().any(|s| s == "image"))
        })
        .and_then(|x| x["slug"].as_str())
        .ok_or("No compatible model")?;
    *SESSION.lock().unwrap() = Some((token.into(), model.into()));
    Ok(model.into())
}
fn generate(input: Value) -> Result<String, Error> {
    let (token, model) = SESSION.lock().unwrap().clone().ok_or("Sign in again")?;
    let r=http()?.post(format!("{API}/responses")).bearer_auth(token).json(&json!({"model":model,"instructions":include_str!("design.txt"),"input":[{"role":"user","content":input}],"store":false,"stream":true})).send()?;
    if !r.status().is_success() {
        let status = r.status();
        if status.as_u16() == 401 {
            *SESSION.lock().unwrap() = None;
        }
        return Err(
            format!("ChatGPT request failed ({status}). Check plan limits or reconnect.").into(),
        );
    }
    let mut out = String::new();
    for line in r.text()?.lines() {
        if let Some(data) = line.strip_prefix("data:") {
            if let Ok(e) = serde_json::from_str::<Value>(data.trim()) {
                match e["type"].as_str() {
                    Some("response.output_text.delta") => {
                        out.push_str(e["delta"].as_str().unwrap_or(""))
                    }
                    Some("response.completed") => return Ok(out),
                    _ => (),
                }
            }
        }
    }
    Err("Incomplete response. Try a simpler change.".into())
}
fn sketchfab_search(data: &Value) -> Result<String, Error> {
    let q = data["query"].as_str().unwrap_or("").trim();
    let token = data["token"].as_str().unwrap_or("").trim();
    if q.is_empty() || q.len() > 140 || token.len() > 256 ||
        !token.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_') {
        return Err("Enter a short search and a valid Sketchfab API token.".into());
    }
    let client = Client::builder()
        .timeout(Duration::from_secs(15))
        .redirect(reqwest::redirect::Policy::none())
        .build()?;
    let mut req = client.get("https://api.sketchfab.com/v3/search")
        .query(&[("type","models"), ("q",q), ("downloadable","true"), ("count","16")]);
    if !token.is_empty() { req = req.header("Authorization", format!("Token {token}")); }
    let response = req.send().map_err(|_| "Could not reach Sketchfab.")?;
    match response.status().as_u16() {
        401 | 403 => return Err("Sketchfab did not accept that token. Check it or try public search without it.".into()),
        429 => return Err("Sketchfab is rate limiting searches. Try again later.".into()),
        n if !(200..300).contains(&n) => return Err(format!("Sketchfab search failed (HTTP {n}).").into()),
        _ => (),
    }
    let mut body = Vec::new();
    std::io::Read::read_to_end(&mut std::io::Read::take(response, 1_000_001), &mut body)?;
    if body.len() > 1_000_000 { return Err("Sketchfab returned too much data.".into()); }
    let json: Value = serde_json::from_slice(&body)?;
    let rows = json["results"].as_array().ok_or("Unexpected Sketchfab search response.")?;
    let safe_text = |v: &Value| v.as_str().unwrap_or("").chars().take(120).collect::<String>();
    let result: Vec<Value> = rows.iter().filter_map(|row| {
        let uid = row["uid"].as_str()?;
        if !valid_model_uid(uid) || row["isDownloadable"].as_bool() == Some(false) { return None; }
        let thumbnails = row["thumbnails"]["images"].as_array();
        let thumb = thumbnails.and_then(|items| items.iter().find_map(|i| {
            let src = i["url"].as_str()?;
            (src.starts_with("https://media.sketchfab.com/") &&
                i["width"].as_u64().unwrap_or(0) >= 100 &&
                i["width"].as_u64().unwrap_or(999) <= 640).then_some(src)
        }));
        Some(json!({
            "uid":uid, "name":safe_text(&row["name"]),
            "author":safe_text(&row["user"]["displayName"]),
            "license":safe_text(&row["license"]["label"]),
            "thumbnail":thumb
        }))
    }).take(16).collect();
    Ok(serde_json::to_string(&result)?)
}
fn valid_model_uid(uid: &str) -> bool {
    uid.len() == 32 && uid.bytes().all(|b| b.is_ascii_hexdigit())
}
fn work(app: tauri::AppHandle, op: &str, data: Value) -> Result<String, Error> {
    match op {
        "login" => login(app),
        "generate" => generate(data),
        "sketchfab_search" => sketchfab_search(&data),
        "help_link" => {
            let url = match data["topic"].as_str() {
                Some("chatgpt") => "https://chatgpt.com/",
                Some("sketchfab") => "https://sketchfab.com/settings/password",
                _ => return Err("Unknown help link.".into()),
            };
            open::that(url)?;
            Ok(String::new())
        }
        "sketchfab_open" => {
            let uid = data["uid"].as_str().filter(|uid| valid_model_uid(uid))
                .ok_or("Invalid Sketchfab model ID.")?;
            open::that(format!("https://sketchfab.com/models/{uid}"))?;
            Ok(String::new())
        }
        "logout" => {
            *SESSION.lock().unwrap() = None;
            Ok(String::new())
        }
        "folder" | "save" | "choose" | "slice" => {
            let dir = app.path().document_dir()?.join("RailForge");
            fs::create_dir_all(&dir)?;
            if op == "folder" {
                open::that(dir)?;
                return Ok(String::new());
            }
            let ext = match data["type"].as_str() {
                Some("zip") => "zip",
                Some("stl") => "stl",
                _ => "railforge",
            };
            if op == "slice" && ext != "stl" {
                return Err("Select an STL".into());
            }
            let name = format!("RailForge-{}.{}", &random()[..8], ext);
            let path = if op == "choose" {
                rfd::FileDialog::new()
                    .set_directory(&dir)
                    .add_filter(ext, &[ext])
                    .set_file_name(&name)
                    .save_file()
                    .ok_or("Save canceled")?
            } else {
                dir.join(name)
            };
            fs::write(
                &path,
                STANDARD.decode(data["bytes"].as_str().ok_or("Missing data")?)?,
            )?;
            if op == "slice" {
                open::that(&path)?;
            }
            Ok(path.display().to_string())
        }
        _ => Err("Unknown action".into()),
    }
}
#[tauri::command]
async fn studio(app: tauri::AppHandle, op: String, data: Value) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || work(app, &op, data).map_err(|e| e.to_string()))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn railforge_update(
    app: tauri::AppHandle,
    expected: Option<String>,
) -> Result<Option<String>, String> {
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (app, expected);
        Ok(None)
    }
    #[cfg(target_os = "windows")]
    {
        use tauri_plugin_updater::UpdaterExt;
        let Some(pubkey) = option_env!("RAILFORGE_UPDATE_PUBLIC_KEY")
            .map(str::trim)
            .filter(|key| !key.is_empty())
        else {
            return Ok(None);
        };
        #[cfg(not(feature = "ci-updater-fixture"))]
        let endpoint = "https://github.com/ElevenNorthCo/RailForge/releases/latest/download/latest.json";
        #[cfg(feature = "ci-updater-fixture")]
        let endpoint = "http://127.0.0.1:18427/latest.json";
        let feed = endpoint.parse()
            .map_err(|_| "Invalid update feed")?;
        let mut builder = app.updater_builder().pubkey(pubkey).timeout(Duration::from_secs(30));
        builder = builder.endpoints(vec![feed]).map_err(|e| e.to_string())?;
        let update = builder.build().map_err(|e| e.to_string())?
            .check().await.map_err(|e| e.to_string())?;
        let Some(update) = update else {
            return if expected.is_some() { Err("Update is no longer available.".into()) } else { Ok(None) };
        };
        if let Some(expected) = expected {
            if update.version != expected {
                return Err("A different update is available. Check again before installing.".into());
            }
            update.download_and_install(|_, _| {}, || {})
                .await.map_err(|e| e.to_string())?;
            app.restart();
        }
        Ok(Some(update.version))
    }
}

fn main() {
    let builder = tauri::Builder::default();
    #[cfg(target_os = "windows")]
    let builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
    builder
        .invoke_handler(tauri::generate_handler![studio, railforge_update])
        .run(tauri::generate_context!())
        .expect("RailForge failed to launch");
}
