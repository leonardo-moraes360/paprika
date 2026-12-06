use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use anyhow::{Context, Result, anyhow};
use iroh::{
    Endpoint, EndpointAddr, PublicKey, SecretKey, Signature,
    address_lookup::memory::MemoryLookup,
    endpoint::presets,
    protocol::Router,
};
use iroh_blobs::{BlobsProtocol, store::mem::MemStore, ticket::BlobTicket};
use iroh_gossip::{Event, Gossip, GossipReceiver, GossipSender, TopicId};
use n0_future::StreamExt;
use serde::{Deserialize, Serialize};

const TOPIC: [u8; 32] = *b"paprika/explore/1...............";

struct Node {
    name: &'static str,
    key: SecretKey,
    ep: Endpoint,
    lookup: MemoryLookup,
    gossip: Gossip,
    store: MemStore,
    _router: Router,
}

impl Node {
    async fn new(name: &'static str) -> Result<Self> {
        let key = SecretKey::generate();
        let lookup = MemoryLookup::new();
        let ep = Endpoint::builder(presets::Minimal)
            .relay_mode(iroh::RelayMode::Disabled)
            .clear_address_lookup()
            .address_lookup(lookup.clone())
            .secret_key(key.clone())
            .clear_ip_transports()
            .bind_addr("127.0.0.1:0".parse::<std::net::SocketAddr>()?)
            .map_err(|e| anyhow!("bind: {e}"))?
            .bind()
            .await
            .map_err(|e| anyhow!("bind: {e}"))?;
        let gossip = Gossip::builder().spawn(ep.clone());
        let store = MemStore::new();
        let blobs = BlobsProtocol::new(&store, None);
        let router = Router::builder(ep.clone())
            .accept(iroh_gossip::ALPN, gossip.clone())
            .accept(iroh_blobs::ALPN, blobs)
            .spawn();
        Ok(Self { name, key, ep, lookup, gossip, store, _router: router })
    }

    fn addr(&self) -> EndpointAddr {
        self.ep.addr()
    }

    fn knows(&self, other: &Node) {
        self.lookup.add_endpoint_info(other.addr());
    }

    async fn join(&self, bootstrap: &[&Node]) -> Result<(GossipSender, GossipReceiver)> {
        for b in bootstrap {
            self.knows(b);
        }
        let ids = bootstrap.iter().map(|b| b.ep.id()).collect();
        let topic = self.gossip.subscribe(TopicId::from_bytes(TOPIC), ids).await?;
        let (tx, mut rx) = topic.split();
        if !bootstrap.is_empty() {
            tokio::time::timeout(Duration::from_secs(10), rx.joined())
                .await
                .context("join timed out")??;
        }
        Ok((tx, rx))
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct Entry {
    v: u8,
    library: String,
    version: String,
    name: String,
    description: String,
    tags: Vec<String>,
    license: String,
    components: u32,
    thumb: String,
    actor: Option<String>,
    ticket: Option<String>,
    publisher: String,
    time: u64,
    expires: u64,
}

#[derive(Debug, Serialize, Deserialize)]
struct Signed {
    entry: String,
    sig: String,
}

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs()
}

fn sign(key: &SecretKey, e: &Entry) -> Result<Vec<u8>> {
    let entry = serde_json::to_string(e)?;
    let sig = key.sign(entry.as_bytes());
    Ok(serde_json::to_vec(&Signed { entry, sig: hex(&sig.to_bytes()) })?)
}

fn verify(raw: &[u8]) -> Result<Entry> {
    let s: Signed = serde_json::from_slice(raw)?;
    let e: Entry = serde_json::from_str(&s.entry)?;
    let pk: PublicKey = e.publisher.parse()?;
    let sig_bytes: [u8; 64] = unhex(&s.sig)?.try_into().map_err(|_| anyhow!("signature length"))?;
    pk.verify(s.entry.as_bytes(), &Signature::from_bytes(&sig_bytes))
        .map_err(|_| anyhow!("bad signature"))?;
    if e.expires < now() || e.expires > now() + 30 * 86400 {
        return Err(anyhow!("expired or too far"));
    }
    Ok(e)
}

fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

fn unhex(s: &str) -> Result<Vec<u8>> {
    (0..s.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&s[i..i + 2], 16).map_err(Into::into))
        .collect()
}

fn entry(publisher: &Node, ticket: Option<String>, pad: usize) -> Entry {
    Entry {
        v: 1,
        library: "lib_brand".into(),
        version: "1.0.0".into(),
        name: "Brand".into(),
        description: "Buttons, inputs and the tokens of the Brand design system.".to_string() + &"x".repeat(pad),
        tags: vec!["ui".into(), "design-system".into()],
        license: "CC-BY-4.0".into(),
        components: 42,
        thumb: "b3".to_string() + &"0".repeat(62),
        actor: Some("https://paprika.example/libs/brand".into()),
        ticket,
        publisher: publisher.key.public().to_string(),
        time: now(),
        expires: now() + 30 * 86400,
    }
}

async fn recv_entry(rx: &mut GossipReceiver, within: Duration) -> Result<Option<(Entry, Instant)>> {
    let deadline = Instant::now() + within;
    loop {
        let left = deadline.saturating_duration_since(Instant::now());
        match tokio::time::timeout(left, rx.next()).await {
            Err(_) => return Ok(None),
            Ok(None) => return Ok(None),
            Ok(Some(ev)) => {
                if let Event::Received(msg) = ev? {
                    match verify(&msg.content) {
                        Ok(e) => return Ok(Some((e, Instant::now()))),
                        Err(err) => println!("    dropped an entry: {err}"),
                    }
                }
            }
        }
    }
}

