#!/usr/bin/env node
import { boardArgs, col, connectBoard, redrawBoardPage, row, saveBoardShots, T, textOf } from "./board-mcp.mjs";
import { card, note, STATUS, THEMES } from "./board-kit.mjs";

const args = boardArgs("draw-settings.mjs --url <http://host:porta/mcp> --workspace <id> [--png sim]");
const { call, close } = await connectBoard("settings", args.url, args.workspace);

const ACTION = { dark: "#CC3A27", light: "#C4321F" };
const W = 1040;
const NAV = ["Perfil", "Segurança", "Agentes", "Backups", "Time"];

const wrapped = (name, text, { chars = 60, ...o } = {}) => {
  const perLine = Math.floor(chars * (12 / (o.fontSize ?? 12)));
  const lines = Math.max(1, Math.ceil(text.length / perLine));
  return T(name, text, { width: "fill", height: lines * Math.ceil((o.fontSize ?? 12) * 1.45), fontSize: 12, lineHeight: 1.45, ...o });
};

const toast = (c, name, status, title, text, chars = 52) =>
  row(name, { w: "fill", gap: 10, pad: 12, radius: 10, fill: c.panel, stroke: { color: c.line, width: 1 }, align: "start", shadow: { x: 0, y: 6, blur: 18, color: c.shadow } }, [
    { type: "rect", name: `${name} · barra`, width: 4, height: 40, radius: 2, fill: STATUS[status] },
    col(`${name} · textos`, { w: "fill", gap: 4 }, [
      T(`${name} · título`, title, { width: "fill", fontSize: 13, fontWeight: 700, color: c.ink }),
      wrapped(`${name} · descrição`, text, { color: c.muted, chars }),
    ]),
  ]);

const button = (c, name, label, kind = "primary", w) => {
  const style =
    kind === "primary"
      ? { fill: c.accent, color: "#FFFFFF" }
      : kind === "danger"
        ? { fill: c.panel, color: c.danger, stroke: c.danger }
        : kind === "off"
          ? { fill: c.surface, color: c.muted, stroke: c.line }
          : kind === "link"
            ? { fill: "rgba(0,0,0,0)", color: c.link }
            : { fill: c.surface, color: c.ink, stroke: c.line };
  return row(name, { ...(w ? { w } : {}), h: 32, pad: [0, 14, 0, 14], radius: 8, fill: style.fill, align: "center", ...(style.stroke ? { stroke: { color: style.stroke, width: 1 } } : {}) }, [
    T(`${name} · rótulo`, label, { fontSize: 13, fontWeight: 700, color: style.color, ...(w === "fill" ? { width: "fill", textAlign: "center" } : {}) }),
  ]);
};

const field = (c, name, label, value, opts = {}) =>
  col(name, { w: opts.w ?? "fill", gap: 6 }, [
    T(`${name} · rótulo`, label, { fontSize: 12, fontWeight: 600, color: c.ink }),
    row(`${name} · caixa`, { w: "fill", h: 36, gap: 8, pad: [0, 12, 0, 12], radius: 8, fill: opts.readOnly ? c.panel : c.surface, stroke: { color: opts.focus ? c.select : c.line, width: opts.focus ? 1.5 : 1 } }, [
      T(`${name} · valor`, value, { width: "fill", fontSize: 13, color: opts.placeholder ? c.muted : c.ink, ...(opts.mono ? { fontFamily: "JetBrains Mono", fontSize: 12 } : {}) }),
      ...(opts.action ? [T(`${name} · ação`, opts.action, { fontSize: 12, fontWeight: 600, color: c.link })] : []),
    ]),
    ...(opts.hint ? [wrapped(`${name} · dica`, opts.hint, { fontSize: 11, color: c.muted, chars: opts.hintChars ?? 70 })] : []),
  ]);

const pill = (c, name, text, tone = "neutral") => {
  const tones = {
    neutral: { fill: c.surface, color: c.muted },
    ok: { fill: c.okSoft, color: c.okInk },
    warn: { fill: c.warnSoft, color: c.warnInk },
    off: { fill: c.surface, color: c.muted },
  };
  const t = tones[tone];
  return row(name, { h: 22, pad: [0, 8, 0, 8], radius: 999, fill: t.fill, align: "center" }, [T(`${name} · texto`, text, { fontSize: 11, fontWeight: 700, color: t.color })]);
};

