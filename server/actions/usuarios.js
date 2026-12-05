import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { assinarSessao, PERFIS } from '../auth.js';
import { decifrarLinha, decifrarLinhas, paraGravar } from '../campos-cifrados.js';
import {
  administradoraDe,
  contextoDoConvite,
  enviarConvite,
  exigirIntervalo,
  exigirLimiteHora,
  senhaAleatoria,
} from '../convites.js';
import { emailEmUso } from '../empresas-por-email.js';
import { HttpError } from '../http.js';
import { IDIOMAS, m } from '../i18n.js';
import { falhaNoBanco, supabase } from '../supabase.js';
import { emailSchema, uuidCliente } from './clientes.js';
import { gravarSenha, nomePessoa, SENHA_MAX, novaSenha, statusDoConvite } from './conta-comum.js';

/*
 * Usuários de uma empresa (migration 012): a gestão de acessos.
 *
 * Quem gerencia: os ADMINS da própria empresa (Administradora ou cliente) e, para os clientes dela, os admins da
 * Administradora (`clienteUuid`, a seção "Acesso" do painel do cliente). Analista não chama nada disto (perfis padrão
 * ['admin'] do defineEndpoint), menos `updateMeusDados` e `changePassword`, que são da própria pessoa.
 *
 * A empresa vem sempre do token (`sessao.sub`). `clienteUuid` só vale para a Administradora e depois de conferido no
 * banco contra ela; um uuid de usuário só vale se o usuário for da empresa alvo. Senão: 404 (a resposta de "não existe").
 */

/** Usuários por empresa (o banco também confere, em criar_usuario). */
export const LIMITE_USUARIOS = 50;

const COLUNAS_USUARIO =
  'id, empresa_uuid, nome, email, perfil, dono, idioma, convidado_por, convite_pendente, convite_enviado_em, ' +
  'ultimo_acesso_em, created_at';

const idUsuario = z.guid({ error: m('validacao.usuarioInvalido') }).transform((v) => v.toLowerCase());
const perfil = z.enum(PERFIS, { error: m('validacao.perfil') });

const usuarioDaResposta = (u, sessao) => ({
  id: u.id,
  nome: u.nome ?? null,
  email: u.email,
  perfil: u.perfil,
  dono: u.dono === true,
  status: statusDoConvite(u),
  conviteEnviadoEm: u.convite_enviado_em ?? null,
  ultimoAcessoEm: u.ultimo_acesso_em ?? null,
  voce: u.id === sessao.usuario,
});

/** Proprietário primeiro, depois por nome (sem nome no fim), depois por e-mail. */
function ordenar(a, b) {
  if (a.dono !== b.dono) return a.dono ? -1 : 1;
  if (!a.nome !== !b.nome) return a.nome ? -1 : 1;
  const porNome = (a.nome ?? '').localeCompare(b.nome ?? '', 'pt-BR', { sensitivity: 'base' });
  return porNome || a.email.localeCompare(b.email);
}

/**
 * Empresa cujos usuários a ação mexe. Sem `clienteUuid`: a da sessão. Com: um cliente desta Administradora (só papel
 * `pai`; cliente mandando `clienteUuid`, ou cliente de outra Administradora, = 404).
 */
async function empresaAlvo(sessao, clienteUuid) {
  let q = supabase.from('empresas').select('uuid, nome, email, destinataria, empresaPai_uuid');
  if (clienteUuid) {
    if (sessao.papel !== 'pai') throw new HttpError(404, 'clientes.naoEncontrado', 'nao_encontrada');
    q = q.eq('uuid', clienteUuid).eq('empresaPai_uuid', sessao.sub);
  } else {
    q = q.eq('uuid', sessao.sub);
  }
  const { data, error } = await q.limit(1);
  if (error) throw falhaNoBanco('Erro ao buscar a empresa', error);
  const empresa = decifrarLinha('empresas', data?.[0] ?? null);
  if (!empresa || (clienteUuid && empresa.destinataria === true)) {
    throw new HttpError(404, 'clientes.naoEncontrado', 'nao_encontrada');
  }
  return empresa;
}

