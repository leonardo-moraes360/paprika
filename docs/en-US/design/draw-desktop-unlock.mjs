#!/usr/bin/env node
import { boardArgs, col, connectBoard, redrawBoardPage, row, saveBoardShots, T, textOf } from "./board-mcp.mjs";
import { card, note, THEMES } from "./board-kit.mjs";
import { button, field, h2, mark, toast } from "./auth-kit.mjs";
import { block, page, pill, wrapped } from "./settings-kit.mjs";

const args = boardArgs("draw-desktop-unlock.mjs --url <http://host:porta/mcp> --workspace <id> [--png sim]");
const { call, close } = await connectBoard("desktop-unlock", args.url, args.workspace);

const check = (c, name, label, on, opts = {}) =>
  row(name, { w: "fill", gap: 10, align: "start" }, [
    row(`${name} · caixa`, { w: 18, h: 18, radius: 4, align: "center", ...(on ? { fill: c.accent } : { fill: c.surface, stroke: { color: c.line, width: 1 } }) }, [
      T(`${name} · sinal`, on ? "✓" : "", { width: "fill", textAlign: "center", fontSize: 12, fontWeight: 800, color: "#FFFFFF" }),
    ]),
    col(`${name} · textos`, { w: "fill", gap: 2 }, [
      T(`${name} · rótulo`, label, { width: "fill", fontSize: 13, fontWeight: 600, color: opts.disabled ? c.muted : c.ink }),
      ...(opts.sub ? [T(`${name} · sub`, opts.sub, { width: "fill", fontSize: 12, lineHeight: 1.4, color: c.muted })] : []),
    ]),
  ]);

function window(c, name, title, kids) {
  return col(name, { w: 560, gap: 0, radius: 12, clip: true, fill: c.canvas, stroke: { color: c.line, width: 1 }, shadow: { x: 0, y: 16, blur: 40, color: c.shadow } }, [
    row(`${name} · barra`, { w: "fill", h: 34, gap: 8, pad: [0, 12, 0, 12], fill: c.panel, stroke: { color: c.line, width: 1 } }, [
      ...["#E05A4F", "#E0A43B", "#3FB27F"].map((fill, i) => ({ type: "ellipse", name: `${name} · botão ${i + 1}`, width: 11, height: 11, fill })),
      T(`${name} · título`, title, { width: "fill", textAlign: "center", fontSize: 12, fontWeight: 600, color: c.muted }),
      { type: "rect", name: `${name} · vão`, width: 45, height: 1, fill: "rgba(0,0,0,0)" },
    ]),
    col(`${name} · corpo`, { w: "fill", gap: 0, pad: 40, align: "center" }, [
      col(`${name} · cartão`, { w: 400, gap: 18, pad: 28, fill: c.panel, radius: 14, stroke: { color: c.line, width: 1 } }, kids),
    ]),
  ]);
}

function unlock(c) {
  return window(c, "Janela · destravar", "Paprika", [
    mark(c, "Janela · marca"),
    col("Janela · textos", { w: "fill", gap: 6 }, [
      T("Janela · título", "Este Paprika está travado", { fontSize: 20, fontWeight: 700, color: c.ink }),
      note(c, "Janela · texto", "Entre com a senha do dono para abrir os workspaces e liberar os agentes."),
    ]),
    field(c, "Janela · senha", "Senha", "••••••••••••••••", { focus: true, eye: true }),
    check(c, "Janela · lembrar", "Lembrar neste computador", true, { sub: "Guarda a chave no Chaveiro do macOS. Quem usar a sua conta neste computador abre o Paprika sem senha." }),
    button(c, "Janela · entrar", "Destravar"),
    button(c, "Janela · código", "Esqueci a senha: usar um código de recuperação", "link"),
  ]);
}

function remembered(c) {
  return window(c, "Janela · lembrado", "Paprika", [
    mark(c, "Lembrado · marca"),
    T("Lembrado · título", "Abrindo…", { fontSize: 20, fontWeight: 700, color: c.ink }),
    note(c, "Lembrado · texto", "Destravado com a chave guardada no Chaveiro. O navegador fora do app continua pedindo a senha."),
    toast(c, "Lembrado · falhou", "aviso", "Não deu para usar a chave guardada", "O Chaveiro recusou ou a chave não abre mais este Paprika. Entre com a senha; \"Lembrar\" fica desligado até você ligar de novo.", 46),
    note(c, "Lembrado · nota", "O aviso só aparece quando a chave guardada falha; o normal é a janela ir direto para os workspaces."),
  ]);
}