const segmented = (c, name, label, items, on) =>
  col(name, { w: "fill", gap: 6 }, [
    T(`${name} · rótulo`, label, { fontSize: 12, fontWeight: 600, color: c.ink }),
    row(`${name} · grupo`, { w: "fill", h: 34, gap: 2, pad: 2, radius: 8, fill: c.surface, stroke: { color: c.line, width: 1 } }, items.map((it, i) =>
      row(`${name} · ${it}`, { w: "fill", h: 28, radius: 6, align: "center", ...(i === on ? { fill: c.panel, stroke: { color: c.line, width: 1 } } : {}) }, [
        T(`${name} · ${it} · texto`, it, { width: "fill", textAlign: "center", fontSize: 12, fontWeight: i === on ? 700 : 500, color: i === on ? c.ink : c.muted }),
      ])),
    ),
  ]);

const nav = (c, name, active) =>
  col(name, { w: 220, h: "fill", gap: 4, pad: [20, 12, 20, 12], fill: c.panel, stroke: { color: c.line, width: 1 } }, [
    T(`${name} · voltar`, "← Workspaces", { fontSize: 12, fontWeight: 600, color: c.link }),
    T(`${name} · título`, "Configurações", { fontSize: 18, fontWeight: 800, color: c.ink }),
    { type: "rect", name: `${name} · vão`, width: "fill", height: 8, fill: "rgba(0,0,0,0)" },
    ...NAV.map((label) =>
      row(`${name} · ${label}`, { w: "fill", h: 34, gap: 8, pad: [0, 10, 0, 10], radius: 8, ...(label === active ? { fill: c.selectSoft } : {}) }, [
        { type: "rect", name: `${name} · ${label} · marca`, width: 3, height: 16, radius: 2, fill: label === active ? c.accent : "rgba(0,0,0,0)" },
        T(`${name} · ${label} · texto`, label, { width: "fill", fontSize: 13, fontWeight: label === active ? 700 : 500, color: label === active ? c.ink : c.muted }),
        ...(label === "Backups" ? [pill(c, `${name} · ${label} · breve`, "em breve")] : []),
      ]),
    ),
  ]);

const block = (c, name, title, text, kids, opts = {}) =>
  col(name, { w: "fill", gap: 14, pad: 20, radius: 12, fill: c.panel, stroke: { color: opts.danger ? c.danger : c.line, width: 1 } }, [
    row(`${name} · cabeça`, { w: "fill", gap: 8 }, [
      T(`${name} · título`, title, { width: "fill", fontSize: 15, fontWeight: 700, color: c.ink }),
      ...(opts.right ?? []),
    ]),
    ...(text ? [wrapped(`${name} · texto`, text, { color: c.muted, chars: opts.chars ?? 110 })] : []),
    ...kids,
  ]);

function page(c, name, active, title, intro, kids, h = 640) {
  return row(name, { w: W, h, gap: 0, fill: c.bg, radius: 14, clip: true, stroke: { color: c.line, width: 1 }, align: "start" }, [
    nav(c, `${name} · menu`, active),
    col(`${name} · conteúdo`, { w: "fill", gap: 16, pad: [28, 32, 28, 32] }, [
      T(`${name} · título`, title, { fontSize: 22, fontWeight: 800, color: c.ink }),
      wrapped(`${name} · intro`, intro, { fontSize: 13, color: c.muted, chars: 100 }),
      ...kids,
    ]),
  ]);
}

