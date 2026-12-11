#!/usr/bin/env node
// Prancha "Conectar seu agente": modal acessível pela barra lateral da visão geral, pelo cabeçalho do editor (quando
// nenhum agente está ativo) e pelo rodapé do popover de agentes (quando já há agentes ativos). Mostra o endereço /mcp
// copiável, abas por cliente (Claude Code, Cursor, Codex, VS Code e Outro com alternância HTTP/stdio), aviso de token
// quando o login está ligado e botões de copiar configuração.
//
// Uso:
//   node docs/en-US/design/draw-connect-agent.mjs --url http://127.0.0.1:4777/mcp --workspace <id> [--png sim]
import { boardArgs, col, connectBoard, redrawBoardPage, row, saveBoardShots, T, textOf } from "./board-mcp.mjs";
import { note, THEMES } from "./board-kit.mjs";

const TICKET = "connect-agent";
const PAGE = "Conectar seu agente";
const args = boardArgs("draw-connect-agent.mjs --url <http://host:porta/mcp> --workspace <id> [--png sim]");
const { call, close } = await connectBoard(TICKET, args.url, args.workspace);

const ACCENT = {
  light: { action: "#C4321F", onAction: "#FFFFFF", selectInk: "#167683", infoBg: "#E0F2F5", infoBorder: "#1FA3B5", codeBg: "#F6EEDF" },
  dark: { action: "#CC3A27", onAction: "#FFFFFF", selectInk: "#4CC7D8", infoBg: "#274456", infoBorder: "#4CC7D8", codeBg: "#272D45" },
};

const PLUG = "M12 22v-5 M9 8V2 M15 8V2 M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z";
const COPY = "M8 8h12v12H8z M4 16H3a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v1";
const CLOSE = "M18 6 L6 18 M6 6 L18 18";

const icon = (name, d, color, size = 14) => ({
  type: "path",
  name,
  width: size,
  height: size,
  viewBox: [0, 0, 24, 24],
  d,
  stroke: { color, width: 2 },
  strokeCap: "round",
  strokeJoin: "round",
});

const spacer = (name) => ({ type: "frame", name, width: "fill", height: 1 });
const hr = (c, name) => ({ type: "rect", name, width: "fill", height: 1, fill: c.line });

function btn(c, a, name, label, primary = false, fillWidth = false) {
  return row(
    name,
    {
      w: fillWidth ? "fill" : "hug",
      h: 34,
      pad: [0, 14, 0, 14],
      gap: 6,
      radius: 8,
      fill: primary ? a.action : c.panel,
      stroke: primary ? undefined : { color: c.line, width: 1 },
      align: "center",
    },
    [T(`${name} · texto`, label, { fontSize: 13, fontWeight: 600, color: primary ? a.onAction : c.ink })],
  );
}

function entryPoints(c, a) {
  const headerEmpty = row("Cabeçalho · sem agentes", { w: "fill", h: 44, gap: 8, pad: [0, 12, 0, 12], fill: c.panel, radius: 8, stroke: { color: c.line, width: 1 } }, [
    T("Cabeçalho · workspace", "Paprika · Design", { fontSize: 13, fontWeight: 700, color: c.ink }),
    spacer("Cabeçalho · espaço"),
    row("Botão Conectar agente (novo)", { h: 26, pad: [0, 10, 0, 10], gap: 6, radius: 999, fill: c.selectSoft, stroke: { color: a.infoBorder, width: 1 } }, [
      icon("Botão · plug", PLUG, a.selectInk, 13),
      T("Botão · texto", "Conectar agente", { fontSize: 12, fontWeight: 600, color: a.selectInk }),
    ]),
    row("Status", { h: 24, pad: [0, 8, 0, 8], gap: 6, radius: 999, fill: c.surface }, [
      { type: "ellipse", name: "Status · ponto", width: 7, height: 7, fill: "#2E8B4A" },
      T("Status · texto", "MCP ativo", { fontSize: 12, fontWeight: 600, color: c.muted }),
    ]),
  ]);

  const sidebarItem = col("Barra lateral · visão geral", { w: "fill", gap: 6, pad: 12, fill: c.panel, radius: 10, stroke: { color: c.line, width: 1 } }, [
    row("Item Conectar agente (novo)", { w: "fill", h: 32, gap: 8, pad: [0, 10, 0, 10], radius: 6, fill: c.selectSoft }, [
      icon("Item · plug", PLUG, a.selectInk, 14),
      T("Item · texto", "Conectar agente", { fontSize: 13, fontWeight: 600, color: c.ink }),
    ]),
    row("Item Importar arquivos", { w: "fill", h: 32, gap: 8, pad: [0, 10, 0, 10], radius: 6 }, [
      T("Importar · texto", "Importar arquivos", { fontSize: 13, color: c.muted }),
    ]),
  ]);

  const rosterFooter = col("Popover de agentes · rodapé", { w: "fill", gap: 8, pad: 12, fill: c.panel, radius: 10, stroke: { color: c.line, width: 1 } }, [
    row("Agente ativo", { w: "fill", gap: 8 }, [
      { type: "ellipse", name: "Agente · cor", width: 8, height: 8, fill: "#F4B41A" },
      T("Agente · nome", "Claude Code · agora", { fontSize: 12, fontWeight: 600, color: c.ink }),
    ]),
    hr(c, "Popover · divisória"),
    row("Rodapé · conectar outro (novo)", { w: "fill", h: 28, gap: 6, pad: [0, 8, 0, 8], radius: 6, fill: c.surface }, [
      icon("Rodapé · plug", PLUG, a.selectInk, 13),
      T("Rodapé · texto", "Conectar outro agente", { fontSize: 12, fontWeight: 600, color: a.selectInk }),
    ]),
  ]);

  return col("Pontos de entrada", { w: 540, gap: 14, pad: 20, fill: c.tile, radius: 12, stroke: { color: c.line, width: 1 } }, [
    T("Entradas · título", "1 · Pontos de entrada", { fontSize: 14, fontWeight: 700, color: c.ink }),
    note(c, "Entradas · desc", "Abre a partir da barra lateral na visão geral, do cabeçalho do editor (sem agentes ativos) ou do rodapé da lista de agentes."),
    headerEmpty,
    row("Entradas · linha", { w: "fill", gap: 12, align: "start" }, [sidebarItem, rosterFooter]),
  ]);
}

