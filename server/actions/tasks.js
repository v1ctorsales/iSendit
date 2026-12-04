import { z } from 'zod';
import { exigirLocalidade } from '../acesso.js';
import { decifrarLinha, decifrarLinhas, paraGravar } from '../campos-cifrados.js';
import { indiceObjeto } from '../cripto.js';
import { HttpError } from '../http.js';
import { enviarEmail, escapeHtml } from '../mailer.js';
import { cidrToMask } from '../net.js';
import { buildObjetoScript, buildPolicyScript, cleanAlias, escapeFortiValue, separarLista } from '../fortios/script.js';
import { emSegundoPlano } from '../segundo-plano.js';
import { bloco, idiomaValido, m } from '../i18n.js';
import { falhaNoBanco, supabase } from '../supabase.js';
import { chave, CONTROLE, STATUS, taskId, texto, textoOpcional } from '../validar.js';

/* ------------------------------------------------------------------ */
/* Colunas e limites                                                   */
/* ------------------------------------------------------------------ */

const LIMITE_PADRAO = 20;
const LIMITE_MAXIMO = 50;

/** Só o que a lista mostra (nunca o script). */
const COLUNAS_LISTA = {
  pai: 'id, created_at, type, nome, localidade, status, empresa_origem',
  filha: 'id, created_at, type, nome, localidade, status',
};

/**
 * Campos do detalhe. A Filha não recebe o script (como antes). As colunas de CAMPOS.tasks vêm cifradas e passam por
 * `decifrarLinha` (a `mascara` volta como número; `mascara_cifrada` não aparece na resposta).
 */
const COLUNAS_DETALHE_COMUNS =
  'id, created_at, status, type, nome, descricao, observacao, localidade, empresa_origem, empresa_destino, ' +
  'porta, nat, acao, interface_origem, interface_destino, objeto_origem, objeto_destino, user, grupo, ' +
  'ip, mascara, mascara_cifrada, fqdn, membros';
const COLUNAS_DETALHE = {
  pai: `${COLUNAS_DETALHE_COMUNS}, script, script_formato`,
  filha: COLUNAS_DETALHE_COMUNS,
};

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

const CONTAGEM_VAZIA = () => ({ aberto: 0, em_andamento: 0, concluido: 0, cancelado: 0, total: 0 });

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
  todasEmOrdem([filhaEPai(sessao), exigirLocalidade(sessao, localidade), ...extras]);

/**
 * E-mail para a Pai, depois da resposta (B11). Nunca rejeita: a tarefa já existe, então a falha
 * só vai para o log e o usuário não vê erro.
 */