fn row(scenario: &str, result: String) {
    println!("| {scenario} | {result} |");
}

#[tokio::main]
async fn main() -> Result<()> {
    println!("| scenario | result |\n| --- | --- |");
    let a = Node::new("a").await?;
    let b = Node::new("b").await?;
    let c = Node::new("c").await?;
    let d = Node::new("d").await?;

    let (tx_a, _rx_a) = a.join(&[]).await?;
    let (_tx_b, _rx_b) = b.join(&[&a]).await?;
    let (_tx_c, _rx_c) = c.join(&[&b]).await?;
    let (_tx_d, mut rx_d) = d.join(&[&c]).await?;
    row("gossip max content (default max_message_size 4096)", format!("{} bytes", tx_a_max(&a).await?));
    row("chain a ← b ← c ← d joined", "ok".into());

    let mut sizes = vec![];
    for kib in [1usize, 2, 4, 8, 64, 512] {
        let blob = vec![7u8; kib * 1024];
        let tag = a.store.blobs().add_bytes(blob).await?;
        let ticket = BlobTicket::new(a.addr(), tag.hash, tag.format);
        sizes.push((kib, ticket.to_string().len()));
    }
    row("BlobTicket string length (1 direct IPv4 address)", format!("{} chars", sizes[0].1));

    let small = sign(&a.key, &entry(&a, None, 0))?;
    let pkg = vec![42u8; 1 << 20];
    let tag = a.store.blobs().add_bytes(pkg.clone()).await?;
    let ticket = BlobTicket::new(a.addr(), tag.hash, tag.format).to_string();
    let with_ticket = sign(&a.key, &entry(&a, Some(ticket.clone()), 0))?;
    row("signed entry size", format!("{} bytes without ticket, {} with ticket", small.len(), with_ticket.len()));

    let t0 = Instant::now();
    tx_a.broadcast(with_ticket.clone().into()).await?;
    let got = recv_entry(&mut rx_d, Duration::from_secs(10)).await?;
    row(
        "entry from a reaches d (3 hops)",
        match got {
            Some((e, at)) => format!("ok in {:?}, library {} {}", at - t0, e.library, e.version),
            None => "not received in 10 s".into(),
        },
    );

    let mut forged = entry(&a, None, 0);
    forged.publisher = b.key.public().to_string();
    let forged = sign(&a.key, &forged)?;
    tx_a.broadcast(forged.into()).await?;
    let mut tampered: Signed = serde_json::from_slice(&small)?;
    tampered.entry = tampered.entry.replace("Brand", "Brand (evil)");
    tx_a.broadcast(serde_json::to_vec(&tampered)?.into()).await?;
    let got = recv_entry(&mut rx_d, Duration::from_secs(3)).await?;
    row("forged and tampered entries", format!("delivered as valid: {}", got.is_some()));

    for pad in [3000usize, 4000, 8000] {
        let big = sign(&a.key, &entry(&a, None, pad))?;
        let res = tx_a.broadcast(big.clone().into()).await;
        let got = if res.is_ok() { recv_entry(&mut rx_d, Duration::from_secs(3)).await?.is_some() } else { false };
        row(&format!("entry of {} bytes", big.len()), format!("broadcast {:?}, received by d: {got}", res.map_err(|e| e.to_string())));
    }

    let late = Node::new("late").await?;
    let (_tx_l, mut rx_l) = late.join(&[&d]).await?;
    let got = recv_entry(&mut rx_l, Duration::from_secs(3)).await?;
    row("late joiner gets past entries", format!("{}", got.is_some()));
    tx_a.broadcast(with_ticket.clone().into()).await?;
    let got = recv_entry(&mut rx_l, Duration::from_secs(10)).await?;
    row("late joiner after the author announces again", format!("{}", got.is_some()));
    let _ = recv_entry(&mut rx_d, Duration::from_millis(500)).await?;

    let msgs = 200;
    let t0 = Instant::now();
    for i in 0..msgs {
        let mut e = entry(&a, None, 0);
        e.version = format!("1.0.{i}");
        tx_a.broadcast(sign(&a.key, &e)?.into()).await?;
    }
    let mut n = 0;
    while n < msgs {
        match recv_entry(&mut rx_d, Duration::from_secs(10)).await? {
            Some(_) => n += 1,
            None => break,
        }
    }
    row(&format!("burst of {msgs} entries a → d"), format!("{n} received in {:?}", t0.elapsed()));

    let t: BlobTicket = ticket.parse()?;
    d.lookup.add_endpoint_info(t.addr().clone());
    for mib in [1usize, 16, 64] {
        let data: Vec<u8> = (0..mib << 20).map(|i| (i * 31 % 251) as u8).collect();
        let tag = a.store.blobs().add_bytes(data.clone()).await?;
        let ticket = BlobTicket::new(a.addr(), tag.hash, tag.format);
        let t0 = Instant::now();
        d.store.downloader(&d.ep).download(ticket.hash(), Some(ticket.addr().id)).await?;
        let got = d.store.blobs().get_bytes(ticket.hash()).await?;
        row(
            &format!("package of {mib} MiB a → d over a ticket"),
            format!("{:?}, intact {}", t0.elapsed(), got.as_ref() == data.as_slice()),
        );
    }

    for n in [&a, &b, &c, &d, &late] {
        let _ = n.name;
        n.ep.close().await;
    }
    Ok(())
}

async fn tx_a_max(a: &Node) -> Result<usize> {
    let topic = a.gossip.subscribe(TopicId::from_bytes([9; 32]), vec![]).await?;
    Ok(topic.max_content_size())
}