function computerBlock(c, name, state) {
  const os = { on: "Chaveiro do macOS", off: "Gerenciador de Credenciais do Windows", none: "Secret Service (Linux)" }[state];
  const head = { on: ["Lembrado", "ok"], off: ["Desligado", "off"], none: ["Indisponível", "warn"] }[state];
  const text = {
    on: `A chave fica no ${os}. Quem usar a sua conta neste computador abre o Paprika sem a senha.`,
    off: `Desligado: o app pede a senha sempre que abre. Ligar guarda a chave no ${os} e pede a senha uma vez.`,
    none: "Este Linux não tem um Secret Service rodando (GNOME Keyring ou KWallet). Instale um e reabra o app para usar esta opção.",
  }[state];
  const kids = {
    on: [button(c, `${name} · esquecer`, "Esquecer neste computador", "danger", undefined)],
    off: [field(c, `${name} · senha`, "Senha atual", "••••••••••••••", { eye: true }), button(c, `${name} · lembrar`, "Lembrar neste computador", "secondary", undefined)],
    none: [button(c, `${name} · lembrar`, "Lembrar neste computador", "off", undefined)],
  }[state];
  return block(c, name, "Este computador", text, kids, { right: [pill(c, `${name} · estado`, head[0], head[1])], chars: 44 });
}

function settings(c) {
  return page(c, "Segurança · desktop", "Segurança", "Segurança", "No app desktop a seção ganha o bloco Este computador. No navegador ele não aparece.", [
    row("Segurança · desktop · linha", { w: "fill", gap: 16, align: "start" }, [
      col("Segurança · desktop · coluna", { w: "fill", gap: 16 }, [computerBlock(c, "Segurança · desktop · ligado", "on"), computerBlock(c, "Segurança · desktop · indisponível", "none")]),
      computerBlock(c, "Segurança · desktop · desligado", "off"),
    ]),
    wrapped("Segurança · desktop · nota", "Os três estados do bloco, um por sistema só para mostrar o nome de cada chaveiro.", { color: c.muted, chars: 110 }),
  ], 640, []);
}

function board(c) {
  return col(`Desktop · ${c.suffix}`, { gap: 28, pad: 32, fill: c.bg, radius: 16 }, [
    col("Cabeçalho", { gap: 6 }, [
      T("Cabeçalho · título", "Destravar no app desktop e Lembrar neste computador (PAP-A-189)", { fontSize: 20, fontWeight: 700, color: c.ink }),
      wrapped("Cabeçalho · texto", "A janela abre na mesma tela de destravar do navegador. \"Lembrar neste computador\" vem desligado, só existe no app desktop e guarda a chave do cofre no chaveiro do sistema (D3 do ADR 0021). O app entrega a chave ao paprika serve pelo stdin, como o --key-file, sem gravar arquivo.", { width: 1560, fontSize: 13, color: c.muted, chars: 230 }),
    ]),
    h2(c, "Janela · seção", "Janela do app"),
    row("Janelas", { gap: 24, align: "start" }, [unlock(c), remembered(c)]),
    h2(c, "Painel · título", "Configurações › Segurança (só no app)"),
    row("Painel", { gap: 24, align: "start" }, [
      settings(c),
      card(c, "Regras", "Regras", "O que Lembrar faz e o que não faz.", [
        note(c, "Regra 1", "1. Desligado por padrão. Ligar pede a senha (na tela de destravar, marcar a caixa já conta)."),
        note(c, "Regra 2", "2. Guarda a chave do cofre no chaveiro do sistema: Chaveiro (macOS), Gerenciador de Credenciais (Windows), Secret Service (Linux)."),
        note(c, "Regra 3", "3. Ao abrir, o app lê a chave e a passa ao servidor pelo stdin; nada vai para o disco nem para os logs."),
        note(c, "Regra 4", "4. Esquecer apaga a entrada na hora; trocar a senha não apaga (a chave do cofre não muda)."),
        note(c, "Regra 5", "5. Se a chave guardada falhar, a janela cai na tela de destravar com o aviso e a opção fica desligada."),
        note(c, "Regra 6", "6. Sem Secret Service no Linux, a opção aparece desabilitada com o motivo."),
      ], 380),
    ]),
  ]);
}

const { pageId, roots } = await redrawBoardPage(
  call,
  "Login · app desktop",
  ["dark", "light"].map((key) => ({ tree: board(THEMES[key]), label: `Desktop ${THEMES[key].suffix}`, suffix: THEMES[key].suffix })),
);
console.log(textOf(await call("lint_design", { rootIds: roots.map((r) => r.id), issues: false })).slice(0, 800));
if (args.png === "sim") await saveBoardShots(call, "desktop-unlock", roots, (r) => `desktop-unlock-${r.suffix}.png`);
console.log(JSON.stringify({ pageId, roots }));
await close();