function tabsBar(c, active) {
  const tabs = ["Claude Code", "Cursor", "Codex", "VS Code", "Outro"];
  return row("Abas de clientes", { w: "fill", h: 32, gap: 2, pad: 2, radius: 8, fill: c.bg, stroke: { color: c.line, width: 1 } },
    tabs.map((label) => ({
      type: "frame",
      name: `Aba · ${label}`,
      width: "fill",
      height: 26,
      radius: 6,
      ...(label === active ? { fill: c.surface, stroke: { color: c.line, width: 1 } } : {}),
      layout: { mode: "row", gap: 0, padding: [0, 8, 0, 8], align: "center", justify: "center", wrap: false },
      children: [T(`Aba · ${label} · texto`, label, { fontSize: 12, fontWeight: label === active ? 600 : 500, color: label === active ? c.ink : c.muted })],
    })),
  );
}

function dialogMock(c, a, { name, activeTab, hint, code, authNotice = false, showTransport = false }) {
  return col(name, { w: 540, gap: 14, pad: 20, fill: c.panel, radius: 14, stroke: { color: c.line, width: 1 }, shadow: { x: 0, y: 16, blur: 36, color: c.shadow } }, [
    row(`${name} · topo`, { w: "fill", gap: 8 }, [
      col(`${name} · títulos`, { w: "fill", gap: 4 }, [
        T(`${name} · título`, "Conectar seu agente", { fontSize: 16, fontWeight: 700, color: c.ink }),
        note(c, `${name} · subtítulo`, "Copie a configuração pronta para apontar seu agente de IA para este Paprika."),
      ]),
      icon(`${name} · fechar`, CLOSE, c.muted, 16),
    ]),
    col(`${name} · endpoint`, { w: "fill", gap: 6 }, [
      T(`${name} · endpoint rótulo`, "Endereço MCP (HTTP)", { fontSize: 12, fontWeight: 600, color: c.ink }),
      row(`${name} · endpoint caixa`, { w: "fill", h: 36, gap: 8, pad: [0, 8, 0, 12], radius: 8, fill: c.bg, stroke: { color: c.line, width: 1 } }, [
        T(`${name} · url`, "http://127.0.0.1:4777/mcp", { width: "fill", fontFamily: "monospace", fontSize: 12, color: c.ink }),
        row(`${name} · copiar url`, { h: 26, pad: [0, 8, 0, 8], gap: 5, radius: 6 }, [
          icon(`${name} · icone copiar`, COPY, a.selectInk, 12),
          T(`${name} · copiar texto`, "Copiar", { fontSize: 12, fontWeight: 600, color: a.selectInk }),
        ]),
      ]),
    ]),
    ...(authNotice
      ? [
          row(`${name} · aviso auth`, { w: "fill", gap: 10, pad: 12, radius: 10, fill: a.infoBg, stroke: { color: a.infoBorder, width: 1 } }, [
            col(`${name} · aviso textos`, { w: "fill", gap: 4 }, [
              T(`${name} · aviso título`, "Este servidor exige token de agente", { fontSize: 12, fontWeight: 700, color: c.ink }),
              T(`${name} · aviso corpo`, "Crie um token dedicado (ppk_…) em Ajustes › Agentes e troque <PAPRIKA_TOKEN> abaixo.", { width: "fill", fontSize: 12, lineHeight: 1.4, color: c.ink }),
            ]),
            btn(c, a, `${name} · abrir tokens`, "Criar token", false),
          ]),
        ]
      : []),
    tabsBar(c, activeTab),
    ...(showTransport
      ? [
          row(`${name} · transporte`, { w: "fill", h: 30, gap: 2, pad: 2, radius: 8, fill: c.bg, stroke: { color: c.line, width: 1 } }, [
            { type: "frame", name: `${name} · http`, width: "fill", height: 24, radius: 6, fill: c.surface, layout: { mode: "row", gap: 0, padding: 0, align: "center", justify: "center", wrap: false }, children: [T(`${name} · http t`, "HTTP (recomendado)", { fontSize: 12, fontWeight: 600, color: c.ink })] },
            { type: "frame", name: `${name} · stdio`, width: "fill", height: 24, radius: 6, layout: { mode: "row", gap: 0, padding: 0, align: "center", justify: "center", wrap: false }, children: [T(`${name} · stdio t`, "stdio (CLI local)", { fontSize: 12, color: c.muted })] },
          ]),
        ]
      : []),
    note(c, `${name} · dica`, hint),
    col(`${name} · codigo`, { w: "fill", pad: 12, radius: 8, fill: a.codeBg, stroke: { color: c.line, width: 1 } }, [
      T(`${name} · snippet`, code, { width: "fill", fontFamily: "monospace", fontSize: 12, lineHeight: 1.5, color: c.ink }),
    ]),
    row(`${name} · rodapé`, { w: "fill", gap: 8 }, [
      note(c, `${name} · live`, "Assim que o agente chamar uma ferramenta, o cursor aparece no canvas."),
      btn(c, a, `${name} · copiar config`, "Copiar", false),
      btn(c, a, `${name} · fechar btn`, "Concluir", true),
    ]),
  ]);
}

