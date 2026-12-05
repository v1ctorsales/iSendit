import { z } from 'zod';
import { exigirLocalidade } from '../acesso.js';
import { decifrarLinha, decifrarLinhas, paraGravar } from '../campos-cifrados.js';
import { indiceObjeto } from '../cripto.js';
import { HttpError } from '../http.js';
import { enviarEmails, escapeHtml } from '../mailer.js';
import { cidrToMask } from '../net.js';
import { buildObjetoScript, buildPolicyScript, cleanAlias, escapeFortiValue, separarLista } from '../fortios/script.js';
import { emSegundoPlano } from '../segundo-plano.js';
import { env } from '../env.js';
import { bloco, idiomaValido, m } from '../i18n.js';
import { falhaNoBanco, supabase } from '../supabase.js';
import { chave, CONTROLE, STATUS, taskId, texto, textoLivre, textoOpcional } from '../validar.js';

/* ------------------------------------------------------------------ */
/* Colunas e limites                                                   */
/* ------------------------------------------------------------------ */

const LIMITE_PADRAO = 20;
const LIMITE_MAXIMO = 50;

/**
 * Só o que a lista mostra (nunca o script). As colunas da conversa (`ultima_msg_*`, `lida_*_em`) só servem para calcular
 * `naoLida` e não vão para o front.
 */
const COLUNAS_LISTA = {
  pai: 'id, numero, created_at, type, nome, localidade, status, empresa_origem, ultima_msg_em, ultima_msg_papel, lida_pai_em',
  filha: 'id, numero, created_at, type, nome, localidade, status, ultima_msg_em, ultima_msg_papel, lida_filha_em',
};

/** Linha da lista → resposta: `naoLida` = a última mensagem é do OUTRO lado e chegou depois da última leitura minha. */
function linhaDaLista(papel, linha) {
  const { ultima_msg_em, ultima_msg_papel, lida_pai_em, lida_filha_em, ...resto } = linha;
  const lida = papel === 'pai' ? lida_pai_em : lida_filha_em;
  const naoLida =
    Boolean(ultima_msg_em) &&
    Boolean(ultima_msg_papel) &&
    ultima_msg_papel !== papel &&
    (!lida || new Date(ultima_msg_em).getTime() > new Date(lida).getTime());
  return { ...resto, naoLida };
}

/**
 * Campos do detalhe. O script vai para a Administradora (Admin e Analista) e, desde a 014, para o Admin do cliente; o
 * Analista do cliente não recebe (como antes). As colunas de CAMPOS.tasks vêm cifradas e passam por
 * `decifrarLinha` (a `mascara` volta como número; `mascara_cifrada` não aparece na resposta).
 */
const COLUNAS_DETALHE_COMUNS =
  'id, numero, created_at, status, type, nome, descricao, observacao, localidade, empresa_origem, empresa_destino, ' +
  'autor_nome, ' +
  'porta, nat, acao, interface_origem, interface_destino, objeto_origem, objeto_destino, user, grupo, ' +
  'ip, mascara, mascara_cifrada, fqdn, membros';
const COLUNAS_DETALHE_SCRIPT = `${COLUNAS_DETALHE_COMUNS}, script, script_formato`;

/** O usuário da sessão vê o script do chamado? Administradora: sempre; cliente: só o Admin. */
export const veScript = (sessao) => sessao.papel === 'pai' || sessao.perfil === 'admin';

const colunasDoDetalhe = (sessao) => (veScript(sessao) ? COLUNAS_DETALHE_SCRIPT : COLUNAS_DETALHE_COMUNS);

/** Colunas pesquisadas pela busca, por papel. */
const COLUNAS_BUSCA = {
  pai: ['nome', 'localidade', 'empresa_origem'],
  filha: ['nome', 'localidade'],
};

/** Coluna que liga a tarefa à empresa logada, por papel. */
const colunaDona = (papel) => (papel === 'pai' ? 'empresa_destino_uuid' : 'empresa_origem_uuid');

/**
 * Limites de nome do FortiOS (FortiOS 7.x, `config firewall policy` / `address` / `addrgrp`):
 * nome de policy até 35 caracteres; nome de address e de addrgrp até 79; comentário de address até 255
 * (o de policy aceita 1023; aqui o limite é 1000, como na fase 1).
 */
const MAX_NOME_POLICY = 35;
const MAX_NOME_OBJETO = 79;
const MAX_COMENTARIO_OBJETO = 255;

const TIPO_OBJETO_LABEL = { fqdn: 'FQDN', addressGroup: 'Address Group', ip: 'IP' };

/* ------------------------------------------------------------------ */
/* Paginação (keyset em created_at desc, id desc)                      */
/* ------------------------------------------------------------------ */

/** Cursor opaco: base64url de `created_at|id` da última tarefa da página. */
function codificarCursor({ created_at, id }) {
  return Buffer.from(`${created_at}|${id}`, 'utf8').toString('base64url');
}

const DATA_ISO = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}(:?\d{2})?)?$/;

function decodificarCursor(cursor) {
  const [criado, id, ...resto] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
  if (resto.length || !DATA_ISO.test(criado ?? '') || !/^\d{1,18}$/.test(id ?? '')) {
    throw new HttpError(400, 'validacao.cursorInvalido', 'validacao');
  }
  return { criado, id };
}

/** Valor entre aspas para os filtros `or(...)` do PostgREST (escapa `\` e `"`). */
const valorPostgrest = (s) => `"${String(s).replace(/[\\"]/g, (c) => `\\${c}`)}"`;

