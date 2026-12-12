use std::{
    collections::HashMap,
    fs::{self, File, OpenOptions},
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::Duration,
};

use reqwest::{Client, Method, StatusCode, Url};
use rustls::{
    DigitallySignedStruct, SignatureScheme,
    client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier},
    pki_types::{CertificateDer, ServerName, UnixTime},
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_opener::OpenerExt;

#[derive(Serialize, Deserialize, Clone, Default, Debug, PartialEq)]
#[serde(rename_all = "camelCase", default)]
struct Config {
    host: String,
    token_id: String,
    secret: String,
    node: String,
    storage: String,
    bridge: String,
    fingerprint: String,
}

#[derive(Default)]
struct Session(Mutex<Option<(Config, Client)>>);

fn normalize_host(raw: &str) -> Result<String, String> {
    let raw = raw.trim().trim_end_matches('/');
    if raw.is_empty() {
        return Err("Enter the address of your Proxmox VE node".into());
    }
    let with_scheme = if raw.contains("://") {
        raw.to_string()
    } else {
        format!("https://{raw}")
    };
    let mut url = Url::parse(&with_scheme).map_err(|_| format!("\"{raw}\" is not a valid address"))?;
    if !matches!(url.scheme(), "http" | "https") {
        return Err(format!("\"{raw}\" is not a valid address"));
    }
    let authority = with_scheme
        .split("://")
        .nth(1)
        .unwrap_or_default()
        .split(['/', '?', '#'])
        .next()
        .unwrap_or_default();
    let has_port = authority.rsplit(']').next().unwrap_or_default().trim_end_matches(':').contains(':');
    if !has_port {
        url.set_port(Some(8006)).map_err(|_| format!("\"{raw}\" is not a valid address"))?;
    }
    Ok(url.origin().ascii_serialization())
}

fn fingerprint(der: &[u8]) -> String {
    Sha256::digest(der).iter().map(|b| format!("{b:02X}")).collect::<Vec<_>>().join(":")
}

#[derive(Debug)]
struct PinnedVerifier {
    inner: rustls_platform_verifier::Verifier,
    fingerprint: String,
    seen: Mutex<Option<String>>,
}

impl PinnedVerifier {
    fn seen(&self) -> Option<String> {
        self.seen.lock().ok()?.clone()
    }
}

impl ServerCertVerifier for PinnedVerifier {
    fn verify_server_cert(
        &self,
        end_entity: &CertificateDer<'_>,
        intermediates: &[CertificateDer<'_>],
        server_name: &ServerName<'_>,
        ocsp_response: &[u8],
        now: UnixTime,
    ) -> Result<ServerCertVerified, rustls::Error> {
        let presented = fingerprint(end_entity);
        if presented.eq_ignore_ascii_case(self.fingerprint.trim()) {
            return Ok(ServerCertVerified::assertion());
        }
        self.inner
            .verify_server_cert(end_entity, intermediates, server_name, ocsp_response, now)
            .inspect_err(|_| {
                if let Ok(mut seen) = self.seen.lock() {
                    *seen = Some(presented);
                }
            })
    }

    fn verify_tls12_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, rustls::Error> {
        self.inner.verify_tls12_signature(message, cert, dss)
    }

    fn verify_tls13_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, rustls::Error> {
        self.inner.verify_tls13_signature(message, cert, dss)
    }

    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        self.inner.supported_verify_schemes()
    }
}

fn pinned_verifier(fingerprint: &str) -> Result<Arc<PinnedVerifier>, String> {
    let provider = Arc::new(rustls::crypto::aws_lc_rs::default_provider());
    Ok(Arc::new(PinnedVerifier {
        inner: rustls_platform_verifier::Verifier::new(provider).map_err(|e| e.to_string())?,
        fingerprint: fingerprint.to_string(),
        seen: Mutex::default(),
    }))
}

fn build_client(config: &Config) -> Result<(Client, Arc<PinnedVerifier>), String> {
    let verifier = pinned_verifier(&config.fingerprint)?;
    let tls = rustls::ClientConfig::builder_with_provider(Arc::new(rustls::crypto::aws_lc_rs::default_provider()))
        .with_safe_default_protocol_versions()
        .map_err(|e| e.to_string())?
        .dangerous()
        .with_custom_certificate_verifier(verifier.clone())
        .with_no_client_auth();
    let client = Client::builder()
        .tls_backend_preconfigured(tls)
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(60))
        .build()
        .map_err(|e| e.to_string())?;
    Ok((client, verifier))
}

fn to_param(value: &Value) -> Option<String> {
    match value {
        Value::Null => None,
        Value::Bool(b) => Some(if *b { "1" } else { "0" }.into()),
        Value::String(s) => Some(s.clone()),
        other => Some(other.to_string()),
    }
}

