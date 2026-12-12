use std::path::PathBuf;
use std::time::Duration;

use paprika_render::server::{Service, pb::render_service_server::RenderServiceServer};
use tokio::io::AsyncReadExt;
use tokio::net::UnixListener;
use tokio_stream::wrappers::UnixListenerStream;
use tonic::transport::Server;

const MAX_MESSAGE: usize = 256 * 1024 * 1024;
const RPC_TIMEOUT: Duration = Duration::from_secs(60);

fn socket_arg() -> Result<PathBuf, String> {
    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        if arg == "--socket" {
            return args
                .next()
                .map(PathBuf::from)
                .ok_or_else(|| "--socket needs a path".to_string());
        }
        if arg == "--version" {
            println!("paprika-render {}", env!("CARGO_PKG_VERSION"));
            std::process::exit(0);
        }
    }
    Err("usage: paprika-render --socket <path>".to_string())
}

async fn parent_gone() {
    let mut stdin = tokio::io::stdin();
    let mut buf = [0u8; 64];
    while let Ok(n) = stdin.read(&mut buf).await {
        if n == 0 {
            break;
        }
    }
}

#[tokio::main]
async fn main() {
    let socket = match socket_arg() {
        Ok(p) => p,
        Err(e) => {
            eprintln!("{e}");
            std::process::exit(2);
        }
    };
    if let Ok(meta) = tokio::fs::symlink_metadata(&socket).await {
        #[cfg(unix)]
        let is_socket = {
            use std::os::unix::fs::FileTypeExt;
            meta.file_type().is_socket()
        };
        #[cfg(not(unix))]
        let is_socket = false;
        if meta.file_type().is_symlink() || !is_socket {
            eprintln!("refusing to replace non-socket path {}", socket.display());
            std::process::exit(1);
        }
        if let Err(e) = tokio::fs::remove_file(&socket).await {
            eprintln!("remove {}: {e}", socket.display());
            std::process::exit(1);
        }
    }
    let listener = match UnixListener::bind(&socket) {
        Ok(l) => l,
        Err(e) => {
            eprintln!("bind {}: {e}", socket.display());
            std::process::exit(1);
        }
    };
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if let Err(e) = std::fs::set_permissions(&socket, std::fs::Permissions::from_mode(0o600)) {
            eprintln!("chmod {}: {e}", socket.display());
            let _ = tokio::fs::remove_file(&socket).await;
            std::process::exit(1);
        }
    }
    let (reporter, health) = tonic_health::server::health_reporter();
    reporter.set_serving::<RenderServiceServer<Service>>().await;
    let service = RenderServiceServer::new(Service)
        .max_decoding_message_size(MAX_MESSAGE)
        .max_encoding_message_size(MAX_MESSAGE);
    let result = Server::builder()
        .timeout(RPC_TIMEOUT)
        .add_service(health)
        .add_service(service)
        .serve_with_incoming_shutdown(UnixListenerStream::new(listener), parent_gone())
        .await;
    let _ = tokio::fs::remove_file(&socket).await;
    if let Err(e) = result {
        eprintln!("serve: {e}");
        std::process::exit(1);
    }
}
