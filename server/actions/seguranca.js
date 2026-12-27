import { z } from 'zod';
import { avisarSeguranca } from '../avisos-seguranca.js';
import { registrarEvento } from '../eventos-seguranca.js';
import { HttpError } from '../http.js';
import { falhaNoBanco, supabase } from '../supabase.js';
import {
  conferirSenhaAtual,
  DA_PESSOA,
  gravarSenha,
  novaSenha,
  senhaAtual,
  senhaAtualIncorreta,
  sessaoInvalida,
  tokenDaMesmaSessao,
} from './conta-comum.js';

/*
 * Segurança da PRÓPRIA pessoa (aba Segurança, migration 022): senha, sessões e atividade recente. Qualquer papel e
 * perfil, também com a conta inativa (013). O usuário vem sempre da sessão, nunca do body.
 */

/** Quantos eventos a atividade recente mostra. */
const MAX_EVENTOS = 10;

/**
 * Incrementa `sessao_versao` do usuário da sessão (todas as sessões dele caem) e devolve a nova. Guarda otimista: se
 * outra mudança passou na frente, lê e tenta mais uma vez.
 */
async function derrubarSessoes(sessao) {
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    const { data: atual, error } = await supabase
      .from('usuarios')
      .select('sessao_versao')
      .eq('id', sessao.usuario)
      .eq('empresa_uuid', sessao.sub)
      .maybeSingle();
    if (error) throw falhaNoBanco('Erro ao buscar o usuário', error);
    if (!atual) throw sessaoInvalida();
    const { data, error: e } = await supabase
      .from('usuarios')
      .update({ sessao_versao: atual.sessao_versao + 1 })
      .eq('id', sessao.usuario)
      .eq('empresa_uuid', sessao.sub)
      .eq('sessao_versao', atual.sessao_versao)
      .select('sessao_versao');
    if (e) throw falhaNoBanco('Erro ao encerrar as sessões', e);
    if (data?.length === 1) return data[0].sessao_versao;
  }
  throw new HttpError(409, 'conta.sessoesConflito', 'sessoes_conflito');
}

export const segurancaActions = {
  /**
   * Troca a própria senha: confere a atual (até 10 tentativas em 15 min), grava a nova e incrementa `sessao_versao` (as
   * outras sessões dessa pessoa caem). Devolve um token novo para ela continuar logada. Senha atual errada = 400
   * `senha_atual_incorreta` (e não 401: um 401 desloga o front).
   */
  changePassword: {
    ...DA_PESSOA,
    schema: z.object({ senhaAtual, novaSenha }),
    run: async ({ input, sessao, req, idioma, t }) => {
      const linha = await conferirSenhaAtual(sessao, input.senhaAtual);
      const nova = await gravarSenha(linha.id, linha.senha, input.novaSenha, senhaAtualIncorreta);
      await Promise.all([
        registrarEvento({ usuario: linha.id, tipo: 'senha_alterada', req }),
        avisarSeguranca({ usuario: linha.id, req, idioma, aviso: 'senhaAlterada' }),
      ]);
      return { token: tokenDaMesmaSessao(sessao, nova.sessao_versao), message: t('usuarios.senhaAlterada') };
    },
  },

  /** Sai de todas as outras sessões da pessoa; esta continua com o token novo da resposta. */
  encerrarOutrasSessoes: {
    ...DA_PESSOA,
    run: async ({ sessao, req, t }) => {
      const versao = await derrubarSessoes(sessao);
      await registrarEvento({ usuario: sessao.usuario, tipo: 'sessoes_encerradas', req });
      return { token: tokenDaMesmaSessao(sessao, versao), message: t('conta.sessoesEncerradas') };
    },
  },

  /** Os últimos eventos de segurança da própria pessoa, do mais novo para o mais velho. */
  atividadeSeguranca: {
    ...DA_PESSOA,
    run: async ({ sessao }) => {
      const { data, error } = await supabase
        .from('eventos_seguranca')
        .select('id, tipo, navegador, pais, created_at')
        .eq('usuario_id', sessao.usuario)
        .order('id', { ascending: false })
        .limit(MAX_EVENTOS);
      if (error) throw falhaNoBanco('Erro ao buscar a atividade', error);
      return (data ?? []).map((e) => ({
        id: e.id,
        tipo: e.tipo,
        navegador: e.navegador ?? null,
        pais: e.pais ?? null,
        em: e.created_at,
      }));
    },
  },
};
