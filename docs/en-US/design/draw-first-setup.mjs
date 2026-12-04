#!/usr/bin/env node
import { boardArgs, col, connectBoard, redrawBoardPage, row, saveBoardShots, T, textOf } from "./board-mcp.mjs";
import { card, note, STATUS, THEMES } from "./board-kit.mjs";

const args = boardArgs("draw-first-setup.mjs --url <http://host:porta/mcp> --workspace <id> [--png sim]");
const { call, close } = await connectBoard("first-setup", args.url, args.workspace);

const ACTION = { dark: "#CC3A27", light: "#C4321F" };
const CODES = ["7KQ2M-X9D4F-R8T1V-H3NCP", "B5W8Z-0QJ6K-M2R7X-T4YVA", "N3F9C-K1P5H-W7D2Q-G8ZXM", "Q6T4V-R2M8B-Y5K1J-C9WHD", "H8X1Z-D4N7Q-P3V6F-K2BTR", "M2C5Y-W9G3T-J7R4K-X1QNE"];

const toast = (c, name, status, title, text) =>
  row(name, { w: "fill", gap: 10, pad: 12, radius: 10, fill: c.panel, stroke: { color: c.line, width: 1 }, align: "start", shadow: { x: 0, y: 6, blur: 18, color: c.shadow } }, [
    { type: "rect", name: `${name} · barra`, width: 4, height: 40, radius: 2, fill: STATUS[status] },
    col(`${name} · textos`, { w: "fill", gap: 4 }, [
      T(`${name} · título`, title, { width: "fill", fontSize: 13, fontWeight: 700, color: c.ink }),
      T(`${name} · descrição`, text, { width: "fill", height: Math.ceil(text.length / 40) * 17, fontSize: 12, lineHeight: 1.4, color: c.muted }),
    ]),
  ]);

const h2 = (c, name, text) => T(name, text, { fontSize: 16, fontWeight: 700, color: c.ink });
const spacer = (name) => ({ type: "rect", name, width: "fill", height: 1, fill: "rgba(0,0,0,0)" });

const button = (c, name, label, kind = "primary", w = "fill") => {
  const style =
    kind === "primary"
      ? { fill: c.accent, color: "#FFFFFF" }
      : kind === "off"
        ? { fill: c.surface, color: c.muted, stroke: c.line }
        : kind === "link"
          ? { fill: "rgba(0,0,0,0)", color: c.link }
          : { fill: c.surface, color: c.ink, stroke: c.line };
  return row(name, { w, h: 36, pad: [0, 14, 0, 14], radius: 8, fill: style.fill, align: "center", ...(style.stroke ? { stroke: { color: style.stroke, width: 1 } } : {}) }, [
    T(`${name} · rótulo`, label, { fontSize: 13, fontWeight: 700, color: style.color, ...(w === "fill" ? { width: "fill", textAlign: "center" } : {}) }),
  ]);
};

const field = (c, name, label, value, opts = {}) =>
  col(name, { w: "fill", gap: 6 }, [
    T(`${name} · rótulo`, label, { fontSize: 12, fontWeight: 600, color: c.ink }),
    row(`${name} · caixa`, { w: "fill", h: 38, gap: 8, pad: [0, 12, 0, 12], radius: 8, fill: c.surface, stroke: { color: opts.error ? STATUS.perigo : opts.focus ? c.select : c.line, width: opts.focus || opts.error ? 1.5 : 1 } }, [
      T(`${name} · valor`, value, { width: "fill", fontSize: 13, color: opts.placeholder ? c.muted : c.ink, ...(opts.mono ? { fontFamily: "JetBrains Mono" } : {}) }),
      ...(opts.eye ? [T(`${name} · mostrar`, "Mostrar", { fontSize: 12, fontWeight: 600, color: c.link })] : []),
    ]),
    ...(opts.hint ? [T(`${name} · dica`, opts.hint, { width: "fill", fontSize: 11, lineHeight: 1.4, color: opts.error ? c.danger : c.muted })] : []),
  ]);

const meter = (c, name, filled, label, tone) =>
  col(name, { w: "fill", gap: 6 }, [
    row(`${name} · barras`, { w: "fill", gap: 4 }, [0, 1, 2, 3].map((i) => ({ type: "rect", name: `${name} · barra ${i + 1}`, width: "fill", height: 4, radius: 2, fill: i < filled ? tone : c.line }))),
    T(`${name} · texto`, label, { fontSize: 11, color: c.muted }),
  ]);

const mark = (c, name) =>
  row(name, { gap: 8 }, [
    row(`${name} · ícone`, { w: 26, h: 26, radius: 7, fill: c.accent, align: "center" }, [
      T(`${name} · letra`, "p", { width: "fill", textAlign: "center", fontSize: 16, fontWeight: 800, color: "#FFFFFF" }),
    ]),
    T(`${name} · nome`, "paprika", { fontSize: 17, fontWeight: 800, color: c.ink }),
  ]);