fn describe_send_error(err: reqwest::Error) -> String {
    let detail = format!("{err:?}").to_lowercase();
    if detail.contains("certificate") || detail.contains("unknownissuer") {
        "The node's TLS certificate is not trusted or has changed. Open Settings and save to review it.".into()
    } else if detail.contains("invalidcontenttype") {
        "The address did not answer with HTTPS. Check the port, or use http:// if it is plain HTTP.".into()
    } else if err.is_timeout() {
        "The node did not respond in time".into()
    } else if err.is_connect() {
        "Cannot reach the node. Check the address and that it is online.".into()
    } else {
        err.to_string()
    }
}

fn describe_api_error(status: StatusCode, body: &Value) -> String {
    if status == StatusCode::UNAUTHORIZED {
        return "Authentication failed. Check the API token ID and secret.".into();
    }
    let mut parts: Vec<String> = Vec::new();
    if let Some(message) = body.get("message").and_then(Value::as_str) {
        parts.push(message.trim().to_string());
    }
    if let Some(errors) = body.get("errors").and_then(Value::as_object) {
        parts.extend(errors.iter().map(|(field, msg)| {
            format!("{field}: {}", msg.as_str().map(str::trim).unwrap_or_default())
        }));
    }
    if parts.is_empty() {
        parts.push(match status {
            StatusCode::FORBIDDEN => "Permission denied for this API token".into(),
            _ => format!("Request failed ({status})"),
        });
    }
    parts.join("\n")
}

async fn request(
    client: &Client,
    config: &Config,
    method: Method,
    path: &str,
    params: &HashMap<String, Value>,
) -> Result<Value, String> {
    if !path.starts_with('/') {
        return Err(format!("Invalid API path: {path}"));
    }
    let pairs: Vec<(&String, String)> = params
        .iter()
        .filter_map(|(k, v)| to_param(v).map(|v| (k, v)))
        .collect();
    let builder = client
        .request(method.clone(), format!("{}/api2/json{path}", config.host))
        .header(
            "Authorization",
            format!("PVEAPIToken={}={}", config.token_id.trim(), config.secret.trim()),
        );
    let builder = if method == Method::GET || method == Method::DELETE {
        builder.query(&pairs)
    } else {
        builder.form(&pairs)
    };
    let response = builder.send().await.map_err(describe_send_error)?;
    let status = response.status();
    let body = response.json::<Value>().await;
    if !status.is_success() {
        return Err(describe_api_error(status, &body.unwrap_or(Value::Null)));
    }
    let mut body = body.map_err(|e| {
        if e.is_timeout() {
            describe_send_error(e)
        } else {
            "Unexpected response from the node. Is this a Proxmox VE address?".to_string()
        }
    })?;
    Ok(body.get_mut("data").map(Value::take).unwrap_or(Value::Null))
}

fn config_path(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_config_dir()
        .map(|dir| dir.join("config.json"))
        .map_err(|e| e.to_string())
}

fn save_config(app: &AppHandle, config: &Config) -> Result<(), String> {
    let path = config_path(app)?;
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| format!("Cannot create config directory: {e}"))?;
    }
    let json = serde_json::to_vec_pretty(config).map_err(|e| e.to_string())?;
    let mut options = OpenOptions::new();
    options.write(true).create(true).truncate(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    let tmp = path.with_extension("json.tmp");
    let mut file = options.open(&tmp).map_err(|e| format!("Cannot save settings: {e}"))?;
    #[cfg(unix)]
    file.set_permissions(std::os::unix::fs::PermissionsExt::from_mode(0o600))
        .map_err(|e| format!("Cannot save settings: {e}"))?;
    file.write_all(&json)
        .and_then(|()| file.sync_all())
        .map_err(|e| format!("Cannot save settings: {e}"))?;
    fs::rename(&tmp, &path).map_err(|e| format!("Cannot save settings: {e}"))
}

fn load_config(app: &AppHandle) -> Option<Config> {
    let data = fs::read(config_path(app).ok()?).ok()?;
    serde_json::from_slice(&data).ok()
}

#[tauri::command]
fn get_config(session: State<'_, Session>) -> Option<Config> {
    session.0.lock().ok()?.as_ref().map(|(config, _)| config.clone())
}

