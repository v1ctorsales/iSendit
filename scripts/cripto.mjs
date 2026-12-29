/**
 * Manutenção da criptografia de campos (docs/cripto.md). Roda no terminal do Victor, com a service role do .env.local:
 *
 *   npm run cripto -- registrar-chaves [--aplicar] [--trocar-indice]
 *   npm run cripto -- verificar
 *   npm run cripto -- backfill [--aplicar] [--lote 200]
 *   npm run cripto -- rotacionar [--aplicar]
 *   npm run cripto -- reindexar [--aplicar]
 *   npm run cripto -- criar-administradora --nome "MSP X" --email noc@x.com --nome-usuario "Ana Souza" [--aplicar]
 *   npm run cripto -- migrar-usuarios [--aplicar] [--lote 200]
 *   npm run cripto -- decifrar-tudo --aplicar
 *   npm run cripto -- liberar-conta --email x@y.com --plano pro (--ate AAAA-MM-DD | --sem-limite) [--aplicar]
 *   npm run cripto -- desativar-mfa --email x@y.com [--aplicar]
 *   npm run cripto -- listar-contas [--testes] [--expiradas] [--nao-confirmadas]
 *   npm run cripto -- limpar-cadastros [--dias 30] [--aplicar]
 *   npm run cripto -- dependencias [--aplicar] [--lote 200]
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
import { CAMPOS, INDICES, indiceApelido, indiceObjetoNoEspaco, pendenciasDaLinha } from '../server/campos-cifrados.js';
import { lerChavesCripto } from '../server/cripto-chaves.js';
import { conferirImpressoes, criarCripto, ehCifrado, impressao, kidDe, normalizarEmail } from '../server/cripto.js';
import { lerJsonDeNat } from '../server/fortios/nat.js';
import { separarLista } from '../server/fortios/script.js';
import { SENHA_ESPECIAL, SENHA_MAX, SENHA_MIN } from '../server/regra-senha.js';
import { usuarioProprietarioDe } from '../server/usuario-proprietario.js';

const vazio = (v) => v === null || v === undefined || v === '';

/** Colunas lidas por tabela: id, as cifradas, o índice cego e o que o índice precisa. */
const COLUNAS_LIDAS = {
  tasks: ['id', ...CAMPOS.tasks, 'mascara'],
  objetos: ['id', 'empresa', 'categoria', ...CAMPOS.objetos, 'nome_hash'],
  empresas: ['id', 'uuid', ...CAMPOS.empresas, 'email_hash'],
  tarefa_mensagens: ['id', ...CAMPOS.tarefa_mensagens],
  usuarios: ['id', ...CAMPOS.usuarios, 'email_hash'],
  interfaces: ['id', ...CAMPOS.interfaces],
  localidades: ['id', ...CAMPOS.localidades],
  ia_conversas: ['id', ...CAMPOS.ia_conversas],
  ia_apelidos: ['id', 'localidade_id', 'tipo', ...CAMPOS.ia_apelidos, 'termo_hash'],
};

/** Tabelas com e-mail (índice cego de e-mail, que não depende da tabela). */
const COM_EMAIL = new Set(['empresas', 'usuarios']);
function indiceDe(cripto, tabela, linha, claro) {
  if (COM_EMAIL.has(tabela)) return cripto.indiceEmail(claro);
  if (tabela === 'ia_apelidos') return indiceApelido(cripto, linha.empresa, linha.tipo, claro);
  return indiceObjetoNoEspaco(cripto, linha.empresa, linha.categoria, claro);
}

/** Todos os índices cegos do banco: os do servidor e o dos apelidos da IA (025), que nunca passa pelo backfill. */
const TODOS_OS_INDICES = { ...INDICES, ia_apelidos: { hash: 'termo_hash', origem: 'termo' } };

/** `ia_apelidos` não tem a empresa: vem da localidade. */
async function* linhasComEmpresa(supabase, tabela, lote) {
  const empresas = new Map();
  if (tabela === 'ia_apelidos') {
    for await (const l of linhasDe(supabase, 'localidades', lote, 'id, empresa')) empresas.set(l.id, l.empresa);
  }
  for await (const linha of linhasDe(supabase, tabela, lote)) {
    yield tabela === 'ia_apelidos' ? { ...linha, empresa: empresas.get(linha.localidade_id) } : linha;
  }
}

