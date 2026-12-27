import { z } from 'zod';
import { exigirLocalidade } from '../acesso.js';
import { decifrarLinha, decifrarLinhas, paraGravar } from '../campos-cifrados.js';
import { HttpError } from '../http.js';
import { enviarEmails, escapeHtml } from '../mailer.js';
import { cidrToMask, normalizarMac, separarPortas } from '../net.js';
import {
  ehIpDeNat,
  infoDoPool,
  infoDoVip,
  INTERFACE_QUALQUER,
  ipParaNumero,
  lerJsonDeNat,
  natInfoDoChamado,
  PROTOCOLOS_VIP,
  quantidadeDePortas,
  TIPOS_IPPOOL,
} from '../fortios/nat.js';
import {
  MAX_FAIXAS_POR_PROTOCOLO,
  MAX_LINHAS_SERVICO,
  PROTOCOLOS_COM_PORTAS,
  portaDasLinhas,
  problemasDasLinhas,
  protocolosDasLinhas,
  resumoDasLinhas,
} from '../fortios/servico.js';
import {
  buildObjetoScript,
  buildPolicyScript,
  CHAVE_PORTRANGE,
  cleanAlias,
  escapeFortiValue,
  MARCADOR_REGEX,
  MAX_COMENTARIO_OBJETO,
  MAX_COMENTARIO_REGRA,
  separarLista,
} from '../fortios/script.js';
import { ehIpv4 } from '../fortios/redes.js';
import {
  buildVpnScript,
  DPDS,
  GRUPOS_DH,
  KEYLIFE,
  lerVpnInfo,
  NOME_VPN,
  PROPOSTA_GCM,
  propostaDaFase1,
  PROPOSTAS_VPN,
  regrasDaVpn,
  SELETORES,
  SERVICO_PADRAO,
  VERSOES_IKE,
} from '../fortios/vpn.js';
import { emSegundoPlano } from '../segundo-plano.js';
import { env } from '../env.js';
import { bloco, idiomaValido, m } from '../i18n.js';
import { falhaNoBanco, supabase } from '../supabase.js';
import {
  carregarInventario,
  carregarObjetos,
  conferirInterfaceDosVips,
  conferirInterfaceDoVipPedido,
  conferirMembros,
  conferirPerfisProxy,
  conferirRegra,
  conferirVpn,
  dependenciasCandidatas,
  dependenciasDos,
  dependentesDo,
  estaBloqueado,
  exigirNatDaRegra,
  exigirNatParaObjeto,
  exigirPerfisDisponiveis,
  lerModosDaLocalidade,
  espacoDoTipo,
  ESPACOS_DE_NOME,
  exigirInventarioAtual,
  exigirNomeLivre,
  situacaoDoNomeObjeto,
  situacaoDoNomeRegra,
  situacaoDoNomeVpn,
  VERIFICADORES_DE_NOME,
} from '../regra-inventario.js';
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
  pai:
    'id, numero, created_at, type, nome, localidade, status, empresa_origem, responsavel_usuario, habilitada, ' +
    'ultima_msg_em, ultima_msg_papel, lida_pai_em',
  filha:
    'id, numero, created_at, type, nome, localidade, status, responsavel_usuario, habilitada, ' +
    'ultima_msg_em, ultima_msg_papel, lida_filha_em',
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
 * `decifrarLinha` (a `mascara` volta como número; `mascara_cifrada` não aparece na resposta). `perfis` (T1) volta como
 * objeto (o JSON gravado) para todos que veem o chamado, `nat_info` (023) como `natInfo` e `vpn_info` (024) como `vpnInfo`.
 */
const COLUNAS_DETALHE_COMUNS =
  'id, numero, created_at, status, type, nome, descricao, observacao, localidade, empresa_origem, empresa_destino, ' +
  'autor_nome, responsavel_usuario, ' +
  'porta, nat, acao, interface_origem, interface_destino, objeto_origem, objeto_destino, user, grupo, ' +
  'ip, mascara, mascara_cifrada, fqdn, membros, protocolo, perfis, nat_info, vpn_info, log_trafego, habilitada';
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
 * nome de policy até 35 caracteres; nome de address e de addrgrp até 79. Comentário (auditoria, 020): o texto do
 * usuário até MAX_COMENTARIO_REGRA (1000) e MAX_COMENTARIO_OBJETO (235), de server/fortios/script.js, porque o marcador
 * ` | ISendIt#<nº>` (até 20) entra no mesmo `set comment` (FortiOS 7.4: policy 1023, objetos 255).
 */
const MAX_NOME_POLICY = 35;
const MAX_NOME_OBJETO = 79;

/** Tipos de objeto (`formType` = `tasks.type`). T0 fase 3: `mac`, `servico`, `grupoServico`; 023: `vip`, `ippool`. */
const TIPOS_OBJETO = ['ip', 'fqdn', 'mac', 'addressGroup', 'servico', 'grupoServico', 'vip', 'ippool'];
const TIPOS_NAT = ['vip', 'ippool'];

/**
 * Tipos de chamado de que outros podem depender: os de objeto e a VPN (o túnel entra no inventário na abertura). `vpn` não
 * está em TIPOS_OBJETO, que é a lista do createObjeto.
 */
const TIPOS_COM_DEPENDENTES = new Set([...TIPOS_OBJETO, 'vpn']);

/** Categoria do objeto no inventário da localidade (016), por tipo de chamado. */
const CATEGORIA_DO_TIPO = {
  ip: 'endereco',
  fqdn: 'endereco',
  mac: 'endereco',
  addressGroup: 'grupo_endereco',
  servico: 'servico',
  grupoServico: 'grupo_servico',
  vip: 'vip',
  ippool: 'ippool',
};

/** Limites da fase 3: MACs por objeto (o FortiOS aceita bem mais; acima disso, melhor um grupo) e faixas de destino. */
export const MAX_MACS = 50;
const PROTOCOLOS_SERVICO = ['TCP', 'UDP', 'SCTP', 'ICMP', 'IP'];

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
  meus: 0,
  semResponsavel: 0,
});

/** Filtro de responsável da lista (015): os meus (o usuário da sessão) ou os sem responsável. */
const FILTROS_RESPONSAVEL = ['meus', 'sem'];

/* ------------------------------------------------------------------ */
/* Responsável pelo chamado (015)                                      */
/* ------------------------------------------------------------------ */

const LADO_DO_PAPEL = { pai: 'administradora', filha: 'cliente' };

/**
 * `responsavel_usuario` das linhas → `responsavel: { id, nome, lado, voce } | null`, com UMA consulta a `usuarios` (por
 * `in`), sem N+1. O nome é o ATUAL do usuário (se ele mudar o nome, o campo acompanha). `lado`: de qual empresa ele é,
 * visto do chamado (a empresa da sessão é o lado do papel dela; a outra, o outro lado).
 */
async function comResponsaveis(sessao, linhas) {
  const ids = [
    ...new Set(
      linhas
        .map((l) => l.responsavel_usuario)
        .filter(Boolean)
        .map(String)
    ),
  ];
  let porId = new Map();
  if (ids.length) {
    const { data, error } = await supabase.from('usuarios').select('id, nome, empresa_uuid').in('id', ids);
    if (error) throw falhaNoBanco('Erro ao buscar os responsáveis', error);
    porId = new Map((data ?? []).map((u) => [String(u.id), u]));
  }
  const outro = sessao.papel === 'pai' ? 'cliente' : 'administradora';
  return linhas.map(({ responsavel_usuario: id, ...resto }) => {
    const u = id ? porId.get(String(id)) : null;
    const responsavel = u
      ? {
          id: u.id,
          nome: u.nome ?? null,
          lado: String(u.empresa_uuid) === String(sessao.sub) ? LADO_DO_PAPEL[sessao.papel] : outro,
          voce: String(u.id) === String(sessao.usuario),
        }
      : null;
    return { ...resto, responsavel };
  });
}

/** Contagens "meus" e "sem responsável" (015), em paralelo com as por status. */
async function contarResponsaveis(sessao) {
  const base = () =>
    supabase.from('tasks').select('id', { count: 'exact', head: true }).eq(colunaDona(sessao.papel), sessao.sub);
  const [meus, sem] = await Promise.all([
    base().eq('responsavel_usuario', sessao.usuario),
    base().is('responsavel_usuario', null),
  ]);
  if (meus.error || sem.error) throw falhaNoBanco('Erro ao contar os responsáveis', meus.error ?? sem.error);
  return { meus: meus.count ?? 0, semResponsavel: sem.count ?? 0 };
}

/** Busca pelo número do chamado: `#123` ou só dígitos (até 9). */
const NUMERO_NA_BUSCA = /^#?(\d{1,9})$/;

async function contarPorStatus(sessao) {
  const [{ data, error }, responsaveis] = await Promise.all([
    supabase.rpc('contar_tarefas', { p_empresa: sessao.sub, p_papel: sessao.papel }),
    contarResponsaveis(sessao),
  ]);
  if (error) throw falhaNoBanco('Erro ao contar tarefas', error);
  const counts = { ...CONTAGEM_VAZIA(), ...responsaveis };
  for (const { status, total } of data ?? []) {
    const n = Number(total) || 0;
    if (status in counts && status !== 'total') counts[status] += n;
    counts.total += n;
  }
  return counts;
}