/** Escapa os curingas do LIKE (`%`, `_`) e a própria barra, para a busca ser literal. */
const escaparLike = (s) => String(s).replace(/[\\%_]/g, (c) => `\\${c}`);

const CONTAGEM_VAZIA = () => ({
  aberto: 0,
  em_andamento: 0,
  aguardando_cliente: 0,
  concluido: 0,
  cancelado: 0,
  total: 0,
});

/** Busca pelo número do chamado: `#123` ou só dígitos (até 9). */
const NUMERO_NA_BUSCA = /^#?(\d{1,9})$/;

async function contarPorStatus(sessao) {
  const { data, error } = await supabase.rpc('contar_tarefas', { p_empresa: sessao.sub, p_papel: sessao.papel });
  if (error) throw falhaNoBanco('Erro ao contar tarefas', error);
  const counts = CONTAGEM_VAZIA();
  for (const { status, total } of data ?? []) {
    const n = Number(total) || 0;
    if (status in counts && status !== 'total') counts[status] += n;
    counts.total += n;
  }
  return counts;
}

const listaSchema = z.object({
  status: z.enum(STATUS, { error: m('validacao.statusInvalido') }).nullish(),
  busca: z
    .string({ error: m('validacao.buscaTexto') })
    .trim()
    .max(100, m('validacao.buscaMax', { max: 100 }))
    .refine((v) => !CONTROLE.test(v), m('validacao.buscaLinha'))
    .nullish(),
  cursor: z
    .string({ error: m('validacao.cursorInvalido') })
    .max(200, m('validacao.cursorInvalido'))
    .nullish(),
  limite: z.coerce
    .number({ error: m('validacao.limiteInvalido') })
    .int(m('validacao.limiteInvalido'))
    .min(1, m('validacao.limiteInvalido'))
    .max(LIMITE_MAXIMO, m('validacao.limiteMax', { max: LIMITE_MAXIMO }))
    .nullish()
    .transform((v) => v ?? LIMITE_PADRAO),
});

/* ------------------------------------------------------------------ */
/* Criação de tarefas                                                  */
/* ------------------------------------------------------------------ */

/**
 * Filha logada e a Pai dela, numa consulta só e lidas do banco (o destino nunca vem do body: S4).
 * A Pai do token tem que ser a mesma do banco (se o vínculo mudou depois do login: 401, entre de novo).
 */
async function filhaEPai(sessao) {
  const ids = [sessao.sub, sessao.pai].filter(Boolean);
  const { data, error } = await supabase
    .from('empresas')
    .select('uuid, nome, email, empresaPai_uuid, idioma')
    .in('uuid', ids);
  if (error) throw falhaNoBanco('Erro ao obter as empresas da tarefa', error);

  // E-mails cifrados (empresas.email): `autor` da tarefa = e-mail da Filha; `to` do aviso = e-mail da Pai.
  const empresas = decifrarLinhas('empresas', data);
  const filha = empresas.find((e) => e.uuid === sessao.sub);
  if (!filha) throw new HttpError(404, 'empresa.naoEncontrada', 'nao_encontrada');
  if (!filha.empresaPai_uuid) {
    throw new HttpError(403, 'empresa.semPai', 'sem_pai');
  }
  if (filha.empresaPai_uuid !== sessao.pai) {
    throw new HttpError(401, 'empresa.dadosMudaram', 'sessao_invalida');
  }
  const pai = empresas.find((e) => e.uuid === filha.empresaPai_uuid);
  if (!pai) throw new HttpError(403, 'empresa.paiNaoEncontrada', 'sem_pai');

  return { filha, pai };
}

/**
 * E-mail (decifrado) do usuário logado: vai para `tasks.autor` (012: o e-mail de quem abriu, não o da empresa).
 */
async function emailDoUsuario(sessao) {
  const { data, error } = await supabase
    .from('usuarios')
    .select('id, email')
    .eq('id', sessao.usuario)
    .eq('empresa_uuid', sessao.sub)
    .maybeSingle();
  if (error) throw falhaNoBanco('Erro ao obter o usuário da tarefa', error);
  if (!data) throw new HttpError(401, 'http.sessaoInvalida', 'sessao_invalida');
  return decifrarLinha('usuarios', data).email;
}

/**
 * Roda as consultas em paralelo e, se alguma falhar, lança o erro na ORDEM da lista (não na ordem em que
 * chegaram): a resposta não depende de qual consulta terminou primeiro.
 */
async function todasEmOrdem(promessas) {
  const resultados = await Promise.allSettled(promessas);
  const falha = resultados.find((r) => r.status === 'rejected');
  if (falha) throw falha.reason;
  return resultados.map((r) => r.value);
}

/**
 * Antes de gravar qualquer coisa: a Filha e a Pai do banco (401/403 se a sessão não vale mais) e o acesso à
 * localidade (404 se ela não é desta Filha, a mesma resposta de "não existe").
 */
const filhaEPaiComAcesso = (sessao, localidade, ...extras) =>
  todasEmOrdem([filhaEPai(sessao), exigirLocalidade(sessao, localidade), emailDoUsuario(sessao), ...extras]);

/**
 * Usuários ATIVOS (convite aceito) de uma empresa com um aviso ligado (`email_tarefas` ou `email_mensagens`), menos
 * `exceto` (quem escreveu). Já decifrados (`email`), com o `idioma` de cada um.
 */
