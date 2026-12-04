/**
 * Manutenção da criptografia de campos (docs/cripto.md). Roda no terminal do Victor, com a service role do .env.local:
 *
 *   npm run cripto -- registrar-chaves [--aplicar] [--trocar-indice]
 *   npm run cripto -- verificar
 *   npm run cripto -- backfill [--aplicar] [--lote 200]
 *   npm run cripto -- rotacionar [--aplicar]
 *   npm run cripto -- reindexar [--aplicar]
 *   npm run cripto -- criar-administradora --nome "MSP X" --email noc@x.com [--aplicar]
 *   npm run cripto -- decifrar-tudo --aplicar
 *
 * Sem --aplicar, todo comando que escreve só mostra o que faria. Com --aplicar, mostra o kid ativo e o host do Supabase e
 * pede "SIM". Nunca imprime valores, chaves nem hashes: só tabelas, colunas, ids e contagens.
 *
 * O CLI é fino: a lógica está nas funções exportadas (testadas contra o banco falso em scripts/cripto.test.js).
 */
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import bcrypt from 'bcryptjs';
import { createClient } from '@supabase/supabase-js';
import { CAMPOS, INDICES, pendenciasDaLinha } from '../server/campos-cifrados.js';
import { lerChavesCripto } from '../server/cripto-chaves.js';
import { conferirImpressoes, criarCripto, ehCifrado, impressao, kidDe, normalizarEmail } from '../server/cripto.js';

const vazio = (v) => v === null || v === undefined || v === '';

/** Colunas lidas por tabela: id, as cifradas, o índice cego e o que o índice precisa. */
const COLUNAS_LIDAS = {
  tasks: ['id', ...CAMPOS.tasks, 'mascara'],
  objetos: ['id', 'empresa', ...CAMPOS.objetos, 'nome_hash'],
  empresas: ['id', 'uuid', ...CAMPOS.empresas, 'email_hash'],
  tarefa_mensagens: ['id', ...CAMPOS.tarefa_mensagens],
};

/** Percorre a tabela inteira por id crescente, em lotes. */
async function* linhasDe(supabase, tabela, lote) {
  let ultimo = 0;
  for (;;) {
    const { data, error } = await supabase
      .from(tabela)
      .select(COLUNAS_LIDAS[tabela].join(', '))
      .gt('id', ultimo)
      .order('id', { ascending: true })
      .limit(lote);
    if (error) throw new Error(`erro ao ler ${tabela} (${error.code || 'sem código'})`);
    if (!data?.length) return;
    for (const linha of data) yield linha;
    ultimo = data.at(-1).id;
    if (data.length < lote) return;
  }
}

/**
 * Guarda otimista de uma coluna: o update só vale se a linha ainda tem o valor lido. Valor longo vai como prefixo
 * (`enc:<kid>:<iv>:%`, que identifica o valor: o IV é aleatório) ou "ainda em texto puro", para não estourar a URL.
 */
function guardar(q, col, original) {
  if (original === null || original === undefined) return q.is(col, null);
  const v = String(original);
  if (v.length <= 200) return q.eq(col, original);
  if (ehCifrado(v)) return q.like(col, `${v.split(':').slice(0, 3).join(':')}:%`);
  return q.not(col, 'like', 'enc:v%');
}

/** Update de uma linha com guarda em cada coluna mudada. Devolve true se gravou. */
async function atualizar(supabase, tabela, linha, patch) {
  let q = supabase.from(tabela).update(patch).eq('id', linha.id);
  for (const col of Object.keys(patch)) q = guardar(q, col, linha[col]);
  const { data, error } = await q.select('id');
  if (error) throw new Error(`erro ao gravar ${tabela} id=${linha.id} (${error.code || 'sem código'})`);
  return Boolean(data?.length);
}

const novoResumo = () => ({ linhas: 0, linhasAlteradas: 0, puladas: 0, colunas: {} });
const somar = (resumo, patch) => {
  for (const c of Object.keys(patch)) resumo.colunas[c] = (resumo.colunas[c] ?? 0) + 1;
};

/* ------------------------------------------------------------------ */
/* registrar-chaves                                                    */
/* ------------------------------------------------------------------ */

/**
 * Grava a impressão da chave ativa e da de índice em cripto_chaves. Impressão existente diferente = erro (nunca
 * sobrescreve), menos a do índice com `trocarIndice` (troca da chave de índice).
 */