function profile(c) {
  return page(c, "Perfil", "Perfil", "Perfil", "Quem é o dono deste Paprika. O nome aparece no histórico, nos pinos e para o time.", [
    block(c, "Perfil · dados", "Dados", null, [
      row("Perfil · linha", { w: "fill", gap: 16, align: "start" }, [
        row("Perfil · avatar", { w: 64, h: 64, radius: 999, fill: c.accent, align: "center" }, [T("Perfil · avatar · letra", "L", { width: "fill", textAlign: "center", fontSize: 26, fontWeight: 800, color: "#FFFFFF" })]),
        col("Perfil · campos", { w: "fill", gap: 14 }, [
          field(c, "Perfil · nome", "Nome", "Leonardo", { focus: true }),
          row("Perfil · ações", { gap: 8 }, [button(c, "Perfil · salvar", "Salvar"), button(c, "Perfil · cancelar", "Cancelar", "secondary")]),
        ]),
      ]),
    ]),
    block(c, "Perfil · chave", "Chave pública do membro", "Identifica esta instância para o time. Só leitura: troque em Time › Gerar nova chave.", [
      field(c, "Perfil · chave · valor", "Chave (Iroh)", "k51q…7f3c · impressão 4F2A-91C0", { mono: true, readOnly: true, action: "Copiar" }),
    ]),
  ], 560);
}

function security(c) {
  return page(c, "Segurança", "Segurança", "Segurança", "Senha, códigos de recuperação e sessões abertas. Trocar a senha encerra as outras sessões.", [
    row("Segurança · linha 1", { w: "fill", gap: 16, align: "start" }, [
      block(c, "Segurança · senha", "Senha", null, [
        field(c, "Segurança · atual", "Senha atual", "••••••••••••••", { action: "Mostrar" }),
        field(c, "Segurança · nova", "Senha nova", "••••••••••••••••", { focus: true, action: "Mostrar", hint: "Boa: 16 caracteres. Use 12 ou mais." }),
        field(c, "Segurança · repetir", "Repita a senha nova", "••••••••••••••••", { action: "Mostrar" }),
        button(c, "Segurança · trocar", "Trocar a senha"),
      ]),
      col("Segurança · coluna", { w: "fill", gap: 16 }, [
        block(c, "Segurança · códigos", "Códigos de recuperação", "Cada código abre o Paprika uma vez se você esquecer a senha. Gerar novos invalida os antigos e pede a senha.", [
          row("Segurança · códigos · estado", { gap: 8 }, [pill(c, "Segurança · códigos · pílula", "Restam 5 de 6", "warn")]),
          button(c, "Segurança · gerar", "Gerar novos códigos", "secondary"),
        ], { chars: 52 }),
        block(c, "Segurança · 2fa", "Verificação em duas etapas", "Um código do app autenticador além da senha.", [
          row("Segurança · 2fa · estado", { gap: 8 }, [pill(c, "Segurança · 2fa · pílula", "em breve (PAP-A-188)", "off")]),
        ], { chars: 52 }),
      ]),
    ]),
    block(c, "Segurança · sessões", "Sessões abertas", null, [
      ...[["Este navegador", "Firefox · 127.0.0.1 · agora", true], ["Outro navegador", "Chrome · 192.168.0.12 · há 3 horas", false]].map(([who, meta, me], i) =>
        row(`Segurança · sessão ${i + 1}`, { w: "fill", gap: 12, pad: [10, 0, 10, 0] }, [
          col(`Segurança · sessão ${i + 1} · textos`, { w: "fill", gap: 2 }, [
            T(`Segurança · sessão ${i + 1} · nome`, who, { fontSize: 13, fontWeight: 600, color: c.ink }),
            T(`Segurança · sessão ${i + 1} · meta`, meta, { fontSize: 12, color: c.muted }),
          ]),
          me ? pill(c, `Segurança · sessão ${i + 1} · você`, "você", "ok") : button(c, `Segurança · sessão ${i + 1} · sair`, "Encerrar", "secondary"),
        ])),
      row("Segurança · sessões · ações", { gap: 8 }, [button(c, "Segurança · encerrar", "Encerrar as outras", "secondary"), button(c, "Segurança · travar", "Travar agora", "danger")]),
    ]),
  ], 860);
}

