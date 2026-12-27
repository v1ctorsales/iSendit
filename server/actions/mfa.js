import { z } from 'zod';
import { avisarSeguranca } from '../avisos-seguranca.js';
import { decifrarLinha, paraGravar } from '../campos-cifrados.js';
import { registrarEvento } from '../eventos-seguranca.js';
import { HttpError } from '../http.js';
import { m } from '../i18n.js';
import {
  CODIGO_MAX,
  codigoInvalido,
  contarTentativaMfa,
  enderecoOtpauth,
  gastarCodigo,
  gerarCodigos,
  mfaInativa,
  normalizarCodigo,
  registrarRecuperacaoUsada,
  TOTAL_CODIGOS,
} from '../mfa.js';
import { falhaNoBanco, supabase } from '../supabase.js';
import { liberarTentativas } from '../tentativas.js';
import { novoSegredo, passoDoCodigo } from '../totp.js';
import { conferirSenhaAtual, DA_PESSOA, senhaAtual, sessaoInvalida, tokenDaMesmaSessao } from './conta-comum.js';

/*
 * Verificação em duas etapas da PRÓPRIA pessoa (aba Segurança, migration 022). O usuário vem sempre da sessão. A senha é
 * conferida antes do código (senha errada não gasta código), e senha ou código errado é 400, nunca 401 (um 401 desloga).
 * O login em duas etapas (`loginMfa`) fica em account.js e o reset por um Admin em usuarios.js.
 */

const COLUNAS_MFA = 'id, email, mfa_segredo, mfa_ativado_em';

const jaAtiva = () => new HttpError(409, 'conta.mfaJaAtiva', 'mfa_ja_ativa');
const reinicie = () => new HttpError(409, 'conta.mfaReinicie', 'mfa_reinicie');

/** O código como digitado (app ou recuperação); a forma é conferida depois de contar a tentativa. */
export const codigoMfa = z
  .string({ error: m('conta.mfaCodigoInvalido') })
  .min(1, m('conta.mfaCodigoInvalido'))
  .max(CODIGO_MAX, m('conta.mfaCodigoInvalido'));

/** A linha da pessoa: `gravado` = o segredo como está no banco (cifrado); `usuario` = decifrada. */
async function lerMfa(sessao) {
  const { data, error } = await supabase
    .from('usuarios')
    .select(COLUNAS_MFA)
    .eq('id', sessao.usuario)
    .eq('empresa_uuid', sessao.sub)
    .maybeSingle();
  if (error) throw falhaNoBanco('Erro ao buscar o usuário', error);
  if (!data) throw sessaoInvalida();
  return { gravado: data.mfa_segredo, usuario: decifrarLinha('usuarios', data) };
}

/** Senha e depois código, para desligar ou trocar os códigos. Devolve o tipo do código gasto. */
async function conferirSenhaECodigo({ input, sessao, req, idioma }) {
  await conferirSenhaAtual(sessao, input.senha);
  const { usuario } = await lerMfa(sessao);
  if (!usuario.mfa_ativado_em) throw mfaInativa();
  const limites = await contarTentativaMfa({ usuario: usuario.id, req, idioma });
  const tipo = await gastarCodigo(usuario, input.codigo);
  await liberarTentativas(limites);
  return tipo;
}