async function destinatarios(empresaUuid, aviso, exceto) {
  const { data, error } = await supabase
    .from('usuarios')
    .select('id, email, idioma')
    .eq('empresa_uuid', empresaUuid)
    .eq('convite_pendente', false)
    .eq(aviso, true);
  if (error) throw falhaNoBanco('Erro ao ler os destinatários do aviso', error);
  return decifrarLinhas('usuarios', data).filter((u) => u.id !== exceto && u.email);
}

/**
 * E-mail de chamado novo, depois da resposta (B11), para CADA usuário ativo da Administradora com o aviso de chamado
 * novo ligado (`usuarios.email_tarefas`, 012), no idioma de cada um, numa chamada de lote do Resend. `montar(idioma)`
 * devolve `{ subject, html }`. Nunca rejeita: a tarefa já existe, então a falha só vai para o log e o usuário não vê
 * erro.
 */
function avisarPai({ paiUuid, montar, type }) {
  const enviar = async () => {
    const lista = await destinatarios(paiUuid, 'email_tarefas');
    if (!lista.length) {
      // eslint-disable-next-line no-console
      console.log(`[tasks] ${type}: aviso de chamado novo não enviado (ninguém com o aviso ligado)`);
      return;
    }
    await enviarEmails(lista.map((u) => ({ to: u.email, ...montar(idiomaValido(u.idioma)), tipo: 'nova_tarefa' })));
  };
  return emSegundoPlano(
    enviar().catch((err) => {
      const status = err?.status ? `, status ${err.status}` : '';
      console.error(
        `[tasks] ${type}: tarefa gravada, mas o e-mail falhou (${err?.code || err?.name || 'erro'}${status})`
      );
    })
  );
}

const preScript = (script) =>
  `<pre style="padding: 15px; background-color: #282A36; color:#50FA7B; font-size: medium; font-family: Consolas, Monaco, 'Lucida Console', 'Liberation Mono', 'DejaVu Sans Mono', 'Bitstream Vera Sans Mono', 'Courier New', monospace;">${escapeHtml(
    script
  )}</pre>`;

const observacaoHtml = (obs, rotulo) =>
  obs && obs.trim() !== ''
    ? `
<hr />
<p><strong>${escapeHtml(rotulo)}</strong></p>
<p style="background-color: #f0f0f0; padding: 10px; white-space: pre-wrap;">${escapeHtml(obs)}</p>`
    : '';

const campo = (rotulo, valor) => `<p><strong>${escapeHtml(rotulo)}:</strong> "${escapeHtml(valor)}"</p>`;

/** Textos do e-mail de chamado novo, no idioma de cada destinatário (usuário da Administradora; null = pt-BR). */
const textosDoEmail = (idioma) => bloco(idiomaValido(idioma), 'email.tarefa');
const comTipo = (modelo, tipo) => modelo.replace('{tipo}', tipo);
/** Assunto do e-mail de chamado novo com o número no começo (`#12 [ISENDIT] …`). */
const comNumero = (assunto, numero) => (numero ? `#${numero} ${assunto}` : assunto);

/** Valor que vai para uma linha do script: sem quebra de linha nem caractere de controle (S8). */
const linha = (rotulo, opts) => texto(rotulo, { ...opts, linha: true });
const linhaOpcional = (rotulo, opts) => textoOpcional(rotulo, { ...opts, linha: true });

const regraSchema = z.object({
  nomeRegra: linha('nomeRegra', { max: MAX_NOME_POLICY }),
  porta: linha('porta', { max: 4000 }),
  interfaceOrigem: linha('interfaceOrigem', { max: 200 }),
  interfaceDestino: linha('interfaceDestino', { max: 200 }),
  objetoorigem: linha('objetoOrigem', { max: 4000 }),
  objetodestino: linha('objetoDestino', { max: 4000 }),
  objetouser: linhaOpcional('usuarios', { max: 4000 }),
  objetogrupo: linhaOpcional('grupos', { max: 4000 }),
  desc: linhaOpcional('descricao', { max: 1000 }),
  // A observação só vai para o e-mail e a tarefa (nunca para o script): aceita várias linhas.
  obs: textoOpcional('observacao', { max: 4000 }),
  action: z.enum(['accept', 'deny'], { error: m('validacao.acao') }),
  localidade: chave('localidade'),
  nat: z.enum(['enable', 'disable'], { error: m('validacao.nat') }).default('disable'),
});

const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;

const objetoSchema = z
  .object({
    formType: z.enum(['ip', 'fqdn', 'addressGroup'], { error: m('validacao.tipoObjeto') }),
    nomeObj: linha('nomeObjeto', { max: MAX_NOME_OBJETO }),
    ip: textoOpcional('ip', { max: 15 }),
    masc: textoOpcional('mascara', { max: 3 }),
    fqdn: linhaOpcional('fqdn', { max: 255 }),
    membros: linhaOpcional('membros', { max: 4000 }),
    desc: linhaOpcional('descricao', { max: MAX_COMENTARIO_OBJETO }),
    obs: textoOpcional('observacao', { max: 4000 }),
    localidade: chave('localidade'),
  })
  .superRefine((v, ctx) => {
    const erro = (path, message) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (v.formType === 'ip') {
      if (!IPV4.test(v.ip)) erro('ip', m('validacao.ip'));
      if (!/^\/(3[0-2]|[12]?\d)$/.test(v.masc)) erro('masc', m('validacao.mascara'));
    }
    if (v.formType === 'fqdn' && !v.fqdn) erro('fqdn', m('validacao.fqdn'));
    if (v.formType === 'addressGroup' && separarLista(v.membros).length === 0) {
      erro('membros', m('validacao.membros'));
    }
  });