#[tauri::command]
async fn connect(
    app: AppHandle,
    session: State<'_, Session>,
    mut config: Config,
) -> Result<Config, String> {
    config.host = normalize_host(&config.host)?;
    if config.token_id.trim().is_empty() || config.secret.trim().is_empty() {
        return Err("Enter the API token ID and secret".into());
    }
    let (client, verifier) = build_client(&config)?;
    let nodes = request(&client, &config, Method::GET, "/nodes", &HashMap::new())
        .await
        .map_err(|e| match verifier.seen() {
            Some(fp) => format!(
                "The node's TLS certificate is not trusted.\nSHA-256 fingerprint: {fp}\nCompare it with Node → System → Certificates in Proxmox before trusting it."
            ),
            None => e,
        })?;
    let nodes = nodes.as_array().cloned().unwrap_or_default();
    let name = |n: &Value| n.get("node").and_then(Value::as_str).map(str::to_string);
    let wanted = config.node.trim().to_string();
    config.node = if wanted.is_empty() {
        nodes
            .iter()
            .find(|n| n.get("status").and_then(Value::as_str) == Some("online"))
            .or(nodes.first())
            .and_then(name)
            .ok_or("No nodes are visible to this API token. Check its permissions.")?
    } else if nodes.iter().filter_map(name).any(|n| n == wanted) {
        wanted
    } else {
        return Err(format!("Node \"{wanted}\" was not found"));
    };
    save_config(&app, &config)?;
    *session.0.lock().map_err(|e| e.to_string())? = Some((config.clone(), client));
    Ok(config)
}

#[tauri::command]
async fn pve(
    session: State<'_, Session>,
    method: String,
    path: String,
    params: Option<HashMap<String, Value>>,
) -> Result<Value, String> {
    let (config, client) = session
        .0
        .lock()
        .map_err(|e| e.to_string())?
        .clone()
        .ok_or("Not connected to a Proxmox VE node")?;
    let method = Method::from_bytes(method.to_uppercase().as_bytes()).map_err(|e| e.to_string())?;
    request(&client, &config, method, &path, &params.unwrap_or_default()).await
}

fn console_url(config: &Config, vmid: u32) -> Result<Url, String> {
    let mut url = Url::parse(&config.host).map_err(|e| e.to_string())?;
    url.query_pairs_mut()
        .append_pair("console", "lxc")
        .append_pair("xtermjs", "1")
        .append_pair("vmid", &vmid.to_string())
        .append_pair("node", &config.node);
    Ok(url)
}

#[tauri::command]
fn open_console(app: AppHandle, session: State<'_, Session>, vmid: u32) -> Result<(), String> {
    let config = session
        .0
        .lock()
        .map_err(|e| e.to_string())?
        .as_ref()
        .map(|(config, _)| config.clone())
        .ok_or("Not connected to a Proxmox VE node")?;
    app.opener()
        .open_url(console_url(&config, vmid)?.as_str(), None::<&str>)
        .map_err(|e| format!("Cannot open the browser: {e}"))
}

const KEY_LIMIT: usize = 16 * 1024;
const RELEASES_URL: &str = "https://github.com/krzysztofgas/boxmox/releases/latest";

fn parse_public_key(data: &[u8]) -> Result<String, String> {
    if data.len() > KEY_LIMIT {
        return Err("This file is too large to be an SSH public key".into());
    }
    let text = std::str::from_utf8(data).unwrap_or_default().trim();
    let kind = text.split_whitespace().next().unwrap_or_default();
    if ["ssh-", "ecdsa-", "sk-"].iter().any(|p| kind.starts_with(p)) {
        Ok(text.to_string())
    } else {
        Err("This file is not an SSH public key. Choose the .pub file.".into())
    }
}

fn read_public_key(path: &Path) -> Result<String, String> {
    let mut data = Vec::new();
    File::open(path)
        .and_then(|file| file.take(KEY_LIMIT as u64 + 1).read_to_end(&mut data))
        .map_err(|e| format!("Cannot read the key file: {e}"))?;
    parse_public_key(&data)
}

fn ssh_dir(app: &AppHandle) -> Option<PathBuf> {
    app.path().home_dir().ok().map(|home| home.join(".ssh"))
}

#[tauri::command]
fn default_ssh_key(app: AppHandle) -> Option<String> {
    read_public_key(&ssh_dir(&app)?.join("id_ed25519.pub")).ok()
}

#[cfg(desktop)]
#[tauri::command]
async fn pick_ssh_key(app: AppHandle) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    let mut dialog = app.dialog().file().set_title("Choose an SSH public key").add_filter("Public key", &["pub"]);
    if let Some(dir) = ssh_dir(&app) {
        dialog = dialog.set_directory(dir);
    }
    let picked = tauri::async_runtime::spawn_blocking(move || dialog.blocking_pick_file())
        .await
        .map_err(|e| e.to_string())?;
    picked
        .map(|file| file.into_path().map_err(|e| e.to_string()).and_then(|path| read_public_key(&path)))
        .transpose()
}

#[cfg(mobile)]
#[tauri::command]
async fn pick_ssh_key() -> Result<Option<String>, String> {
    Err("Choosing a key file is not supported on this device. Paste the key instead.".into())
}