/**
 * Percorre a tabela inteira por id crescente, em lotes. `id` numérico (bigint) ou uuid (usuarios): a primeira página não
 * filtra, as seguintes continuam depois do último id lido.
 */
async function* linhasDe(supabase, tabela, lote, colunas = COLUNAS_LIDAS[tabela].join(', ')) {
  let ultimo = null;
  for (;;) {
    let q = supabase.from(tabela).select(colunas);
    if (ultimo !== null) q = q.gt('id', ultimo);
    const { data, error } = await q.order('id', { ascending: true }).limit(lote);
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
    const indice = TODOS_OS_INDICES[tabela];
    for await (const linha of linhasComEmpresa(supabase, tabela, lote)) {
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
          const esperado = indiceDe(cripto, tabela, linha, claros[indice.origem]);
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

/** Recalcula email_hash, nome_hash e termo_hash com a chave de índice atual (troca da chave de índice). */
export async function reindexar({ supabase, cripto, aplicar = false, lote = 200 }) {
  await conferirImpressoes(supabase, cripto);
  const resumo = {};
  for (const [tabela, { hash, origem }] of Object.entries(TODOS_OS_INDICES)) {
    const r = (resumo[tabela] = novoResumo());
    for await (const linha of linhasComEmpresa(supabase, tabela, lote)) {
      r.linhas++;
      const claro = cripto.decifrar(linha[origem], { tabela, coluna: origem, id: linha.id });
      if (vazio(claro)) continue;
      const novo = indiceDe(cripto, tabela, linha, claro);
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

/** Tabelas que nunca existiram em texto puro. */
const SO_CIFRADAS = new Set(['usuarios', 'ia_conversas', 'ia_apelidos']);

/**
 * Inverso do backfill (reversão): decifra tudo de volta para texto puro e devolve a máscara para tasks.mascara. Os
 * índices cegos ficam (não atrapalham o código antigo). Só com o código novo fora do ar e os CHECKs do pós-backfill
 * removidos (docs/cripto.md). `usuarios` (012), `ia_conversas` e `ia_apelidos` (025) ficam de fora: nascem cifradas
 * (CHECK) e o código antigo não as conhece (a reversão da migration delas apaga a tabela).
 */
export async function decifrarTudo({ supabase, cripto, aplicar = false, lote = 200 }) {
  const resumo = {};
  for (const tabela of Object.keys(CAMPOS).filter((t) => !SO_CIFRADAS.has(t))) {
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
 * Cria uma Administradora (empresa Pai) com o e-mail cifrado + hash e a senha em bcrypt, e o usuário PROPRIETÁRIO dela
 * (012: admin, dono, com `--nome-usuario`, id = uuid da empresa, a mesma senha). Recusa e-mail em uso (em usuarios pelo
 * hash; em empresas pelo hash ou, no legado, sem diferenciar maiúsculas). Substitui o INSERT manual no SQL Editor.
 */
export async function criarAdministradora({ supabase, cripto, nome, email, nomeUsuario, senha, aplicar = false }) {
  const nomeLimpo = String(nome ?? '').trim();
  const emailLimpo = normalizarEmail(email ?? '');
  const nomeUsuarioLimpo = String(nomeUsuario ?? '').trim();
  if (!nomeLimpo || nomeLimpo.length > 100) throw new Error('informe --nome (1 a 100 caracteres)');
  if (!nomeUsuarioLimpo || nomeUsuarioLimpo.length > 100) {
    throw new Error('informe --nome-usuario (o nome da pessoa, 1 a 100 caracteres)');
  }
  if (!EMAIL.test(emailLimpo) || emailLimpo.length > 254) throw new Error('informe um --email válido');
  if (aplicar) {
    if (typeof senha !== 'string' || senha.length < SENHA_MIN || senha.length > SENHA_MAX) {
      throw new Error(`a senha precisa ter de ${SENHA_MIN} a ${SENHA_MAX} caracteres`);
    }
    if (!SENHA_ESPECIAL.test(senha)) throw new Error('a senha precisa ter pelo menos um caractere especial');
  }
  await conferirImpressoes(supabase, cripto);

  const literal = emailLimpo.replace(/[\\%_]/g, (c) => `\\${c}`);
  const hashes = cripto.indicesEmailParaBusca(emailLimpo);
  const [porHash, legado, usuario] = await Promise.all([
    supabase.from('empresas').select('id').in('email_hash', hashes).limit(1),
    supabase.from('empresas').select('id').ilike('email', literal).is('email_hash', null).limit(1),
    supabase.from('usuarios').select('id').in('email_hash', hashes).limit(1),
  ]);
  const erro = porHash.error || legado.error || usuario.error;
  if (erro) throw new Error(`erro ao conferir o e-mail (${erro.code || 'sem código'})`);
  if (porHash.data?.length || legado.data?.length || usuario.data?.length) {
    throw new Error('esse e-mail já é usado por outra empresa ou usuário');
  }

  if (!aplicar) return { criada: false };
  const senhaHash = await bcrypt.hash(senha, 10);
  const { data, error } = await supabase
    .from('empresas')
    .insert([
      {
        nome: nomeLimpo,
        email: cripto.cifrar(emailLimpo, { tabela: 'empresas', coluna: 'email' }),
        email_hash: cripto.indiceEmail(emailLimpo),
        destinataria: true,
        empresaPai_uuid: null,
        senha: senhaHash,
        convite_pendente: false,
      },
    ])
    .select('uuid')
    .single();
  if (error) throw new Error(`erro ao criar a administradora (${error.code || 'sem código'})`);
  const { error: e2 } = await supabase.from('usuarios').insert([
    {
      id: data.uuid,
      empresa_uuid: data.uuid,
      nome: nomeUsuarioLimpo,
      email: cripto.cifrar(emailLimpo, { tabela: 'usuarios', coluna: 'email' }),
      email_hash: cripto.indiceEmail(emailLimpo),
      senha: senhaHash,
      perfil: 'admin',
      dono: true,
      convite_pendente: false,
    },
  ]);
  if (e2) {
    throw new Error(
      `a empresa ${data.uuid} foi criada, mas o usuário proprietário não (${e2.code || 'sem código'}): ` +
        'rode migrar-usuarios --aplicar para criá-lo'
    );
  }
  return { criada: true, uuid: data.uuid };
}

/* ------------------------------------------------------------------ */
/* migrar-usuarios (012)                                               */
/* ------------------------------------------------------------------ */

const COLUNAS_EMPRESA_MIGRACAO =
  'id, uuid, nome, email, email_hash, senha, destinataria, convite_pendente, convite_enviado_em, idioma, email_mensagens';

/**
 * Cria o usuário proprietário de cada empresa que ainda não tem um usuário com `id = empresas.uuid`
 * (server/usuario-proprietario.js: e-mail decifrado do AAD de empresas e cifrado com o de usuarios, mesmo hash, mesma
 * senha). Idempotente: insere com `on conflict (id) do nothing` e nunca mexe num usuário existente. Empresa sem e-mail,
 * sem hash (rode o backfill antes) ou sem senha é pulada e listada (uuid e motivo; nunca o e-mail).
 *
 * Devolve `{ empresas, existentes, aMigrar, migradas, puladas: [{ uuid, nome, motivo }], semProprietario }`
 * (`semProprietario`: empresas sem usuário dono depois do que foi feito; na prévia, as que ficariam).
 */
export async function migrarUsuarios({ supabase, cripto, aplicar = false, lote = 200 }) {
  await conferirImpressoes(supabase, cripto);
  const ids = new Set();
  const donos = new Set();
  for await (const u of linhasDe(supabase, 'usuarios', lote, 'id, empresa_uuid, dono')) {
    ids.add(String(u.id));
    if (u.dono) donos.add(String(u.empresa_uuid));
  }

  const resumo = { empresas: 0, existentes: 0, aMigrar: 0, migradas: 0, puladas: [], semProprietario: 0 };
  const novas = [];
  const todas = [];
  for await (const empresa of linhasDe(supabase, 'empresas', lote, COLUNAS_EMPRESA_MIGRACAO)) {
    resumo.empresas++;
    todas.push(String(empresa.uuid));
    if (ids.has(String(empresa.uuid))) {
      resumo.existentes++;
      continue;
    }
    const r = usuarioProprietarioDe(empresa, cripto);
    if (r.motivo) {
      resumo.puladas.push({ uuid: empresa.uuid, nome: empresa.nome ?? '', motivo: r.motivo });
      continue;
    }
    novas.push(r.linha);
  }
  resumo.aMigrar = novas.length;

  if (aplicar) {
    for (let i = 0; i < novas.length; i += lote) {
      const { data, error } = await supabase
        .from('usuarios')
        .upsert(novas.slice(i, i + lote), { onConflict: 'id', ignoreDuplicates: true })
        .select('id, empresa_uuid');
      if (error) throw new Error(`erro ao inserir usuários (${error.code || 'sem código'})`);
      resumo.migradas += data?.length ?? 0;
      for (const u of data ?? []) donos.add(String(u.empresa_uuid));
    }
  } else {
    for (const u of novas) donos.add(String(u.empresa_uuid));
  }
  resumo.semProprietario = todas.filter((uuid) => !donos.has(uuid)).length;
  return resumo;
}

/* ------------------------------------------------------------------ */
/* Contas e período de teste (013)                                     */
/* ------------------------------------------------------------------ */

export const PLANOS = ['teste', 'gratis', 'starter', 'pro', 'enterprise'];
/** Mínimo de dias para limpar cadastros não confirmados: o link de confirmação vale 7 dias. */
export const DIAS_MINIMOS_LIMPEZA = 8;
const DIA_MS = 24 * 60 * 60 * 1000;

/** `ana@x.com` → `an***@x.com` (os scripts nunca imprimem um e-mail inteiro). */
const mascarar = (email) => {
  const v = String(email ?? '');
  const i = v.lastIndexOf('@');
  return i < 0 ? '***' : `${v.slice(0, Math.min(2, i))}***${v.slice(i)}`;
};

/** Estado como o da sessao_usuario (013): ativa | teste | expirada. */
export function estadoDe(empresa, agora = new Date()) {
  const ate = empresa.acesso_ate ? new Date(empresa.acesso_ate).getTime() : null;
  if (ate !== null && ate <= agora.getTime()) return 'expirada';
  if (empresa.plano === 'teste' && ate !== null) return 'teste';
  return 'ativa';
}

/** Usuário com esse e-mail (pelo email_hash, como o login). */
async function usuarioPorEmail(supabase, cripto, email, colunas) {
  const { data: us, error } = await supabase
    .from('usuarios')
    .select(colunas)
    .in('email_hash', cripto.indicesEmailParaBusca(normalizarEmail(email ?? '')))
    .limit(2);
  if (error) throw new Error(`erro ao buscar o usuário (${error.code || 'sem código'})`);
  if (us?.length !== 1) throw new Error('nenhum usuário com esse e-mail');
  return us[0];
}

/** Empresa do usuário com esse e-mail. */
async function empresaPorEmailDeUsuario(supabase, cripto, email) {
  const usuario = await usuarioPorEmail(supabase, cripto, email, 'id, empresa_uuid');
  const { data: e, error: e2 } = await supabase
    .from('empresas')
    .select('uuid, nome, destinataria, plano, acesso_ate, origem')
    .eq('uuid', usuario.empresa_uuid)
    .maybeSingle();
  if (e2) throw new Error(`erro ao buscar a empresa (${e2.code || 'sem código'})`);
  if (!e) throw new Error('a empresa desse usuário não existe');
  return e;
}

/**
 * Reativa ou estende uma Administradora (liberar_conta): `--email` de qualquer usuário dela, `--plano`, e `--ate
 * AAAA-MM-DD` (até o fim desse dia no horário de Brasília) ou `--sem-limite`. Cliente = erro (libere a Administradora
 * dele). Vale na hora: a sessão relê o estado a cada requisição.
 */
export async function liberarConta({
  supabase,
  cripto,
  email,
  plano,
  ate,
  semLimite = false,
  aplicar = false,
  agora = new Date(),
}) {
  if (!PLANOS.includes(plano)) throw new Error(`informe --plano (${PLANOS.join(' | ')})`);
  if (Boolean(ate) === Boolean(semLimite)) throw new Error('informe --ate AAAA-MM-DD ou --sem-limite (um dos dois)');
  let acessoAte = null;
  if (ate) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ate)) throw new Error('--ate no formato AAAA-MM-DD');
    const data = new Date(`${ate}T23:59:59.999-03:00`);
    if (Number.isNaN(data.getTime())) throw new Error('--ate inválido');
    if (data.getTime() <= agora.getTime()) throw new Error('--ate no passado: a conta continuaria expirada');
    acessoAte = data.toISOString();
  }
  const empresa = await empresaPorEmailDeUsuario(supabase, cripto, email);
  if (empresa.destinataria !== true) {
    throw new Error('esse e-mail é de um usuário de cliente: libere a Administradora dele');
  }
  const resultado = {
    uuid: empresa.uuid,
    nome: empresa.nome ?? '',
    antes: { plano: empresa.plano ?? null, acessoAte: empresa.acesso_ate ?? null, estado: estadoDe(empresa, agora) },
    depois: { plano, acessoAte },
    aplicado: false,
  };
  if (!aplicar) return resultado;
  const { error } = await supabase.rpc('liberar_conta', { p_empresa: empresa.uuid, p_plano: plano, p_ate: acessoAte });
  if (error) throw new Error(`erro ao liberar a conta (${error.code || 'sem código'})`);
  return { ...resultado, aplicado: true };
}

/**
 * Desliga a verificação em duas etapas (022) de quem perdeu o celular e os códigos e não tem um Admin que possa fazer
 * isso: o proprietário de uma Administradora. Confirme antes que é a pessoa. Apaga o segredo e os códigos, derruba as
 * sessões e registra o evento `mfa_desativada_admin`. Nunca lê nem devolve o segredo.
 */
export async function desativarMfa({ supabase, cripto, email, aplicar = false }) {
  const u = await usuarioPorEmail(supabase, cripto, email, 'id, nome, dono, empresa_uuid, mfa_ativado_em');
  if (!u.mfa_ativado_em) throw new Error('a verificação em duas etapas desse usuário não está ativa');
  const resultado = { id: u.id, nome: u.nome ?? '', dono: u.dono === true, ativaDesde: u.mfa_ativado_em };
  if (!aplicar) return { ...resultado, aplicado: false };
  const { data: versao, error } = await supabase.rpc('mfa_desativar', { p_usuario: u.id });
  if (error) throw new Error(`erro ao desativar (${error.code || 'sem código'})`);
  if (versao == null) throw new Error('a verificação já tinha sido desativada');
  const { error: e } = await supabase.rpc('registrar_evento_seguranca', {
    p_usuario: u.id,
    p_tipo: 'mfa_desativada_admin',
    p_navegador: null,
    p_pais: null,
  });
  return { ...resultado, aplicado: true, eventoGravado: !e };
}

/**
 * Administradoras com origem, plano, prazo, estado, usuários, clientes e criada em; o e-mail do proprietário mascarado.
 * Filtros: `testes` (em teste), `expiradas`, `naoConfirmadas` (cadastros pelo site com o proprietário ainda pendente).
 */
export async function listarContas({
  supabase,
  cripto,
  testes,
  expiradas,
  naoConfirmadas,
  lote = 200,
  agora = new Date(),
}) {
  const empresas = [];
  const clientes = new Map();
  const cols = 'id, uuid, nome, destinataria, empresaPai_uuid, origem, plano, acesso_ate, created_at';
  for await (const e of linhasDe(supabase, 'empresas', lote, cols)) {
    if (e.destinataria === true) empresas.push(e);
    else if (e.empresaPai_uuid) clientes.set(e.empresaPai_uuid, (clientes.get(e.empresaPai_uuid) ?? 0) + 1);
  }
  const usuarios = new Map();
  for await (const u of linhasDe(supabase, 'usuarios', lote, 'id, empresa_uuid, email, dono, convite_pendente')) {
    const item = usuarios.get(u.empresa_uuid) ?? { total: 0, dono: null };
    item.total++;
    if (u.dono) item.dono = u;
    usuarios.set(u.empresa_uuid, item);
  }
  return empresas
    .map((e) => {
      const u = usuarios.get(e.uuid);
      const email = u?.dono
        ? cripto.decifrar(u.dono.email, { tabela: 'usuarios', coluna: 'email', id: u.dono.id })
        : null;
      return {
        uuid: e.uuid,
        nome: e.nome ?? '',
        email: email ? mascarar(email) : '-',
        origem: e.origem ?? 'manual',
        plano: e.plano ?? null,
        acessoAte: e.acesso_ate ?? null,
        estado: estadoDe(e, agora),
        confirmada: !(u?.dono?.convite_pendente === true),
        usuarios: u?.total ?? 0,
        clientes: clientes.get(e.uuid) ?? 0,
        criadaEm: e.created_at ?? null,
      };
    })
    .filter((c) => !testes || c.estado === 'teste')
    .filter((c) => !expiradas || c.estado === 'expirada')
    .filter((c) => !naoConfirmadas || (c.origem === 'cadastro' && !c.confirmada))
    .sort((a, b) => String(a.criadaEm).localeCompare(String(b.criadaEm)));
}

/**
 * Apaga cadastros pelo site NUNCA confirmados: Administradora com origem 'cadastro', em teste sem prazo começado, sem
 * clientes, com todos os usuários pendentes e o último link (ou a criação) há mais de `dias` dias (mínimo 8: o link vale
 * 7). Os usuários saem junto (on delete cascade). Sem --aplicar só lista.
 */
export async function limparCadastros({ supabase, dias = 30, aplicar = false, lote = 200, agora = new Date() }) {
  if (!Number.isInteger(dias) || dias < DIAS_MINIMOS_LIMPEZA) {
    throw new Error(`--dias precisa ser um inteiro de pelo menos ${DIAS_MINIMOS_LIMPEZA} (o link vale 7 dias)`);
  }
  const limite = agora.getTime() - dias * DIA_MS;
  const candidatas = new Map();
  const comClientes = new Set();
  const cols = 'id, uuid, nome, destinataria, empresaPai_uuid, origem, plano, acesso_ate, created_at';
  for await (const e of linhasDe(supabase, 'empresas', lote, cols)) {
    if (e.empresaPai_uuid) comClientes.add(String(e.empresaPai_uuid));
    if (
      e.destinataria === true &&
      e.origem === 'cadastro' &&
      e.plano === 'teste' &&
      !e.acesso_ate &&
      new Date(e.created_at).getTime() < limite
    ) {
      candidatas.set(String(e.uuid), {
        uuid: e.uuid,
        nome: e.nome ?? '',
        criadaEm: e.created_at,
        ok: true,
        temDono: false,
      });
    }
  }
  for await (const u of linhasDe(
    supabase,
    'usuarios',
    lote,
    'id, empresa_uuid, dono, convite_pendente, convite_enviado_em'
  )) {
    const c = candidatas.get(String(u.empresa_uuid));
    if (!c) continue;
    if (u.dono) c.temDono = true;
    const envio = u.convite_enviado_em ? new Date(u.convite_enviado_em).getTime() : 0;
    if (u.convite_pendente !== true || envio >= limite) c.ok = false;
  }
  const apagar = [...candidatas.values()].filter((c) => c.ok && c.temDono && !comClientes.has(String(c.uuid)));
  const resultado = { candidatas: apagar.map(({ uuid, nome, criadaEm }) => ({ uuid, nome, criadaEm })), apagadas: 0 };
  if (!aplicar || !apagar.length) return resultado;
  for (const c of apagar) {
    const { data, error } = await supabase
      .from('empresas')
      .delete()
      .eq('uuid', c.uuid)
      .eq('origem', 'cadastro')
      .eq('destinataria', true)
      .is('acesso_ate', null)
      .select('uuid');
    if (error) throw new Error(`erro ao apagar ${c.uuid} (${error.code || 'sem código'})`);
    resultado.apagadas += data?.length ?? 0;
  }
  return resultado;
}

/* ------------------------------------------------------------------ */
/* dependencias (T1 fase 2)                                            */
/* ------------------------------------------------------------------ */

const STATUS_PENDENTES = ['aberto', 'em_andamento', 'aguardando_cliente'];
const ENDERECOS = ['endereco', 'grupo_endereco'];
const SERVICOS = ['servico', 'grupo_servico'];
const VIPS = ['vip', 'grupo_vip'];
/** Campos de cada tipo de chamado que usam objetos pedidos pelo iSendIt (os mesmos de server/regra-inventario.js). */
const CAMPOS_DEPENDENCIA = {
  regrafw: [
    ['objeto_origem', ENDERECOS],
    ['objeto_destino', [...ENDERECOS, ...VIPS]],
    ['porta', SERVICOS],
  ],
  addressGroup: [['membros', ENDERECOS]],
  grupoServico: [['membros', SERVICOS]],
};

/**
 * Backfill das dependências (018) dos chamados que já existiam: para cada chamado de regra ou de grupo ainda pendente
 * (aberto, em andamento ou aguardando o cliente), os nomes usados (decifrados) que estão no inventário da localidade
 * como objeto de um chamado ainda pendente viram linhas de tarefa_dependencias (as que faltam: idempotente). Devolve só
 * números de chamado e contagens; nomes nunca saem.
 */
export async function backfillDependencias({ supabase, cripto, aplicar = false, lote = 200 }) {
  const claro = (tabela, coluna, linha) =>
    ehCifrado(linha[coluna]) ? cripto.decifrar(linha[coluna], { tabela, coluna, id: linha.id }) : linha[coluna];

  const tarefas = new Map();
  const colsTasks =
    'id, numero, type, status, localidade, empresa_destino_uuid, objeto_origem, objeto_destino, porta, membros, nat_info';
  for await (const t of linhasDe(supabase, 'tasks', lote, colsTasks)) tarefas.set(Number(t.id), t);

  // Inventário: objetos de chamados ainda pendentes, por (empresa, localidade).
  const inventario = new Map();
  for await (const o of linhasDe(
    supabase,
    'objetos',
    lote,
    'id, empresa, localidade, categoria, nome, origem, tarefa_id'
  )) {
    if (o.origem !== 'tarefa' || o.tarefa_id == null) continue;
    const dona = tarefas.get(Number(o.tarefa_id));
    if (!dona || !STATUS_PENDENTES.includes(dona.status)) continue;
    const chave = `${o.empresa}|${o.localidade}`;
    if (!inventario.has(chave)) inventario.set(chave, []);
    inventario.get(chave).push({
      nome: claro('objetos', 'nome', o),
      categoria: o.categoria ?? 'endereco',
      tarefaId: Number(o.tarefa_id),
    });
  }

  const existentes = new Set();
  for await (const d of linhasDe(supabase, 'tarefa_dependencias', lote, 'id, tarefa_id, depende_de')) {
    existentes.add(`${d.tarefa_id}|${d.depende_de}`);
  }

  const resultado = { chamadosVerificados: 0, novas: [], gravadas: 0 };
  for (const t of tarefas.values()) {
    const campos = CAMPOS_DEPENDENCIA[t.type];
    if (!campos || !STATUS_PENDENTES.includes(t.status)) continue;
    resultado.chamadosVerificados++;
    const objetos = inventario.get(`${t.empresa_destino_uuid}|${t.localidade}`) ?? [];
    const alvos = new Set();
    for (const [coluna, categorias] of campos) {
      const nomes = new Set(separarLista(claro('tasks', coluna, t)));
      for (const o of objetos) {
        if (o.tarefaId !== Number(t.id) && categorias.includes(o.categoria) && nomes.has(o.nome)) alvos.add(o.tarefaId);
      }
    }
    // 023: o IP pool da regra é um nome só, em `nat_info`.
    const pool = t.type === 'regrafw' ? lerJsonDeNat(claro('tasks', 'nat_info', t))?.pool : null;
    for (const o of pool ? objetos : []) {
      if (o.categoria === 'ippool' && o.nome === pool) alvos.add(o.tarefaId);
    }
    for (const alvo of alvos) {
      if (existentes.has(`${t.id}|${alvo}`)) continue;
      existentes.add(`${t.id}|${alvo}`);
      resultado.novas.push({
        tarefaId: Number(t.id),
        tarefa: t.numero ?? null,
        dependeDe: tarefas.get(alvo)?.numero ?? null,
        dependeDeId: alvo,
      });
    }
  }
  if (!aplicar) return resultado;
  for (const n of resultado.novas) {
    const { error } = await supabase
      .from('tarefa_dependencias')
      .insert([{ tarefa_id: n.tarefaId, depende_de: n.dependeDeId }]);
    // 23505: alguém gravou a mesma dependência no meio (o servidor no ar): já está lá.
    if (error && error.code !== '23505')
      throw new Error(`erro ao gravar a dependência (${error.code || 'sem código'})`);
    if (!error) resultado.gravadas++;
  }
  return resultado;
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
    else if (a === '--nome-usuario') opcoes.nomeUsuario = resto[++i];
    else if (a === '--plano') opcoes.plano = resto[++i];
    else if (a === '--ate') opcoes.ate = resto[++i];
    else if (a === '--sem-limite') opcoes.semLimite = true;
    else if (a === '--testes') opcoes.testes = true;
    else if (a === '--expiradas') opcoes.expiradas = true;
    else if (a === '--nao-confirmadas') opcoes.naoConfirmadas = true;
    else if (a === '--dias') opcoes.dias = Number(resto[++i]);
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
    'migrar-usuarios',
    'liberar-conta',
    'desativar-mfa',
    'listar-contas',
    'limpar-cadastros',
    'dependencias',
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
    senha = await perguntarOculto(
      `Senha da Administradora (${SENHA_MIN} a ${SENHA_MAX} caracteres, com pelo menos um especial): `
    );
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
    case 'migrar-usuarios': {
      const r = await migrarUsuarios(ctx);
      console.log(
        `empresas: ${r.empresas}; já com proprietário (id = uuid): ${r.existentes}; ` +
          (opcoes.aplicar ? `migradas: ${r.migradas} de ${r.aMigrar}` : `a migrar: ${r.aMigrar} (prévia)`)
      );
      if (r.puladas.length) {
        console.log(`\nPuladas (${r.puladas.length}):`);
        for (const p of r.puladas) {
          const motivo = {
            sem_email: 'sem e-mail',
            sem_hash: 'sem email_hash: rode o backfill antes',
            sem_senha: 'sem senha',
          }[p.motivo];
          console.log(`  ${p.uuid} ${p.nome}: ${motivo ?? p.motivo}`);
        }
      }
      console.log(`\nEmpresas sem proprietário${opcoes.aplicar ? '' : ' (depois de aplicar)'}: ${r.semProprietario}`);
      if (!opcoes.aplicar) console.log('\nPrévia: nada foi gravado. Rode de novo com --aplicar.');
      if (opcoes.aplicar && r.semProprietario > 0) process.exit(1);
      break;
    }
    case 'liberar-conta': {
      const r = await liberarConta(ctx);
      const prazo = (p) => `${p.plano ?? 'sem plano'}, ${p.acessoAte ?? 'sem limite'}`;
      console.log(`${r.nome} (${r.uuid})`);
      console.log(`  antes:  ${prazo(r.antes)} (${r.antes.estado})`);
      console.log(`  depois: ${prazo(r.depois)}`);
      console.log(
        r.aplicado
          ? '\nConta liberada: vale na próxima requisição.'
          : '\nPrévia: nada foi gravado. Rode de novo com --aplicar.'
      );
      break;
    }
    case 'desativar-mfa': {
      const r = await desativarMfa(ctx);
      console.log(`${r.nome || 'sem nome'} (${r.id})${r.dono ? ', proprietário' : ''}`);
      console.log(`  ativa desde ${r.ativaDesde}`);
      console.log(
        r.aplicado
          ? '\nVerificação em duas etapas desligada. As sessões da pessoa caíram; ela entra só com a senha.'
          : '\nPrévia: nada foi gravado. Rode de novo com --aplicar.'
      );
      if (r.aplicado && !r.eventoGravado) console.log('Aviso: o evento não entrou na atividade recente.');
      break;
    }
    case 'listar-contas': {
      const lista = await listarContas(ctx);
      for (const c of lista) {
        console.log(
          `${c.uuid}  ${c.nome}  ${c.email}  origem=${c.origem}  plano=${c.plano ?? '-'}  ate=${c.acessoAte ?? 'sem limite'}  ` +
            `estado=${c.estado}${c.confirmada ? '' : ' (não confirmada)'}  usuarios=${c.usuarios}  clientes=${c.clientes}  criada=${c.criadaEm}`
        );
      }
      console.log(`\n${lista.length} administradora(s).`);
      break;
    }
    case 'limpar-cadastros': {
      const r = await limparCadastros({ ...ctx, dias: opcoes.dias ?? 30 });
      for (const c of r.candidatas) console.log(`${c.uuid}  ${c.nome}  criada=${c.criadaEm}`);
      console.log(
        opcoes.aplicar
          ? `\n${r.apagadas} cadastro(s) apagado(s).`
          : `\n${r.candidatas.length} cadastro(s) seriam apagados. Prévia: rode com --aplicar.`
      );
      break;
    }
    case 'dependencias': {
      const r = await backfillDependencias(ctx);
      for (const n of r.novas) {
        console.log(
          `chamado ${n.tarefa ? `#${n.tarefa}` : `id=${n.tarefaId}`} depende de ${n.dependeDe ? `#${n.dependeDe}` : `id=${n.dependeDeId}`}`
        );
      }
      console.log(
        `
${r.chamadosVerificados} chamado(s) de regra ou grupo pendentes verificados; ${r.novas.length} dependência(s) faltando` +
          (opcoes.aplicar ? `; ${r.gravadas} gravada(s).` : '. Prévia: nada foi gravado. Rode de novo com --aplicar.')
      );
      break;
    }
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
