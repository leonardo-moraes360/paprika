use std::path::PathBuf;

use anyhow::{Result, bail};
use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

use paprika_sync::explore::{self, ExploreNode};
use paprika_sync::node::{Config, KeyInput, Node};
use paprika_sync::proto::{APP_VERSION, FORMAT_VERSION};

fn usage() -> &'static str {
    "usage: paprika-sync --data DIR [--name NAME] [--no-relay] [--bind ADDR] [--app SEMVER] [--format paprika/N] [--key-stdin]\n       paprika-sync --explore --data DIR [--no-relay] [--bind ADDR] [--bootstrap PEER]... [--node]"
}

enum Mode {
    Team(Config, bool),
    Explore(explore::Config, bool),
}

fn parse_args() -> Result<Mode> {
    let mut data: Option<PathBuf> = None;
    let mut name = String::new();
    let mut relay = true;
    let mut bind = None;
    let mut app = APP_VERSION.to_string();
    let mut format = FORMAT_VERSION.to_string();
    let mut key_stdin = false;
    let mut explore = false;
    let mut bootstrap = vec![];
    let mut serve_node = false;
    let mut args = std::env::args().skip(1);
    while let Some(a) = args.next() {
        match a.as_str() {
            "--data" => data = args.next().map(PathBuf::from),
            "--name" => name = args.next().unwrap_or_default(),
            "--no-relay" => relay = false,
            "--bind" => bind = Some(args.next().unwrap_or_default().parse()?),
            "--app" => app = args.next().unwrap_or_default(),
            "--format" => format = args.next().unwrap_or_default(),
            "--key-stdin" => key_stdin = true,
            "--explore" => explore = true,
            "--bootstrap" => bootstrap.push(args.next().unwrap_or_default()),
            "--node" => serve_node = true,
            "--version" => {
                println!("paprika-sync {}", env!("CARGO_PKG_VERSION"));
                std::process::exit(0);
            }
            "-h" | "--help" => {
                println!("{}", usage());
                std::process::exit(0);
            }
            other => bail!("unknown argument {other:?}\n{}", usage()),
        }
    }
    let Some(data) = data else {
        bail!("{}", usage())
    };
    if explore {
        if key_stdin {
            bail!("--explore runs without the team keys");
        }
        return Ok(Mode::Explore(
            explore::Config {
                data,
                relay,
                bind,
                bootstrap,
            },
            serve_node,
        ));
    }
    if serve_node {
        bail!("--node is for --explore");
    }
    if !bootstrap.is_empty() {
        bail!("--bootstrap is for --explore");
    }
    Ok(Mode::Team(
        Config {
            data,
            name,
            relay,
            bind,
            app,
            format,
            team_format: paprika_sync::proto::TEAM_FORMAT.into(),
            keys: None,
        },
        key_stdin,
    ))
}

#[tokio::main]
async fn main() -> Result<()> {
    let (mut cfg, key_stdin) = match parse_args()? {
        Mode::Team(cfg, key_stdin) => (cfg, key_stdin),
        Mode::Explore(cfg, true) => return run_explore_node(cfg).await,
        Mode::Explore(cfg, false) => return run_explore(cfg).await,
    };
    let mut lines = BufReader::new(tokio::io::stdin()).lines();
    if key_stdin {
        let Some(line) = lines.next_line().await? else {
            bail!("--key-stdin: stdin closed before the key line")
        };
        cfg.keys = Some(KeyInput::parse(&line)?);
    }
    let (out_tx, mut out_rx) = tokio::sync::mpsc::unbounded_channel::<Value>();
    let writer = tokio::spawn(async move {
        let mut stdout = tokio::io::stdout();
        while let Some(v) = out_rx.recv().await {
            if v.is_null() {
                break;
            }
            let mut line = serde_json::to_vec(&v).unwrap_or_default();
            line.push(b'\n');
            if stdout.write_all(&line).await.is_err() || stdout.flush().await.is_err() {
                break;
            }
        }
    });
    let node = Node::start(cfg, out_tx.clone()).await?;
    let mut ready = json!({"t": "ready", "id": node.id().to_string(), "addr": node.addr()});
    if let Some(adopted) = node.adopted() {
        ready["adopted"] = json!(adopted);
    }
    let _ = out_tx.send(ready);
    while let Some(line) = lines.next_line().await? {
        if line.trim().is_empty() {
            continue;
        }
        let cmd: Value = match serde_json::from_str(&line) {
            Ok(v) => v,
            Err(e) => {
                let _ = out_tx.send(json!({"t": "reply", "id": null, "ok": false, "error": format!("invalid JSON: {e}")}));
                continue;
            }
        };
        let node = node.clone();
        let out = out_tx.clone();
        tokio::spawn(async move {
            let id = cmd.get("id").cloned().unwrap_or(Value::Null);
            let reply = match node.command(&cmd).await {
                Ok(result) => json!({"t": "reply", "id": id, "ok": true, "result": result}),
                Err(e) => json!({"t": "reply", "id": id, "ok": false, "error": format!("{e:#}")}),
            };
            let _ = out.send(reply);
        });
    }
    node.shutdown().await;
    let _ = out_tx.send(Value::Null);
    let _ = writer.await;
    Ok(())
}

