#!/usr/bin/env node
import { boardArgs, col, connectBoard, redrawBoardPage, row, saveBoardShots, T, textOf } from "./board-mcp.mjs";
import { card, note, THEMES } from "./board-kit.mjs";
import { block, button, page, pill, toast, wrapped } from "./settings-kit.mjs";

const args = boardArgs("draw-backups.mjs --url <http://host:porta/mcp> --workspace <id> [--png sim]");
const { call, close } = await connectBoard("backups", args.url, args.workspace);

const INTRO = "Cópias criptografadas do banco, do chaveiro e da pasta do time. Abrem com a sua senha ou um código de recuperação.";
const S3 = "s3://estudio-leo/paprika (r2.cloudflarestorage.com)";

const fact = (c, name, label, value, opts = {}) =>
  row(name, { w: "fill", gap: 12, pad: [8, 0, 8, 0], align: "start" }, [
    T(`${name} · rótulo`, label, { width: 140, fontSize: 12, fontWeight: 600, color: c.muted }),
    col(`${name} · valores`, { w: "fill", gap: 2 }, [
      T(`${name} · valor`, value, { width: "fill", fontSize: 13, color: c.ink, ...(opts.mono ? { fontFamily: "JetBrains Mono", fontSize: 12 } : {}) }),
      ...(opts.sub ? [T(`${name} · sub`, opts.sub, { width: "fill", fontSize: 12, color: c.muted })] : []),
    ]),
  ]);

const code = (c, name, lines) =>
  col(name, { w: "fill", gap: 2, pad: 12, radius: 8, fill: c.surface, stroke: { color: c.line, width: 1 } }, lines.map((l, i) =>
    T(`${name} · linha ${i + 1}`, l, { fontSize: 12, fontFamily: "JetBrains Mono", color: c.ink })));

function statusBlock(c, name, state) {
  const head = {
    ok: ["Em dia", "ok"],
    running: ["Fazendo backup…", "neutral"],
    failed: ["Falhou", "warn"],
  }[state];
  const last = {
    ok: ["Hoje, 03:00 · 9,7 MiB", "paprika-20261205T060000Z.paprika-backup"],
    running: ["Ontem, 03:00 · 9,6 MiB", "começou agora há pouco"],
    failed: ["Hoje, 03:00 · não enviado", "o anterior, de ontem, continua no destino"],
  }[state];
  const next = {
    ok: ["Amanhã, 03:00", "a cada 24 h"],
    running: ["Depois deste", "a cada 24 h"],
    failed: ["Hoje, 03:15", "nova tentativa 15 min depois de uma falha"],
  }[state];
  return block(c, name, "Backup automático", null, [
    fact(c, `${name} · destino`, "Destino", S3, { mono: true }),
    fact(c, `${name} · último`, "Último", last[0], { sub: last[1] }),
    fact(c, `${name} · próximo`, "Próximo", next[0], { sub: next[1] }),
    fact(c, `${name} · retenção`, "Mantém", "O mais recente, 1 por dia por 7 dias e 1 por semana por 4 semanas"),
    ...(state === "failed"
      ? [toast(c, `${name} · erro`, "perigo", "O envio falhou", "envio para s3://estudio-leo/paprika/…: Access Denied. Confira as credenciais do bucket no ambiente do servidor.", 100)]
      : []),
    row(`${name} · ações`, { gap: 8 }, [
      button(c, `${name} · agora`, state === "running" ? "Fazendo backup…" : "Fazer backup agora", state === "running" ? "off" : "secondary"),
    ]),
  ], { right: [pill(c, `${name} · estado`, head[0], head[1])] });
}

function restoreBlock(c, name) {
  return block(c, name, "Restaurar", "Baixe o arquivo do destino e rode no computador novo. Pede a senha ou um código de recuperação deste Paprika; nunca sobrescreve um banco que já existe.", [
    code(c, `${name} · comando`, ["paprika restore paprika-20261205T060000Z.paprika-backup --db ~/paprika/paprika.db"]),
    button(c, `${name} · copiar`, "Copiar o comando", "link"),
  ]);
}