/**
 * 015: no cliente, só Admin é responsável por chamado. Rebaixado para Analista, ele sai dos chamados do cliente dele (sem
 * evento por chamado; só a contagem no log). Da Administradora, qualquer perfil continua.
 */
async function tirarResponsavelDoCliente(clienteUuid, usuarioId) {
  const { data, error } = await supabase
    .from('tasks')
    .update({ responsavel_usuario: null })
    .eq('empresa_origem_uuid', clienteUuid)
    .eq('responsavel_usuario', usuarioId)
    .select('id');
  if (error) throw falhaNoBanco('Erro ao tirar o responsável dos chamados', error);
  if (data?.length) {
    // eslint-disable-next-line no-console
    console.log(`[usuarios] rebaixado para Analista: saiu de responsável de ${data.length} chamado(s)`);
  }
}

/** Usuário da empresa alvo, ou 404. */
async function usuarioDa(empresa, id, colunas = `${COLUNAS_USUARIO}, senha`) {
  const { data, error } = await supabase
    .from('usuarios')
    .select(colunas)
    .eq('id', id)
    .eq('empresa_uuid', empresa.uuid)
    .limit(1);
  if (error) throw falhaNoBanco('Erro ao buscar o usuário', error);
  const u = decifrarLinha('usuarios', data?.[0] ?? null);
  if (!u) throw new HttpError(404, 'usuarios.naoEncontrado', 'nao_encontrada');
  return u;
}

function erroDoBanco(contexto, error) {
  if (error?.code === 'IS404') return new HttpError(404, 'clientes.naoEncontrado', 'nao_encontrada');
  if (error?.code === 'IS409' || error?.code === '23505') {
    return new HttpError(409, 'clientes.emailEmUso', 'email_em_uso');
  }
  if (error?.code === 'IS422') {
    return new HttpError(422, 'usuarios.limite', 'limite_usuarios', { max: LIMITE_USUARIOS });
  }
  return falhaNoBanco(contexto, error);
}

const alvo = z.object({ clienteUuid: uuidCliente.optional() });