export async function registrarChaves({ supabase, cripto, aplicar = false, trocarIndice = false }) {
  const { data, error } = await supabase.from('cripto_chaves').select('kid, impressao');
  if (error) throw new Error(`erro ao ler cripto_chaves (${error.code || 'sem código'})`);
  const atuais = new Map((data ?? []).map((l) => [l.kid, l.impressao]));
  const desejadas = [
    [cripto.config.ativa, cripto.impressaoAtiva()],
    ['indice', cripto.impressaoIndice()],
  ];
  const acoes = [];
  const erros = [];
  for (const [kid, imp] of desejadas) {
    const atual = atuais.get(kid);
    if (atual === undefined) acoes.push({ kid, acao: 'inserir', imp });
    else if (atual === imp) acoes.push({ kid, acao: 'igual' });
    else if (kid === 'indice' && trocarIndice) acoes.push({ kid, acao: 'substituir', imp });
    else erros.push(`a impressão registrada de "${kid}" é DIFERENTE da chave deste ambiente (nada foi gravado)`);
  }
  if (erros.length) return { acoes, erros, aplicado: false };
  if (aplicar) {
    for (const a of acoes) {
      if (a.acao === 'inserir') {
        const { error: e } = await supabase.from('cripto_chaves').insert([{ kid: a.kid, impressao: a.imp }]);
        if (e) throw new Error(`erro ao registrar ${a.kid} (${e.code || 'sem código'})`);
      } else if (a.acao === 'substituir') {
        const { error: e } = await supabase.from('cripto_chaves').update({ impressao: a.imp }).eq('kid', a.kid);
        if (e) throw new Error(`erro ao substituir ${a.kid} (${e.code || 'sem código'})`);
      }
    }
  }
  return { acoes: acoes.map(({ kid, acao }) => ({ kid, acao })), erros, aplicado: aplicar };
}

/* ------------------------------------------------------------------ */
/* verificar                                                           */
/* ------------------------------------------------------------------ */

/**
 * Por tabela/coluna: total, vazios, texto puro, cifrados por kid e falhas ao decifrar (decifra tudo). Índices cegos
 * faltando ou diferentes do recalculado. Impressões de cripto_chaves x chaves deste ambiente.
 * `ok` = false se houver falha de decifração ou impressão que não confere.
 */
export async function verificar({ supabase, cripto, lote = 500 }) {
  const relatorio = { tabelas: {}, impressoes: [], ok: true };

  const { data: regs, error } = await supabase.from('cripto_chaves').select('kid, impressao');
  if (error) throw new Error(`erro ao ler cripto_chaves (${error.code || 'sem código'})`);
  const registradas = new Map((regs ?? []).map((l) => [l.kid, l.impressao]));
  const conferir = (kid, imp, obrigatoria) => {
    const r = registradas.get(kid);
    const estado =
      r === undefined
        ? obrigatoria
          ? 'não registrada'
          : 'não registrada (ok)'
        : r === imp
          ? 'confere'
          : 'NÃO CONFERE';
    if (estado === 'NÃO CONFERE' || estado === 'não registrada') relatorio.ok = false;
    relatorio.impressoes.push({ kid, estado });
  };
  for (const [kid, chave] of cripto.config.chaves) conferir(kid, impressao(chave), kid === cripto.config.ativa);
  conferir('indice', cripto.impressaoIndice(), true);

  for (const tabela of Object.keys(CAMPOS)) {
    const t = { linhas: 0, colunas: {}, hashFaltando: 0, hashDiferente: 0, mascaraEmTexto: 0 };
    for (const c of CAMPOS[tabela]) t.colunas[c] = { vazios: 0, textoPuro: 0, cifrados: {}, falhas: 0 };
    const indice = INDICES[tabela];
    for await (const linha of linhasDe(supabase, tabela, lote)) {
      t.linhas++;
      const claros = {};
      for (const c of CAMPOS[tabela]) {
        const v = linha[c];
        const est = t.colunas[c];
        if (vazio(v)) est.vazios++;
        else if (!ehCifrado(v)) {
          est.textoPuro++;
          claros[c] = v;
        } else {
          const kid = kidDe(v);
          est.cifrados[kid] = (est.cifrados[kid] ?? 0) + 1;
          try {
            claros[c] = cripto.decifrar(v, { tabela, coluna: c, id: linha.id });
          } catch {
            est.falhas++;
            relatorio.ok = false;
          }
        }
      }
      if (tabela === 'tasks' && !vazio(linha.mascara)) t.mascaraEmTexto++;
      if (indice && !vazio(linha[indice.origem])) {
        if (vazio(linha[indice.hash])) t.hashFaltando++;
        else if (claros[indice.origem] !== undefined) {
          const esperado =
            tabela === 'empresas' ? cripto.indiceEmail(claros.email) : cripto.indiceObjeto(linha.empresa, claros.nome);
          if (esperado !== linha[indice.hash]) t.hashDiferente++;
        }
      }
    }
    relatorio.tabelas[tabela] = t;
  }
  return relatorio;
}