function configured(c, state, title) {
  return page(c, `Backups · ${title}`, "Backups", "Backups", INTRO, [statusBlock(c, `Backups · ${title} · status`, state), restoreBlock(c, `Backups · ${title} · restaurar`)], state === "failed" ? 840 : 720, []);
}

function off(c) {
  return page(c, "Backups · desligado", "Backups", "Backups", INTRO, [
    block(c, "Backups · desligado · status", "Backup automático desligado", "O destino e as credenciais ficam no ambiente do servidor, nunca no navegador. Defina e reinicie o Paprika:", [
      code(c, "Backups · desligado · env", [
        "PAPRIKA_BACKUP_TO=s3://meu-bucket/paprika   # ou uma pasta",
        "PAPRIKA_BACKUP_S3_ENDPOINT=https://<conta>.r2.cloudflarestorage.com",
        "PAPRIKA_BACKUP_S3_ACCESS_KEY_ID=…",
        "PAPRIKA_BACKUP_S3_SECRET_ACCESS_KEY=…",
      ]),
      row("Backups · desligado · ações", { gap: 8 }, [button(c, "Backups · desligado · docs", "Como configurar", "secondary"), button(c, "Backups · desligado · agora", "Fazer backup agora", "off")]),
    ], { right: [pill(c, "Backups · desligado · estado", "Desligado", "off")] }),
    restoreBlock(c, "Backups · desligado · restaurar"),
  ], 720, []);
}

function board(c) {
  return col(`Backups · ${c.suffix}`, { gap: 28, pad: 32, fill: c.bg, radius: 16 }, [
    col("Cabeçalho", { gap: 6 }, [
      T("Cabeçalho · título", "Configurações › Backups (PAP-A-179/180)", { fontSize: 20, fontWeight: 700, color: c.ink }),
      wrapped("Cabeçalho · texto", "A seção deixa de ser \"em breve\". Lê GET /api/backup/status a cada 30 s (e depois de \"Fazer backup agora\"). Só leitura: destino, credenciais e intervalo continuam no ambiente do servidor.", { width: 2120, fontSize: 13, color: c.muted, chars: 300 }),
    ]),
    row("Linha 1", { gap: 24, align: "start" }, [configured(c, "ok", "em dia"), configured(c, "failed", "falhou")]),
    row("Linha 2", { gap: 24, align: "start" }, [off(c), configured(c, "running", "rodando")]),
    card(c, "Regras", "Regras", "O que a seção mostra e o que ela não faz.", [
      note(c, "Regra 1", "1. O destino aparece sem credenciais, como o servidor manda (bucket, prefixo e host)."),
      note(c, "Regra 2", "2. \"Fazer backup agora\" precisa de um POST /api/backup/run novo (adianta a próxima execução da agenda); sem agenda fica desligado e o CLI continua valendo."),
      note(c, "Regra 3", "3. Falha mostra a mensagem do servidor e a próxima tentativa; nada é apagado no destino por causa dela."),
      note(c, "Regra 4", "4. Datas no fuso do navegador; tamanho em KiB/MiB/GiB como o CLI."),
      note(c, "Regra 5", "5. O item Backups do menu perde o \"em breve\" e ganha um ponto de aviso quando o último falhou."),
    ], 1040),
  ]);
}

const { pageId, roots } = await redrawBoardPage(
  call,
  "Configurações · backups",
  ["dark", "light"].map((key) => ({ tree: board(THEMES[key]), label: `Backups ${THEMES[key].suffix}`, suffix: THEMES[key].suffix })),
);
console.log(textOf(await call("lint_design", { rootIds: roots.map((r) => r.id), issues: false })));
if (args.png === "sim") await saveBoardShots(call, "backups", roots, (r) => `backups-${r.suffix}.png`);
console.log(JSON.stringify({ pageId, roots }));
await close();