function steps(c, name, current) {
  const list = ["Perfil", "Códigos", "Agente"];
  return row(name, { w: "fill", gap: 8 }, list.map((label, i) => {
    const done = i < current;
    const here = i === current;
    return row(`${name} · ${label}`, { gap: 6 }, [
      row(`${name} · ${label} · bolinha`, { w: 20, h: 20, radius: 999, align: "center", fill: done || here ? c.accent : c.surface, ...(done || here ? {} : { stroke: { color: c.line, width: 1 } }) }, [
        T(`${name} · ${label} · número`, done ? "✓" : String(i + 1), { width: "fill", textAlign: "center", fontSize: 11, fontWeight: 700, color: done || here ? "#FFFFFF" : c.muted }),
      ]),
      T(`${name} · ${label} · rótulo`, label, { fontSize: 12, fontWeight: here ? 700 : 500, color: here ? c.ink : c.muted }),
    ]);
  }));
}

function screen(c, name, kids, w = 400) {
  return col(name, { w: w + 80, gap: 0, pad: 40, fill: c.canvas, radius: 14, align: "center" }, [
    col(`${name} · cartão`, { w, gap: 18, pad: 28, fill: c.panel, radius: 14, stroke: { color: c.line, width: 1 }, shadow: { x: 0, y: 12, blur: 32, color: c.shadow } }, kids),
  ]);
}

const claimLine = (c, name, text) =>
  row(name, { w: "fill", gap: 8, pad: [8, 10, 8, 10], radius: 8, fill: c.selectSoft }, [
    { type: "ellipse", name: `${name} · ponto`, width: 7, height: 7, fill: c.select },
    T(`${name} · texto`, text, { width: "fill", fontSize: 11, lineHeight: 1.4, color: c.ink }),
  ]);

function profileStep(c) {
  return screen(c, "Configuração · perfil", [
    mark(c, "Perfil · marca"),
    steps(c, "Perfil · passos", 0),
    col("Perfil · textos", { w: "fill", gap: 6 }, [
      T("Perfil · título", "Crie o perfil do dono", { fontSize: 20, fontWeight: 700, color: c.ink }),
      note(c, "Perfil · texto", "Este Paprika ainda não tem dono. A senha abre os seus dados sempre que ele reinicia; ninguém consegue recuperá-la por você."),
    ]),
    claimLine(c, "Perfil · reserva", "Configuração reservada para este navegador até 21:34."),
    field(c, "Perfil · nome", "Seu nome", "Leonardo"),
    field(c, "Perfil · senha", "Senha", "••••••••••••••••", { focus: true, eye: true }),
    meter(c, "Perfil · força", 3, "Boa: 16 caracteres. Use 12 ou mais; uma frase funciona bem.", STATUS.sucesso),
    field(c, "Perfil · confirmar", "Repita a senha", "••••••••••••••••", { eye: true }),
    button(c, "Perfil · continuar", "Continuar"),
  ]);
}

function codeGrid(c, name) {
  return col(name, { w: "fill", gap: 8, pad: 14, radius: 10, fill: c.surface, stroke: { color: c.line, width: 1 } },
    CODES.map((code, i) =>
      row(`${name} · código ${i + 1}`, { w: "fill", gap: 10 }, [
        T(`${name} · código ${i + 1} · nº`, `${i + 1}`, { width: 12, fontSize: 12, color: c.muted }),
        T(`${name} · código ${i + 1} · valor`, code, { fontSize: 14, fontWeight: 600, fontFamily: "JetBrains Mono", color: c.ink, letterSpacing: 0.5 }),
      ])),
  );
}

function codesStep(c) {
  return screen(c, "Configuração · códigos", [
    mark(c, "Códigos · marca"),
    steps(c, "Códigos · passos", 1),
    col("Códigos · textos", { w: "fill", gap: 6 }, [
      T("Códigos · título", "Guarde os códigos de recuperação", { fontSize: 20, fontWeight: 700, color: c.ink }),
      note(c, "Códigos · texto", "Cada código abre o Paprika uma vez se você esquecer a senha, e pede uma senha nova. Eles aparecem só agora."),
    ]),
    codeGrid(c, "Códigos · grade"),
    row("Códigos · ações", { w: "fill", gap: 8 }, [
      button(c, "Códigos · copiar", "Copiar", "secondary"),
      button(c, "Códigos · baixar", "Baixar .txt", "secondary"),
      button(c, "Códigos · imprimir", "Imprimir", "secondary"),
    ]),
    toast(c, "Códigos · aviso", "aviso", "Sem senha e sem códigos, nada abre", "Os dados ficam perdidos. Guarde os códigos longe deste computador: num gerenciador de senhas ou no papel. Backups criptografados também abrem com eles."),
    field(c, "Códigos · confirmar", "Digite um dos códigos para continuar", "Q6T4V-R2M8B-Y5K1J-C9WHD", { mono: true, focus: true, hint: "Maiúsculas, espaços e hífens não importam." }),
    button(c, "Códigos · continuar", "Continuar"),
  ]);
}

