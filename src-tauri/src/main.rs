#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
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
fn login(app: tauri::AppHandle) -> Result<String, Error> {
    let dir = app.path().app_local_data_dir()?;
    fs::create_dir_all(&dir)?;
    let path = dir.join("registration.json");
    let mut reg: Value = if path.exists() {
        serde_json::from_slice(&fs::read(&path)?)?
    } else {
        json!({"host":uuid::Uuid::new_v4().to_string()})
    };
    fs::write(&path, reg.to_string())?;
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
        (
            "ext_agent_host_id",
            reg["host"].as_str().ok_or("Missing host")?,
        ),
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
fn work(app: tauri::AppHandle, op: &str, data: Value) -> Result<String, Error> {
    match op {
        "login" => login(app),
        "generate" => generate(data),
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
fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![studio])
        .run(tauri::generate_context!())
        .expect("RailForge failed to launch");
}
