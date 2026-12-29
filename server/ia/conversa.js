/*
 * A conversa do "Pedir com IA" (migration 025): a ação `conversarIa` e o selo do chamado que nasceu dela.
 *
 * Da mensagem às mudanças no formulário: server/ia/motor.js, que também descreve `ia_conversas.conteudo` (JSON cifrado).
 * ⚠ Nem o texto da pessoa, nem a resposta da IA vão para o log.
 */
import { z } from 'zod';
import { exigirLocalidade } from '../acesso.js';
import { decifrarLinha, decifrarLinhas, paraGravar } from '../campos-cifrados.js';
import { HttpError } from '../http.js';
import { m } from '../i18n.js';
import { carregarInventario, exigirInventarioAtual, lerModosDaLocalidade } from '../regra-inventario.js';
import { falhaNoBanco, supabase } from '../supabase.js';
import { contarUsoDaIa, haCotaDaIa } from '../tentativas.js';
import { chave, textoLivre } from '../validar.js';
import { ErroDeIa } from './comum.js';
import { prepararNomes, semSegredos } from './mascarar.js';
import { CONTEUDO_NOVO, processar } from './motor.js';
import { provedorAtivo } from './provedor.js';
import { cortar } from './termos.js';
import { IDS } from './tipos/index.js';

export const MAX_MENSAGENS = 12;
const MAX_MENSAGEM = 1000;
const MAX_PEDIDO = 4000;

const codigoDe = (err) => err?.code || err?.name || 'erro';

/* ------------------------------------------------------------------ */
/* Leitura                                                             */
/* ------------------------------------------------------------------ */

/** Nomes do cliente e da Administradora e se o cliente está com o recurso ligado (lido a cada mensagem). */
async function lerEmpresas(sessao) {
  const { data, error } = await supabase
    .from('empresas')
    .select('uuid, nome, ia_ativa')
    .in('uuid', [sessao.sub, sessao.pai]);
  if (error) throw falhaNoBanco('Erro ao ler as empresas da conversa', error);
  return {
    nomes: (data ?? []).map((e) => e.nome),
    ativa: data?.find((e) => e.uuid === sessao.sub)?.ia_ativa === true,
  };
}

/** A conversa aberta e ainda com texto, se for deste cliente, deste usuário e desta localidade. Senão, null. */
async function lerConversa(sessao, localidadeId, id) {
  const { data, error } = await supabase
    .from('ia_conversas')
    .select('id, conteudo, mensagens, tokens_entrada, tokens_saida')
    .eq('id', id)
    .eq('empresa_uuid', sessao.sub)
    .eq('usuario_id', sessao.usuario)
    .eq('localidade_id', localidadeId)
    .is('encerrada_em', null)
    .maybeSingle();
  if (error) throw falhaNoBanco('Erro ao ler a conversa', error);
  // Sem texto: parada há mais de 7 dias (limpar_conversas_ia).
  if (!data?.conteudo) return null;
  return { ...data, conteudo: JSON.parse(decifrarLinha('ia_conversas', data).conteudo) };
}

export async function lerApelidos(localidadeId) {
  const { data, error } = await supabase
    .from('ia_apelidos')
    .select('id, tipo, termo, alvo')
    .eq('localidade_id', localidadeId)
    .order('id', { ascending: true });
  if (error) throw falhaNoBanco('Erro ao ler os apelidos', error);
  return decifrarLinhas('ia_apelidos', data);
}

/** Conversas paradas perdem o texto. Uma falha aqui não impede a conversa nova. */
async function limparAntigas() {
  const { error } = await supabase.rpc('limpar_conversas_ia');
  if (error) console.error(`[ia] limpeza das conversas falhou (${error.code || 'sem código'})`);
}

/* ------------------------------------------------------------------ */
/* Da mensagem às mudanças                                             */
/* ------------------------------------------------------------------ */

const ERROS_DO_PROVEDOR = {
  cota: [429, 'ia.cota', 'ia_cota'],
  indisponivel: [503, 'ia.indisponivel', 'ia_indisponivel'],
  configuracao: [503, 'ia.indisponivel', 'ia_indisponivel'],
  recusada: [422, 'ia.naoEntendeu', 'ia_nao_entendeu'],
  invalida: [422, 'ia.naoEntendeu', 'ia_nao_entendeu'],
};

/** Grava a mensagem respondida. O `mensagens` lido é a guarda: duas ao mesmo tempo, a segunda recebe 409. */
async function gravar({ sessao, localidadeId, conversa, conteudo, provedor, tokensEntrada, tokensSaida }) {
  const linha = await paraGravar(supabase, 'ia_conversas', {
    conteudo: JSON.stringify(conteudo),
    provedor: provedor.id,
    modelo: provedor.modelo,
    mensagens: (conversa?.mensagens ?? 0) + 1,
    tokens_entrada: (conversa?.tokens_entrada ?? 0) + tokensEntrada,
    tokens_saida: (conversa?.tokens_saida ?? 0) + tokensSaida,
    atualizada_em: new Date().toISOString(),
  });
  const consulta = conversa
    ? supabase
        .from('ia_conversas')
        .update(linha)
        .eq('id', conversa.id)
        .eq('mensagens', conversa.mensagens)
        .is('encerrada_em', null)
    : supabase
        .from('ia_conversas')
        .insert({ ...linha, empresa_uuid: sessao.sub, usuario_id: sessao.usuario, localidade_id: localidadeId });
  const { data, error } = await consulta.select('id');
  if (error) throw falhaNoBanco('Erro ao gravar a conversa', error);
  if (!data?.length) throw new HttpError(409, 'ia.conversaConflito', 'conversa_conflito');
  return data[0].id;
}