/* ------------------------------------------------------------------ */
/* backfill / rotacionar / reindexar / decifrar-tudo                   */
/* ------------------------------------------------------------------ */

/** Cifra o legado: texto puro → enc, índices cegos faltando, tasks.mascara → mascara_cifrada. Idempotente. */
export async function backfill({ supabase, cripto, aplicar = false, lote = 200 }) {
  await conferirImpressoes(supabase, cripto);
  const resumo = {};
  for (const tabela of Object.keys(CAMPOS)) {
    const r = (resumo[tabela] = novoResumo());
    for await (const linha of linhasDe(supabase, tabela, lote)) {
      r.linhas++;
      const patch = pendenciasDaLinha(tabela, linha, cripto);
      if (!Object.keys(patch).length) continue;
      somar(r, patch);
      if (!aplicar) continue;
      if (await atualizar(supabase, tabela, linha, patch)) r.linhasAlteradas++;
      else r.puladas++;
    }
  }
  return resumo;
}

/** Re-cifra com a chave ativa todo valor cifrado com outro kid. */
export async function rotacionar({ supabase, cripto, aplicar = false, lote = 200 }) {
  await conferirImpressoes(supabase, cripto);
  const resumo = {};
  for (const tabela of Object.keys(CAMPOS)) {
    const r = (resumo[tabela] = novoResumo());
    for await (const linha of linhasDe(supabase, tabela, lote)) {
      r.linhas++;
      const patch = {};
      for (const c of CAMPOS[tabela]) {
        const v = linha[c];
        if (!ehCifrado(v) || kidDe(v) === cripto.config.ativa) continue;
        patch[c] = cripto.cifrar(cripto.decifrar(v, { tabela, coluna: c, id: linha.id }), { tabela, coluna: c });
      }
      if (!Object.keys(patch).length) continue;
      somar(r, patch);
      if (!aplicar) continue;
      if (await atualizar(supabase, tabela, linha, patch)) r.linhasAlteradas++;
      else r.puladas++;
    }
  }
  return resumo;
}

/** Recalcula email_hash e nome_hash com a chave de índice atual (troca da chave de índice). */
export async function reindexar({ supabase, cripto, aplicar = false, lote = 200 }) {
  await conferirImpressoes(supabase, cripto);
  const resumo = {};
  for (const [tabela, { hash, origem }] of Object.entries(INDICES)) {
    const r = (resumo[tabela] = novoResumo());
    for await (const linha of linhasDe(supabase, tabela, lote)) {
      r.linhas++;
      const claro = cripto.decifrar(linha[origem], { tabela, coluna: origem, id: linha.id });
      if (vazio(claro)) continue;
      const novo = tabela === 'empresas' ? cripto.indiceEmail(claro) : cripto.indiceObjeto(linha.empresa, claro);
      if (novo === linha[hash]) continue;
      const patch = { [hash]: novo };
      somar(r, patch);
      if (!aplicar) continue;
      if (await atualizar(supabase, tabela, linha, patch)) r.linhasAlteradas++;
      else r.puladas++;
    }
  }
  return resumo;
}

/**
 * Inverso do backfill (reversão): decifra tudo de volta para texto puro e devolve a máscara para tasks.mascara. Os
 * índices cegos ficam (não atrapalham o código antigo). Só com o código novo fora do ar e os CHECKs do pós-backfill
 * removidos (docs/cripto.md).
 */
export async function decifrarTudo({ supabase, cripto, aplicar = false, lote = 200 }) {
  const resumo = {};
  for (const tabela of Object.keys(CAMPOS)) {
    const r = (resumo[tabela] = novoResumo());
    for await (const linha of linhasDe(supabase, tabela, lote)) {
      r.linhas++;
      const patch = {};
      for (const c of CAMPOS[tabela]) {
        if (ehCifrado(linha[c])) patch[c] = cripto.decifrar(linha[c], { tabela, coluna: c, id: linha.id });
      }
      if (tabela === 'tasks' && 'mascara_cifrada' in patch) {
        patch.mascara = Number(patch.mascara_cifrada);
        patch.mascara_cifrada = null;
      }
      if (!Object.keys(patch).length) continue;
      somar(r, patch);
      if (!aplicar) continue;
      if (await atualizar(supabase, tabela, linha, patch)) r.linhasAlteradas++;
      else r.puladas++;
    }
  }
  return resumo;
}