function avisarPai({ to, subject, html, type }) {
  return emSegundoPlano(
    enviarEmail({ to, subject, html, tipo: 'nova_tarefa' }).catch((err) => {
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

/** Textos do e-mail para a Pai, no idioma salvo DA PAI (`empresas.idioma`; null = pt-BR), nunca no da Filha. */
const textosDoEmail = (pai) => bloco(idiomaValido(pai.idioma), 'email.tarefa');
const comTipo = (modelo, tipo) => modelo.replace('{tipo}', tipo);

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
/* Ações                                                               */
/* ------------------------------------------------------------------ */

export const tasksActions = {
  list: {
    papeis: ['pai', 'filha'],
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
        consulta = consulta.or(COLUNAS_BUSCA[sessao.papel].map((c) => `${c}.ilike.${padrao}`).join(','));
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
      const tasks = linhas.slice(0, limite);
      const nextCursor = linhas.length > limite ? codificarCursor(tasks.at(-1)) : null;
      // Sem tarefas = lista vazia, não 404 (B3).
      return { tasks, nextCursor, ...(counts ? { counts } : {}) };
    },
  },

  get: {
    papeis: ['pai', 'filha'],
    schema: z.object({ taskId }),
    run: async ({ input, sessao }) => {
      const { data, error } = await supabase
        .from('tasks')
        .select(COLUNAS_DETALHE[sessao.papel])
        .eq('id', input.taskId)
        .eq(colunaDona(sessao.papel), sessao.sub)
        .maybeSingle();
      if (error) throw falhaNoBanco('Erro ao buscar a tarefa', error);
      if (!data) throw new HttpError(404, 'tarefas.naoEncontrada', 'nao_encontrada');
      return { task: decifrarLinha('tasks', data) };
    },
  },

  createRegra: {
    papeis: ['filha'],
    schema: regraSchema,
    run: async ({ input, sessao, t }) => {
      const [{ filha, pai }] = await filhaEPaiComAcesso(sessao, input.localidade);
      const interfaceOrigem = cleanAlias(input.interfaceOrigem);
      const interfaceDestino = cleanAlias(input.interfaceDestino);
      const natBinary = input.nat === 'enable' ? 1 : 0;

      const script = buildPolicyScript({ ...input, interfaceOrigem, interfaceDestino });

      // O script é gerado do texto puro (server/fortios não muda); a linha é cifrada só para gravar.
      const linhaRegra = await paraGravar(supabase, 'tasks', {
        status: 'aberto',
        autor: filha.email,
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
      const { data: tarefa, error } = await supabase.from('tasks').insert([linhaRegra]).select('id').single();
      if (error) throw falhaNoBanco('Erro ao salvar a tarefa de regra', error);

      const e = textosDoEmail(pai);
      const c = e.campos;
      await avisarPai({
        type: 'createRegra',
        to: pai.email,
        subject: e.assuntoRegra,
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
      });

      return { message: t('tarefas.regraEnviada'), taskId: tarefa.id };
    },
  },

  createObjeto: {
    papeis: ['filha'],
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
      const [{ filha, pai }, , jaExiste] = await filhaEPaiComAcesso(sessao, localidade, duplicado());
      if (jaExiste) throw new HttpError(409, 'tarefas.objetoDuplicado', 'duplicado');

      const script = buildObjetoScript(input);

      const linhaObjeto = await paraGravar(supabase, 'tasks', {
        status: 'aberto',
        autor: filha.email,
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
      const { data: tarefa, error } = await supabase.from('tasks').insert([linhaObjeto]).select('id').single();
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
      const e = textosDoEmail(pai);
      const c = e.campos;
      await avisarPai({
        type: 'createObjeto',
        to: pai.email,
        subject: comTipo(e.assuntoObjeto, label),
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
      });

      return { message: t('tarefas.objetoEnviado'), taskId: tarefa.id };
    },
  },

  updateStatus: {
    papeis: ['pai'],
    schema: z.object({
      taskId,
      status: z.enum(STATUS, { error: m('validacao.statusInvalido') }),
    }),
    run: async ({ input, sessao, t }) => {
      const { data, error } = await supabase
        .from('tasks')
        .update({ status: input.status })
        .eq('id', input.taskId)
        .eq('empresa_destino_uuid', sessao.sub)
        .select('id, status');
      if (error) throw falhaNoBanco('Erro ao atualizar a tarefa', error);
      // De outra empresa ou inexistente: mesma resposta (S2).
      if (!data?.length) throw new HttpError(404, 'tarefas.naoEncontrada', 'nao_encontrada');

      // B14: cancelar tira do inventário o objeto que a tarefa tinha criado. Voltar de "cancelado"
      // para outro status NÃO recria o objeto (ele só volta com um novo import ou uma nova tarefa).
      if (input.status === 'cancelado') {
        const { error: erroObjetos } = await supabase
          .from('objetos')
          .delete()
          .eq('tarefa_id', input.taskId)
          .eq('empresa', sessao.sub)
          .eq('origem', 'tarefa');
        if (erroObjetos) throw falhaNoBanco('Erro ao remover o objeto da tarefa cancelada', erroObjetos);
      }

      return { message: t('tarefas.atualizada'), task: data[0] };
    },
  },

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