function tokenRow(c, name, cells, head = false) {
  const widths = [180, 110, 80, 96, 96, "fill"];
  return row(name, { w: "fill", h: head ? 30 : 44, gap: 12, pad: [0, 12, 0, 12], ...(head ? {} : { stroke: { color: c.line, width: 1 } }), radius: head ? 0 : 8, fill: head ? "rgba(0,0,0,0)" : c.panel }, cells.map((cell, i) =>
    cell === ""
      ? { type: "rect", name: `${name} · ${i}`, width: widths[i], height: 1, fill: "rgba(0,0,0,0)" }
      : typeof cell === "string"
      ? T(`${name} · ${i}`, cell, { width: widths[i], fontSize: head ? 11 : 13, fontWeight: head || i === 0 ? 700 : 400, color: head ? c.muted : i === 0 ? c.ink : c.muted })
      : row(`${name} · ${i}`, { w: widths[i], gap: 6, ...(i === cells.length - 1 ? { justify: "end" } : {}) }, [cell]),
  ));
}

function agents(c) {
  return page(c, "Agentes", "Agentes", "Agentes", "Cada agente entra no MCP com o próprio token. O escopo limita o que ele faz; revogar corta o acesso na hora.", [
    row("Agentes · topo", { w: "fill", gap: 12 }, [
      T("Agentes · contagem", "3 tokens ativos", { width: "fill", fontSize: 13, fontWeight: 600, color: c.ink }),
      button(c, "Agentes · novo", "Novo agente"),
    ]),
    col("Agentes · tabela", { w: "fill", gap: 6 }, [
      tokenRow(c, "Agentes · cabeça", ["NOME", "ESCOPO", "CRIADO", "ÚLTIMO USO", "EXPIRA", ""], true),
      tokenRow(c, "Agentes · 1", ["Claude no notebook", pill(c, "Agentes · 1 · escopo", "Editor", "ok"), "4 dez", "há 2 min", "4 mar 2027", button(c, "Agentes · 1 · revogar", "Revogar", "secondary")]),
      tokenRow(c, "Agentes · 2", ["Revisor de PR", pill(c, "Agentes · 2 · escopo", "Comentarista", "warn"), "1 dez", "ontem", "nunca", button(c, "Agentes · 2 · revogar", "Revogar", "secondary")]),
      tokenRow(c, "Agentes · 3", ["Painel de leitura", pill(c, "Agentes · 3 · escopo", "Leitor"), "28 nov", "nunca usado", "28 dez", button(c, "Agentes · 3 · revogar", "Revogar", "secondary")]),
      tokenRow(c, "Agentes · 4", ["Script antigo", pill(c, "Agentes · 4 · escopo", "revogado", "off"), "2 nov", "3 nov", "—", ""]),
    ]),
    toast(c, "Agentes · stdio", "aviso", "Agentes por stdio", "Com login, `paprika mcp` repassa ao servidor e precisa de PAPRIKA_AGENT_TOKEN com um destes tokens.", 110),
  ], 620);
}

function modal(c, name, title, w, kids) {
  return col(name, { w: w + 80, gap: 0, pad: 40, fill: c.overlay, radius: 14, align: "center" }, [
    col(`${name} · diálogo`, { w, gap: 16, pad: 24, fill: c.panel, radius: 12, stroke: { color: c.line, width: 1 }, shadow: { x: 0, y: 12, blur: 32, color: c.shadow } }, [
      T(`${name} · título`, title, { fontSize: 17, fontWeight: 800, color: c.ink }),
      ...kids,
    ]),
  ]);
}

function newAgent(c) {
  return modal(c, "Novo agente", "Novo agente", 420, [
    field(c, "Novo · nome", "Nome", "Claude no notebook", { focus: true, hint: "Aparece no histórico e nos pinos. Símbolos fora de . _ @ : / + - são recusados.", hintChars: 52 }),
    segmented(c, "Novo · escopo", "O que ele pode fazer", ["Leitor", "Comentarista", "Editor"], 2),
    wrapped("Novo · escopo · dica", "Editor: tudo. Comentarista: lê e responde pinos. Leitor: só lê. No modo time, nunca passa do seu papel.", { fontSize: 11, color: c.muted, chars: 66 }),
    segmented(c, "Novo · validade", "Expira em", ["30 dias", "90 dias", "1 ano", "Nunca"], 1),
    row("Novo · ações", { w: "fill", gap: 8 }, [button(c, "Novo · cancelar", "Cancelar", "secondary", "fill"), button(c, "Novo · criar", "Criar token", "primary", "fill")]),
  ]);
}