/* ------------------------------------------------------------------ */
/* criar-administradora                                                */
/* ------------------------------------------------------------------ */

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Cria uma Administradora (empresa Pai) com o e-mail cifrado + hash e a senha em bcrypt. Recusa e-mail em uso (pelo hash
 * ou, no legado, sem diferenciar maiúsculas). Substitui o INSERT manual no SQL Editor.
 */
export async function criarAdministradora({ supabase, cripto, nome, email, senha, aplicar = false }) {
  const nomeLimpo = String(nome ?? '').trim();
  const emailLimpo = normalizarEmail(email ?? '');
  if (!nomeLimpo || nomeLimpo.length > 100) throw new Error('informe --nome (1 a 100 caracteres)');
  if (!EMAIL.test(emailLimpo) || emailLimpo.length > 254) throw new Error('informe um --email válido');
  if (aplicar && (typeof senha !== 'string' || senha.length < 6 || senha.length > 200)) {
    throw new Error('a senha precisa ter de 6 a 200 caracteres');
  }
  await conferirImpressoes(supabase, cripto);

  const literal = emailLimpo.replace(/[\\%_]/g, (c) => `\\${c}`);
  const [porHash, legado] = await Promise.all([
    supabase.from('empresas').select('id').in('email_hash', cripto.indicesEmailParaBusca(emailLimpo)).limit(1),
    supabase.from('empresas').select('id').ilike('email', literal).is('email_hash', null).limit(1),
  ]);
  const erro = porHash.error || legado.error;
  if (erro) throw new Error(`erro ao conferir o e-mail (${erro.code || 'sem código'})`);
  if (porHash.data?.length || legado.data?.length) throw new Error('esse e-mail já é usado por outra empresa');

  if (!aplicar) return { criada: false };
  const { data, error } = await supabase
    .from('empresas')
    .insert([
      {
        nome: nomeLimpo,
        email: cripto.cifrar(emailLimpo, { tabela: 'empresas', coluna: 'email' }),
        email_hash: cripto.indiceEmail(emailLimpo),
        destinataria: true,
        empresaPai_uuid: null,
        senha: await bcrypt.hash(senha, 10),
        convite_pendente: false,
      },
    ])
    .select('uuid')
    .single();
  if (error) throw new Error(`erro ao criar a administradora (${error.code || 'sem código'})`);
  return { criada: true, uuid: data.uuid };
}

/* ------------------------------------------------------------------ */
/* CLI                                                                 */
/* ------------------------------------------------------------------ */

function lerArgs(argv) {
  const [comando, ...resto] = argv;
  const opcoes = { aplicar: false, trocarIndice: false, lote: 200 };
  for (let i = 0; i < resto.length; i++) {
    const a = resto[i];
    if (a === '--aplicar') opcoes.aplicar = true;
    else if (a === '--trocar-indice') opcoes.trocarIndice = true;
    else if (a === '--lote') opcoes.lote = Number(resto[++i]);
    else if (a === '--nome') opcoes.nome = resto[++i];
    else if (a === '--email') opcoes.email = resto[++i];
    else throw new Error(`opção desconhecida: ${a}`);
  }
  if (!Number.isInteger(opcoes.lote) || opcoes.lote < 1 || opcoes.lote > 1000) throw new Error('--lote de 1 a 1000');
  return { comando, opcoes };
}

function perguntar(texto) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((ok) => rl.question(texto, (r) => (rl.close(), ok(r))));
}

/** Pergunta sem mostrar o que é digitado (senha). */
function perguntarOculto(texto) {
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  const escrever = rl._writeToOutput.bind(rl);
  rl._writeToOutput = (s) => {
    if (s.includes(texto)) escrever(s);
  };
  return new Promise((ok) =>
    rl.question(texto, (r) => {
      rl.close();
      process.stdout.write('\n');
      ok(r);
    })
  );
}

const imprimirResumo = (resumo, aplicar) => {
  for (const [tabela, r] of Object.entries(resumo)) {
    const cols = Object.entries(r.colunas)
      .map(([c, n]) => `${c}=${n}`)
      .join(', ');
    console.log(
      `${tabela}: ${r.linhas} linhas; ${aplicar ? `${r.linhasAlteradas} gravadas, ${r.puladas} puladas (mudaram no meio)` : 'prévia'}` +
        (cols ? `; colunas: ${cols}` : '; nada a fazer')
    );
  }
  if (!aplicar) console.log('\nPrévia: nada foi gravado. Rode de novo com --aplicar.');
};