function agentStep(c) {
  return screen(c, "Configuração · agente", [
    mark(c, "Agente · marca"),
    steps(c, "Agente · passos", 2),
    col("Agente · textos", { w: "fill", gap: 6 }, [
      T("Agente · título", "Conecte um agente (opcional)", { fontSize: 20, fontWeight: 700, color: c.ink }),
      note(c, "Agente · texto", "Crie a credencial do primeiro agente. Ela aparece uma vez; depois você cria, troca ou revoga em Configurações › Agentes."),
    ]),
    field(c, "Agente · nome", "Nome do agente", "Claude no meu notebook"),
    col("Agente · config", { w: "fill", gap: 6 }, [
      T("Agente · config · rótulo", "Cole na configuração MCP do agente", { fontSize: 12, fontWeight: 600, color: c.ink }),
      col("Agente · config · código", { w: "fill", gap: 2, pad: 12, radius: 8, fill: c.surface, stroke: { color: c.line, width: 1 } }, [
        ...['"paprika": {', '  "url": "http://localhost:4777/mcp",', '  "headers": { "Authorization":', '    "Bearer ppk_4QH7…M2XC" }', "}"].map((l, i) =>
          T(`Agente · config · linha ${i + 1}`, l, { fontSize: 11, fontFamily: "JetBrains Mono", color: c.ink })),
      ]),
    ]),
    row("Agente · ações", { w: "fill", gap: 8 }, [button(c, "Agente · pular", "Pular", "secondary"), button(c, "Agente · copiar", "Copiar e concluir")]),
    note(c, "Agente · nota", "Depende do PAP-A-183 (tokens por agente). Até lá este passo não aparece e a configuração termina nos códigos."),
  ]);
}

function unlock(c) {
  return screen(c, "Destravar", [
    mark(c, "Destravar · marca"),
    col("Destravar · textos", { w: "fill", gap: 6 }, [
      T("Destravar · título", "Este Paprika está travado", { fontSize: 20, fontWeight: 700, color: c.ink }),
      note(c, "Destravar · texto", "Ele reiniciou. Entre com a senha do dono para abrir os workspaces e liberar os agentes."),
    ]),
    field(c, "Destravar · senha", "Senha", "••••••••••••••••", { focus: true, eye: true }),
    button(c, "Destravar · entrar", "Destravar"),
    button(c, "Destravar · código", "Esqueci a senha: usar um código de recuperação", "link"),
  ]);
}

function unlockError(c) {
  return screen(c, "Destravar · erros", [
    mark(c, "Erros · marca"),
    T("Erros · título", "Este Paprika está travado", { fontSize: 20, fontWeight: 700, color: c.ink }),
    field(c, "Erros · senha", "Senha", "••••••••", { error: true, eye: true, hint: "Senha incorreta." }),
    toast(c, "Erros · espera", "perigo", "Muitas tentativas", "Tente de novo em 0:32. A espera dobra a cada erro, até 15 minutos."),
    button(c, "Erros · entrar", "Destravar em 0:32", "off"),
    button(c, "Erros · código", "Esqueci a senha: usar um código de recuperação", "link"),
  ]);
}

function unlockCode(c) {
  return screen(c, "Destravar · código", [
    mark(c, "Código · marca"),
    col("Código · textos", { w: "fill", gap: 6 }, [
      T("Código · título", "Use um código de recuperação", { fontSize: 20, fontWeight: 700, color: c.ink }),
      note(c, "Código · texto", "O código vale uma vez e você escolhe uma senha nova. As outras sessões abertas são encerradas."),
    ]),
    field(c, "Código · código", "Código de recuperação", "H8X1Z-D4N7Q-P3V6F-K2BTR", { mono: true }),
    field(c, "Código · nova", "Senha nova", "••••••••••••••", { focus: true, eye: true }),
    field(c, "Código · repetir", "Repita a senha nova", "••••••••••••••", { eye: true }),
    button(c, "Código · entrar", "Trocar a senha e destravar"),
    button(c, "Código · voltar", "Voltar para a senha", "link"),
  ]);
}

function codesLeft(c) {
  return col("Depois do código", { w: 400, gap: 12 }, [
    toast(c, "Depois · aviso", "aviso", "Restam 5 códigos de recuperação", "Você usou um código. Se restarem poucos, gere novos em Configurações › Segurança."),
    note(c, "Depois · nota", "Aparece no canvas logo após destravar com um código. Com 2 ou menos, o aviso fica até gerar novos."),
  ]);
}

