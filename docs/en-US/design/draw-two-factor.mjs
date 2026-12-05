#!/usr/bin/env node
import { boardArgs, col, connectBoard, redrawBoardPage, row, saveBoardShots, T, textOf } from "./board-mcp.mjs";
import { card, note, THEMES } from "./board-kit.mjs";
import { button, field, h2, mark, screen, steps, toast } from "./auth-kit.mjs";
import { block, page, pill, wrapped } from "./settings-kit.mjs";

const args = boardArgs("draw-two-factor.mjs --url <http://host:porta/mcp> --workspace <id> [--png sim]");
const { call, close } = await connectBoard("two-factor", args.url, args.workspace);

const LIST = ["Perfil", "Códigos", "2FA", "Backup", "Agente"];
const SECRET = "JBSW Y3DP EHPK 3PXP 7QKM 2D4F";
const QR = [
  "1111111011010111111", "1000001001101000001", "1011101010001011101", "1011101011101011101", "1011101001001011101",
  "1000001010101000001", "1111111010101111111", "0000000011100000000", "1101011100110110010", "0110100111011001101",
  "1011011010101101010", "0100110101100010111", "1011001110011011001", "0000000010110100110", "1111111001011011010",
  "1000001011100101101", "1011101000111010011", "1000001010010111000", "1111111011101100101",
];

const qr = (c, name, size = 152) => {
  const cell = size / QR.length;
  return col(name, { w: size + 16, h: size + 16, pad: 8, radius: 8, fill: "#FFFFFF", gap: 0 }, QR.map((line, y) =>
    row(`${name} · linha ${y + 1}`, { w: size, h: cell, gap: 0 }, [...line].map((bit, x) => ({ type: "rect", name: `${name} · ${y}-${x}`, width: cell, height: cell, fill: bit === "1" ? "#141827" : "#FFFFFF" })))));
};

const digits = (c, name, value, opts = {}) =>
  col(name, { w: "fill", gap: 6 }, [
    T(`${name} · rótulo`, opts.label ?? "Código de 6 dígitos", { fontSize: 12, fontWeight: 600, color: c.ink }),
    row(`${name} · caixas`, { w: "fill", gap: 8 }, [...value.padEnd(6, " ")].map((d, i) =>
      row(`${name} · ${i + 1}`, { w: "fill", h: 44, radius: 8, align: "center", fill: c.surface, stroke: { color: opts.error ? c.danger : i === value.length ? c.select : c.line, width: opts.error || i === value.length ? 1.5 : 1 } }, [
        T(`${name} · ${i + 1} · dígito`, d.trim(), { width: "fill", textAlign: "center", fontSize: 18, fontWeight: 700, fontFamily: "JetBrains Mono", color: c.ink }),
      ]))),
    ...(opts.hint ? [T(`${name} · dica`, opts.hint, { width: "fill", fontSize: 12, lineHeight: 1.4, color: opts.error ? c.danger : c.muted })] : []),
  ]);

function setupBody(c, name) {
  return [
    row(`${name} · par`, { w: "fill", gap: 16, align: "start" }, [
      qr(c, `${name} · qr`),
      col(`${name} · passos`, { w: "fill", gap: 8 }, [
        note(c, `${name} · 1`, "1. Abra o app autenticador (1Password, Aegis, Google Authenticator…) e leia o QR."),
        note(c, `${name} · 2`, "2. Sem câmera? Digite a chave:"),
        T(`${name} · chave`, SECRET, { width: "fill", fontSize: 12, fontWeight: 600, fontFamily: "JetBrains Mono", color: c.ink }),
        T(`${name} · copiar`, "Copiar a chave", { fontSize: 12, fontWeight: 600, color: c.link }),
      ]),
    ]),
    digits(c, `${name} · código`, "4821", { hint: "3. Digite o código que o app mostra agora." }),
  ];
}

