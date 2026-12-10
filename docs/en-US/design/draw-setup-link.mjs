#!/usr/bin/env node
import { boardArgs, col, connectBoard, row, T } from "./board-mcp.mjs";
import { note } from "./board-kit.mjs";
import { authBoard, button, h2, intro, publishBoards, rules, screen } from "./auth-kit.mjs";

const args = boardArgs("draw-setup-link.mjs --url <http://host:porta/mcp> --workspace <id> [--png sim]");
const { call, close } = await connectBoard("setup-link", args.url, args.workspace);

const DOCKER = "docker compose exec paprika /app/paprika setup-link";
const HELP = "No Docker: docker compose restart paprika. No app desktop: feche e abra o app.";

const command = (c, name, label, text) =>
  col(name, { w: "fill", gap: 6 }, [
    T(`${name} · rótulo`, label, { fontSize: 12, fontWeight: 600, color: c.ink }),
    col(`${name} · código`, { w: "fill", pad: 12, radius: 8, fill: c.surface, stroke: { color: c.line, width: 1 } }, [
      T(`${name} · linha`, text, { width: "fill", fontSize: 11, lineHeight: 1.5, fontFamily: "JetBrains Mono", color: c.ink }),
    ]),
  ]);

const caption = (c, name, text, child) =>
  col(`${name} · legenda`, { gap: 8 }, [T(`${name} · legenda · texto`, text, { fontSize: 12, fontWeight: 600, color: c.muted }), child]);

function before(c) {
  return screen(c, "Hoje no Docker", [
    ...intro(c, "Hoje", "Configure neste computador", "A primeira configuração só começa num navegador no mesmo computador do Paprika. Abra por lá, em localhost."),
    note(c, "Hoje · ajuda", HELP),
  ]);
}

function docker(c) {
  return screen(c, "Docker", [
    ...intro(c, "Docker", "Configure pelo terminal", "Este Paprika roda no Docker, então ele não sabe que o navegador está no mesmo computador. Peça um link de configuração no terminal, na pasta do compose."),
    command(c, "Docker · comando", "Rode no computador do Paprika", DOCKER),
    button(c, "Docker · copiar", "Copiar comando", "secondary"),
    note(c, "Docker · link", "Abra o link que aparecer. Ele funciona uma vez, vale 10 minutos e reserva a configuração para este navegador."),
  ]);
}

function local(c) {
  return screen(c, "Fora do Docker", [
    ...intro(c, "Local", "Configure neste computador", "A primeira configuração só começa num navegador no mesmo computador do Paprika. Abra por lá, em localhost."),
    command(c, "Local · comando", "Ou peça um link no terminal desse computador", "paprika setup-link"),
    button(c, "Local · copiar", "Copiar comando", "secondary"),
    note(c, "Local · ajuda", HELP),
  ]);
}

function terminal(c) {
  const lines = [
    ["$ " + DOCKER, c.ink],
    ["Abra este link no navegador para criar o perfil do dono. Ele funciona uma vez e vale até 09:52:", c.muted],
    ["http://localhost:4777/?setup=Qm8x…4fKa", c.link],
  ];
  return col("Terminal", { w: 560, gap: 10 }, [
    col("Terminal · janela", { w: "fill", gap: 6, pad: 16, radius: 10, fill: c.surface, stroke: { color: c.line, width: 1 } },
      lines.map(([text, color], i) => T(`Terminal · linha ${i + 1}`, text, { width: "fill", fontSize: 12, lineHeight: 1.5, fontFamily: "JetBrains Mono", color }))),
    note(c, "Terminal · nota", "A explicação vai para o stderr e só o link para o stdout. Nada disso vai para o log do servidor; o log só diz que um link foi entregue."),
  ]);
}

const board = (c) =>
  authBoard(c, "Login · link de configuração", "Primeira configuração pelo Docker (PAP-A-197)",
    "Com o port mapping do Docker o servidor vê o navegador vindo do bridge (172.x), não do loopback, e a tela pedia para abrir em localhost mesmo já estando lá. O comando setup-link roda dentro do container (loopback de verdade) e entrega um link de uso único. Só muda o texto da tela sem dono; o resto da configuração segue igual.",
    [
      h2(c, "Telas · título", "Tela sem dono"),
      row("Telas", { gap: 24, align: "start" }, [
        caption(c, "Hoje", "Hoje, no Docker (sem saída)", before(c)),
        caption(c, "Proposta Docker", "Proposta: na imagem Docker", docker(c)),
        caption(c, "Proposta local", "Proposta: fora do Docker", local(c)),
      ]),
      h2(c, "Terminal · título", "O que o comando mostra"),
      row("Terminal e regras", { gap: 24, align: "start" }, [
        terminal(c),
        rules(c, "Valem no navegador e na CLI.", [
          "O servidor só entrega o link a um processo no próprio loopback; do bridge ou da rede recebe 403.",
          "O link vale 10 minutos e uma vez; pedir outro invalida o anterior. Usado, vira a reserva normal de 30 minutos.",
          "Com a configuração já reservada ou feita, o comando explica por quê (409) e não gera link.",
          "A tela Docker aparece quando o servidor roda na imagem (PAPRIKA_INSTALL=docker); fora dela, a tela local ganha o comando paprika setup-link.",
          "O app desktop não usa o comando: a janela dele já reserva a configuração.",
        ], 420),
      ]),
    ]);

await publishBoards(call, close, { page: "Login · link de configuração", label: "Link de configuração", ticket: "setup-link", board, png: args.png });