/** `info` do objeto no inventário, no mesmo formato do import (B14: `set member a, b`, sem aspas extras). */
function infoDoObjeto({ formType, ip, masc, fqdn, membros }) {
  if (formType === 'ip') return `set subnet ${ip} ${cidrToMask(masc)}`;
  if (formType === 'fqdn') return `set fqdn "${escapeFortiValue(fqdn)}"`;
  return `set member ${separarLista(membros).join(', ')}`;
}

/* ------------------------------------------------------------------ */
/* Conversa do chamado (migration 011)                                 */
/* ------------------------------------------------------------------ */

const MAX_MENSAGEM = 4000;
const EVENTOS_POR_PAGINA = 100;
/** Mensagens por minuto por empresa (mesma ideia do limite de convites por hora). */
export const LIMITE_MENSAGENS_MINUTO = 30;
/** Intervalo mínimo entre dois avisos por e-mail de conversa do mesmo chamado para o mesmo lado. */
const INTERVALO_AVISO = '10 minutes';

/** Texto opcional de várias linhas: ausente, null ou só espaços = null. */
const textoLivreOpcional = (rotulo) =>
  z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
    textoLivre(rotulo, { max: MAX_MENSAGEM }).nullish()
  );

/** Erros das funções SQL do chamado: IS404 = não é desta empresa ou não existe; IS422 = regra violada. */
function erroDaTarefa(contexto, error) {
  if (error?.code === 'IS404') return new HttpError(404, 'tarefas.naoEncontrada', 'nao_encontrada');
  if (error?.code === 'IS422') return new HttpError(400, 'http.dadosInvalidos', 'validacao');
  return falhaNoBanco(contexto, error);
}

/** O chamado é da empresa logada (pela coluna do papel)? Senão 404, a mesma resposta de "não existe". */
async function exigirTarefa(sessao, id) {
  const { data, error } = await supabase
    .from('tasks')
    .select('id')
    .eq('id', id)
    .eq(colunaDona(sessao.papel), sessao.sub)
    .maybeSingle();
  if (error) throw falhaNoBanco('Erro ao buscar a tarefa', error);
  if (!data) throw new HttpError(404, 'tarefas.naoEncontrada', 'nao_encontrada');
}

/** Texto da conversa cifrado para gravar (null fica null). */
async function cifrarTexto(texto) {
  if (!texto) return null;
  return (await paraGravar(supabase, 'tarefa_mensagens', { texto })).texto;
}

/** No máximo 30 mensagens por minuto por empresa (contadas em tarefa_mensagens pelo autor). */
async function exigirLimiteMensagens(sessao, agora = Date.now()) {
  const desde = new Date(agora - 60 * 1000).toISOString();
  const { data, error } = await supabase
    .from('tarefa_mensagens')
    .select('id')
    .eq('autor_uuid', sessao.sub)
    .eq('tipo', 'mensagem')
    .gte('created_at', desde)
    .limit(LIMITE_MENSAGENS_MINUTO);
  if (error) throw falhaNoBanco('Erro ao contar as mensagens', error);
  if ((data?.length ?? 0) >= LIMITE_MENSAGENS_MINUTO) {
    throw new HttpError(429, 'tarefas.limiteMensagens', 'limite_mensagens', { max: LIMITE_MENSAGENS_MINUTO });
  }
}

/**
 * Evento do banco (texto cifrado) → resposta. Nunca devolve `autor_uuid` nem `autor_usuario`: `meu` (lado da bolha) é
 * por empresa e `meuUsuario` (fui eu) por usuário; `autorNome` é o nome gravado na hora (null = mostre a empresa).
 */
function eventoDaResposta(linha, sessao) {
  const e = decifrarLinha('tarefa_mensagens', linha);
  return {
    id: e.id,
    created_at: e.created_at,
    tipo: e.tipo,
    autorPapel: e.autor_papel,
    texto: e.texto ?? null,
    statusAnterior: e.status_anterior ?? null,
    statusNovo: e.status_novo ?? null,
    automatico: Boolean(e.automatico),
    meu: e.autor_papel === sessao.papel,
    autorNome: e.autor_nome ?? null,
    meuUsuario: Boolean(e.autor_usuario) && String(e.autor_usuario) === sessao.usuario,
  };
}

/** E-mail de conversa no idioma do destinatário. Nunca leva o texto da mensagem (ele é cifrado no banco). */
export function emailDeConversa(idioma, { motivo, tarefa, autor, status }) {
  const b = bloco(idioma, 'email.conversa');
  const chamado = tarefa.numero ? `#${tarefa.numero}` : '';
  const vars = {
    chamado,
    nome: tarefa.nome || '',
    empresa: autor || '',
    localidade: tarefa.localidade || '',
    status: b.status[status] ?? status ?? '',
  };
  const f = (modelo) => modelo.replace(/\{(\w+)\}/g, (inteiro, k) => (k in vars ? vars[k] : inteiro));
  const sufixo =
    { mensagem: 'Mensagem', comentario: 'Comentario', aguardando: 'Aguardando', statusCliente: 'StatusCliente' }[
      motivo
    ] ?? 'Mensagem';
  const assunto = f(b[`assunto${sufixo}`]);
  const link = `${env.BASE_URL}/tarefas?chamado=${encodeURIComponent(tarefa.id)}&aba=conversa`;
  return {
    subject: assunto,
    html: `
<div style="font-family: Arial, Helvetica, sans-serif; color: #1f1f1f; line-height: 1.5; max-width: 560px;">
  <h1 style="font-size: 20px; color: #7D33A3;">${escapeHtml(assunto)}</h1>
  <p>${escapeHtml(f(b[`intro${sufixo}`]))}</p>
  ${tarefa.localidade ? `<p>${escapeHtml(f(b.localidade))}</p>` : ''}
  <p style="margin: 24px 0;">
    <a href="${escapeHtml(link)}" style="background: #AD49E1; color: #ffffff; padding: 12px 20px; border-radius: 6px; text-decoration: none; font-weight: bold; display: inline-block;">${escapeHtml(b.botao)}</a>
  </p>
  <p style="color: #555;">${escapeHtml(b.privacidade)}</p>
  <p style="color: #555;">${escapeHtml(b.rodape)}</p>
</div>`,
  };
}