function onboardingTwoFactor(c) {
  return screen(c, "Configuração · 2FA", [
    mark(c, "2FA · marca"),
    steps(c, "2FA · passos", LIST, 2),
    col("2FA · textos", { w: "fill", gap: 6 }, [
      T("2FA · título", "Verificação em duas etapas", { fontSize: 20, fontWeight: 700, color: c.ink }),
      note(c, "2FA · texto", "Opcional. Além da senha, o Paprika pede um código do app autenticador ao destravar e ao entrar de um navegador. Liga ou desliga depois em Segurança."),
    ]),
    ...setupBody(c, "2FA · ligar"),
    row("2FA · ações", { w: "fill", gap: 8 }, [button(c, "2FA · pular", "Pular", "secondary"), button(c, "2FA · ligar · ok", "Ligar e continuar")]),
  ], 440);
}

function onboardingBackup(c) {
  return screen(c, "Configuração · backup", [
    mark(c, "Backup · marca"),
    steps(c, "Backup · passos", LIST, 3),
    col("Backup · textos", { w: "fill", gap: 6 }, [
      T("Backup · título", "Backup automático", { fontSize: 20, fontWeight: 700, color: c.ink }),
      note(c, "Backup · texto", "Opcional. Uma vez por dia o Paprika guarda uma cópia cifrada, que abre com a sua senha ou um código. O destino fica no ambiente do servidor."),
    ]),
    row("Backup · estado", { w: "fill", gap: 8, pad: [10, 12, 10, 12], radius: 10, fill: c.surface }, [
      T("Backup · estado · destino", "s3://estudio-leo/paprika", { width: "fill", fontSize: 12, fontFamily: "JetBrains Mono", color: c.ink }),
      pill(c, "Backup · estado · pílula", "Ligado", "ok"),
    ]),
    note(c, "Backup · sem", "Sem destino configurado, este passo mostra as variáveis (PAPRIKA_BACKUP_TO e as do S3) e o link \"Como configurar\", como em Configurações › Backups."),
    row("Backup · ações", { w: "fill", gap: 8 }, [button(c, "Backup · pular", "Pular", "secondary"), button(c, "Backup · agora", "Fazer o primeiro backup")]),
  ], 440);
}

function unlockCode(c) {
  return screen(c, "Destravar · 2FA", [
    mark(c, "Destravar 2FA · marca"),
    col("Destravar 2FA · textos", { w: "fill", gap: 6 }, [
      T("Destravar 2FA · título", "Código do app autenticador", { fontSize: 20, fontWeight: 700, color: c.ink }),
      note(c, "Destravar 2FA · texto", "A senha está certa. Digite o código de 6 dígitos que o app mostra para Paprika (Leonardo)."),
    ]),
    digits(c, "Destravar 2FA · código", "48210"),
    button(c, "Destravar 2FA · entrar", "Destravar"),
    button(c, "Destravar 2FA · perdi", "Perdi o celular: usar um código de recuperação", "link"),
  ]);
}

function unlockCodeError(c) {
  return screen(c, "Destravar · 2FA · erro", [
    mark(c, "Erro 2FA · marca"),
    T("Erro 2FA · título", "Código do app autenticador", { fontSize: 20, fontWeight: 700, color: c.ink }),
    digits(c, "Erro 2FA · código", "482105", { error: true, hint: "Código errado ou vencido. Confira o relógio do celular." }),
    toast(c, "Erro 2FA · espera", "perigo", "Muitas tentativas", "Tente de novo em 0:32. Erros de código contam junto com os de senha."),
    button(c, "Erro 2FA · entrar", "Destravar em 0:32", "off"),
  ]);
}

function securityBlock(c, name, state) {
  if (state === "off") {
    return block(c, name, "Verificação em duas etapas", "Um código do app autenticador além da senha, ao destravar e ao entrar de um navegador.", [
      button(c, `${name} · ligar`, "Ligar", "secondary", undefined),
    ], { right: [pill(c, `${name} · estado`, "Desligada", "off")], chars: 52 });
  }
  if (state === "setup") {
    return block(c, name, "Ligar a verificação em duas etapas", null, [
      ...setupBody(c, `${name} · corpo`),
      row(`${name} · ações`, { gap: 8 }, [button(c, `${name} · cancelar`, "Cancelar", "secondary", undefined), button(c, `${name} · ok`, "Ligar", "primary", undefined)]),
    ]);
  }
  return block(c, name, "Verificação em duas etapas", "Ligada desde 5 dez. Um código de recuperação ainda destrava sem o celular.", [
    field(c, `${name} · senha`, "Senha atual, para desligar", "••••••••••••••", { action: "Mostrar" }),
    button(c, `${name} · desligar`, "Desligar", "danger", undefined),
  ], { right: [pill(c, `${name} · estado`, "Ligada", "ok")], chars: 52 });
}