function created(c) {
  const lines = ['"paprika": {', '  "url": "http://localhost:4777/mcp",', '  "headers": {', '    "Authorization": "Bearer ppk_4QH7…M2XC"', "  }", "}"];
  return modal(c, "Token criado", "Token de Claude no notebook", 480, [
    toast(c, "Criado · aviso", "aviso", "Ele aparece só agora", "Copie e cole na configuração do agente. Depois você só vê o começo e o fim do token.", 60),
    segmented(c, "Criado · forma", "Como o agente conecta", ["HTTP", "stdio"], 0),
    col("Criado · config", { w: "fill", gap: 2, pad: 12, radius: 8, fill: c.surface, stroke: { color: c.line, width: 1 } }, lines.map((l, i) => T(`Criado · linha ${i + 1}`, l, { fontSize: 12, fontFamily: "JetBrains Mono", color: c.ink }))),
    field(c, "Criado · token", "Só o token", "ppk_4QH7Xk9vR2…M2XC", { mono: true, readOnly: true, action: "Copiar" }),
    row("Criado · ações", { w: "fill", gap: 8 }, [button(c, "Criado · copiar", "Copiar a configuração", "secondary", "fill"), button(c, "Criado · pronto", "Pronto", "primary", "fill")]),
  ]);
}

function revoke(c) {
  return modal(c, "Revogar", "Revogar o token de Revisor de PR?", 420, [
    wrapped("Revogar · texto", "O agente perde o acesso na próxima chamada. O histórico dele continua. Não dá para desfazer: para voltar, crie outro token.", { fontSize: 13, color: c.muted, chars: 60 }),
    row("Revogar · ações", { w: "fill", gap: 8 }, [button(c, "Revogar · cancelar", "Cancelar", "secondary", "fill"), button(c, "Revogar · confirmar", "Revogar", "danger", "fill")]),
  ]);
}

function newCodes(c) {
  return modal(c, "Novos códigos", "Gerar novos códigos", 420, [
    wrapped("Códigos · texto", "Os 5 códigos que restam deixam de valer. Confirme com a senha; os 6 novos aparecem uma vez, como na primeira configuração.", { fontSize: 13, color: c.muted, chars: 60 }),
    field(c, "Códigos · senha", "Senha", "••••••••••••••", { focus: true, action: "Mostrar" }),
    row("Códigos · ações", { w: "fill", gap: 8 }, [button(c, "Códigos · cancelar", "Cancelar", "secondary", "fill"), button(c, "Códigos · gerar", "Gerar", "primary", "fill")]),
  ]);
}

function backups(c) {
  return page(c, "Backups", "Backups", "Backups", "Cópias criptografadas do banco, num destino que você escolhe. Chega com o PAP-A-179.", [
    block(c, "Backups · vazio", "Ainda não há backups", "Quando chegar: destino (pasta, S3 ou WebDAV), agenda, quantas cópias manter, a chave pública do backup, o último resultado e como restaurar com a senha ou um código.", [
      row("Backups · estado", { gap: 8 }, [pill(c, "Backups · pílula", "em breve", "off")]),
      button(c, "Backups · agora", "Fazer backup agora", "off"),
    ], { chars: 100 }),
  ], 420);
}

function teamPage(c) {
  return page(c, "Time", "Time", "Time", "O time continua na aba Time do editor. Aqui fica o resumo e o atalho.", [
    block(c, "Time · resumo", "Estúdio Leo", null, [
      row("Time · linha", { w: "fill", gap: 12 }, [
        pill(c, "Time · papel", "Admin · Fundador", "ok"),
        T("Time · membros", "4 pessoas · 2 conectadas", { width: "fill", fontSize: 13, color: c.muted }),
        button(c, "Time · abrir", "Abrir a aba Time", "secondary"),
      ]),
      field(c, "Time · limite", "Seus agentes sem token podem", "Editar (limite da instância)", { readOnly: true, hint: "Agentes com token usam o escopo do token no lugar deste limite." }),
    ]),
  ], 440);
}