export const usuariosActions = {
  /** Usuários da empresa (ou do cliente), proprietário primeiro. */
  listUsuarios: {
    papeis: ['pai', 'filha'],
    schema: alvo,
    run: async ({ input, sessao }) => {
      const empresa = await empresaAlvo(sessao, input.clienteUuid);
      const { data, error } = await supabase.from('usuarios').select(COLUNAS_USUARIO).eq('empresa_uuid', empresa.uuid);
      if (error) throw falhaNoBanco('Erro ao buscar os usuários', error);
      return decifrarLinhas('usuarios', data)
        .map((u) => usuarioDaResposta(u, sessao))
        .sort(ordenar);
    },
  },

  /** Cria um usuário pendente (nunca proprietário) e envia o convite. */
  createUsuario: {
    papeis: ['pai', 'filha'],
    schema: alvo.extend({
      nome: nomePessoa,
      email: emailSchema,
      perfil,
      idioma: z.enum(IDIOMAS, { error: m('validacao.idioma') }),
    }),
    run: async ({ input, sessao, t }) => {
      const empresa = await empresaAlvo(sessao, input.clienteUuid);
      await exigirLimiteHora(administradoraDe(empresa));
      // O banco confere de novo sob um lock (criar_usuario); aqui também as linhas legadas de empresas.
      if (await emailEmUso(input.email)) throw new HttpError(409, 'clientes.emailEmUso', 'email_em_uso');
      const { email: emailCifrado, email_hash: emailHash } = await paraGravar(supabase, 'usuarios', {
        email: input.email,
      });
      const senha = await senhaAleatoria();
      const { data, error } = await supabase.rpc('criar_usuario', {
        p_empresa: empresa.uuid,
        p_nome: input.nome,
        p_email_cifrado: emailCifrado,
        p_email_hash: emailHash,
        p_perfil: input.perfil,
        p_idioma: input.idioma,
        p_senha_hash: senha,
        p_convidado_por: sessao.usuario,
      });
      if (error) throw erroDoBanco('Erro ao criar o usuário', error);
      const usuario = {
        id: data.id,
        empresa_uuid: empresa.uuid,
        nome: input.nome,
        email: input.email,
        senha,
        perfil: input.perfil,
        dono: false,
        idioma: input.idioma,
        convidado_por: sessao.usuario,
        convite_pendente: true,
        convite_enviado_em: null,
      };
      const enviado = await enviarConvite({ usuario, contexto: await contextoDoConvite(usuario), trocarSenha: false });
      return {
        usuario: usuarioDaResposta(
          { ...usuario, convite_enviado_em: enviado ? new Date().toISOString() : null },
          sessao
        ),
        convite: { enviado },
        message: enviado ? t('usuarios.criado', { email: input.email }) : t('usuarios.criadoSemConvite'),
      };
    },
  },

  /** Troca o perfil e/ou o nome. O perfil do proprietário e o próprio perfil não mudam. */
  updateUsuario: {
    papeis: ['pai', 'filha'],
    schema: alvo
      .extend({ id: idUsuario, perfil: perfil.optional(), nome: nomePessoa.optional() })
      .refine((v) => v.perfil !== undefined || v.nome !== undefined, m('validacao.alteracaoVazia')),
    run: async ({ input, sessao, t }) => {
      const empresa = await empresaAlvo(sessao, input.clienteUuid);
      const atual = await usuarioDa(empresa, input.id);
      const mudancas = {};
      if (input.perfil !== undefined && input.perfil !== atual.perfil) {
        if (atual.dono) throw new HttpError(400, 'usuarios.donoImutavel', 'dono_imutavel');
        if (atual.id === sessao.usuario) throw new HttpError(400, 'usuarios.proprioPerfil', 'proprio_perfil');
        mudancas.perfil = input.perfil;
      }
      if (input.nome !== undefined && input.nome !== atual.nome) mudancas.nome = input.nome;
      let usuario = atual;
      if (Object.keys(mudancas).length) {
        let q = supabase.from('usuarios').update(mudancas).eq('id', atual.id).eq('empresa_uuid', empresa.uuid);
        // O proprietário nunca é rebaixado, nem numa corrida.
        if (mudancas.perfil) q = q.eq('dono', false);
        const { data, error } = await q.select(COLUNAS_USUARIO);
        if (error) throw falhaNoBanco('Erro ao atualizar o usuário', error);
        if (!data?.length) throw new HttpError(404, 'usuarios.naoEncontrado', 'nao_encontrada');
        usuario = decifrarLinha('usuarios', data[0]);
        if (mudancas.perfil === 'analista' && empresa.destinataria !== true) {
          await tirarResponsavelDoCliente(empresa.uuid, usuario.id);
        }
      }
      return { usuario: usuarioDaResposta(usuario, sessao), message: t('usuarios.atualizado') };
    },
  },

  /** Reenvia o convite de um usuário pendente (60 s entre envios, 30 por hora por Administradora). */
  resendConviteUsuario: {
    papeis: ['pai', 'filha'],
    schema: alvo.extend({ id: idUsuario }),
    run: async ({ input, sessao, t }) => {
      const empresa = await empresaAlvo(sessao, input.clienteUuid);
      const usuario = await usuarioDa(empresa, input.id);
      if (!usuario.convite_pendente) throw new HttpError(400, 'usuarios.jaAtivo', 'ja_ativo');
      exigirIntervalo(usuario, 'usuarios.aguardeReenvio');
      await exigirLimiteHora(administradoraDe(empresa));
      const enviado = await enviarConvite({ usuario, contexto: await contextoDoConvite(usuario), trocarSenha: true });
      return {
        convite: { enviado },
        message: enviado ? t('clientes.conviteReenviado', { email: usuario.email }) : t('clientes.conviteFalhou'),
      };
    },
  },

  /**
   * Remove o acesso (apaga a linha; a sessão dele cai na próxima requisição). O proprietário e a própria pessoa não
   * saem. As mensagens e os chamados dele ficam, com o nome gravado (FK on delete set null).
   */
  deleteUsuario: {
    papeis: ['pai', 'filha'],
    schema: alvo.extend({ id: idUsuario }),
    run: async ({ input, sessao, t }) => {
      const empresa = await empresaAlvo(sessao, input.clienteUuid);
      const usuario = await usuarioDa(empresa, input.id, 'id, nome, email, dono');
      if (usuario.dono) throw new HttpError(400, 'usuarios.donoImutavel', 'dono_imutavel');
      if (usuario.id === sessao.usuario) throw new HttpError(400, 'usuarios.removerASi', 'remover_a_si');
      const { data, error } = await supabase
        .from('usuarios')
        .delete()
        .eq('id', usuario.id)
        .eq('empresa_uuid', empresa.uuid)
        .eq('dono', false)
        .select('id');
      if (error) throw falhaNoBanco('Erro ao remover o usuário', error);
      if (!data?.length) throw new HttpError(404, 'usuarios.naoEncontrado', 'nao_encontrada');
      return { message: t('usuarios.removido', { nome: usuario.nome || usuario.email }) };
    },
  },

  /** O nome da própria pessoa (qualquer perfil). Aparece nas conversas dos chamados a partir de agora. */
  updateMeusDados: {
    papeis: ['pai', 'filha'],
    perfis: ['admin', 'analista'],
    contaInativa: true,
    schema: z.object({ nome: nomePessoa }),
    run: async ({ input, sessao, t }) => {
      const { data, error } = await supabase
        .from('usuarios')
        .update({ nome: input.nome })
        .eq('id', sessao.usuario)
        .eq('empresa_uuid', sessao.sub)
        .select('id, nome');
      if (error) throw falhaNoBanco('Erro ao salvar o nome', error);
      if (!data?.length) throw new HttpError(401, 'http.sessaoInvalida', 'sessao_invalida');
      return { usuario: { id: data[0].id, nome: data[0].nome }, message: t('usuarios.dadosSalvos') };
    },
  },

  /**
   * Troca a própria senha (qualquer perfil): confere a atual, grava a nova e incrementa `sessao_versao` (as outras
   * sessões dessa pessoa caem). Devolve um token novo para ela continuar logada. Senha atual errada = 400
   * `senha_atual_incorreta` (e não 401: um 401 desloga o front).
   */
  changePassword: {
    papeis: ['pai', 'filha'],
    perfis: ['admin', 'analista'],
    contaInativa: true,
    schema: z.object({
      senhaAtual: z
        .string({ error: m('validacao.senhaObrigatoria') })
        .min(1, m('validacao.senhaObrigatoria'))
        .max(SENHA_MAX, m('usuarios.senhaAtualIncorreta')),
      novaSenha,
    }),
    run: async ({ input, sessao, t }) => {
      const { data: linha, error } = await supabase
        .from('usuarios')
        .select('id, senha, perfil, sessao_versao')
        .eq('id', sessao.usuario)
        .eq('empresa_uuid', sessao.sub)
        .maybeSingle();
      if (error) throw falhaNoBanco('Erro ao buscar o usuário', error);
      if (!linha) throw new HttpError(401, 'http.sessaoInvalida', 'sessao_invalida');
      if (!(await bcrypt.compare(input.senhaAtual, linha.senha))) {
        throw new HttpError(400, 'usuarios.senhaAtualIncorreta', 'senha_atual_incorreta');
      }
      const erro = () => new HttpError(400, 'usuarios.senhaAtualIncorreta', 'senha_atual_incorreta');
      const nova = await gravarSenha(linha.id, linha.senha, input.novaSenha, erro);
      const token = assinarSessao({
        usuario: { id: linha.id, perfil: linha.perfil, sessao_versao: nova.sessao_versao },
        empresa: { uuid: sessao.sub, destinataria: sessao.papel === 'pai', empresaPai_uuid: sessao.pai },
      });
      return { token, message: t('usuarios.senhaAlterada') };
    },
  },
};
