#!/usr/bin/env node
import { boardArgs, col, connectBoard, redrawBoardPage, row, saveBoardShots, T, textOf } from "./board-mcp.mjs";
import { card, note, THEMES } from "./board-kit.mjs";
import { button, claimLine, field, h2, mark, progress, screen, steps, toast } from "./auth-kit.mjs";
import { block, page, pill, wrapped } from "./settings-kit.mjs";

const args = boardArgs("draw-migration.mjs --url <http://host:porta/mcp> --workspace <id> [--png sim]");
const { call, close } = await connectBoard("migration", args.url, args.workspace);

const LIST = ["Perfil", "Códigos", "Cifrar"];
const BACKUP = "paprika.db.plain-20261205T1402.bak";

const fact = (c, name, label, value) =>
  row(name, { w: "fill", gap: 10, pad: [6, 0, 6, 0] }, [
    T(`${name} · rótulo`, label, { width: 120, fontSize: 12, fontWeight: 600, color: c.muted }),
    T(`${name} · valor`, value, { width: "fill", fontSize: 13, color: c.ink }),
  ]);

function welcome(c) {
  return screen(c, "Migração · boas-vindas", [
    mark(c, "Boas-vindas · marca"),
    steps(c, "Boas-vindas · passos", LIST, 0),
    col("Boas-vindas · textos", { w: "fill", gap: 6 }, [
      T("Boas-vindas · título", "Proteja este Paprika", { fontSize: 20, fontWeight: 700, color: c.ink }),
      note(c, "Boas-vindas · texto", "Os seus dados estão guardados sem senha. Crie o perfil do dono; no último passo eles passam para um banco cifrado. Nada muda antes disso."),
    ]),
    col("Boas-vindas · achados", { w: "fill", gap: 0, pad: [6, 12, 6, 12], radius: 10, fill: c.surface }, [
      fact(c, "Boas-vindas · banco", "Banco", "8 workspaces · 12,4 MiB"),
      fact(c, "Boas-vindas · time", "Time", "chave do membro e log de operações"),
      fact(c, "Boas-vindas · token", "Token antigo", "PAPRIKA_MCP_TOKEN vira o agente \"Agente importado\""),
    ]),
    claimLine(c, "Boas-vindas · reserva", "Configuração reservada para este navegador até 14:32."),
    field(c, "Boas-vindas · nome", "Seu nome", "Leonardo"),
    field(c, "Boas-vindas · senha", "Senha", "••••••••••••••••", { focus: true, eye: true }),
    field(c, "Boas-vindas · confirmar", "Repita a senha", "••••••••••••••••", { eye: true }),
    button(c, "Boas-vindas · continuar", "Continuar"),
  ]);
}

function encryptStep(c) {
  return screen(c, "Migração · cifrar", [
    mark(c, "Cifrar · marca"),
    steps(c, "Cifrar · passos", LIST, 2),
    col("Cifrar · textos", { w: "fill", gap: 6 }, [
      T("Cifrar · título", "Cifrar os dados", { fontSize: 20, fontWeight: 700, color: c.ink }),
      note(c, "Cifrar · texto", "Primeiro uma cópia em texto claro fica salva ao lado do banco. Depois os dados vão para o banco cifrado e as chaves para o chaveiro. Leva alguns segundos."),
    ]),
    toast(c, "Cifrar · aviso", "aviso", "Agentes e o time esperam", "Enquanto cifra, o canvas e os agentes ficam parados. Não feche o Paprika."),
    button(c, "Cifrar · começar", "Cifrar agora"),
  ]);
}

function running(c) {
  return screen(c, "Migração · cifrando", [
    mark(c, "Cifrando · marca"),
    steps(c, "Cifrando · passos", LIST, 2),
    T("Cifrando · título", "Cifrando…", { fontSize: 20, fontWeight: 700, color: c.ink }),
    progress(c, "Cifrando · etapas", [
      ["done", "Cópia em texto claro", BACKUP],
      ["now", "Copiando para o banco cifrado", "8 workspaces, 12,4 MiB"],
      ["next", "Chave do time no chaveiro e pasta do time selada"],
      ["next", "Token antigo importado como agente"],
    ]),
    note(c, "Cifrando · nota", "Não feche o Paprika. Se ele parar no meio, o banco em texto claro continua intacto e a migração recomeça no próximo destravamento."),
  ]);
}

function done(c) {
  return screen(c, "Migração · pronto", [
    mark(c, "Pronto · marca"),
    col("Pronto · textos", { w: "fill", gap: 6 }, [
      T("Pronto · título", "Dados cifrados", { fontSize: 20, fontWeight: 700, color: c.ink }),
      note(c, "Pronto · texto", "Abra os workspaces e confira que está tudo lá. Depois apague a cópia em texto claro: enquanto ela existir, quem copiar a pasta lê os dados."),
    ]),
    progress(c, "Pronto · etapas", [
      ["done", "Cópia em texto claro", BACKUP],
      ["done", "Banco cifrado", "8 workspaces conferidos"],
      ["done", "Time selado", "a chave antiga saiu da pasta do time"],
      ["done", "Agente importado", "troque PAPRIKA_MCP_TOKEN pelo token novo quando puder"],
    ]),
    button(c, "Pronto · abrir", "Abrir os workspaces"),
    button(c, "Pronto · apagar", "Apagar a cópia em texto claro", "danger"),
    note(c, "Pronto · ssd", "Num SSD, apagar não garante que os bytes sumiram do disco. Se isso importa, cifre o disco do sistema."),
  ]);
}