function entry(c) {
  return col("Entrada", { w: 300, gap: 12 }, [
    col("Entrada · menu", { w: 260, gap: 6, pad: 12, radius: 12, fill: c.panel, stroke: { color: c.line, width: 1 } }, [
      row("Entrada · rodapé", { w: "fill", h: 36, gap: 8, pad: [0, 8, 0, 8], radius: 8, fill: c.surface }, [
        T("Entrada · idioma", "PT", { fontSize: 12, fontWeight: 600, color: c.muted }),
        T("Entrada · versão", "v0.4", { width: "fill", fontSize: 12, color: c.muted }),
        row("Entrada · engrenagem", { w: 28, h: 28, radius: 6, align: "center", fill: c.selectSoft, stroke: { color: c.select, width: 1.5 } }, [T("Entrada · ícone", "⚙", { width: "fill", textAlign: "center", fontSize: 14, color: c.ink })]),
      ]),
    ]),
    note(c, "Entrada · nota", "Engrenagem no rodapé do menu lateral do overview e item Configurações no menu do editor. Atalho Ctrl+, abre de qualquer lugar. Só aparece com login ligado."),
  ]);
}

function board(c) {
  return col(`Configurações · ${c.suffix}`, { gap: 28, pad: 32, fill: c.bg, radius: 16 }, [
    col("Cabeçalho", { gap: 6 }, [
      T("Cabeçalho · título", "Painel de configurações (PAP-A-184)", { fontSize: 20, fontWeight: 700, color: c.ink }),
      wrapped("Cabeçalho · texto", "Página própria do app (/settings) com Perfil, Segurança, Agentes, Backups e Time (ADR 0015). Aparece com login ligado. Backups e 2FA ficam visíveis e desligados até o PAP-A-179 e o PAP-A-188.", { width: 1500, fontSize: 13, color: c.muted, chars: 230 }),
    ]),
    row("Linha 1", { gap: 24, align: "start" }, [profile(c), security(c)]),
    row("Linha 2", { gap: 24, align: "start" }, [agents(c), col("Agentes · diálogos", { gap: 24 }, [newAgent(c), revoke(c)]), created(c)]),
    row("Linha 3", { gap: 24, align: "start" }, [backups(c), teamPage(c), newCodes(c), entry(c)]),
    card(c, "Regras", "Regras", "Valem no navegador e no app desktop.", [
      note(c, "Regra 1", "1. Só o dono conectado abre esta página; um token de agente nunca abre."),
      note(c, "Regra 2", "2. O token aparece uma vez, no diálogo depois de criar; a lista mostra só ppk_xxxx…yyyy."),
      note(c, "Regra 3", "3. Revogar pede confirmação e não tem desfazer; um token expirado ou revogado fica na lista, apagado, até limpar."),
      note(c, "Regra 4", "4. Trocar a senha ou gerar códigos pede a senha atual e encerra as outras sessões."),
      note(c, "Regra 5", "5. Nomes de token ativos são únicos; o nome vira o ator no histórico."),
    ], 520),
  ]);
}

for (const key of ["dark", "light"]) {
  THEMES[key].accent = ACTION[key];
}
Object.assign(THEMES.dark, { link: "#4CC7D8", danger: "#F27D72", okSoft: "#1E3B33", okInk: "#7FD8B0", warnSoft: "#3D3220", warnInk: "#F2C46D", overlay: "#0B0E18" });
Object.assign(THEMES.light, { link: "#0B6F7C", danger: "#B3342A", okSoft: "#DFF3E8", okInk: "#1F6B47", warnSoft: "#FBEBC8", warnInk: "#7A4E0A", overlay: "#E9DFCC" });

const { pageId, roots } = await redrawBoardPage(
  call,
  "Configurações · painel",
  ["dark", "light"].map((key) => ({ tree: board(THEMES[key]), label: `Configurações ${THEMES[key].suffix}`, suffix: THEMES[key].suffix })),
);
console.log(textOf(await call("lint_design", { rootIds: roots.map((r) => r.id), issues: false })));
if (args.png === "sim") await saveBoardShots(call, "settings", roots, (r) => `settings-${r.suffix}.png`);
console.log(JSON.stringify({ pageId, roots }));
await close();