#[tauri::command]
fn can_self_update() -> bool {
    use tauri::utils::{config::BundleType, platform::bundle_type};
    cfg!(desktop)
        && !cfg!(debug_assertions)
        && matches!(
            bundle_type(),
            Some(BundleType::AppImage | BundleType::Deb | BundleType::Rpm | BundleType::App | BundleType::Msi | BundleType::Nsis)
        )
}

#[tauri::command]
fn open_releases(app: AppHandle) -> Result<(), String> {
    app.opener()
        .open_url(RELEASES_URL, None::<&str>)
        .map_err(|e| format!("Cannot open the browser: {e}"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init());
    builder
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .manage(Session::default())
        .setup(|app| {
            if let Some(config) = load_config(app.handle())
                && let Ok((client, _)) = build_client(&config)
            {
                *app.state::<Session>().0.lock().expect("session lock") = Some((config, client));
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_config,
            connect,
            pve,
            open_console,
            default_ssh_key,
            pick_ssh_key,
            can_self_update,
            open_releases
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn normalizes_hosts() {
        assert_eq!(normalize_host("192.168.1.2").unwrap(), "https://192.168.1.2:8006");
        assert_eq!(normalize_host(" pve.lan:8443/ ").unwrap(), "https://pve.lan:8443");
        assert_eq!(normalize_host("https://pve.lan/").unwrap(), "https://pve.lan:8006");
        assert_eq!(normalize_host("http://10.0.0.1:8080").unwrap(), "http://10.0.0.1:8080");
        assert_eq!(normalize_host("[fd00::1]").unwrap(), "https://[fd00::1]:8006");
        assert_eq!(normalize_host("pve.lan:").unwrap(), "https://pve.lan:8006");
        assert_eq!(normalize_host("pve.lan/x?a=b:c").unwrap(), "https://pve.lan:8006");
        assert!(normalize_host("ftp://pve.lan").is_err());
        assert!(normalize_host("").is_err());
    }

    #[test]
    fn pins_certificate_fingerprint() {
        let cert = CertificateDer::from(vec![1u8, 2, 3]);
        let name = ServerName::try_from("pve.lan").unwrap();
        let verify = |pin: &str| {
            let verifier = pinned_verifier(pin).unwrap();
            let result = verifier.verify_server_cert(&cert, &[], &name, &[], UnixTime::now());
            (result.is_ok(), verifier.seen())
        };
        let fp = fingerprint(&cert);
        assert_eq!(fp.len(), 95);
        assert_eq!(verify(&fp.to_lowercase()), (true, None));
        assert_eq!(verify(""), (false, Some(fp.clone())));
        assert_eq!(verify(&fingerprint(b"other")), (false, Some(fp)));
    }

    #[test]
    fn converts_params() {
        assert_eq!(to_param(&json!(true)), Some("1".into()));
        assert_eq!(to_param(&json!(4)), Some("4".into()));
        assert_eq!(to_param(&json!("a b")), Some("a b".into()));
        assert_eq!(to_param(&Value::Null), None);
    }

    #[test]
    fn builds_console_urls() {
        let config = |host: &str| Config {
            host: host.into(),
            node: "pve".into(),
            ..Config::default()
        };
        assert_eq!(
            console_url(&config("https://pve.lan:8006"), 101).unwrap().as_str(),
            "https://pve.lan:8006/?console=lxc&xtermjs=1&vmid=101&node=pve"
        );
        assert_eq!(
            console_url(&config("https://[fd00::1]:8006"), 101).unwrap().as_str(),
            "https://[fd00::1]:8006/?console=lxc&xtermjs=1&vmid=101&node=pve"
        );
    }

    #[test]
    fn describes_api_errors() {
        let body = json!({ "errors": { "hostname": "invalid format\n" } });
        assert_eq!(describe_api_error(StatusCode::BAD_REQUEST, &body), "hostname: invalid format");
        assert!(describe_api_error(StatusCode::UNAUTHORIZED, &Value::Null).contains("token"));
        assert!(describe_api_error(StatusCode::FORBIDDEN, &Value::Null).contains("Permission"));
    }

    #[test]
    fn validates_public_keys() {
        let key = "ssh-ed25519 AAAAC3Nza me@host";
        assert_eq!(parse_public_key(format!("  {key}\n").as_bytes()).unwrap(), key);
        assert!(parse_public_key(b"ecdsa-sha2-nistp256 AAAA").is_ok());
        assert!(parse_public_key(b"sk-ssh-ed25519@openssh.com AAAA").is_ok());
        assert!(parse_public_key(b"-----BEGIN OPENSSH PRIVATE KEY-----").is_err());
        assert!(parse_public_key(b"").is_err());
        assert!(parse_public_key(&[0xff, 0xfe]).is_err());
        let big = format!("ssh-ed25519 {}", "A".repeat(KEY_LIMIT));
        assert!(parse_public_key(big.as_bytes()).unwrap_err().contains("too large"));
    }
}
