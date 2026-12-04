[🇺🇸 English](README.md) | 🇧🇷 Português

# Paprika desktop (protótipo)

Um shell Tauri 2 que inicia o servidor Go `paprika` como sidecar e abre o app web numa janela. É o protótipo do [spike de desktop](../../docs/pt-BR/research/desktop-tauri.md); a decisão é o [ADR 0017](../../docs/pt-BR/adr/0017-app-desktop-tauri.md) (Proposto). Não faz parte do workspace pnpm nem do `pnpm build`; a CI só o monta num release.

## Build (Linux)

O empacotamento local é como o app é testado entre releases: `pnpm desktop:package` na raiz do repositório roda os passos abaixo. A CI só o monta num release (`.github/workflows/release-desktop.yml`: o PR de versão e a tag).

Precisa de Go, Rust e dos headers do WebKitGTK (`libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev libayatana-appindicator3-dev libxdo-dev libssl-dev`).

```sh
pnpm build
node apps/desktop/scripts/prepare.mjs
cd apps/desktop/src-tauri
pnpm dlx @tauri-apps/cli@2.13.0 build --bundles deb,appimage
```

`GO` e `RUSTC` trocam as ferramentas que o `prepare.mjs` roda. Os pacotes saem em `src-tauri/target/release/bundle/`. `pnpm dlx @tauri-apps/cli@2.13.0 dev` roda sem empacotar.

## Em execução

- Dados: `paprika.db` na pasta de dados do app (`~/.local/share/org.paprikaspice.desktop/` no Linux).
- Porta 4777 quando livre, senão uma porta livre; a URL do MCP vai para `mcp-url.txt` na mesma pasta.
- `PAPRIKA_DESKTOP_PATH=/w/<id>` abre um workspace direto.

- O servidor roda com `--exit-on-stdin-close`: encerra de forma limpa quando o shell sai ou cai.
- Token de acesso (PAP-A-178): o shell guarda um token aleatório em `access-token` (modo 0600) na pasta de dados do app, entrega ao servidor na primeira linha do stdin (`--token-stdin`) e abre a janela com `?token=`, então `/api`, `/ws`, `/mcp` e o app passam a exigi-lo. Agentes mandam `Authorization: Bearer <conteúdo de access-token>`.
- No Linux sem nó de render DRM (ou com `LIBGL_ALWAYS_SOFTWARE=1`) a janela abre com `?transition=simple`, a transição de abertura sem View Transitions (F1 no spike).

Lacunas conhecidas (F3–F5 no spike): sem `paprika-render` embutido, sem atualizador, sem interface para a URL do MCP.