function buildBoard(mode) {
  const c = THEMES[mode];
  const a = ACCENT[mode];
  return col(`Prancha · Conectar seu agente · ${c.suffix}`, { w: 1180, gap: 24, pad: 36, fill: c.bg }, [
    col("Cabeçalho da prancha", { w: "fill", gap: 6 }, [
      T("Rótulo", `CONECTAR SEU AGENTE · ${c.suffix.toUpperCase()}`, { fontSize: 11, fontWeight: 700, letterSpacing: 1, color: a.selectInk }),
      T("Título", "Painel \"Conectar seu agente\" com configurações prontas por cliente", { fontSize: 22, fontWeight: 700, color: c.ink }),
      note(c, "Resumo", "Usa os componentes do app (Dialog, Tabs, SegmentedControl, Button, NoticeCard, NavItem) e o endereço real do servidor em execução."),
    ]),
    row("Linha 1", { w: "fill", gap: 24, align: "start" }, [
      entryPoints(c, a),
      dialogMock(c, a, {
        name: "2 · Modal (modo local · Claude Code)",
        activeTab: "Claude Code",
        hint: "Execute no terminal. O Claude Code passa a enxergar as ferramentas do Paprika imediatamente.",
        code: "claude mcp add --transport http paprika http://127.0.0.1:4777/mcp",
      }),
    ]),
    row("Linha 2", { w: "fill", gap: 24, align: "start" }, [
      dialogMock(c, a, {
        name: "3 · Modal (login ligado · Cursor)",
        activeTab: "Cursor",
        hint: "Cole em .cursor/mcp.json no projeto ou em ~/.cursor/mcp.json.",
        authNotice: true,
        code: '{\n  "mcpServers": {\n    "paprika": {\n      "url": "http://127.0.0.1:4777/mcp",\n      "headers": {\n        "Authorization": "Bearer <PAPRIKA_TOKEN>"\n      }\n    }\n  }\n}',
      }),
      dialogMock(c, a, {
        name: "4 · Modal (Outro cliente · HTTP / stdio)",
        activeTab: "Outro",
        hint: "Para qualquer cliente MCP compatível com Streamable HTTP ou stdio.",
        showTransport: true,
        code: '{\n  "mcpServers": {\n    "paprika": {\n      "type": "http",\n      "url": "http://127.0.0.1:4777/mcp"\n    }\n  }\n}',
      }),
    ]),
  ]);
}

const { roots } = await redrawBoardPage(call, PAGE, [
  { tree: buildBoard("light"), label: "Prancha Conectar seu agente (claro)", suffix: "claro" },
  { tree: buildBoard("dark"), label: "Prancha Conectar seu agente (escuro)", suffix: "escuro" },
]);

for (const r of roots) {
  const lint = await call("lint_design", { rootIds: [r.id] });
  console.log(`lint ${r.suffix}:`, textOf(lint).slice(0, 400));
}

if (args.png === "sim") {
  await saveBoardShots(call, TICKET, roots, (r) => `${r.suffix}.png`);
}

await close();
