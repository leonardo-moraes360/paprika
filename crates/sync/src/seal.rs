use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
};

use anyhow::{Context, Result, anyhow, bail};
use base64::{Engine, engine::general_purpose::STANDARD};
use chacha20poly1305::{
    KeyInit, XChaCha20Poly1305, XNonce,
    aead::{Aead, Payload},
};

pub const PREFIX: &str = "paprika-sealed/1:";
const NONCE: usize = 24;

#[derive(Clone)]
pub struct Sealer(XChaCha20Poly1305);

impl std::fmt::Debug for Sealer {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Sealer(..)")
    }
}

impl Sealer {
    pub fn new(key: &[u8; 32]) -> Self {
        Sealer(XChaCha20Poly1305::new(key.into()))
    }

    pub fn seal(&self, context: &str, plain: &[u8]) -> String {
        let mut nonce = [0u8; NONCE];
        getrandom::fill(&mut nonce).expect("random nonce");
        let ct = self
            .0
            .encrypt(
                (&nonce).into(),
                Payload {
                    msg: plain,
                    aad: context.as_bytes(),
                },
            )
            .expect("sealing");
        let mut raw = nonce.to_vec();
        raw.extend_from_slice(&ct);
        format!("{PREFIX}{}", STANDARD.encode(raw))
    }

    pub fn open(&self, context: &str, text: &str) -> Result<Vec<u8>> {
        let body = text
            .trim_end()
            .strip_prefix(PREFIX)
            .ok_or_else(|| anyhow!("{context}: not sealed"))?;
        let raw = STANDARD
            .decode(body)
            .with_context(|| format!("{context}: sealed data is not base64"))?;
        if raw.len() < NONCE {
            bail!("{context}: sealed data is too short");
        }
        let (nonce, ct) = raw.split_at(NONCE);
        let nonce = XNonce::try_from(nonce).expect("nonce length checked");
        self.0
            .decrypt(
                &nonce,
                Payload {
                    msg: ct,
                    aad: context.as_bytes(),
                },
            )
            .map_err(|_| anyhow!("{context}: the team data key does not open it"))
    }
}

pub fn is_sealed(bytes: &[u8]) -> bool {
    bytes.starts_with(PREFIX.as_bytes())
}

#[derive(Clone, Debug)]
pub struct Disk {
    pub dir: PathBuf,
    pub seal: Option<Sealer>,
}

impl Disk {
    pub fn plain(dir: &Path) -> Self {
        Disk {
            dir: dir.to_path_buf(),
            seal: None,
        }
    }

    pub fn sealed(dir: &Path, key: &[u8; 32]) -> Self {
        Disk {
            dir: dir.to_path_buf(),
            seal: Some(Sealer::new(key)),
        }
    }

    pub fn path(&self, name: &str) -> PathBuf {
        self.dir.join(name)
    }

    pub fn decode(&self, context: &str, bytes: &[u8]) -> Result<Vec<u8>> {
        if !is_sealed(bytes) {
            return Ok(bytes.to_vec());
        }
        let Some(s) = &self.seal else {
            bail!("{context} is encrypted: the sidecar needs the team data key from the keystore")
        };
        let text = std::str::from_utf8(bytes).map_err(|_| anyhow!("{context}: not UTF-8"))?;
        s.open(context, text)
    }

    pub fn encode(&self, context: &str, plain: &[u8]) -> Vec<u8> {
        match &self.seal {
            Some(s) => s.seal(context, plain).into_bytes(),
            None => plain.to_vec(),
        }
    }

    pub fn read(&self, name: &str) -> Result<Option<Vec<u8>>> {
        let p = self.path(name);
        match fs::read(&p) {
            Ok(b) => Ok(Some(self.decode(name, &b)?)),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(e).with_context(|| format!("reading {}", p.display())),
        }
    }

    pub fn write(&self, name: &str, plain: &[u8]) -> Result<()> {
        let path = self.path(name);
        write_atomic_private(&path, &self.encode(name, plain))
    }
}

pub fn write_atomic_private(path: &Path, data: &[u8]) -> Result<()> {
    let parent = path.parent().unwrap_or_else(|| Path::new("."));
    let stem = path.file_name().and_then(|s| s.to_str()).unwrap_or("file");
    let mut rand = [0u8; 8];
    getrandom::fill(&mut rand).expect("random temp suffix");
    let tmp = parent.join(format!(".{stem}.{}.tmp", hex::encode(rand)));
    let mut opts = fs::OpenOptions::new();
    opts.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    let write_res = (|| -> Result<()> {
        let mut f = opts
            .open(&tmp)
            .with_context(|| format!("creating {}", tmp.display()))?;
        f.write_all(data)?;
        f.sync_all()?;
        Ok(())
    })();
    if let Err(e) = write_res {
        let _ = fs::remove_file(&tmp);
        return Err(e);
    }
    if let Err(e) = fs::rename(&tmp, path) {
        let _ = fs::remove_file(&tmp);
        return Err(e).with_context(|| format!("renaming {} to {}", tmp.display(), path.display()));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn random_key() -> [u8; 32] {
        let mut k = [0u8; 32];
        getrandom::fill(&mut k).unwrap();
        k
    }

    #[test]
    fn seals_and_opens_with_the_context() {
        let s = Sealer::new(&random_key());
        let text = s.seal("docs/a.log", b"segredo do canvas");
        assert!(text.starts_with(PREFIX));
        assert!(!text.contains("segredo"));
        assert_eq!(s.open("docs/a.log", &text).unwrap(), b"segredo do canvas");
        assert_ne!(s.seal("docs/a.log", b"x"), s.seal("docs/a.log", b"x"));
        assert!(s.open("docs/b.log", &text).is_err());
        assert!(
            Sealer::new(&random_key())
                .open("docs/a.log", &text)
                .is_err()
        );
        assert!(s.open("docs/a.log", "plain").is_err());
    }

    #[test]
    fn disk_reads_plain_and_sealed_files() {
        let dir = tempfile::tempdir().unwrap();
        let plain = Disk::plain(dir.path());
        plain.write("team.json", b"{\"a\":1}").unwrap();
        let sealed = Disk::sealed(dir.path(), &random_key());
        assert_eq!(sealed.read("team.json").unwrap().unwrap(), b"{\"a\":1}");
        sealed.write("team.json", b"{\"a\":2}").unwrap();
        let raw = fs::read(dir.path().join("team.json")).unwrap();
        assert!(is_sealed(&raw));
        assert_eq!(sealed.read("team.json").unwrap().unwrap(), b"{\"a\":2}");
        let err = plain.read("team.json").unwrap_err().to_string();
        assert!(err.contains("team data key"), "{err}");
        assert!(
            Disk::sealed(dir.path(), &random_key())
                .read("team.json")
                .is_err()
        );
        assert!(sealed.read("missing.json").unwrap().is_none());
    }
}