/// A standing explore node (`--explore --node`), as the project's bootstrap node runs: no stdio protocol, it holds and
/// relays entries until SIGINT or SIGTERM. It prints the ready line once, so the operator can publish its address, and
/// writes warnings to stderr.
async fn run_explore_node(cfg: explore::Config) -> Result<()> {
    let (out_tx, mut out_rx) = tokio::sync::mpsc::unbounded_channel::<Value>();
    let node = ExploreNode::start(cfg, out_tx).await?;
    println!(
        "{}",
        json!({"t": "ready", "mode": "explore-node", "id": node.id().to_string(), "addr": node.addr()})
    );
    loop {
        tokio::select! {
            Some(v) = out_rx.recv() => {
                match v.get("t").and_then(Value::as_str) {
                    Some("warn") => eprintln!("{}", v.get("message").and_then(Value::as_str).unwrap_or_default()),
                    Some("neighbors") => eprintln!("neighbors: {}", v.get("count").unwrap_or(&Value::Null)),
                    _ => {}
                }
            }
            _ = tokio::signal::ctrl_c() => break,
            _ = terminated() => break,
        }
    }
    node.shutdown().await;
    Ok(())
}

#[cfg(unix)]
async fn terminated() {
    match tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
        Ok(mut s) => {
            s.recv().await;
        }
        Err(_) => std::future::pending().await,
    }
}

#[cfg(not(unix))]
async fn terminated() {
    std::future::pending::<()>().await
}

/// Explore mode: the same stdio protocol (one JSON object per line, `reply` per command, events with `t`) over an
/// explore node instead of a team node.
async fn run_explore(cfg: explore::Config) -> Result<()> {
    let mut lines = BufReader::new(tokio::io::stdin()).lines();
    let (out_tx, mut out_rx) = tokio::sync::mpsc::unbounded_channel::<Value>();
    let writer = tokio::spawn(async move {
        let mut stdout = tokio::io::stdout();
        while let Some(v) = out_rx.recv().await {
            if v.is_null() {
                break;
            }
            let mut line = serde_json::to_vec(&v).unwrap_or_default();
            line.push(b'\n');
            if stdout.write_all(&line).await.is_err() || stdout.flush().await.is_err() {
                break;
            }
        }
    });
    let node = ExploreNode::start(cfg, out_tx.clone()).await?;
    let _ = out_tx.send(
        json!({"t": "ready", "mode": "explore", "id": node.id().to_string(), "addr": node.addr()}),
    );
    while let Some(line) = lines.next_line().await? {
        if line.trim().is_empty() {
            continue;
        }
        let cmd: Value = match serde_json::from_str(&line) {
            Ok(v) => v,
            Err(e) => {
                let _ = out_tx.send(json!({"t": "reply", "id": null, "ok": false, "error": format!("invalid JSON: {e}")}));
                continue;
            }
        };
        let node = node.clone();
        let out = out_tx.clone();
        tokio::spawn(async move {
            let id = cmd.get("id").cloned().unwrap_or(Value::Null);
            let reply = match node.command(&cmd).await {
                Ok(result) => json!({"t": "reply", "id": id, "ok": true, "result": result}),
                Err(e) => json!({"t": "reply", "id": id, "ok": false, "error": format!("{e:#}")}),
            };
            let _ = out.send(reply);
        });
    }
    node.shutdown().await;
    let _ = out_tx.send(Value::Null);
    let _ = writer.await;
    Ok(())
}