async function main() {
  const { comando, opcoes } = lerArgs(process.argv.slice(2));
  const COMANDOS = [
    'registrar-chaves',
    'verificar',
    'backfill',
    'rotacionar',
    'reindexar',
    'criar-administradora',
    'decifrar-tudo',
  ];
  if (!COMANDOS.includes(comando)) {
    console.error(`Uso: npm run cripto -- <${COMANDOS.join('|')}> [--aplicar] (ver docs/cripto.md)`);
    process.exit(2);
  }
  if (comando === 'decifrar-tudo' && !opcoes.aplicar) {
    console.log('decifrar-tudo sem --aplicar: só a contagem do que seria decifrado.');
  }

  const chaves = lerChavesCripto(process.env);
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const faltando = [...chaves.problemas];
  if (!url) faltando.push('SUPABASE_URL');
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) faltando.push('SUPABASE_SERVICE_ROLE_KEY');
  if (faltando.length) {
    console.error(`Variáveis faltando ou inválidas no .env.local: ${faltando.join(', ')}`);
    process.exit(2);
  }
  const cripto = criarCripto(chaves);
  const supabase = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  let senha;
  if (comando === 'criar-administradora' && opcoes.aplicar) {
    senha = await perguntarOculto('Senha da Administradora (6 a 200 caracteres): ');
    if ((await perguntarOculto('Repita a senha: ')) !== senha) throw new Error('as senhas não conferem');
  }

  if (opcoes.aplicar) {
    console.log(`Chave ativa: ${chaves.ativa}   Supabase: ${new URL(url).host}`);
    console.log(`Comando: ${comando} (VAI GRAVAR no banco)`);
    if ((await perguntar('Digite SIM para continuar: ')).trim() !== 'SIM') {
      console.log('Cancelado. Nada foi gravado.');
      process.exit(1);
    }
  }

  const ctx = { supabase, cripto, ...opcoes };
  switch (comando) {
    case 'registrar-chaves': {
      const r = await registrarChaves(ctx);
      for (const a of r.acoes) console.log(`${a.kid}: ${a.acao}`);
      if (r.erros.length) {
        for (const e of r.erros) console.error(`ERRO: ${e}`);
        process.exit(1);
      }
      if (!opcoes.aplicar) console.log('\nPrévia: nada foi gravado. Rode de novo com --aplicar.');
      break;
    }
    case 'verificar': {
      const r = await verificar({ supabase, cripto });
      for (const i of r.impressoes) console.log(`impressão ${i.kid}: ${i.estado}`);
      for (const [tabela, t] of Object.entries(r.tabelas)) {
        console.log(
          `\n${tabela}: ${t.linhas} linhas` +
            (INDICES[tabela] ? `; hash faltando ${t.hashFaltando}, hash diferente ${t.hashDiferente}` : '') +
            (tabela === 'tasks' ? `; mascara ainda em texto ${t.mascaraEmTexto}` : '')
        );
        for (const [c, e] of Object.entries(t.colunas)) {
          const kids =
            Object.entries(e.cifrados)
              .map(([k, n]) => `${k}=${n}`)
              .join(' ') || '-';
          console.log(
            `  ${c.padEnd(18)} vazios ${e.vazios}  texto puro ${e.textoPuro}  cifrados ${kids}  falhas ${e.falhas}`
          );
        }
      }
      console.log(r.ok ? '\nOK: tudo decifra e as impressões conferem.' : '\nFALHOU: veja as falhas/impressões acima.');
      process.exit(r.ok ? 0 : 1);
      break;
    }
    case 'backfill':
      imprimirResumo(await backfill(ctx), opcoes.aplicar);
      break;
    case 'rotacionar':
      imprimirResumo(await rotacionar(ctx), opcoes.aplicar);
      break;
    case 'reindexar':
      imprimirResumo(await reindexar(ctx), opcoes.aplicar);
      break;
    case 'decifrar-tudo':
      imprimirResumo(await decifrarTudo(ctx), opcoes.aplicar);
      break;
    case 'criar-administradora': {
      const r = await criarAdministradora({ ...ctx, senha });
      console.log(
        r.criada ? `Administradora criada: uuid ${r.uuid}` : 'Prévia: e-mail livre. Rode com --aplicar para criar.'
      );
      break;
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    // HttpError do conferirImpressoes: o motivo já foi para o log ([cripto] ...).
    console.error(
      `ERRO: ${err?.code === 'configuracao' ? 'chave deste ambiente não confere com cripto_chaves' : err?.message}`
    );
    process.exit(1);
  });
}