/**
 * Aviso por e-mail de conversa, depois da resposta e sem nunca falhar a requisição. Destinatários lidos do banco (nunca
 * do body): os usuários ATIVOS da empresa do outro lado com `email_mensagens` ligado, menos quem escreveu (012), um
 * e-mail por pessoa, no idioma de cada uma, numa chamada de lote do Resend. `reservar_aviso_tarefa` garante no máximo um
 * aviso a cada 10 minutos por chamado e lado (`forcar` na mudança para aguardando_cliente). Logs sem e-mail, sem texto e
 * sem dados de rede.
 */
function avisarConversa({ tarefaId, destino, motivo, status, forcar, acao, autorUsuario }) {
  const enviar = async () => {
    const { data: tarefa, error } = await supabase
      .from('tasks')
      .select(
        'id, numero, nome, localidade, empresa_origem, empresa_destino, empresa_origem_uuid, empresa_destino_uuid'
      )
      .eq('id', tarefaId)
      .maybeSingle();
    if (error) throw falhaNoBanco('Erro ao ler o chamado do aviso', error);
    const uuid = destino === 'pai' ? tarefa?.empresa_destino_uuid : tarefa?.empresa_origem_uuid;
    if (!uuid) return;

    const lista = await destinatarios(uuid, 'email_mensagens', autorUsuario);
    if (!lista.length) {
      // eslint-disable-next-line no-console
      console.log(`[tasks] ${acao}: aviso não enviado (preferência desligada)`);
      return;
    }

    const { data: pode, error: r } = await supabase.rpc('reservar_aviso_tarefa', {
      p_tarefa: tarefaId,
      p_destino: destino,
      p_intervalo: INTERVALO_AVISO,
      p_forcar: Boolean(forcar),
    });
    if (r) throw falhaNoBanco('Erro ao reservar o aviso', r);
    if (!pode) return;

    const autor = destino === 'pai' ? tarefa.empresa_origem : tarefa.empresa_destino;
    await enviarEmails(
      lista.map((u) => ({
        to: u.email,
        ...emailDeConversa(idiomaValido(u.idioma), { motivo, tarefa, autor, status }),
        tipo: 'conversa',
      }))
    );
  };
  return emSegundoPlano(
    enviar().catch((err) => {
      const st = err?.status ? `, status ${err.status}` : '';
      console.error(`[tasks] ${acao}: o aviso por e-mail falhou (${err?.code || err?.name || 'erro'}${st})`);
    })
  );
}

/** Aviso ao cliente quando a Administradora muda o status (aguardando_cliente força) ou comenta. */
async function avisarCliente({ data, evento, input, sessao }) {
  const paraAguardando = data?.mudou && input.status === 'aguardando_cliente';
  if (!paraAguardando && !evento?.texto) return;
  await avisarConversa({
    tarefaId: input.taskId,
    destino: 'filha',
    motivo: paraAguardando ? 'aguardando' : data.mudou ? 'comentario' : 'mensagem',
    status: input.status,
    forcar: paraAguardando,
    acao: 'updateStatus',
    autorUsuario: sessao.usuario,
  });
}

/* ------------------------------------------------------------------ */
/* Ações                                                               */
/* ------------------------------------------------------------------ */