function failed(c) {
  return screen(c, "Migração · falhou", [
    mark(c, "Falhou · marca"),
    T("Falhou · título", "A migração parou", { fontSize: 20, fontWeight: 700, color: c.ink }),
    progress(c, "Falhou · etapas", [
      ["done", "Cópia em texto claro", BACKUP],
      ["fail", "Copiando para o banco cifrado", "disco cheio: faltam 9 MiB em /data"],
      ["next", "Chave do time no chaveiro e pasta do time selada"],
      ["next", "Token antigo importado como agente"],
    ]),
    toast(c, "Falhou · nada", "sucesso", "Nada foi perdido", "O banco em texto claro continua sendo o que abre. O perfil e os códigos já valem; o Paprika segue sem cifra até tentar de novo."),
    button(c, "Falhou · tentar", "Tentar de novo"),
  ]);
}

function crypto(c, name, state) {
  const head = { plain: ["Texto claro", "warn"], copy: ["Cifrado", "ok"], ok: ["Cifrado", "ok"] }[state];
  const text = {
    plain: "Este banco foi criado antes do login e está em texto claro. Cifrar faz uma cópia em texto claro e passa os dados para um banco novo; os agentes param por alguns segundos.",
    copy: `A cópia em texto claro ${BACKUP} ainda existe ao lado do banco. Apague depois de conferir os workspaces.`,
    ok: "O banco e a pasta do time ficam cifrados em disco e abrem com a sua senha ou um código.",
  }[state];
  const action = {
    plain: [button(c, `${name} · cifrar`, "Cifrar agora", "primary", undefined)],
    copy: [button(c, `${name} · apagar`, "Apagar a cópia em texto claro", "danger", undefined)],
    ok: [],
  }[state];
  return block(c, name, "Criptografia em repouso", text, action.length ? [row(`${name} · ações`, { gap: 8 }, action)] : [], { right: [pill(c, `${name} · estado`, head[0], head[1])], chars: 100 });
}

function settings(c) {
  return page(c, "Segurança · cripto", "Segurança", "Segurança", "Senha, códigos de recuperação, verificação em duas etapas e sessões abertas.", [
    crypto(c, "Segurança · cripto · claro", "plain"),
    crypto(c, "Segurança · cripto · cópia", "copy"),
    crypto(c, "Segurança · cripto · ok", "ok"),
    wrapped("Segurança · cripto · nota", "Os três estados do bloco, que fica no topo da seção Segurança. O resto da seção (senha, códigos, 2FA, sessões) segue como está.", { color: c.muted, chars: 100 }),
  ], 700, []);
}

function board(c) {
  return col(`Migração · ${c.suffix}`, { gap: 28, pad: 32, fill: c.bg, radius: 16 }, [
    col("Cabeçalho", { gap: 6 }, [
      T("Cabeçalho · título", "Migração das imagens antigas (PAP-A-187)", { fontSize: 20, fontWeight: 700, color: c.ink }),
      wrapped("Cabeçalho · texto", "Para quem sobe uma versão nova com login sobre um banco em texto claro (as imagens até a 0.5). Mesmos passos da primeira configuração, mais um passo final que cifra. Os códigos e os passos opcionais (2FA, backup, agente) são os da prancha da primeira configuração.", { width: 1560, fontSize: 13, color: c.muted, chars: 230 }),
    ]),
    h2(c, "Fluxo · título", "Primeiro acesso depois de atualizar"),
    row("Fluxo", { gap: 24, align: "start" }, [welcome(c), encryptStep(c), running(c)]),
    h2(c, "Fim · título", "Fim e falha"),
    row("Fim", { gap: 24, align: "start" }, [done(c), failed(c)]),
    h2(c, "Painel · título", "Configurações › Segurança"),
    row("Painel", { gap: 24, align: "start" }, [
      settings(c),
      card(c, "Regras", "Regras", "O que a migração faz e o que ela não faz.", [
        note(c, "Regra 1", "1. Só começa no clique de Cifrar agora; até lá o banco em texto claro é o único que muda (perfil e agentes)."),
        note(c, "Regra 2", "2. Ordem: cópia em texto claro (VACUUM INTO) → banco cifrado (VACUUM INTO pela VFS) → conferir → trocar o arquivo → chave do time e pasta selada → token antigo."),
        note(c, "Regra 3", "3. Se parar no meio, o banco em texto claro continua o oficial; a tentativa seguinte recomeça do zero."),
        note(c, "Regra 4", "4. A cópia em texto claro só some no clique de Apagar; o bloco em Segurança lembra dela até lá."),
        note(c, "Regra 5", "5. Quem já usa --login com banco em texto claro cifra pelo botão em Segurança, com a senha."),
        note(c, "Regra 6", "6. PAPRIKA_MCP_TOKEN vira um token de agente editor chamado \"Agente importado\" e continua aceito até ser revogado."),
      ], 380),
    ]),
  ]);
}

const { pageId, roots } = await redrawBoardPage(
  call,
  "Login · migração",
  ["dark", "light"].map((key) => ({ tree: board(THEMES[key]), label: `Migração ${THEMES[key].suffix}`, suffix: THEMES[key].suffix })),
);
console.log(textOf(await call("lint_design", { rootIds: roots.map((r) => r.id), issues: false })).slice(0, 3000));
if (args.png === "sim") await saveBoardShots(call, "migration", roots, (r) => `migration-${r.suffix}.png`);
console.log(JSON.stringify({ pageId, roots }));
await close();