export const mfaActions = {
  /** Segredo novo, ainda pendente (chamar de novo troca). A única resposta que leva o segredo. */
  mfaIniciar: {
    ...DA_PESSOA,
    schema: z.object({ senha: senhaAtual }),
    run: async ({ input, sessao }) => {
      await conferirSenhaAtual(sessao, input.senha);
      const { usuario } = await lerMfa(sessao);
      if (usuario.mfa_ativado_em) throw jaAtiva();
      const segredo = novoSegredo();
      const { data, error } = await supabase
        .from('usuarios')
        .update(await paraGravar(supabase, 'usuarios', { mfa_segredo: segredo }))
        .eq('id', usuario.id)
        .eq('empresa_uuid', sessao.sub)
        .is('mfa_ativado_em', null)
        .select('id');
      if (error) throw falhaNoBanco('Erro ao começar a ativação', error);
      if (data?.length !== 1) throw jaAtiva();
      return { segredo, otpauth: enderecoOtpauth(usuario.email, segredo) };
    },
  },

  /** Conclui a ativação com um código do app. As outras sessões caem; os códigos de recuperação só aparecem aqui. */
  mfaConfirmar: {
    ...DA_PESSOA,
    schema: z.object({ codigo: codigoMfa }),
    run: async ({ input, sessao, req, idioma }) => {
      const { gravado, usuario } = await lerMfa(sessao);
      if (usuario.mfa_ativado_em) throw jaAtiva();
      if (!gravado) throw reinicie();
      const limites = await contarTentativaMfa({ usuario: usuario.id, req, idioma });
      const codigo = normalizarCodigo(input.codigo);
      const passo = codigo?.tipo === 'totp' ? passoDoCodigo(usuario.mfa_segredo, codigo.valor) : null;
      if (passo === null) throw codigoInvalido();
      const { codigos, hashes } = gerarCodigos(usuario.id);
      const { data: versao, error } = await supabase.rpc('mfa_ativar', {
        p_usuario: usuario.id,
        p_segredo: gravado,
        p_passo: passo,
        p_hashes: hashes,
      });
      if (error) throw falhaNoBanco('Erro ao ativar a verificação em duas etapas', error);
      if (versao == null) throw reinicie();
      await Promise.all([
        liberarTentativas(limites),
        registrarEvento({ usuario: usuario.id, tipo: 'mfa_ativada', req }),
        avisarSeguranca({ usuario: usuario.id, req, idioma, aviso: 'mfaAtivada' }),
      ]);
      return { codigos, token: tokenDaMesmaSessao(sessao, versao) };
    },
  },

  /** Desliga: apaga o segredo e os códigos, e as outras sessões caem. */
  mfaDesativar: {
    ...DA_PESSOA,
    schema: z.object({ senha: senhaAtual, codigo: codigoMfa }),
    run: async ({ input, sessao, req, idioma }) => {
      const tipo = await conferirSenhaECodigo({ input, sessao, req, idioma });
      const usuario = sessao.usuario;
      const { data: versao, error } = await supabase.rpc('mfa_desativar', { p_usuario: usuario });
      if (error) throw falhaNoBanco('Erro ao desativar a verificação em duas etapas', error);
      if (versao == null) throw mfaInativa();
      // Com código de recuperação: só o evento (o e-mail de desativada já avisa, e não resta código nenhum).
      if (tipo === 'recuperacao') await registrarEvento({ usuario, tipo: 'mfa_codigo_recuperacao', req });
      await Promise.all([
        registrarEvento({ usuario, tipo: 'mfa_desativada', req }),
        avisarSeguranca({ usuario, req, idioma, aviso: 'mfaDesativada' }),
      ]);
      return { token: tokenDaMesmaSessao(sessao, versao) };
    },
  },

  /** 10 códigos de recuperação novos; os antigos deixam de valer. As sessões continuam. */
  mfaNovosCodigos: {
    ...DA_PESSOA,
    schema: z.object({ senha: senhaAtual, codigo: codigoMfa }),
    run: async ({ input, sessao, req, idioma }) => {
      const tipo = await conferirSenhaECodigo({ input, sessao, req, idioma });
      const usuario = sessao.usuario;
      const { codigos, hashes } = gerarCodigos(usuario);
      const { data: trocou, error } = await supabase.rpc('mfa_trocar_codigos', {
        p_usuario: usuario,
        p_hashes: hashes,
      });
      if (error) throw falhaNoBanco('Erro ao gerar os códigos de recuperação', error);
      if (!trocou) throw mfaInativa();
      if (tipo === 'recuperacao') {
        await registrarRecuperacaoUsada({ usuario, req, idioma, restantes: TOTAL_CODIGOS });
      }
      await registrarEvento({ usuario, tipo: 'mfa_codigos_novos', req });
      return { codigos };
    },
  },
};