function settings(c) {
  return page(c, "Segurança · 2FA", "Segurança", "Segurança", "Senha, códigos de recuperação, verificação em duas etapas e sessões abertas.", [
    row("Segurança · 2FA · linha", { w: "fill", gap: 16, align: "start" }, [
      col("Segurança · 2FA · coluna", { w: "fill", gap: 16 }, [securityBlock(c, "Segurança · 2FA · desligada", "off"), securityBlock(c, "Segurança · 2FA · ligada", "on")]),
      securityBlock(c, "Segurança · 2FA · ligando", "setup"),
    ]),
    wrapped("Segurança · 2FA · nota", "Estados do bloco que hoje diz \"em breve (PAP-A-188)\". Ligar abre o passo a passo no próprio bloco; o segredo só é gravado depois que o código confere.", { color: c.muted, chars: 110 }),
  ], 760, []);
}

function board(c) {
  return col(`2FA · ${c.suffix}`, { gap: 28, pad: 32, fill: c.bg, radius: 16 }, [
    col("Cabeçalho", { gap: 6 }, [
      T("Cabeçalho · título", "Verificação em duas etapas (PAP-A-188) e os passos opcionais da primeira configuração (PAP-A-185)", { fontSize: 20, fontWeight: 700, color: c.ink }),
      wrapped("Cabeçalho · texto", "TOTP opcional (RFC 6238, 6 dígitos, 30 s). Protege o acesso pelo navegador; não é uma chave dos dados, então não ajuda a recuperar a senha (ADR 0015). Os passos 2FA e Backup entram na primeira configuração entre Códigos e Agente, os dois com Pular.", { width: 1560, fontSize: 13, color: c.muted, chars: 230 }),
    ]),
    h2(c, "Primeira · título", "Primeira configuração: passos novos"),
    row("Primeira", { gap: 24, align: "start" }, [onboardingTwoFactor(c), onboardingBackup(c)]),
    h2(c, "Destravar · título", "Destravar com 2FA ligada"),
    row("Destravar", { gap: 24, align: "start" }, [unlockCode(c), unlockCodeError(c)]),
    h2(c, "Painel · título", "Configurações › Segurança"),
    row("Painel", { gap: 24, align: "start" }, [
      settings(c),
      card(c, "Regras", "Regras", "Como a 2FA se comporta.", [
        note(c, "Regra 1", "1. O código é pedido depois da senha certa, ao destravar e ao entrar de um navegador sem sessão; nunca antes da senha."),
        note(c, "Regra 2", "2. Aceita o código atual e o anterior (±30 s); um código usado não vale de novo."),
        note(c, "Regra 3", "3. Erros de código entram na mesma espera crescente dos erros de senha."),
        note(c, "Regra 4", "4. Um código de recuperação destrava sem o celular e pede senha nova; a 2FA continua ligada."),
        note(c, "Regra 5", "5. O segredo fica no chaveiro cifrado, nunca no banco nem nos logs. Desligar pede a senha."),
        note(c, "Regra 6", "6. Agentes não usam 2FA: entram com o próprio token, que já é uma credencial de máquina."),
      ], 380),
    ]),
  ]);
}

const { pageId, roots } = await redrawBoardPage(
  call,
  "Login · 2FA",
  ["dark", "light"].map((key) => ({ tree: board(THEMES[key]), label: `2FA ${THEMES[key].suffix}`, suffix: THEMES[key].suffix })),
);
console.log(textOf(await call("lint_design", { rootIds: roots.map((r) => r.id), issues: false })).slice(0, 1500));
if (args.png === "sim") await saveBoardShots(call, "two-factor", roots, (r) => `two-factor-${r.suffix}.png`);
console.log(JSON.stringify({ pageId, roots }));
await close();