function inProgress(c) {
  return screen(c, "Em andamento", [
    mark(c, "Andamento · marca"),
    col("Andamento · textos", { w: "fill", gap: 6 }, [
      T("Andamento · título", "Configuração em andamento", { fontSize: 20, fontWeight: 700, color: c.ink }),
      note(c, "Andamento · texto", "Outro navegador começou a configurar este Paprika às 21:04, de 127.0.0.1. Termine por lá."),
    ]),
    claimLine(c, "Andamento · prazo", "Se ninguém terminar até 21:34, reinicie o Paprika para começar de novo."),
    note(c, "Andamento · ajuda", "No Docker: docker compose restart paprika. No app desktop: feche e abra o app."),
  ]);
}

function expired(c) {
  return screen(c, "Expirou", [
    mark(c, "Expirou · marca"),
    col("Expirou · textos", { w: "fill", gap: 6 }, [
      T("Expirou · título", "O prazo da configuração acabou", { fontSize: 20, fontWeight: 700, color: c.ink }),
      note(c, "Expirou · texto", "Por segurança, a primeira configuração vale 30 minutos. Nada foi gravado: reinicie o Paprika e abra esta página de novo."),
    ]),
    note(c, "Expirou · ajuda", "No Docker: docker compose restart paprika. No app desktop: feche e abra o app."),
    button(c, "Expirou · recarregar", "Já reiniciei: recarregar", "secondary"),
  ]);
}

function board(c) {
  return col(`Login · ${c.suffix}`, { gap: 28, pad: 32, fill: c.bg, radius: 16 }, [
    col("Cabeçalho", { gap: 6 }, [
      T("Cabeçalho · título", "Primeira configuração e destravar (PAP-A-185)", { fontSize: 20, fontWeight: 700, color: c.ink }),
      T(
        "Cabeçalho · texto",
        "Telas de página inteira, antes do app, para o login do dono (ADR 0015). Só a primeira configuração (perfil, 6 códigos com confirmação, agente opcional), o destravamento com senha ou código, e os estados de reserva e prazo. 2FA e backup entram nos passos quando o PAP-A-188 e o PAP-A-179 chegarem.",
        { width: 1500, fontSize: 13, lineHeight: 1.45, color: c.muted },
      ),
    ]),
    h2(c, "Primeira · título", "Primeira configuração"),
    row("Primeira", { gap: 24, align: "start" }, [profileStep(c), codesStep(c), agentStep(c)]),
    h2(c, "Destravar · seção", "Destravar depois de reiniciar"),
    row("Destravar · linha", { gap: 24, align: "start" }, [unlock(c), unlockError(c), unlockCode(c), codesLeft(c)]),
    h2(c, "Reserva · título", "Outro navegador e prazo"),
    row("Reserva", { gap: 24, align: "start" }, [
      inProgress(c),
      expired(c),
      card(c, "Regras", "Regras", "Valem no navegador e no app desktop.", [
        note(c, "Regra 1", "1. Enquanto travado ou sem dono, só estas telas abrem; o canvas e os agentes esperam (a API responde 423)."),
        note(c, "Regra 2", "2. Continuar no perfil só ativa com nome, senha de 12+ caracteres e as duas senhas iguais."),
        note(c, "Regra 3", "3. Continuar nos códigos só ativa quando o código digitado é um dos 6; nada é gravado antes disso."),
        note(c, "Regra 4", "4. A contagem regressiva do erro vem do Retry-After; o botão volta sozinho."),
        note(c, "Regra 5", "5. O app desktop abre direto nestas telas; quando o PAP-A-189 chegar, ganha Lembrar neste computador."),
      ], 360),
    ]),
  ]);
}

THEMES.dark.accent = ACTION.dark;
THEMES.light.accent = ACTION.light;
THEMES.dark.link = "#4CC7D8";
THEMES.light.link = "#0B6F7C";
THEMES.dark.danger = "#F27D72";
THEMES.light.danger = "#B3342A";

const { pageId, roots } = await redrawBoardPage(
  call,
  "Login · primeira configuração",
  ["dark", "light"].map((key) => ({ tree: board(THEMES[key]), label: `Login ${THEMES[key].suffix}`, suffix: THEMES[key].suffix })),
);
for (const r of roots) console.log(r.suffix, textOf(await call("lint_design", { rootId: r.id, issues: false })).slice(0, 4000));
if (args.png === "sim") await saveBoardShots(call, "first-setup", roots, (r) => `login-${r.suffix}.png`);
console.log(JSON.stringify({ pageId, roots }));
await close();