export const conversarIa = {
  papeis: ['filha'],
  perfis: ['admin', 'analista'],
  // Ou uma mensagem nova, ou as já guardadas lidas como outro tipo (`interpretarComo`, só numa conversa aberta).
  schema: z
    .object({
      localidade: chave('localidade'),
      conversaId: z.guid({ error: m('validacao.conversaInvalida') }).nullish(),
      mensagem: textoLivre('mensagem', { max: MAX_MENSAGEM }).optional(),
      formularioIntocado: z.boolean().default(false),
      interpretarComo: z
        .object({ tipo: z.enum(IDS), modo: z.enum(['trocar', 'painel']) }, { error: m('validacao.interpretarComo') })
        .optional(),
    })
    .superRefine((v, ctx) => {
      const erro = (path, message) => ctx.addIssue({ code: 'custom', path: [path], message });
      if (!v.interpretarComo && !v.mensagem) erro('mensagem', m('validacao.mensagemOuTipo'));
      if (v.interpretarComo && (v.mensagem || !v.conversaId)) erro('interpretarComo', m('validacao.interpretarComo'));
    }),
  run: async ({ input, sessao, idioma }) => {
    const { localidade } = input;
    const localidadeId = await exigirLocalidade(sessao, localidade);
    const empresas = await lerEmpresas(sessao);
    if (!empresas.ativa) throw new HttpError(403, 'ia.desativada', 'ia_desativada');
    const provedor = provedorAtivo();
    if (!provedor) throw new HttpError(503, 'ia.indisponivel', 'ia_indisponivel');
    const [inventario, { centralNat }, apelidos] = await Promise.all([
      carregarInventario(sessao.pai, localidade),
      lerModosDaLocalidade(sessao.pai, localidade),
      lerApelidos(localidadeId),
    ]);
    exigirInventarioAtual(inventario);

    let conversa = null;
    if (input.conversaId) {
      conversa = await lerConversa(sessao, localidadeId, input.conversaId);
      if (!conversa) throw new HttpError(404, 'ia.conversaNaoEncontrada', 'nao_encontrada');
      if (conversa.mensagens >= MAX_MENSAGENS) {
        throw new HttpError(409, 'ia.conversaLonga', 'conversa_longa', { max: MAX_MENSAGENS });
      }
    } else {
      await limparAntigas();
    }

    await contarUsoDaIa(sessao, provedor);

    const nomes = prepararNomes({ inventario, empresas: empresas.nomes });
    const { interpretarComo, formularioIntocado } = input;
    const entrada = interpretarComo
      ? { interpretarComo }
      : { mensagem: semSegredos(input.mensagem, nomes), formularioIntocado };
    const { conteudo, resposta, tokensEntrada, tokensSaida } = await processar({
      entrada,
      conteudo: conversa?.conteudo ?? CONTEUDO_NOVO,
      nomes,
      contexto: { inventario, apelidos, centralNat },
      idioma,
      segundaChamada: () => haCotaDaIa(provedor),
    }).catch((err) => {
      throw err instanceof ErroDeIa ? new HttpError(...ERROS_DO_PROVEDOR[err.motivo]) : err;
    });

    const id = await gravar({ sessao, localidadeId, conversa, provedor, tokensEntrada, tokensSaida, conteudo });
    return { conversaId: id, restantes: MAX_MENSAGENS - (conversa?.mensagens ?? 0) - 1, ...resposta };
  },
};

/* ------------------------------------------------------------------ */
/* Selo "Criada com IA"                                                */
/* ------------------------------------------------------------------ */

/** `conversaIa` do createRegra, do createObjeto e do createVpn: valor estranho = sem conversa, nunca um erro. */
export const conversaIaOpcional = z.guid().nullish().catch(null);

/**
 * A conversa que deu origem ao chamado → `{ id, colunas }` (`colunas`: o que entra na linha de `tasks`), ou null. Conversa
 * de outra pessoa, encerrada ou com erro na leitura: o chamado nasce normal, sem selo.
 */
export async function lerSelo(sessao, localidadeId, conversaIa) {
  if (!conversaIa) return null;
  try {
    const conversa = await lerConversa(sessao, localidadeId, conversaIa);
    const pedido = conversa?.conteudo.mensagens.join('\n');
    if (!pedido) return null;
    return { id: conversa.id, colunas: { criada_com_ia: true, ia_pedido: cortar(pedido, MAX_PEDIDO) } };
  } catch (err) {
    console.error(`[ia] conversa não lida para o selo (${codigoDe(err)})`);
    return null;
  }
}

/** O pedido virou chamado: a conversa termina e o texto dela sai do banco. O chamado já existe, então falhar só vai para o log. */
export async function encerrarConversa(selo, tarefaId) {
  if (!selo) return;
  const { error } = await supabase
    .from('ia_conversas')
    .update({ tarefa_id: tarefaId, encerrada_em: new Date().toISOString(), conteudo: null })
    .eq('id', selo.id);
  if (error) console.error(`[ia] conversa não encerrada (${error.code || 'sem código'})`);
}
