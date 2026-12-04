#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::mpsc;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::{Manager, RunEvent, Url};

const PREFERRED_PORT: u16 = 4777;
const SHUTDOWN_GRACE: Duration = Duration::from_secs(7);
const READY_PREFIX: &str = "[paprika] canvas: ";
const TOKEN_FILE: &str = "access-token";

struct Server(Mutex<Option<Child>>);

fn sidecar_path() -> PathBuf {
    let exe = std::env::current_exe().expect("current exe");
    let dir = exe.parent().expect("exe dir");
    let name = if cfg!(windows) {
        "paprika.exe"
    } else {
        "paprika"
    };
    dir.join(name)
}

fn software_rendering() -> bool {
    if !cfg!(target_os = "linux") {
        return false;
    }
    if std::env::var("LIBGL_ALWAYS_SOFTWARE").is_ok_and(|v| v == "1" || v == "true") {
        return true;
    }
    let has_render_node = std::fs::read_dir("/dev/dri")
        .map(|entries| {
            entries
                .flatten()
                .any(|e| e.file_name().to_string_lossy().starts_with("renderD"))
        })
        .unwrap_or(false);
    !has_render_node
}

fn start_url(base: Url) -> Url {
    let mut url = match std::env::var("PAPRIKA_DESKTOP_PATH") {
        Ok(path) => base.join(&path).unwrap_or(base),
        Err(_) => base,
    };
    let has_flag = url.query_pairs().any(|(k, _)| k == "transition");
    if !has_flag {
        let mode = if software_rendering() {
            "simple"
        } else {
            "auto"
        };
        url.query_pairs_mut().append_pair("transition", mode);
    }
    url
}

fn new_token() -> Result<String, String> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|e| e.to_string())?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

fn write_private(path: &Path, contents: &str) -> std::io::Result<()> {
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    options.open(path)?.write_all(contents.as_bytes())
}

fn access_token(data_dir: &Path) -> Result<String, String> {
    let path = data_dir.join(TOKEN_FILE);
    if let Ok(saved) = std::fs::read_to_string(&path) {
        let saved = saved.trim();
        if !saved.is_empty() {
            return Ok(saved.to_string());
        }
        std::fs::remove_file(&path).map_err(|e| e.to_string())?;
    }
    let token = new_token()?;
    write_private(&path, &format!("{token}\n"))
        .map_err(|e| format!("could not save the access token: {e}"))?;
    Ok(token)
}

fn with_access(mut url: Url, token: &str) -> Url {
    url.query_pairs_mut().append_pair("token", token);
    url
}

fn port_free(port: u16) -> bool {
    std::net::TcpListener::bind(("127.0.0.1", port)).is_ok()
}

fn spawn_server(data_dir: &Path, web_dir: &Path, token: &str) -> Result<(Child, Url), String> {
    std::fs::create_dir_all(data_dir).map_err(|e| e.to_string())?;
    let port = if port_free(PREFERRED_PORT) {
        PREFERRED_PORT
    } else {
        0
    };
    let db = data_dir.join("paprika.db");
    let mut cmd = Command::new(sidecar_path());
    cmd.arg("serve")
        .arg("--exit-on-stdin-close")
        .arg("--token-stdin")
        .arg("--db")
        .arg(&db)
        .arg("--port")
        .arg(port.to_string())
        .arg("--host")
        .arg("127.0.0.1")
        .env("PAPRIKA_INSTALL", "desktop")
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::piped());
    if web_dir.join("_shell.html").exists() || web_dir.join("index.html").exists() {
        cmd.arg("--web").arg(web_dir);
    }
    let mut child = cmd
        .spawn()
        .map_err(|e| format!("could not start paprika: {e}"))?;
    let sent = child.stdin.as_mut().ok_or("no stdin").and_then(|stdin| {
        writeln!(stdin, "{token}").map_err(|_| "could not hand the access token to paprika")
    });
    if let Err(e) = sent {
        stop_server(child);
        return Err(e.into());
    }
    let stderr = child.stderr.take().ok_or("no stderr")?;
    let (tx, rx) = mpsc::channel::<String>();
    std::thread::spawn(move || {
        let mut sent = false;
        for line in BufReader::new(stderr).lines().map_while(Result::ok) {
            eprintln!("{line}");
            if !sent {
                if let Some(rest) = line.strip_prefix(READY_PREFIX) {
                    let url = rest
                        .split_whitespace()
                        .next()
                        .unwrap_or_default()
                        .to_string();
                    let _ = tx.send(url);
                    sent = true;
                }
            }
        }
    });
    match rx.recv_timeout(Duration::from_secs(20)) {
        Ok(url) => {
            let url = Url::parse(&url).map_err(|e| e.to_string())?;
            let _ = std::fs::write(
                data_dir.join("mcp-url.txt"),
                format!("{}/mcp\n", url.as_str().trim_end_matches('/')),
            );
            Ok((child, url))
        }
        Err(_) => {
            stop_server(child);
            Err("paprika did not report its address within 20 s".into())
        }
    }
}

fn stop_server(mut child: Child) {
    drop(child.stdin.take());
    let deadline = Instant::now() + SHUTDOWN_GRACE;
    while Instant::now() < deadline {
        match child.try_wait() {
            Ok(Some(_)) => return,
            Ok(None) => std::thread::sleep(Duration::from_millis(50)),
            Err(_) => break,
        }
    }
    let _ = child.kill();
    let _ = child.wait();
}

fn show_error(app: &tauri::AppHandle, message: &str) {
    if let Some(window) = app.get_webview_window("main") {
        let js = format!(
            "document.getElementById('status').textContent='Paprika could not start';var e=document.getElementById('error');e.style.display='block';e.textContent={};",
            serde_json_string(message)
        );
        let _ = window.eval(&js);
    }
}

fn serde_json_string(s: &str) -> String {
    let mut out = String::from("\"");
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

fn main() {
    let app = tauri::Builder::default()
        .manage(Server(Mutex::new(None)))
        .setup(|app| {
            let handle = app.handle().clone();
            let data_dir = app.path().app_data_dir()?;
            let web_dir = app.path().resource_dir()?.join("web");
            std::thread::spawn(move || {
                let started = std::fs::create_dir_all(&data_dir)
                    .map_err(|e| e.to_string())
                    .and_then(|_| access_token(&data_dir))
                    .and_then(|token| {
                        spawn_server(&data_dir, &web_dir, &token).map(|r| (r, token))
                    });
                match started {
                    Ok(((child, url), token)) => {
                        *handle.state::<Server>().0.lock().unwrap() = Some(child);
                        let url = with_access(start_url(url), &token);
                        if let Some(window) = handle.get_webview_window("main") {
                            let _ = window.navigate(url);
                        }
                    }
                    Err(e) => show_error(&handle, &e),
                }
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Paprika desktop");

    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            if let Some(child) = handle.state::<Server>().0.lock().unwrap().take() {
                stop_server(child);
            }
        }
    });
}