export const tasksActions = {
  list: {
    papeis: ['pai', 'filha'],
    perfis: ['admin', 'analista'],
    schema: listaSchema,
    run: async ({ input, sessao }) => {
      const { status, busca, cursor, limite } = input;

      let consulta = supabase
        .from('tasks')
        .select(COLUNAS_LISTA[sessao.papel])
        .eq(colunaDona(sessao.papel), sessao.sub);

      if (status) consulta = consulta.eq('status', status);
      if (busca) {
        const padrao = valorPostgrest(`%${escaparLike(busca)}%`);
        const filtros = COLUNAS_BUSCA[sessao.papel].map((c) => `${c}.ilike.${padrao}`);
        const numero = busca.match(NUMERO_NA_BUSCA);
        if (numero) filtros.push(`numero.eq.${Number(numero[1])}`);
        consulta = consulta.or(filtros.join(','));
      }
      if (cursor) {
        const { criado, id } = decodificarCursor(cursor);
        const c = valorPostgrest(criado);
        consulta = consulta.or(`created_at.lt.${c},and(created_at.eq.${c},id.lt.${id})`);
      }

      const pagina = consulta
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(limite + 1);

      // Contagens só na primeira página, em paralelo com a página.
      const [{ data, error }, counts] = await Promise.all([pagina, cursor ? null : contarPorStatus(sessao)]);
      if (error) throw falhaNoBanco('Erro ao buscar tarefas', error);

      const linhas = data ?? [];
      const daPagina = linhas.slice(0, limite);
      const nextCursor = linhas.length > limite ? codificarCursor(daPagina.at(-1)) : null;
      const tasks = daPagina.map((l) => linhaDaLista(sessao.papel, l));
      // Sem tarefas = lista vazia, não 404 (B3).
      return { tasks, nextCursor, ...(counts ? { counts } : {}) };
    },
  },

  get: {
    papeis: ['pai', 'filha'],
    perfis: ['admin', 'analista'],
    schema: z.object({ taskId }),
    run: async ({ input, sessao }) => {
      const { data, error } = await supabase
        .from('tasks')
        .select(colunasDoDetalhe(sessao))
        .eq('id', input.taskId)
        .eq(colunaDona(sessao.papel), sessao.sub)
        .maybeSingle();
      if (error) throw falhaNoBanco('Erro ao buscar a tarefa', error);
      if (!data) throw new HttpError(404, 'tarefas.naoEncontrada', 'nao_encontrada');
      // `autorNome` (012): quem abriu o chamado (null nas tarefas antigas).
      const { autor_nome: autorNome, ...task } = decifrarLinha('tasks', data);
      return { task: { ...task, autorNome: autorNome ?? null } };
    },
  },

  createRegra: {
    papeis: ['filha'],
    perfis: ['admin', 'analista'],
    schema: regraSchema,
    run: async ({ input, sessao, t }) => {
      const [{ filha, pai }, , autorEmail] = await filhaEPaiComAcesso(sessao, input.localidade);
      const interfaceOrigem = cleanAlias(input.interfaceOrigem);
      const interfaceDestino = cleanAlias(input.interfaceDestino);
      const natBinary = input.nat === 'enable' ? 1 : 0;

      const script = buildPolicyScript({ ...input, interfaceOrigem, interfaceDestino });

      // O script é gerado do texto puro (server/fortios não muda); a linha é cifrada só para gravar.
      const linhaRegra = await paraGravar(supabase, 'tasks', {
        status: 'aberto',
        // Quem abriu (012): e-mail do usuário (cifrado), o id e o nome gravado na hora.
        autor: autorEmail,
        autor_usuario: sessao.usuario,
        autor_nome: sessao.nomeUsuario ?? null,
        nome: input.nomeRegra,
        descricao: input.desc,
        observacao: input.obs,
        type: 'regrafw',
        porta: input.porta,
        nat: natBinary,
        interface_origem: interfaceOrigem,
        interface_destino: interfaceDestino,
        objeto_origem: input.objetoorigem,
        objeto_destino: input.objetodestino,
        user: input.objetouser,
        grupo: input.objetogrupo,
        acao: input.action === 'accept' ? 1 : 0,
        localidade: input.localidade,
        empresa_origem: filha.nome,
        empresa_destino: pai.nome,
        empresa_origem_uuid: sessao.sub,
        empresa_destino_uuid: pai.uuid,
        script,
        script_formato: 'texto',
      });
      const { data: tarefa, error } = await supabase.from('tasks').insert([linhaRegra]).select('id, numero').single();
      if (error) throw falhaNoBanco('Erro ao salvar a tarefa de regra', error);

      await avisarPai({
        type: 'createRegra',
        paiUuid: pai.uuid,
        montar: (idioma) => {
          const e = textosDoEmail(idioma);
          const c = e.campos;
          return {
            subject: comNumero(e.assuntoRegra, tarefa.numero),
            html: `
        <h2>${escapeHtml(e.scriptRegra)}</h2>
        ${preScript(script)}
        ${escapeHtml(e.maisInfo)} <a href="https://www.isendit.com.br" target="_blank" rel="noopener">https://www.isendit.com.br</a><hr />
        <h2>${escapeHtml(e.detalhes)}</h2>
        ${campo(c.localidade, input.localidade)}
        ${campo(c.nomeRegra, input.nomeRegra)}
        ${campo(c.interfaceOrigem, interfaceOrigem)}
        ${campo(c.interfaceDestino, interfaceDestino)}
        ${campo(c.objetoOrigem, input.objetoorigem)}
        ${campo(c.grupos, input.objetogrupo)}
        ${campo(c.usuarios, input.objetouser)}
        ${campo(c.objetoDestino, input.objetodestino)}
        ${campo(c.acao, input.action === 'accept' ? e.aceitar : e.recusar)}
        ${campo(c.porta, input.porta)}
        ${campo(c.nat, natBinary === 1 ? e.natAtivado : e.natDesativado)}
        ${campo(c.descricao, input.desc)}
        ${observacaoHtml(input.obs, e.observacao)}
        <hr />
        <p>${escapeHtml(e.rodape)}</p>`,
          };
        },
      });

      return { message: t('tarefas.regraEnviada'), taskId: tarefa.id, numero: tarefa.numero ?? null };
    },
  },

  createObjeto: {
    papeis: ['filha'],
    perfis: ['admin', 'analista'],
    schema: objetoSchema,
    run: async ({ input, sessao, t }) => {
      const { formType, nomeObj, localidade } = input;
      const ehIp = formType === 'ip';

      // Empresas, acesso à localidade e duplicidade em paralelo. A duplicidade usa a Pai do token; filhaEPai
      // confere que é a mesma do banco (senão 401), então o resultado vale. O 404 de acesso vem antes do 409:
      // sem acesso, a Filha nunca descobre que o objeto existe numa localidade de outra Filha.
      // O nome do objeto é cifrado: a busca é pelo índice cego (`nome_hash`) e, para linhas legadas ainda sem hash,
      // pelo nome em texto puro.
      const duplicado = async () => {
        if (!sessao.pai) return false;
        const base = () =>
          supabase.from('objetos').select('id').eq('empresa', sessao.pai).eq('localidade', localidade).limit(1);
        const [porHash, legado] = await Promise.all([
          base().eq('nome_hash', indiceObjeto(sessao.pai, nomeObj)),
          base().eq('nome', nomeObj).is('nome_hash', null),
        ]);
        const error = porHash.error || legado.error;
        if (error) throw falhaNoBanco('Erro ao verificar objeto duplicado', error);
        return Boolean(porHash.data?.length || legado.data?.length);
      };
      const [{ filha, pai }, , autorEmail, jaExiste] = await filhaEPaiComAcesso(sessao, localidade, duplicado());
      if (jaExiste) throw new HttpError(409, 'tarefas.objetoDuplicado', 'duplicado');

      const script = buildObjetoScript(input);

      const linhaObjeto = await paraGravar(supabase, 'tasks', {
        status: 'aberto',
        autor: autorEmail,
        autor_usuario: sessao.usuario,
        autor_nome: sessao.nomeUsuario ?? null,
        nome: nomeObj,
        descricao: input.desc,
        ip: ehIp ? input.ip : '',
        // B9: a máscara só existe para IP (coluna smallint).
        mascara: ehIp ? Number(input.masc.replace('/', '')) : null,
        observacao: input.obs,
        type: formType,
        fqdn: formType === 'fqdn' ? input.fqdn : '',
        membros: formType === 'addressGroup' ? separarLista(input.membros).join(', ') : '',
        localidade,
        empresa_origem: filha.nome,
        empresa_destino: pai.nome,
        empresa_origem_uuid: sessao.sub,
        empresa_destino_uuid: pai.uuid,
        script,
        script_formato: 'texto',
      });
      const { data: tarefa, error } = await supabase.from('tasks').insert([linhaObjeto]).select('id, numero').single();
      if (error) throw falhaNoBanco('Erro ao salvar a tarefa de objeto', error);

      // O objeto entra no inventário já na abertura (para aparecer no autocomplete), marcado como
      // de tarefa (B14): o import o mantém enquanto a tarefa estiver aberta/em andamento, e cancelar
      // a tarefa o remove.
      const { error: erroObjeto } = await supabase.from('objetos').insert([
        await paraGravar(supabase, 'objetos', {
          nome: nomeObj,
          ...(formType === 'addressGroup' ? { tipo: 'origem/destino' } : {}),
          info: infoDoObjeto(input),
          localidade,
          empresa: pai.uuid,
          origem: 'tarefa',
          tarefa_id: tarefa.id,
        }),
      ]);
      if (erroObjeto) {
        console.error(
          `[tasks] createObjeto: tarefa gravada, mas o objeto não entrou no inventário (${erroObjeto.code})`
        );
      }

      const label = TIPO_OBJETO_LABEL[formType];
      await avisarPai({
        type: 'createObjeto',
        paiUuid: pai.uuid,
        montar: (idioma) => {
          const e = textosDoEmail(idioma);
          const c = e.campos;
          return {
            subject: comNumero(comTipo(e.assuntoObjeto, label), tarefa.numero),
            html: `
                    <h2>${escapeHtml(comTipo(e.scriptObjeto, label))}</h2>
                    ${preScript(script)}
                    <hr />
                    <h2>${escapeHtml(e.detalhes)}</h2>
                    ${observacaoHtml(input.obs, e.observacao)}
                    ${campo(c.localidade, localidade)}
                    ${campo(c.nomeObjeto, nomeObj)}
                    ${formType === 'fqdn' ? campo(c.fqdn, input.fqdn) : ''}
                    ${formType === 'addressGroup' ? campo(c.membros, separarLista(input.membros).join(', ')) : ''}
                    ${ehIp ? `${campo(c.ip, input.ip)}${campo(c.mascara, input.masc)}` : ''}
                    ${campo(c.descricao, input.desc)}
                    <hr />
                    <p>${escapeHtml(e.rodape)}</p>`,
          };
        },
      });

      return { message: t('tarefas.objetoEnviado'), taskId: tarefa.id, numero: tarefa.numero ?? null };
    },
  },

  /**
   * Muda o status (com comentário opcional). Administradora: Admin e Analista, todos os status. Cliente (014): só o
   * Admin, nos chamados que a empresa dele abriu, e nunca `aguardando_cliente` (422 `status_nao_permitido`).
   */
  updateStatus: {
    papeis: ['pai', 'filha'],
    perfis: { pai: ['admin', 'analista'], filha: ['admin'] },
    schema: z.object({
      taskId,
      status: z.enum(STATUS, { error: m('validacao.statusInvalido') }),
      comentario: textoLivreOpcional('comentario'),
    }),
    run: async ({ input, sessao, t }) => {
      const cliente = sessao.papel === 'filha';
      if (input.status === 'aguardando_cliente') {
        // O cliente não pede ação a si mesmo. Recusado antes de tocar no banco (a função SQL também recusa).
        if (cliente) throw new HttpError(422, 'tarefas.statusNaoPermitido', 'status_nao_permitido');
        // O cliente precisa saber o que fazer: o comentário é obrigatório ao pedir uma ação dele.
        if (!input.comentario) throw new HttpError(400, 'validacao.comentarioObrigatorio', 'validacao');
      }
      const textoCifrado = await cifrarTexto(input.comentario);
      // Uma transação: status, evento na linha do tempo e (cancelado) a remoção dos objetos criados pela tarefa (B14),
      // que estão no inventário da Administradora mesmo quando quem cancela é o cliente.
      // Voltar de "cancelado" para outro status NÃO recria o objeto (ele só volta com um novo import ou uma nova tarefa).
      const { data, error } = await supabase.rpc('mudar_status_chamado', {
        p_empresa: sessao.sub,
        p_papel: sessao.papel,
        p_tarefa: input.taskId,
        p_status: input.status,
        p_texto: textoCifrado,
        p_usuario: sessao.usuario,
        p_autor_nome: sessao.nomeUsuario ?? null,
      });
      // De outra empresa ou inexistente: mesma resposta (S2).
      if (error) throw erroDaTarefa('Erro ao atualizar a tarefa', error);

      const evento = data?.evento ? eventoDaResposta(data.evento, sessao) : null;
      if (cliente) {
        // Para a Administradora: mudou o status (ou comentou). Cancelar força o aviso: ela precisa saber antes de
        // aplicar o script.
        if (data?.mudou || evento?.texto) {
          await avisarConversa({
            tarefaId: input.taskId,
            destino: 'pai',
            motivo: data?.mudou ? 'statusCliente' : 'mensagem',
            status: input.status,
            forcar: Boolean(data?.mudou) && input.status === 'cancelado',
            acao: 'updateStatus',
            autorUsuario: sessao.usuario,
          });
        }
      } else {
        await avisarCliente({ data, evento, input, sessao });
      }

      return {
        message: t('tarefas.atualizada'),
        task: { id: input.taskId, status: data?.status ?? input.status },
        mudou: Boolean(data?.mudou),
        evento,
      };
    },
  },

  /** Linha do tempo do chamado: os 100 eventos mais recentes (antes de `antesDe`), em ordem crescente. */
  mensagens: {
    papeis: ['pai', 'filha'],
    perfis: ['admin', 'analista'],
    schema: z.object({
      taskId,
      antesDe: z.coerce
        .number({ error: m('validacao.eventoInvalido') })
        .int(m('validacao.eventoInvalido'))
        .positive(m('validacao.eventoInvalido'))
        .nullish(),
    }),
    run: async ({ input, sessao }) => {
      await exigirTarefa(sessao, input.taskId);
      let consulta = supabase
        .from('tarefa_mensagens')
        .select(
          'id, created_at, tipo, autor_papel, texto, status_anterior, status_novo, automatico, autor_usuario, autor_nome'
        )
        .eq('tarefa_id', input.taskId);
      if (input.antesDe) consulta = consulta.lt('id', input.antesDe);
      const { data, error } = await consulta.order('id', { ascending: false }).limit(EVENTOS_POR_PAGINA + 1);
      if (error) throw falhaNoBanco('Erro ao buscar a conversa', error);
      const linhas = data ?? [];
      const eventos = linhas
        .slice(0, EVENTOS_POR_PAGINA)
        .reverse()
        .map((l) => eventoDaResposta(l, sessao));
      return { eventos, maisAntigos: linhas.length > EVENTOS_POR_PAGINA };
    },
  },

  enviarMensagem: {
    papeis: ['pai', 'filha'],
    perfis: ['admin', 'analista'],
    schema: z.object({ taskId, texto: textoLivre('mensagem', { max: MAX_MENSAGEM }) }),
    run: async ({ input, sessao, t }) => {
      await exigirLimiteMensagens(sessao);
      const textoCifrado = await cifrarTexto(input.texto);
      const { data, error } = await supabase.rpc('enviar_mensagem_tarefa_usuario', {
        p_empresa: sessao.sub,
        p_papel: sessao.papel,
        p_tarefa: input.taskId,
        p_texto: textoCifrado,
        p_usuario: sessao.usuario,
        p_autor_nome: sessao.nomeUsuario ?? null,
      });
      if (error) throw erroDaTarefa('Erro ao enviar a mensagem', error);

      await avisarConversa({
        tarefaId: input.taskId,
        destino: sessao.papel === 'pai' ? 'filha' : 'pai',
        motivo: 'mensagem',
        forcar: false,
        acao: 'enviarMensagem',
        autorUsuario: sessao.usuario,
      });

      return {
        evento: eventoDaResposta(data.mensagem, sessao),
        status: data.status,
        statusMudou: Boolean(data.status_mudou),
        message: t('tarefas.mensagemEnviada'),
      };
    },
  },

  marcarLida: {
    papeis: ['pai', 'filha'],
    perfis: ['admin', 'analista'],
    schema: z.object({ taskId }),
    run: async ({ input, sessao }) => {
      const { error } = await supabase.rpc('marcar_conversa_lida', {
        p_empresa: sessao.sub,
        p_papel: sessao.papel,
        p_tarefa: input.taskId,
      });
      if (error) throw erroDaTarefa('Erro ao marcar a conversa como lida', error);
      return { ok: true };
    },
  },

  /** Só admin (perfis padrão): o Analista trabalha nos chamados, mas não os apaga. */
  delete: {
    papeis: ['pai'],
    schema: z.object({ taskId }),
    run: async ({ input, sessao, t }) => {
      const { data, error } = await supabase
        .from('tasks')
        .delete()
        .eq('id', input.taskId)
        .eq('empresa_destino_uuid', sessao.sub)
        .select('id');
      if (error) throw falhaNoBanco('Erro ao apagar a tarefa', error);
      if (!data?.length) throw new HttpError(404, 'tarefas.naoEncontrada', 'nao_encontrada');
      return { message: t('tarefas.apagada') };
    },
  },
};