const listaSchema = z.object({
  status: z.enum(STATUS, { error: m('validacao.statusInvalido') }).nullish(),
  responsavel: z.enum(FILTROS_RESPONSAVEL, { error: m('validacao.responsavelFiltro') }).nullish(),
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

/** Campos de cada tipo de objeto no e-mail de chamado novo (`c` = rótulos no idioma do destinatário). */
function camposDoObjetoNoEmail(input, c) {
  switch (input.formType) {
    case 'ip':
      return `${campo(c.ip, input.ip)}${campo(c.mascara, input.masc)}`;
    case 'fqdn':
      return campo(c.fqdn, input.fqdn);
    case 'mac':
      return campo(c.macs, input.macs);
    case 'addressGroup':
    case 'grupoServico':
      return campo(c.membros, input.membros);
    case 'servico':
      return [
        campo(c.protocolo, input.protocolo),
        // Ajuste da T0: as portas de todas as linhas, por protocolo, como no script (`TCP 2222 8443:1024-65535 · UDP 2222`).
        input.linhas?.length ? campo(c.portas, resumoDasLinhas(input.linhas)) : '',
        input.icmpTipo ? campo(c.icmpTipo, input.icmpTipo) : '',
        input.protocoloNumero ? campo(c.protocoloNumero, input.protocoloNumero) : '',
      ].join('');
    case 'vip': {
      const { vip } = input;
      return [
        campo(c.ipExterno, vip.extip),
        campo(c.ipInterno, vip.mappedip),
        campo(c.interfaceExterna, vip.extintf),
        ...(vip.portforward
          ? [
              campo(c.protocolo, vip.protocolo),
              campo(c.portaExterna, vip.extport),
              campo(c.portaInterna, vip.mappedport),
            ]
          : []),
      ].join('');
    }
    case 'ippool':
      return [
        campo(c.tipoPool, input.ippool.tipo),
        campo(c.ipInicial, input.ippool.inicio),
        campo(c.ipFinal, input.ippool.fim),
      ].join('');
    default:
      return '';
  }
}

/** Textos do e-mail de chamado novo, no idioma de cada destinatário (usuário da Administradora; null = pt-BR). */
const textosDoEmail = (idioma) => bloco(idiomaValido(idioma), 'email.tarefa');
const comTipo = (modelo, tipo) => modelo.replace('{tipo}', tipo);
/** Assunto do e-mail de chamado novo com o número no começo (`#12 [ISENDIT] …`). */
const comNumero = (assunto, numero) => (numero ? `#${numero} ${assunto}` : assunto);

/** Link do chamado no iSendIt (e-mails). */
const linkDoChamado = (id) => `${env.BASE_URL}/tarefas?chamado=${encodeURIComponent(id)}`;

/**
 * Frase de dependência pendente no e-mail (T1 fase 2), com o número do chamado como link e o nome do objeto (ou da VPN) em
 * negrito.
 * Cada pedaço do modelo é escapado; só o link e o negrito são HTML nosso.
 */
function fraseDeDependenciaHtml(e, dep, alvo) {
  const pecas = {
    chamado: `<a href="${escapeHtml(linkDoChamado(dep.id))}">${escapeHtml(dep.numero ? `#${dep.numero}` : '#')}</a>`,
    objeto: `<strong>${escapeHtml(dep.nome ?? '')}</strong>`,
    alvo: escapeHtml(alvo),
  };
  return (dep.type === 'vpn' ? e.dependeDeVpn : e.dependeDe)
    .split(/(\{\w+\})/)
    .map((p) => {
      const chave = p.match(/^\{(\w+)\}$/)?.[1];
      return chave && chave in pecas ? pecas[chave] : escapeHtml(p);
    })
    .join('');
}

/**
 * Bloco do script no e-mail de chamado novo. Bloqueado (depende de chamado ainda não concluído): SEM o script, com uma
 * frase por dependência e o link de cada chamado (3.2). O script fica no iSendIt até o desbloqueio. `alvo`: o que este
 * chamado cria ("esta regra", "este grupo"…). `nota`: frase depois do script.
 */
function scriptOuDependenciasNoEmail({ e, titulo, script, dependencias, alvo, nota }) {
  if (!dependencias?.length) {
    return [
      `<h2>${escapeHtml(titulo)}</h2>`,
      preScript(script),
      ...(nota ? [`<p><strong>${escapeHtml(nota)}</strong></p>`] : []),
    ].join('\n');
  }
  return [
    `<h2>${escapeHtml(e.bloqueadoTitulo)}</h2>`,
    ...dependencias.map((d) => `<p>${fraseDeDependenciaHtml(e, d, alvo)}</p>`),
    `<p>${escapeHtml(e.bloqueadoScript)}</p>`,
  ].join('\n');
}

/**
 * Grava o chamado pela criar_chamado (018): a linha (já cifrada), as dependências que o banco confirma, o objeto no
 * inventário (chamado de objeto; o túnel de um chamado de VPN entra sozinho) e a religação, numa transação. 23505 = o
 * objeto ou o túnel colidiu no inventário (outro pedido com o mesmo nome entrou junto): 409 nome_duplicado.
 */
async function gravarChamado({ pai, linha, dependeDe = [], objeto = null, contexto }) {
  const { data, error } = await supabase.rpc('criar_chamado', {
    p_empresa: pai.uuid,
    p_tarefa: linha,
    p_depende_de: dependeDe,
    p_objeto: objeto,
  });
  // 23505 no índice do número (tasks_destino_numero_key) não é nome duplicado: é erro interno (500), como os outros.
  if (error?.code === '23505' && !String(error.message ?? '').includes('numero')) {
    const mensagem = linha.type === 'vpn' ? 'tarefas.nomeVpnChamado' : 'tarefas.nomeObjetoDuplicado';
    throw new HttpError(409, mensagem, 'nome_duplicado', undefined, { motivo: 'chamado' });
  }
  if (error) throw erroDaTarefa(contexto, error);
  // Auditoria (020): o número do marcador no script é o reservado; o banco tem que gravar exatamente ele.
  if (linha.numero != null && data?.numero !== linha.numero) {
    // Vira 500 "Erro interno" no defineEndpoint (o log leva só esta frase, sem dados do chamado).
    throw new Error(`${contexto}: número gravado diferente do reservado`);
  }
  return {
    id: data.id,
    numero: data.numero ?? null,
    dependencias: data.dependencias ?? [],
    religadas: data.religadas ?? [],
  };
}

/**
 * Auditoria (020): reserva o número do chamado na Administradora ANTES do script (o marcador `ISendIt#<nº>` precisa dele).
 * Chamada só depois de toda validação, para um 400/409 não gastar número. Se o criar_chamado falhar depois, o número fica
 * sem chamado (buraco na sequência), como os de chamados apagados.
 */
async function reservarNumeroChamado(pai, contexto) {
  const { data, error } = await supabase.rpc('reservar_numero_chamado', { p_empresa: pai.uuid });
  if (error) throw erroDaTarefa(contexto, error);
  const numero = Number(data);
  if (!Number.isInteger(numero) || numero <= 0) {
    throw new Error(`${contexto}: reserva de número inválida`);
  }
  return numero;
}

/** Valor que vai para uma linha do script: sem quebra de linha nem caractere de controle (S8). */
const linha = (rotulo, opts) => texto(rotulo, { ...opts, linha: true });
const linhaOpcional = (rotulo, opts) => textoOpcional(rotulo, { ...opts, linha: true });

/**
 * Comentário que vai para o `set comment` (auditoria, 020): uma linha, sem `ISendIt#` (qualquer caixa: ninguém forja o
 * marcador) e com no máximo `max` caracteres DEPOIS do escape (`"` e `\` dobram no script: um texto todo de aspas
 * estouraria o limite do FortiOS). A mensagem de tamanho é a mesma de sempre.
 */
const comentarioDoScript = (max) =>
  linhaOpcional('descricao', { max })
    .refine((v) => !MARCADOR_REGEX.test(v), m('validacao.comentarioMarcador'))
    .refine((v) => escapeFortiValue(v).length <= max, m('validacao.max', { rotulo: 'descricao', max }));

/**
 * Perfis de segurança da regra (T1, opcional). Nomes até 200 (o FortiOS limita a 35/47 conforme o perfil; o que vale é
 * existir no inventário). Sem quebra de linha (vão para o script).
 * - `individual`: `inspecao` (flow padrão | proxy), `ssl` obrigatório e AO MENOS UM de av, web, dns, app, ips (só SSL não
 *   faz sentido: 400);
 * - `grupo`: só `grupo` (outras chaves são descartadas).
 * Normalizado: só as chaves escolhidas ficam no objeto (é o que vai para o script e, cifrado, para `tasks.perfis`).
 */
const MAX_NOME_PERFIL = 200;
const PERFIS_OPCIONAIS = ['av', 'web', 'dns', 'app', 'ips'];
const ROTULO_DO_PERFIL = { av: 'perfilAv', web: 'perfilWeb', dns: 'perfilDns', app: 'perfilApp', ips: 'perfilIps' };

const perfisIndividuaisSchema = z
  .object({
    tipo: z.literal('individual'),
    inspecao: z.enum(['flow', 'proxy'], { error: m('validacao.inspecao') }).default('flow'),
    ssl: linha('perfilSsl', { max: MAX_NOME_PERFIL }),
    ...Object.fromEntries(
      PERFIS_OPCIONAIS.map((chave) => [chave, linhaOpcional(ROTULO_DO_PERFIL[chave], { max: MAX_NOME_PERFIL })])
    ),
  })
  .superRefine((v, ctx) => {
    if (!PERFIS_OPCIONAIS.some((chave) => v[chave])) {
      ctx.addIssue({ code: 'custom', path: ['av'], message: m('validacao.perfilAlemDoSsl') });
    }
  })
  .transform((v) => ({
    tipo: 'individual',
    inspecao: v.inspecao,
    ssl: v.ssl,
    ...Object.fromEntries(PERFIS_OPCIONAIS.filter((chave) => v[chave]).map((chave) => [chave, v[chave]])),
  }));

const perfisGrupoSchema = z
  .object({ tipo: z.literal('grupo'), grupo: linha('profileGroup', { max: MAX_NOME_PERFIL }) })
  .transform((v) => ({ tipo: 'grupo', grupo: v.grupo }));

const perfisSchema = z
  .discriminatedUnion('tipo', [perfisIndividuaisSchema, perfisGrupoSchema], { error: m('validacao.perfisTipo') })
  .nullish()
  .transform((v) => v ?? null);

const regraSchema = z
  .object({
    nomeRegra: linha('nomeRegra', { max: MAX_NOME_POLICY }),
    porta: linha('porta', { max: 4000 }),
    interfaceOrigem: linha('interfaceOrigem', { max: 200 }),
    interfaceDestino: linha('interfaceDestino', { max: 200 }),
    objetoorigem: linha('objetoOrigem', { max: 4000 }),
    objetodestino: linha('objetoDestino', { max: 4000 }),
    objetouser: linhaOpcional('usuarios', { max: 4000 }),
    objetogrupo: linhaOpcional('grupos', { max: 4000 }),
    desc: comentarioDoScript(MAX_COMENTARIO_REGRA),
    // A observação só vai para o e-mail e a tarefa (nunca para o script): aceita várias linhas.
    obs: textoOpcional('observacao', { max: 4000 }),
    action: z.enum(['accept', 'deny'], { error: m('validacao.acao') }),
    localidade: chave('localidade'),
    nat: z.enum(['enable', 'disable'], { error: m('validacao.nat') }).default('disable'),
    // 023: IP pool do NAT (um nome só, nunca uma lista). Só com nat enable e accept.
    natPool: linhaOpcional('natPool', { max: MAX_NOME_OBJETO }),
    perfis: perfisSchema,
    // Log e status da regra: `logTodo` = registrar todas as sessões (`set logtraffic all`; padrão: só eventos de
    // segurança, `utm`); `habilitada` = `set status enable` (padrão) ou `disable` (regra pedida desabilitada).
    logTodo: z.boolean({ error: m('validacao.logTodo') }).default(false),
    habilitada: z.boolean({ error: m('validacao.habilitada') }).default(true),
  })
  .refine((v) => !v.natPool || (v.nat === 'enable' && v.action === 'accept'), {
    path: ['natPool'],
    error: m('validacao.natPool'),
  });

/** `tasks.perfis` decifrado (JSON) → objeto; vazio, null ou inválido = null. */
function lerPerfis(json) {
  if (!json) return null;
  try {
    const v = JSON.parse(json);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

/** NAT da regra no e-mail de chamado novo (023). */
function natNoEmail({ nat, natPool }, centralNat, e) {
  if (centralNat) return e.natCentral;
  if (nat !== 'enable') return e.natDesativado;
  return natPool ? e.natPool.replace('{pool}', () => natPool) : e.natInterface;
}

/** Perfis da regra no e-mail de chamado novo (T1), no idioma do destinatário. */
function perfisNoEmail(perfis, e) {
  const c = e.campos;
  if (!perfis) return campo(c.perfis, e.semPerfis);
  if (perfis.tipo === 'grupo') return campo(c.profileGroup, perfis.grupo);
  const rotulos = {
    ssl: c.perfilSsl,
    av: c.perfilAv,
    web: c.perfilWeb,
    dns: c.perfilDns,
    app: c.perfilApp,
    ips: c.perfilIps,
  };
  return [
    campo(c.perfis, e.perfisIndividuais),
    campo(c.inspecao, perfis.inspecao),
    ...Object.entries(rotulos)
      .filter(([chave]) => perfis[chave])
      .map(([chave, rotulo]) => campo(rotulo, perfis[chave])),
  ].join('');
}

const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;

/** Número de 0 a 255 (tipo ICMP, número do protocolo IP), como texto; números no JSON também valem. */
const numeroComoTexto = (rotulo) =>
  z.preprocess((v) => (typeof v === 'number' ? String(v) : v), linhaOpcional(rotulo, { max: 3 }));
const ehByte = (v) => /^\d{1,3}$/.test(v) && Number(v) <= 255;

/** Problemas de um pedido de VIP (023): `[campo, mensagem]`. */
function problemasDoVip(vip) {
  if (!vip) return [['extip', m('validacao.ipExterno')]];
  const problemas = [];
  if (!ehIpDeNat(vip.extip)) problemas.push(['extip', m('validacao.ipExterno')]);
  if (!ehIpDeNat(vip.mappedip)) problemas.push(['mappedip', m('validacao.ipInterno')]);
  if (!vip.portForward) return problemas;
  if (!PROTOCOLOS_VIP.includes(vip.protocolo)) problemas.push(['protocolo', m('validacao.protocoloVip')]);
  const externas = quantidadeDePortas(vip.extport);
  const internas = quantidadeDePortas(vip.mappedport);
  if (!externas) problemas.push(['extport', m('validacao.portaExterna')]);
  if (!internas) problemas.push(['mappedport', m('validacao.portaInterna')]);
  if (externas && internas && externas !== internas) problemas.push(['mappedport', m('validacao.portasQuantidade')]);
  return problemas;
}

/** Problemas de um pedido de IP pool (023): `[campo, mensagem]`. */
function problemasDoPool(pool) {
  if (!pool) return [['inicio', m('validacao.ipInicial')]];
  const problemas = [];
  if (!ehIpDeNat(pool.inicio)) problemas.push(['inicio', m('validacao.ipInicial')]);
  if (!ehIpDeNat(pool.fim)) problemas.push(['fim', m('validacao.ipFinal')]);
  if (!problemas.length && ipParaNumero(pool.fim) < ipParaNumero(pool.inicio)) {
    problemas.push(['fim', m('validacao.faixaInvertida')]);
  }
  return problemas;
}

const objetoSchema = z
  .object({
    formType: z.enum(TIPOS_OBJETO, { error: m('validacao.tipoObjeto') }),
    nomeObj: linha('nomeObjeto', { max: MAX_NOME_OBJETO }),
    ip: textoOpcional('ip', { max: 15 }),
    masc: textoOpcional('mascara', { max: 3 }),
    fqdn: linhaOpcional('fqdn', { max: 255 }),
    membros: linhaOpcional('membros', { max: 4000 }),
    // T0 fase 3: MAC ("aa:bb:..., AA-BB-..."), serviço (protocolo, portas de destino, porta de origem, tipo ICMP,
    // número do protocolo IP).
    macs: linhaOpcional('macs', { max: 4000 }),
    protocolo: z.enum(PROTOCOLOS_SERVICO, { error: m('validacao.protocolo') }).nullish(),
    portas: linhaOpcional('portas', { max: 400 }),
    portaOrigem: linhaOpcional('portaOrigem', { max: 11 }),
    // Ajuste da T0: serviço com vários protocolos, uma linha por protocolo/portas/origem. Sem `linhas`, o formato de
    // antes (`protocolo` TCP/UDP/SCTP + `portas` + `portaOrigem`) vira uma linha.
    linhas: z
      .array(
        z.object({
          protocolo: z.enum(PROTOCOLOS_COM_PORTAS, { error: m('validacao.protocolo') }),
          portas: linhaOpcional('portas', { max: 400 }),
          portaOrigem: linhaOpcional('portaOrigem', { max: 11 }),
        })
      )
      .max(MAX_LINHAS_SERVICO, { error: m('validacao.linhasMax', { max: MAX_LINHAS_SERVICO }) })
      .nullish(),
    icmpTipo: numeroComoTexto('icmpTipo'),
    protocoloNumero: numeroComoTexto('protocoloNumero'),
    // 023: VIP e IP pool, cada um com os campos dele (conferidos no superRefine só para o próprio tipo).
    vip: z
      .object({
        extip: linhaOpcional('ipExterno', { max: 15 }),
        mappedip: linhaOpcional('ipInterno', { max: 15 }),
        extintf: linhaOpcional('interfaceExterna', { max: 200 }),
        portForward: z.boolean({ error: m('validacao.portForward') }).default(false),
        protocolo: linhaOpcional('protocolo', { max: 4 }),
        extport: linhaOpcional('portaExterna', { max: 11 }),
        mappedport: linhaOpcional('portaInterna', { max: 11 }),
      })
      .nullish(),
    ippool: z
      .object({
        tipo: z.enum(TIPOS_IPPOOL, { error: m('validacao.tipoPool') }).default('overload'),
        inicio: linhaOpcional('ipInicial', { max: 15 }),
        fim: linhaOpcional('ipFinal', { max: 15 }),
      })
      .nullish(),
    desc: comentarioDoScript(MAX_COMENTARIO_OBJETO),
    obs: textoOpcional('observacao', { max: 4000 }),
    localidade: chave('localidade'),
  })
  .superRefine((v, ctx) => {
    const erro = (path, message) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (v.formType === 'ip') {
      if (!IPV4.test(v.ip)) erro('ip', m('validacao.ip'));
      if (!/^\/(3[0-2]|[12]?\d)$/.test(v.masc)) erro('masc', m('validacao.mascara'));
    }
    if (TIPOS_NAT.includes(v.formType)) {
      const problemas = v.formType === 'vip' ? problemasDoVip(v.vip) : problemasDoPool(v.ippool);
      for (const [campoNat, message] of problemas) {
        ctx.addIssue({ code: 'custom', path: [v.formType, campoNat], message });
      }
    }
    if (v.formType === 'fqdn' && !v.fqdn) erro('fqdn', m('validacao.fqdn'));
    if ((v.formType === 'addressGroup' || v.formType === 'grupoServico') && separarLista(v.membros).length === 0) {
      erro('membros', m('validacao.membros'));
    }
    if (v.formType === 'addressGroup' || v.formType === 'grupoServico') {
      // O FortiOS recusa um grupo dentro dele mesmo (o nome é comparado sem diferenciar maiúsculas, como a unicidade).
      const proprio = v.nomeObj.toLowerCase();
      if (separarLista(v.membros).some((n) => n.toLowerCase() === proprio))
        erro('membros', m('validacao.membroProprio'));
    }
    if (v.formType === 'mac') {
      const macs = separarLista(v.macs);
      const invalido = macs.find((mac) => !normalizarMac(mac));
      if (!macs.length) erro('macs', m('validacao.macsObrigatorio'));
      else if (invalido) erro('macs', m('validacao.mac', { valor: invalido.slice(0, 40) }));
      else if (new Set(macs.map(normalizarMac)).size > MAX_MACS)
        erro('macs', m('validacao.macsMax', { max: MAX_MACS }));
    }
    if (v.formType === 'servico') {
      const linhasServico = linhasDoPedido(v);
      if (!v.protocolo && !linhasServico) return erro('protocolo', m('validacao.protocolo'));
      if (linhasServico) {
        for (const p of problemasDasLinhas(linhasServico)) {
          const path = v.linhas?.length ? ['linhas', p.linha, p.campo] : [p.campo];
          const mensagem = {
            obrigatorio: () => m('validacao.portasObrigatorio'),
            invalida: () => m('validacao.portaInvalida', { valor: p.valor.slice(0, 20) }),
            origem: () => m('validacao.portaOrigem'),
            repetida: () => m('validacao.portaRepetida', { valor: p.valor.slice(0, 20), protocolo: p.protocolo }),
            max: () => m('validacao.portasMax', { max: MAX_FAIXAS_POR_PROTOCOLO, protocolo: p.protocolo }),
          }[p.motivo]();
          ctx.addIssue({ code: 'custom', path, message: mensagem });
        }
      }
      if (v.protocolo === 'ICMP' && v.icmpTipo && !ehByte(v.icmpTipo)) erro('icmpTipo', m('validacao.icmpTipo'));
      if (v.protocolo === 'IP' && !ehByte(v.protocoloNumero)) erro('protocoloNumero', m('validacao.protocoloNumero'));
    }
  })
  // Normalizado: o script, a tarefa e o inventário usam os mesmos valores. Campos de outro tipo ficam vazios.
  .transform((v) => {
    const servico = v.formType === 'servico';
    const linhasServico = servico ? linhasDoPedido(v) : null;
    const comPortas = Boolean(linhasServico);
    return {
      ...v,
      membros: ['addressGroup', 'grupoServico'].includes(v.formType)
        ? [...new Set(separarLista(v.membros))].join(', ')
        : '',
      macs: v.formType === 'mac' ? [...new Set(separarLista(v.macs).map(normalizarMac))].join(', ') : '',
      // Com portas: `protocolo` = os protocolos usados (`TCP`, `TCP/UDP`) e as linhas normalizadas (portas separadas por
      // espaço); `portas`/`portaOrigem` soltos não são mais usados.
      protocolo: comPortas ? protocolosDasLinhas(linhasServico) : servico ? v.protocolo : '',
      linhas: comPortas
        ? linhasServico.map((l) => ({
            protocolo: l.protocolo,
            portas: separarPortas(l.portas).join(' '),
            portaOrigem: String(l.portaOrigem ?? '').trim(),
          }))
        : null,
      portas: '',
      portaOrigem: '',
      icmpTipo: servico && v.protocolo === 'ICMP' ? v.icmpTipo : '',
      protocoloNumero: servico && v.protocolo === 'IP' ? v.protocoloNumero : '',
      // Sem port forward, protocolo e portas são descartados.
      vip:
        v.formType === 'vip'
          ? {
              extip: v.vip.extip,
              mappedip: v.vip.mappedip,
              extintf: cleanAlias(v.vip.extintf) || INTERFACE_QUALQUER,
              portforward: v.vip.portForward,
              protocolo: v.vip.portForward ? v.vip.protocolo : null,
              extport: v.vip.portForward ? v.vip.extport : null,
              mappedport: v.vip.portForward ? v.vip.mappedport : null,
            }
          : null,
      ippool: v.formType === 'ippool' ? v.ippool : null,
    };
  });

/**
 * Linhas TCP/UDP/SCTP do pedido de serviço: `linhas` (ajuste da T0) ou, no formato antigo, `protocolo` + `portas` +
 * `portaOrigem` como uma linha. ICMP e IP (ou nada): null.
 */
function linhasDoPedido(v) {
  if (v.protocolo === 'ICMP' || v.protocolo === 'IP') return null;
  if (v.linhas?.length) return v.linhas;
  if (CHAVE_PORTRANGE[v.protocolo]) return [{ protocolo: v.protocolo, portas: v.portas, portaOrigem: v.portaOrigem }];
  return null;
}

/**
 * `tasks.porta` de um pedido de serviço: as faixas (`destino[:origem]`, como no script; com vários protocolos,
 * `TCP 2222 · UDP 53`), o tipo ICMP (pode ser vazio) ou o número do protocolo IP.
 */
function portaDoServico(input) {
  if (input.linhas?.length) return portaDasLinhas(input.linhas);
  if (input.protocolo === 'ICMP') return input.icmpTipo;
  return input.protocoloNumero;
}

/**
 * `info` do objeto no inventário, no mesmo formato do import (B14: `set member a, b`, sem aspas extras; T0: MAC
 * `set macaddr "a" "b"` e o resumo curto do serviço, `TCP 8443 9000-9100`, `ICMP tipo 8`, `IP 47`).
 */
function infoDoObjeto(input) {
  const { formType, ip, masc, fqdn, membros, macs, protocolo } = input;
  if (formType === 'ip') return `set subnet ${ip} ${cidrToMask(masc)}`;
  // 023: JSON (server/fortios/nat.js); `objetos.list` devolve o texto legível.
  if (formType === 'vip') return infoDoVip(input.vip);
  if (formType === 'ippool') return infoDoPool(input.ippool);
  if (formType === 'fqdn') return `set fqdn "${escapeFortiValue(fqdn)}"`;
  if (formType === 'mac')
    return `set macaddr ${separarLista(macs)
      .map((mac) => `"${mac}"`)
      .join(' ')}`;
  if (formType === 'servico') {
    if (input.linhas?.length) return resumoDasLinhas(input.linhas);
    if (protocolo === 'ICMP') return input.icmpTipo ? `ICMP tipo ${input.icmpTipo}` : 'ICMP';
    return `IP ${input.protocoloNumero}`;
  }
  return `set member ${separarLista(membros).join(', ')}`;
}

/* ------------------------------------------------------------------ */
/* Pedido de VPN IPsec (T2)                                            */
/* ------------------------------------------------------------------ */

/** Lista "a, b" → nomes sem repetição. */
const nomesUnicos = (valor) => [...new Set(separarLista(valor))];

/** Lista obrigatória de nomes (redes): ao menos um. */
const listaDeNomes = (rotulo) =>
  linha(rotulo, { max: 4000 })
    .refine((v) => separarLista(v).length > 0, m('validacao.informe', { rotulo }))
    .transform(nomesUnicos);

/** Ausente ou null = o padrão. */
const comPadrao = (schema, padrao) => schema.nullish().transform((v) => v ?? padrao);
const opcao = (valores, chave, padrao = valores[0]) => comPadrao(z.enum(valores, { error: m(chave) }), padrao);

/** Número no JSON ou texto só com dígitos (como vem de um campo de formulário). */
const numeroInteiro = (schema) =>
  z.preprocess((v) => (typeof v === 'string' && /^\d{1,9}$/.test(v.trim()) ? Number(v) : v), schema);
const opcaoNumerica = (valores, chave) =>
  numeroInteiro(comPadrao(z.literal([...valores], { error: m(chave) }), valores[0]));

const mensagemKeylife = m('validacao.keylife', { min: KEYLIFE.min, max: KEYLIFE.max });
const keylife = (padrao) =>
  numeroInteiro(
    comPadrao(
      z
        .number({ error: mensagemKeylife })
        .int(mensagemKeylife)
        .min(KEYLIFE.min, mensagemKeylife)
        .max(KEYLIFE.max, mensagemKeylife),
      padrao
    )
  );

/** IPv4 unicast: fora de 0.0.0.0/8, 127.0.0.0/8 e de 224.0.0.0 em diante (multicast, reservados e broadcast). */
function ehPeerValido(ip) {
  const primeiro = Number(ip.split('.')[0]);
  return ehIpv4(ip) && primeiro !== 0 && primeiro !== 127 && primeiro < 224;
}

/**
 * Pedido de VPN. Não existe campo de chave pré-compartilhada: qualquer chave desconhecida do body (inclusive uma PSK mandada
 * à mão) é descartada aqui e não chega a banco, e-mail, resposta nem log.
 */
const vpnSchema = z
  .object({
    localidade: chave('localidade'),
    nome: linha('nomeVpn', { max: MAX_NOME_OBJETO }).refine((v) => NOME_VPN.test(v), m('validacao.nomeVpn')),
    desc: comentarioDoScript(MAX_COMENTARIO_OBJETO),
    obs: textoOpcional('observacao', { max: 4000 }),
    wan: linha('wan', { max: 200 }),
    redesLocais: listaDeNomes('redesLocais'),
    redesRemotas: listaDeNomes('redesRemotas'),
    peer: linha('peer', { max: 45 }).refine(ehPeerValido, m('validacao.peer')),
    ike: opcaoNumerica(VERSOES_IKE, 'validacao.ike'),
    fase1Proposta: opcao(PROPOSTAS_VPN, 'validacao.propostaVpn'),
    fase1Dh: opcaoNumerica(GRUPOS_DH, 'validacao.grupoDh'),
    fase1Keylife: keylife(KEYLIFE.fase1),
    fase2Proposta: opcao(PROPOSTAS_VPN, 'validacao.propostaVpn'),
    fase2Dh: opcaoNumerica(GRUPOS_DH, 'validacao.grupoDh'),
    fase2Keylife: keylife(KEYLIFE.fase2),
    pfs: comPadrao(z.boolean({ error: m('validacao.pfs') }), true),
    seletores: opcao(SELETORES, 'validacao.seletores'),
    dpd: opcao(DPDS, 'validacao.dpd'),
    gerarRegras: comPadrao(z.boolean({ error: m('validacao.gerarRegras') }), true),
    interfaceLocal: linhaOpcional('interfaceLocal', { max: 200 }).transform(cleanAlias),
    servicos: linhaOpcional('servicos', { max: 4000 }),
  })
  .superRefine((v, ctx) => {
    const erro = (campoVpn, message) => ctx.addIssue({ code: 'custom', path: [campoVpn], message });
    if (v.ike === 1) {
      for (const proposta of ['fase1Proposta', 'fase2Proposta']) {
        if (v[proposta] === PROPOSTA_GCM) erro(proposta, m('validacao.propostaGcm'));
      }
    }
    if (!v.gerarRegras) return;
    if (!v.interfaceLocal) erro('interfaceLocal', m('validacao.informe', { rotulo: 'interfaceLocal' }));
    if (v.interfaceLocal.toLowerCase() === INTERFACE_QUALQUER) {
      erro('interfaceLocal', m('validacao.interfaceLocalAny'));
    }
  })
  // Sem regras, interface local e serviços não são usados: descartados.
  .transform((v) => {
    const servicos = nomesUnicos(v.servicos);
    return {
      ...v,
      interfaceLocal: v.gerarRegras ? v.interfaceLocal : null,
      servicos: !v.gerarRegras ? [] : servicos.length ? servicos : [SERVICO_PADRAO],
    };
  });

/** Pedido conferido → o objeto de `tasks.vpn_info` (o script, o detalhe e o resumo do peer saem dele). */
const vpnInfoDoPedido = (input, { wan, cidrLocais, cidrRemotas }) => ({
  v: 1,
  wan,
  peer: input.peer,
  interfaceLocal: input.interfaceLocal,
  servicos: input.servicos,
  gerarRegras: input.gerarRegras,
  redesLocais: input.redesLocais,
  redesRemotas: input.redesRemotas,
  cidrLocais,
  cidrRemotas,
  ike: input.ike,
  dpd: input.dpd,
  seletores: input.seletores,
  fase1: { proposta: propostaDaFase1(input.fase1Proposta), dh: input.fase1Dh, keylife: input.fase1Keylife },
  fase2: {
    proposta: input.fase2Proposta,
    pfs: input.pfs,
    dh: input.pfs ? input.fase2Dh : null,
    keylife: input.fase2Keylife,
  },
});

/** Campos do pedido de VPN no e-mail de chamado novo. */
function camposDaVpnNoEmail(nome, info, e) {
  const c = e.campos;
  const { fase1, fase2, wan } = info;
  const daWan = [wan.interface, wan.zona, wan.ip].filter(Boolean).join(' · ');
  return [
    campo(c.nomeVpn, nome),
    campo(c.wan, daWan),
    campo(c.redesLocais, info.redesLocais.join(', ')),
    campo(c.peer, info.peer),
    campo(c.redesRemotas, info.redesRemotas.join(', ')),
    campo(c.ike, info.ike),
    campo(c.fase1, `${fase1.proposta} · DH ${fase1.dh} · ${fase1.keylife} s`),
    campo(c.fase2, `${fase2.proposta} · ${fase2.pfs ? `PFS DH ${fase2.dh}` : e.semPfs} · ${fase2.keylife} s`),
    campo(c.seletores, info.seletores === 'especificos' ? e.seletoresEspecificos : e.seletoresTodos),
    campo(c.dpd, info.dpd),
    campo(c.regrasVpn, info.gerarRegras ? regrasDaVpn(nome).join(', ') : e.semRegras),
    ...(info.gerarRegras
      ? [campo(c.interfaceLocal, info.interfaceLocal), campo(c.servicos, info.servicos.join(', '))]
      : []),
  ].join('');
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
    // 015: evento 'responsavel' (o nome gravado na hora; null = removeu o responsável; '' = usuário sem nome).
    responsavelNome: e.responsavel_nome ?? null,
    // T1 fase 2: evento 'dependencia' (cancelada | religada | desbloqueada; 021: cancelada_cascata) e o chamado
    // referido (o front monta a frase).
    evento: e.evento ?? null,
    dependencia: e.dependencia ?? null,
  };
}

/** Eventos de dependência: `{ id, numero, nome, type }` do chamado referido, numa consulta para a página. */
async function comChamadosReferidos(linhas) {
  const ids = [...new Set(linhas.map((l) => l.dependencia_tarefa_id).filter((id) => id != null))];
  if (!ids.length) return linhas;
  const { data, error } = await supabase.from('tasks').select('id, numero, nome, type').in('id', ids);
  if (error) throw falhaNoBanco('Erro ao ler os chamados referidos', error);
  const porId = new Map((data ?? []).map((t) => [Number(t.id), t]));
  return linhas.map(({ dependencia_tarefa_id: id, ...resto }) => {
    const t = id != null ? porId.get(Number(id)) : null;
    return {
      ...resto,
      dependencia: t ? { id: t.id, numero: t.numero ?? null, nome: t.nome ?? '', type: t.type } : null,
    };
  });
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
    {
      mensagem: 'Mensagem',
      comentario: 'Comentario',
      aguardando: 'Aguardando',
      statusCliente: 'StatusCliente',
    }[motivo] ?? 'Mensagem';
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

/** E-mail "Você é o responsável pelo chamado #N" (015), no idioma da pessoa. Sem conteúdo da conversa. */
export function emailDeResponsavel(idioma, { tarefa, quem }) {
  const b = bloco(idioma, 'email.responsavel');
  const vars = {
    chamado: tarefa.numero ? `#${tarefa.numero}` : '',
    nome: tarefa.nome || '',
    quem: quem || '',
    localidade: tarefa.localidade || '',
  };
  const f = (modelo) => modelo.replace(/\{(\w+)\}/g, (inteiro, k) => (k in vars ? vars[k] : inteiro));
  const assunto = f(b.assunto).replace(/\s+$/, '');
  const link = `${env.BASE_URL}/tarefas?chamado=${encodeURIComponent(tarefa.id)}`;
  const linhas = [f(b.intro), ...(tarefa.localidade ? [f(b.localidade)] : [])];
  return {
    subject: assunto,
    html: `
<div style="font-family: Arial, Helvetica, sans-serif; color: #1f1f1f; line-height: 1.5; max-width: 560px;">
  <h1 style="font-size: 20px; color: #7D33A3;">${escapeHtml(assunto)}</h1>
  ${linhas.map((l) => `<p>${escapeHtml(l)}</p>`).join('\n  ')}
  <p style="margin: 24px 0;">
    <a href="${escapeHtml(link)}" style="background: #AD49E1; color: #ffffff; padding: 12px 20px; border-radius: 6px; text-decoration: none; font-weight: bold; display: inline-block;">${escapeHtml(b.botao)}</a>
  </p>
  <p style="color: #555;">${escapeHtml(b.rodape)}</p>
</div>`,
    text: `${assunto}\n\n${linhas.join('\n')}\n\n${link}\n\n${b.rodape}\n`,
  };
}

/**
 * Avisa quem foi definido como responsável (menos quem se escolheu), se a pessoa está ativa e com o aviso de mensagens
 * ligado. Depois da resposta; falha só no log (sem endereço).
 */
function avisarResponsavel({ tarefaId, responsavelId, sessao }) {
  const enviar = async () => {
    const [{ data: u, error: e1 }, { data: tarefa, error: e2 }] = await Promise.all([
      supabase
        .from('usuarios')
        .select('id, email, idioma, convite_pendente, email_mensagens')
        .eq('id', responsavelId)
        .maybeSingle(),
      supabase.from('tasks').select('id, numero, nome, localidade').eq('id', tarefaId).maybeSingle(),
    ]);
    if (e1 || e2) throw falhaNoBanco('Erro ao ler o aviso de responsável', e1 ?? e2);
    if (!u || !tarefa || u.convite_pendente !== false) return;
    if (u.email_mensagens === false) {
      // eslint-disable-next-line no-console
      console.log('[tasks] setResponsavel: aviso não enviado (preferência desligada)');
      return;
    }
    const destino = decifrarLinha('usuarios', u);
    if (!destino.email) return;
    await enviarEmails([
      {
        to: destino.email,
        ...emailDeResponsavel(idiomaValido(destino.idioma), { tarefa, quem: sessao.nomeUsuario }),
        tipo: 'responsavel',
      },
    ]);
  };
  return emSegundoPlano(
    enviar().catch((err) => {
      const st = err?.status ? `, status ${err.status}` : '';
      console.error(`[tasks] setResponsavel: o aviso por e-mail falhou (${err?.code || err?.name || 'erro'}${st})`);
    })
  );
}

/** E-mail "Chamado #N liberado" (T1 fase 2), no idioma da pessoa. Sem o script (ele está no iSendIt). */
export function emailDeDesbloqueio(idioma, { tarefa }) {
  const b = bloco(idioma, 'email.desbloqueio');
  const vars = { chamado: tarefa.numero ? `#${tarefa.numero}` : '', nome: tarefa.nome || '' };
  const f = (modelo) => modelo.replace(/\{(\w+)\}/g, (inteiro, k) => (k in vars ? vars[k] : inteiro));
  const assunto = f(b.assunto);
  const link = linkDoChamado(tarefa.id);
  const linhas = [f(b.intro), b.script];
  return {
    subject: assunto,
    html: `
<div style="font-family: Arial, Helvetica, sans-serif; color: #1f1f1f; line-height: 1.5; max-width: 560px;">
  <h1 style="font-size: 20px; color: #7D33A3;">${escapeHtml(assunto)}</h1>
  ${linhas.map((l) => `<p>${escapeHtml(l)}</p>`).join('')}
  <p style="margin: 24px 0;">
    <a href="${escapeHtml(link)}" style="background: #AD49E1; color: #ffffff; padding: 12px 20px; border-radius: 6px; text-decoration: none; font-weight: bold; display: inline-block;">${escapeHtml(b.botao)}</a>
  </p>
  <p style="color: #555;">${escapeHtml(b.rodape)}</p>
</div>`,
    text: `${assunto}\n\n${linhas.join('\n')}\n\n${link}\n\n${b.rodape}\n`,
  };
}

/**
 * Avisa o desbloqueio de cada chamado (3.4), depois da resposta e sem nunca falhar a requisição. Com responsável: só ele
 * (ativo e com `email_mensagens`). Sem responsável: os usuários da Administradora com o aviso de chamado novo
 * (`email_tarefas`, a lista do e-mail de chamado novo). O limite por chamado da conversa vale (`reservar_aviso_tarefa`,
 * 10 min, do lado de quem recebe). Logs sem e-mail.
 */
function avisarDesbloqueio(desbloqueados) {
  const enviar = async () => {
    for (const tarefa of desbloqueados) {
      let lista = [];
      let destino = 'pai';
      if (tarefa.responsavel_usuario) {
        const { data: u, error } = await supabase
          .from('usuarios')
          .select('id, email, idioma, empresa_uuid, convite_pendente, email_mensagens')
          .eq('id', tarefa.responsavel_usuario)
          .maybeSingle();
        if (error) throw falhaNoBanco('Erro ao ler o responsável do aviso', error);
        if (u && u.convite_pendente === false && u.email_mensagens !== false) {
          lista = [decifrarLinha('usuarios', u)].filter((x) => x.email);
          destino = String(u.empresa_uuid) === String(tarefa.empresa_destino_uuid) ? 'pai' : 'filha';
        }
      } else if (tarefa.empresa_destino_uuid) {
        lista = await destinatarios(tarefa.empresa_destino_uuid, 'email_tarefas');
      }
      if (!lista.length) {
        // eslint-disable-next-line no-console
        console.log('[tasks] updateStatus: aviso de desbloqueio não enviado (preferência desligada)');
        continue;
      }
      const { data: pode, error: r } = await supabase.rpc('reservar_aviso_tarefa', {
        p_tarefa: tarefa.id,
        p_destino: destino,
        p_intervalo: INTERVALO_AVISO,
        p_forcar: false,
      });
      if (r) throw falhaNoBanco('Erro ao reservar o aviso', r);
      if (!pode) continue;
      await enviarEmails(
        lista.map((u) => ({
          to: u.email,
          ...emailDeDesbloqueio(idiomaValido(u.idioma), { tarefa }),
          tipo: 'desbloqueio',
        }))
      );
    }
  };
  return emSegundoPlano(
    enviar().catch((err) => {
      const st = err?.status ? `, status ${err.status}` : '';
      console.error(`[tasks] updateStatus: o aviso de desbloqueio falhou (${err?.code || err?.name || 'erro'}${st})`);
    })
  );
}

/**
 * E-mail "Chamado #N cancelado" (auditoria fase 2, 021), no idioma da pessoa: a frase do evento da conversa ("Cancelado
 * automaticamente porque o chamado #10 (objeto X)…") e o botão para o chamado. Sem o script.
 */
export function emailDeCancelamentoEmCascata(idioma, { tarefa, via }) {
  const b = bloco(idioma, 'email.cancelamentoCascata');
  const vars = {
    chamado: tarefa.numero ? `#${tarefa.numero}` : '',
    nome: tarefa.nome || '',
    via: via?.numero ? `#${via.numero}` : '',
    objeto: via?.nome || '',
  };
  const f = (modelo) => modelo.replace(/\{(\w+)\}/g, (inteiro, k) => (k in vars ? vars[k] : inteiro));
  const assunto = f(b.assunto).replace(/\s{2,}/g, ' ');
  const link = linkDoChamado(tarefa.id);
  const linhas = [f(via?.type === 'vpn' ? b.introVpn : b.intro), f(b.detalhe)];
  return {
    subject: assunto,
    html: `
<div style="font-family: Arial, Helvetica, sans-serif; color: #1f1f1f; line-height: 1.5; max-width: 560px;">
  <h1 style="font-size: 20px; color: #7D33A3;">${escapeHtml(assunto)}</h1>
  ${linhas.map((l) => `<p>${escapeHtml(l)}</p>`).join('')}
  <p style="margin: 24px 0;">
    <a href="${escapeHtml(link)}" style="background: #AD49E1; color: #ffffff; padding: 12px 20px; border-radius: 6px; text-decoration: none; font-weight: bold; display: inline-block;">${escapeHtml(b.botao)}</a>
  </p>
  <p style="color: #555;">${escapeHtml(b.rodape)}</p>
</div>`,
    text: `${assunto}\n\n${linhas.join('\n')}\n\n${link}\n\n${b.rodape}\n`,
  };
}

/** O responsável do chamado, se está ativo e com o aviso de mensagens ligado (decifrado), ou null. */
async function responsavelParaAviso(id) {
  const { data: u, error } = await supabase
    .from('usuarios')
    .select('id, email, idioma, convite_pendente, email_mensagens')
    .eq('id', id)
    .maybeSingle();
  if (error) throw falhaNoBanco('Erro ao ler o responsável do aviso', error);
  if (!u || u.convite_pendente !== false || u.email_mensagens === false) return null;
  const linha = decifrarLinha('usuarios', u);
  return linha.email ? linha : null;
}

/**
 * Quem recebe o aviso de um chamado cancelado em cascata: os usuários do cliente com o aviso de mensagens ligado (a
 * lista do aviso de conversa) + o responsável do chamado (de qualquer lado) ou, sem responsável, os usuários da
 * Administradora com o aviso de chamado novo (a lista do desbloqueio). Sem repetir endereço.
 */
async function destinatariosDoCancelamento(tarefa) {
  const [cliente, outros] = await Promise.all([
    tarefa.empresa_origem_uuid ? destinatarios(tarefa.empresa_origem_uuid, 'email_mensagens') : [],
    tarefa.responsavel_usuario
      ? responsavelParaAviso(tarefa.responsavel_usuario).then((u) => (u ? [u] : []))
      : tarefa.empresa_destino_uuid
        ? destinatarios(tarefa.empresa_destino_uuid, 'email_tarefas')
        : [],
  ]);
  const vistos = new Set();
  return [...cliente, ...outros].filter((u) => {
    const chaveEmail = String(u.email).trim().toLowerCase();
    if (vistos.has(chaveEmail)) return false;
    vistos.add(chaveEmail);
    return true;
  });
}

/** `Map(id → type)` dos chamados: a frase do e-mail diz "objeto X" ou "VPN X" (a função SQL não devolve o tipo do `via`). */
async function tiposDosChamados(ids) {
  const unicos = [...new Set(ids.filter((id) => id != null).map(Number))];
  if (!unicos.length) return new Map();
  const { data, error } = await supabase.from('tasks').select('id, type').in('id', unicos);
  if (error) throw falhaNoBanco('Erro ao ler os chamados do cancelamento', error);
  return new Map((data ?? []).map((t) => [Number(t.id), t.type]));
}

/**
 * Avisa cada chamado cancelado em cascata (021), depois da resposta e sem nunca falhar a requisição. Cancelamento é
 * forçado: não passa pelo limite de 10 min da conversa. Logs sem e-mail nem nome.
 */
function avisarCancelamentoEmCascata(cancelados) {
  const enviar = async () => {
    const tipos = await tiposDosChamados(cancelados.map((c) => c.via));
    const mensagens = [];
    for (const c of cancelados) {
      const lista = await destinatariosDoCancelamento(c);
      if (!lista.length) {
        // eslint-disable-next-line no-console
        console.log('[tasks] updateStatus: aviso de cancelamento em cascata não enviado (ninguém com o aviso ligado)');
        continue;
      }
      const tarefa = { id: c.id, numero: c.numero, nome: c.nome };
      const via = { numero: c.via_numero, nome: c.via_nome, type: tipos.get(Number(c.via)) };
      for (const u of lista) {
        mensagens.push({
          to: u.email,
          ...emailDeCancelamentoEmCascata(idiomaValido(u.idioma), { tarefa, via }),
          tipo: 'cancelamento_cascata',
        });
      }
    }
    if (mensagens.length) await enviarEmails(mensagens);
  };
  return emSegundoPlano(
    enviar().catch((err) => {
      const st = err?.status ? `, status ${err.status}` : '';
      console.error(
        `[tasks] updateStatus: o aviso de cancelamento em cascata falhou (${err?.code || err?.name || 'erro'}${st})`
      );
    })
  );
}

/**
 * Quem seria cancelado junto com o chamado `id` (021, `dependentes_em_cascata`): `[{ id, numero, nome, type }]`, a
 * mesma lista que o cancelamento usa. Só chamados de objeto e de VPN têm dependentes (TIPOS_COM_DEPENDENTES).
 */
async function cascataDo(id) {
  const { data, error } = await supabase.rpc('dependentes_em_cascata', { p_tarefa: id });
  if (error) throw falhaNoBanco('Erro ao ler a cascata do chamado', error);
  return decifrarLinhas('tasks', data ?? []).map((t) => ({
    id: t.id,
    numero: t.numero ?? null,
    nome: t.nome ?? '',
    type: t.type,
  }));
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
      if (input.responsavel === 'meus') consulta = consulta.eq('responsavel_usuario', sessao.usuario);
      if (input.responsavel === 'sem') consulta = consulta.is('responsavel_usuario', null);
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
      // T1 fase 2: `bloqueado` (cadeado na lista) com duas consultas para a página inteira, sem N+1.
      const [comResponsavel, dependencias] = await Promise.all([
        comResponsaveis(
          sessao,
          daPagina.map((l) => linhaDaLista(sessao.papel, l))
        ),
        dependenciasDos(daPagina.map((l) => l.id)),
      ]);
      const tasks = comResponsavel.map((tk) => ({
        ...tk,
        bloqueado: estaBloqueado(dependencias.get(Number(tk.id))),
      }));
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
      // `autorNome` (012): quem abriu o chamado (null nas tarefas antigas). `responsavel` (015).
      const {
        autor_nome: autorNome,
        perfis,
        nat_info: natInfo,
        vpn_info: vpnInfo,
        script,
        script_formato: scriptFormato,
        ...task
      } = decifrarLinha('tasks', data);
      // T1 fase 2: dependências (e, num chamado de objeto ou de VPN, quem espera por ele) para todos que veem o chamado.
      // 021: `cascata` = quem seria cancelado junto (o diálogo de cancelar mostra), só em chamado ainda em aberto.
      const temDependentes = TIPOS_COM_DEPENDENTES.has(task.type);
      const temCascata = temDependentes && !['concluido', 'cancelado'].includes(task.status);
      const [[comResponsavel], dependencias, dependentes, cascata] = await Promise.all([
        comResponsaveis(sessao, [task]),
        dependenciasDos([task.id]).then((mapa) => mapa.get(Number(task.id)) ?? []),
        temDependentes ? dependentesDo(task.id) : [],
        temCascata ? cascataDo(task.id) : [],
      ]);
      const bloqueado = estaBloqueado(dependencias);
      return {
        task: {
          ...comResponsavel,
          perfis: lerPerfis(perfis),
          natInfo: lerJsonDeNat(natInfo),
          vpnInfo: lerVpnInfo(vpnInfo),
          autorNome: autorNome ?? null,
          // Bloqueado: o script NUNCA sai (nem o formato), para nenhum papel ou perfil (3.5 / 3.7).
          ...(veScript(sessao) && !bloqueado ? { script, script_formato: scriptFormato } : {}),
          bloqueado,
          dependencias,
          ...(temDependentes ? { dependentes } : {}),
          cascata,
        },
      };
    },
  },

  /**
   * O nome está livre na localidade (T0)? Tempo real nos formulários. `{ livre, motivo? }`, nunca nomes.
   * `espaco`: 'regra' (fase 2), 'endereco', 'servico' (fase 3, Enviar objeto), 'ippool' (023) ou 'vpn' (T2). `gerarRegras`
   * só vale em 'vpn': com false, os nomes `<vpn>_OUT` e `<vpn>_IN` não são conferidos.
   */
  verificarNome: {
    papeis: ['filha'],
    perfis: ['admin', 'analista'],
    schema: z.object({
      localidade: chave('localidade'),
      espaco: z.enum(ESPACOS_DE_NOME, { error: m('validacao.espacoNome') }),
      nome: texto('nome', { max: MAX_NOME_OBJETO }),
      gerarRegras: comPadrao(z.boolean({ error: m('validacao.gerarRegras') }), true),
    }),
    run: async ({ input, sessao }) => {
      await exigirLocalidade(sessao, input.localidade);
      const situacao = await VERIFICADORES_DE_NOME[input.espaco]({
        empresa: sessao.pai,
        localidade: input.localidade,
        nome: input.nome,
        ...(input.espaco === 'vpn' ? { gerarRegras: input.gerarRegras } : {}),
      });
      return situacao.livre ? { livre: true } : { livre: false, motivo: situacao.motivo };
    },
  },

  createRegra: {
    papeis: ['filha'],
    perfis: ['admin', 'analista'],
    schema: regraSchema,
    run: async ({ input, sessao, t }) => {
      // T1: perfis só com accept (antes de ler qualquer coisa: nada sobre a localidade).
      if (input.perfis && input.action !== 'accept') {
        throw new HttpError(400, 'tarefas.perfisDeny', 'perfis_deny');
      }
      // T0 fase 2: o inventário e o nome em paralelo com o acesso; os erros saem na ordem da lista (o 404 de
      // acesso vem antes de qualquer coisa sobre a localidade).
      const [{ filha, pai }, , autorEmail, inventario, situacaoNome, modos] = await filhaEPaiComAcesso(
        sessao,
        input.localidade,
        carregarInventario(sessao.pai, input.localidade),
        situacaoDoNomeRegra({ empresa: sessao.pai, localidade: input.localidade, nome: input.nomeRegra }),
        lerModosDaLocalidade(sessao.pai, input.localidade)
      );
      exigirInventarioAtual(inventario); // 409 inventario_desatualizado
      exigirNomeLivre(situacaoNome); // 409 nome_duplicado
      if (input.perfis) exigirPerfisDisponiveis(modos.ngfwModo); // 400 perfis_indisponiveis
      exigirNatDaRegra(input, inventario, modos.centralNat); // 400 nat_indisponivel
      conferirRegra(input, inventario); // 400 objeto_inexistente (inclusive perfis.<chave>)
      conferirInterfaceDosVips(input, inventario); // 400 vip_interface
      conferirPerfisProxy(input.perfis, inventario); // 400 perfil_proxy
      const centralNat = modos.centralNat === true;
      const interfaceOrigem = cleanAlias(input.interfaceOrigem);
      const interfaceDestino = cleanAlias(input.interfaceDestino);
      // 023: com Central NAT o NAT não é da regra (null; o detalhe mostra "Não gerado").
      const natBinary = centralNat ? null : input.nat === 'enable' ? 1 : 0;

      // Auditoria (020): toda validação já passou; reserva o número e gera o script com o marcador.
      const numero = await reservarNumeroChamado(pai, 'Erro ao salvar a tarefa de regra');
      const script = buildPolicyScript({
        ...input,
        interfaceOrigem,
        interfaceDestino,
        centralNat,
        numeroChamado: numero,
      });

      // O script é gerado do texto puro (server/fortios não muda); a linha é cifrada só para gravar.
      const linhaRegra = await paraGravar(supabase, 'tasks', {
        status: 'aberto',
        numero,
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
        nat_info: natInfoDoChamado('regrafw', { pool: input.natPool }),
        interface_origem: interfaceOrigem,
        interface_destino: interfaceDestino,
        objeto_origem: input.objetoorigem,
        objeto_destino: input.objetodestino,
        user: input.objetouser,
        grupo: input.objetogrupo,
        acao: input.action === 'accept' ? 1 : 0,
        // T1: os perfis escolhidos (JSON, cifrado como as outras colunas da regra); null sem perfis.
        perfis: input.perfis ? JSON.stringify(input.perfis) : null,
        // Log e status (019): `all` | `utm` e true/false. Null nos chamados antigos e nos de objeto.
        log_trafego: input.logTodo ? 'all' : 'utm',
        habilitada: input.habilitada,
        localidade: input.localidade,
        empresa_origem: filha.nome,
        empresa_destino: pai.nome,
        empresa_origem_uuid: sessao.sub,
        empresa_destino_uuid: pai.uuid,
        script,
        script_formato: 'texto',
      });
      // T1 fase 2: depende dos chamados ainda não concluídos cujos objetos ou túneis (T2) a regra usa (o banco confere).
      const tarefa = await gravarChamado({
        pai,
        linha: linhaRegra,
        dependeDe: dependenciasCandidatas('regrafw', input, inventario),
        contexto: 'Erro ao salvar a tarefa de regra',
      });

      await avisarPai({
        type: 'createRegra',
        paiUuid: pai.uuid,
        montar: (idioma) => {
          const e = textosDoEmail(idioma);
          const c = e.campos;
          return {
            subject: comNumero(e.assuntoRegra, tarefa.numero),
            html: `
        ${scriptOuDependenciasNoEmail({ e, titulo: e.scriptRegra, script, dependencias: tarefa.dependencias, alvo: e.alvoRegra })}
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
        ${campo(c.nat, natNoEmail(input, centralNat, e))}
        ${campo(c.log, input.logTodo ? e.logTodo : e.logSeguranca)}
        ${campo(c.statusRegra, input.habilitada ? e.habilitada : e.desabilitada)}
        ${perfisNoEmail(input.perfis, e)}
        ${campo(c.descricao, input.desc)}
        ${observacaoHtml(input.obs, e.observacao)}
        <hr />
        <p>${escapeHtml(e.rodape)}</p>`,
          };
        },
      });

      return {
        message: t('tarefas.regraEnviada'),
        taskId: tarefa.id,
        numero: tarefa.numero,
        bloqueado: tarefa.dependencias.length > 0,
        // T1 fase 3: os chamados de que este depende (só id e número), para o toast "fica bloqueada até o #N".
        dependencias: tarefa.dependencias.map(({ id, numero }) => ({ id, numero: numero ?? null })),
      };
    },
  },

  createObjeto: {
    papeis: ['filha'],
    perfis: ['admin', 'analista'],
    schema: objetoSchema,
    run: async ({ input, sessao, t }) => {
      const { formType, nomeObj, localidade } = input;
      const ehIp = formType === 'ip';
      const espaco = espacoDoTipo(formType);

      // Empresas, acesso à localidade, inventário e nome em paralelo; os erros saem na ordem da lista. O inventário usa
      // a Pai do token; filhaEPai confere que é a mesma do banco (senão 401), então o resultado vale. O 404 de acesso
      // vem antes do 409: sem acesso, a Filha nunca descobre que o objeto existe numa localidade de outra Filha.
      // 023: VIP e IP pool leem também o Central NAT da localidade; o VIP, as interfaces.
      const ehNat = TIPOS_NAT.includes(formType);
      const daRede = !sessao.pai
        ? Promise.resolve({ interfaces: [], objetos: [] })
        : formType === 'vip'
          ? carregarInventario(sessao.pai, localidade)
          : carregarObjetos(sessao.pai, localidade).then((lista) => ({ interfaces: [], objetos: lista }));
      const objetos = daRede.then((r) => r.objetos);
      const [{ filha, pai }, , autorEmail, rede, situacaoNome, modos] = await filhaEPaiComAcesso(
        sessao,
        localidade,
        daRede,
        // 7b: nome único no espaço (endereço ou serviço), sem diferenciar maiúsculas, no inventário e nos chamados.
        objetos.then((lista) =>
          situacaoDoNomeObjeto({ empresa: sessao.pai, localidade, nome: nomeObj, espaco, objetos: lista })
        ),
        ehNat ? lerModosDaLocalidade(sessao.pai, localidade) : null
      );
      const inventario = rede.objetos;
      if (ehNat) exigirNatParaObjeto(modos.centralNat); // 400 nat_indisponivel
      exigirNomeLivre(situacaoNome, espaco); // 409 nome_duplicado
      conferirMembros(input, inventario); // 400 objeto_inexistente (grupos)
      if (formType === 'vip') conferirInterfaceDoVipPedido(input.vip.extintf, rede); // 400 objeto_inexistente

      // Auditoria (020): toda validação já passou; reserva o número e gera o script com o marcador.
      const numero = await reservarNumeroChamado(pai, 'Erro ao salvar a tarefa de objeto');
      const script = buildObjetoScript({ ...input, numeroChamado: numero });
      const servico = formType === 'servico';

      const linhaObjeto = await paraGravar(supabase, 'tasks', {
        status: 'aberto',
        numero,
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
        // Grupos: os nomes; MAC (T0 fase 3): os MACs. Sempre separados por ", ".
        membros: formType === 'mac' ? input.macs : input.membros,
        // Serviço (T0 fase 3): protocolo e portas/tipo ICMP/número do protocolo, cifrados (CAMPOS).
        ...(servico ? { protocolo: input.protocolo, porta: portaDoServico(input) } : {}),
        ...(ehNat ? { nat_info: natInfoDoChamado(formType, input[formType]) } : {}),
        localidade,
        empresa_origem: filha.nome,
        empresa_destino: pai.nome,
        empresa_origem_uuid: sessao.sub,
        empresa_destino_uuid: pai.uuid,
        script,
        script_formato: 'texto',
      });
      // O objeto entra no inventário já na abertura (para aparecer no autocomplete), marcado como de tarefa (B14): o
      // import o mantém enquanto a tarefa estiver aberta, e cancelar a tarefa o remove. A categoria (016) define o espaço
      // de nomes do `nome_hash`. T1 fase 2: na mesma transação do chamado, com as dependências do grupo (membros
      // pedidos e ainda não concluídos) e a religação das regras/grupos que esperavam um objeto cancelado com este nome.
      const objetoNoInventario = await paraGravar(supabase, 'objetos', {
        nome: nomeObj,
        ...(formType === 'addressGroup' ? { tipo: 'origem/destino' } : {}),
        categoria: CATEGORIA_DO_TIPO[formType],
        info: infoDoObjeto(input),
        localidade,
        empresa: pai.uuid,
      });
      const tarefa = await gravarChamado({
        pai,
        linha: linhaObjeto,
        dependeDe: dependenciasCandidatas(formType, input, rede),
        objeto: objetoNoInventario,
        contexto: 'Erro ao salvar a tarefa de objeto',
      });

      await avisarPai({
        type: 'createObjeto',
        paiUuid: pai.uuid,
        montar: (idioma) => {
          const e = textosDoEmail(idioma);
          const c = e.campos;
          const label = e.tipos[formType];
          return {
            subject: comNumero(comTipo(e.assuntoObjeto, label), tarefa.numero),
            html: `
                    ${scriptOuDependenciasNoEmail({
                      e,
                      titulo: comTipo(e.scriptObjeto, label),
                      script,
                      dependencias: tarefa.dependencias,
                      alvo: formType === 'vip' ? e.alvoVip : e.alvoGrupo,
                    })}
                    <hr />
                    <h2>${escapeHtml(e.detalhes)}</h2>
                    ${observacaoHtml(input.obs, e.observacao)}
                    ${campo(c.localidade, localidade)}
                    ${campo(c.nomeObjeto, nomeObj)}
                    ${camposDoObjetoNoEmail(input, c)}
                    ${campo(c.descricao, input.desc)}
                    <hr />
                    <p>${escapeHtml(e.rodape)}</p>`,
          };
        },
      });

      return {
        message: t('tarefas.objetoEnviado'),
        taskId: tarefa.id,
        numero: tarefa.numero,
        bloqueado: tarefa.dependencias.length > 0,
        // T1 fase 3: os chamados de que este depende (só id e número), para o toast "fica bloqueada até o #N".
        dependencias: tarefa.dependencias.map(({ id, numero }) => ({ id, numero: numero ?? null })),
      };
    },
  },

  /**
   * Pedido de VPN IPsec site-to-site (T2). O túnel entra no inventário na mesma transação (024). O script gravado e o do
   * e-mail levam a linha da PSK pendente: a chave nunca passa pelo servidor.
   */
  createVpn: {
    papeis: ['filha'],
    perfis: ['admin', 'analista'],
    schema: vpnSchema,
    run: async ({ input, sessao, t }) => {
      const { nome, localidade } = input;
      const contexto = 'Erro ao salvar a tarefa de VPN';
      const [{ filha, pai }, , autorEmail, inventario, situacaoNome] = await filhaEPaiComAcesso(
        sessao,
        localidade,
        carregarInventario(sessao.pai, localidade),
        situacaoDoNomeVpn({ empresa: sessao.pai, localidade, nome, gerarRegras: input.gerarRegras })
      );
      exigirInventarioAtual(inventario); // 409 inventario_desatualizado
      exigirNomeLivre(situacaoNome, 'vpn'); // 409 nome_duplicado
      const info = vpnInfoDoPedido(input, conferirVpn(input, inventario)); // 400 com `campos`

      // Auditoria (020): toda validação já passou; reserva o número e gera o script com o marcador.
      const numero = await reservarNumeroChamado(pai, contexto);
      const script = buildVpnScript({ nome, info, desc: input.desc, numeroChamado: numero });
      const linhaVpn = await paraGravar(supabase, 'tasks', {
        status: 'aberto',
        numero,
        autor: autorEmail,
        autor_usuario: sessao.usuario,
        autor_nome: sessao.nomeUsuario ?? null,
        nome,
        descricao: input.desc,
        observacao: input.obs,
        type: 'vpn',
        vpn_info: JSON.stringify(info),
        localidade,
        empresa_origem: filha.nome,
        empresa_destino: pai.nome,
        empresa_origem_uuid: sessao.sub,
        empresa_destino_uuid: pai.uuid,
        script,
        script_formato: 'texto',
      });
      const tarefa = await gravarChamado({
        pai,
        linha: linhaVpn,
        dependeDe: dependenciasCandidatas('vpn', input, inventario),
        contexto,
      });

      await avisarPai({
        type: 'createVpn',
        paiUuid: pai.uuid,
        montar: (idioma) => {
          const e = textosDoEmail(idioma);
          const c = e.campos;
          return {
            subject: comNumero(e.assuntoVpn, tarefa.numero),
            html: `
        ${scriptOuDependenciasNoEmail({
          e,
          titulo: e.scriptVpn,
          script,
          dependencias: tarefa.dependencias,
          alvo: e.alvoVpn,
          nota: e.vpnSemChave,
        })}
        <hr />
        <h2>${escapeHtml(e.detalhes)}</h2>
        ${campo(c.localidade, localidade)}
        ${camposDaVpnNoEmail(nome, info, e)}
        ${campo(c.descricao, input.desc)}
        ${observacaoHtml(input.obs, e.observacao)}
        <hr />
        <p>${escapeHtml(e.rodape)}</p>`,
          };
        },
      });

      return {
        message: t('tarefas.vpnEnviada'),
        taskId: tarefa.id,
        numero: tarefa.numero,
        bloqueado: tarefa.dependencias.length > 0,
        dependencias: tarefa.dependencias.map(({ id, numero }) => ({ id, numero: numero ?? null })),
      };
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
      // 015: o status só muda com um responsável definido (só comentar, com o mesmo status, continua livre).
      // De outra empresa ou inexistente: segue para a função SQL, que responde 404 (S2).
      const { data: atual, error: erroAtual } = await supabase
        .from('tasks')
        .select('status, responsavel_usuario')
        .eq('id', input.taskId)
        .eq(colunaDona(sessao.papel), sessao.sub)
        .maybeSingle();
      if (erroAtual) throw falhaNoBanco('Erro ao ler a tarefa', erroAtual);
      if (atual && atual.status !== input.status && !atual.responsavel_usuario) {
        throw new HttpError(422, 'tarefas.semResponsavel', 'sem_responsavel');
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
      // T1 fase 2: concluir com dependência pendente (a checagem é da função SQL): 409, nada muda.
      if (error?.code === 'IS409') {
        throw new HttpError(409, 'tarefas.dependenciaPendente', 'dependencia_pendente');
      }
      // De outra empresa ou inexistente: mesma resposta (S2).
      if (error) throw erroDaTarefa('Erro ao atualizar a tarefa', error);

      // Concluído: os chamados desbloqueados avisam o responsável (ou a Administradora). Cancelado (021): os dependentes
      // foram cancelados junto, na mesma transação; cada um avisa o cliente e o responsável (ou a Administradora).
      if (data?.desbloqueados?.length) await avisarDesbloqueio(data.desbloqueados);
      const cancelados = data?.cancelados_em_cascata ?? [];
      if (cancelados.length) await avisarCancelamentoEmCascata(cancelados);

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
        // 021: os chamados cancelados junto (o front marca como cancelados nas listas em cache).
        canceladosEmCascata: cancelados.map((c) => ({
          id: c.id,
          numero: c.numero ?? null,
          statusAnterior: c.status_anterior ?? null,
        })),
      };
    },
  },

  /**
   * Quem o usuário da sessão pode escolher como responsável (015): Administradora = os usuários ATIVOS dela (Admin e
   * Analista); cliente (só Admin) = os Admins ATIVOS do cliente. "Você" primeiro, depois por nome.
   */
  responsaveis: {
    papeis: ['pai', 'filha'],
    perfis: { pai: ['admin', 'analista'], filha: ['admin'] },
    run: async ({ sessao }) => {
      let q = supabase
        .from('usuarios')
        .select('id, nome, perfil')
        .eq('empresa_uuid', sessao.sub)
        .eq('convite_pendente', false);
      if (sessao.papel === 'filha') q = q.eq('perfil', 'admin');
      const { data, error } = await q;
      if (error) throw falhaNoBanco('Erro ao buscar os responsáveis', error);
      return (data ?? [])
        .map((u) => ({ id: u.id, nome: u.nome ?? null, perfil: u.perfil, voce: String(u.id) === sessao.usuario }))
        .sort((a, b) => Number(b.voce) - Number(a.voce) || (a.nome ?? '').localeCompare(b.nome ?? '', 'pt-BR'));
    },
  },

  /**
   * Define (ou tira, com `responsavelId: null`) o responsável (015). Cada lado escolhe só entre os seus; qualquer lado
   * troca ou tira o atual, mesmo que seja do outro lado. Toda troca vira evento na linha do tempo.
   */
  setResponsavel: {
    papeis: ['pai', 'filha'],
    perfis: { pai: ['admin', 'analista'], filha: ['admin'] },
    schema: z.object({
      taskId,
      responsavelId: z
        .guid({ error: m('validacao.responsavelId') })
        .transform((v) => v.toLowerCase())
        .nullable(),
    }),
    run: async ({ input, sessao, t }) => {
      const { data, error } = await supabase.rpc('definir_responsavel_chamado', {
        p_empresa: sessao.sub,
        p_papel: sessao.papel,
        p_tarefa: input.taskId,
        p_responsavel: input.responsavelId,
        p_usuario: sessao.usuario,
        p_autor_nome: sessao.nomeUsuario ?? null,
      });
      if (error?.code === 'IS422') throw new HttpError(400, 'tarefas.responsavelInvalido', 'responsavel_invalido');
      if (error) throw erroDaTarefa('Erro ao definir o responsável', error);

      const r = data?.responsavel ?? null;
      const responsavel = r
        ? { id: r.id, nome: r.nome ?? null, lado: LADO_DO_PAPEL[sessao.papel], voce: String(r.id) === sessao.usuario }
        : null;
      if (data?.mudou && responsavel && !responsavel.voce) {
        await avisarResponsavel({ tarefaId: input.taskId, responsavelId: responsavel.id, sessao });
      }
      return {
        mudou: Boolean(data?.mudou),
        responsavel,
        evento: data?.evento ? eventoDaResposta(data.evento, sessao) : null,
        message: t('tarefas.responsavelAlterado'),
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
          'id, created_at, tipo, autor_papel, texto, status_anterior, status_novo, automatico, autor_usuario, autor_nome, ' +
            'responsavel_nome, evento, dependencia_tarefa_id'
        )
        .eq('tarefa_id', input.taskId);
      if (input.antesDe) consulta = consulta.lt('id', input.antesDe);
      const { data, error } = await consulta.order('id', { ascending: false }).limit(EVENTOS_POR_PAGINA + 1);
      if (error) throw falhaNoBanco('Erro ao buscar a conversa', error);
      const linhas = data ?? [];
      const pagina = await comChamadosReferidos(linhas.slice(0, EVENTOS_POR_PAGINA));
      const eventos = pagina.reverse().map((l) => eventoDaResposta(l, sessao));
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
      // T1 fase 2: um chamado de objeto do qual outro depende não sai (FK on delete restrict da 017).
      if (error?.code === '23503') throw new HttpError(409, 'tarefas.temDependentes', 'tem_dependentes');
      if (error) throw falhaNoBanco('Erro ao apagar a tarefa', error);
      if (!data?.length) throw new HttpError(404, 'tarefas.naoEncontrada', 'nao_encontrada');
      return { message: t('tarefas.apagada') };
    },
  },
};
