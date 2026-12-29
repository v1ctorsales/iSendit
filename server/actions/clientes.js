import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { verificarTokenSenha } from '../auth.js';
import {
  contextoDoConvite,
  enviarConvite,
  exigirIntervalo,
  exigirLimiteHora,
  hashDoPendente,
  senhaAleatoria,
} from '../convites.js';
import { HttpError } from '../http.js';
import { IDIOMAS, m } from '../i18n.js';
import { decifrarLinha, decifrarLinhas, paraGravar } from '../campos-cifrados.js';
import { emailEmUso } from '../empresas-por-email.js';
import { registrarEvento } from '../eventos-seguranca.js';
import { provedorAtivo } from '../ia/provedor.js';
import { falhaNoBanco, supabase } from '../supabase.js';
import { texto } from '../validar.js';
import { DIAS_TESTE } from '../conta.js';
import {
  COLUNAS_LOGIN,
  contaDoUsuario,
  empresaDoUsuario,
  idiomaSalvo,
  nomePessoa,
  novaSenha,
  respostaDeLogin,
  statusDoConvite,
} from './conta-comum.js';

/*
 * Clientes da Administradora (no banco: empresas com destinataria = false e "empresaPai_uuid" = Administradora).
 * Migration 009 (convite) e 012 (usuários): o cliente novo nasce com um usuário PROPRIETÁRIO pendente (o responsável),
 * que recebe o convite. O status do cliente é o do proprietário. A Administradora vem sempre do token (`sessao.sub`); um
 * uuid de cliente no body só vale depois de conferido contra ela (senão, 404).
 */

// Compatibilidade: os testes e o e-mail importavam daqui.
export { emailDeConvite, INTERVALO_REENVIO_S, LIMITE_CONVITES_HORA } from '../convites.js';
export { reenviarConvitePorEsqueci } from '../convites.js';

const COLUNAS_CLIENTE = 'uuid, nome, email, destinataria, idioma, ia_ativa, ia_ativada_em';
const COLUNAS_DONO = 'id, empresa_uuid, nome, email, senha, perfil, dono, idioma, convite_pendente, convite_enviado_em';

/** E-mail normalizado: sem espaços nas pontas, minúsculo, formato válido. */
export const emailSchema = z
  .string({ error: m('validacao.informe', { rotulo: 'email' }) })
  .trim()
  .toLowerCase()
  .min(1, m('validacao.informe', { rotulo: 'email' }))
  .max(254, m('validacao.max', { rotulo: 'email', max: 254 }))
  .pipe(z.email({ error: m('validacao.emailInvalido') }));

export const uuidCliente = z.guid({ error: m('validacao.clienteInvalido') }).transform((v) => v.toLowerCase());
const nomeCliente = texto('nomeCliente', { max: 100 });

/** ativo | pendente | expirado | nao_enviado: o do usuário proprietário (calculado aqui, a tela só mostra). */
export const statusDoCliente = statusDoConvite;

const clienteDaResposta = (c, dono, localidades = [], usuarios = dono ? 1 : 0) => ({
  uuid: c.uuid,
  nome: c.nome,
  email: dono?.email ?? c.email,
  status: statusDoConvite(dono ?? { convite_pendente: false }),
  conviteEnviadoEm: dono?.convite_enviado_em ?? null,
  localidades,
  usuarios,
  // 025: Pedir com IA, ligado pela Administradora (padrão desligado).
  iaAtiva: c.ia_ativa === true,
  iaAtivadaEm: c.ia_ativada_em ?? null,
});

async function administradora(sessao) {
  const { data, error } = await supabase
    .from('empresas')
    .select('uuid, nome, email, destinataria, empresaPai_uuid')
    .eq('uuid', sessao.sub)
    .maybeSingle();
  if (error) throw falhaNoBanco('Erro ao buscar a administradora', error);
  if (!data) throw new HttpError(401, 'http.sessaoInvalida', 'sessao_invalida');
  return decifrarLinha('empresas', data);
}

/** Cliente desta Administradora, ou 404 (de outra Administradora, uma Administradora, inexistente). */
export async function clienteDa(sessao, uuid, colunas = COLUNAS_CLIENTE) {
  const { data, error } = await supabase
    .from('empresas')
    .select(colunas)
    .eq('uuid', uuid)
    .eq('empresaPai_uuid', sessao.sub)
    .limit(1);
  if (error) throw falhaNoBanco('Erro ao buscar o cliente', error);
  const c = data?.[0];
  if (!c || c.destinataria === true) throw new HttpError(404, 'clientes.naoEncontrado', 'nao_encontrada');
  return decifrarLinha('empresas', c);
}

/** Usuário proprietário de uma empresa (ou null, numa empresa ainda não migrada). */
async function donoDe(empresaUuid) {
  const { data, error } = await supabase
    .from('usuarios')
    .select(COLUNAS_DONO)
    .eq('empresa_uuid', empresaUuid)
    .eq('dono', true)
    .limit(1);
  if (error) throw falhaNoBanco('Erro ao buscar o proprietário', error);
  return decifrarLinha('usuarios', data?.[0] ?? null);
}

/**
 * Usuários de várias empresas numa consulta só: `Map<empresa, { dono, total }>` (o status de cada cliente e o "N
 * usuários" da lista).
 */
export async function usuariosPorEmpresa(uuids) {
  const mapa = new Map();
  if (!uuids.length) return mapa;
  const { data, error } = await supabase
    .from('usuarios')
    .select('id, empresa_uuid, email, dono, convite_pendente, convite_enviado_em')
    .in('empresa_uuid', uuids);
  if (error) throw falhaNoBanco('Erro ao buscar os usuários dos clientes', error);
  for (const u of decifrarLinhas('usuarios', data)) {
    const item = mapa.get(u.empresa_uuid) ?? { dono: null, total: 0 };
    item.total++;
    if (u.dono) item.dono = u;
    mapa.set(u.empresa_uuid, item);
  }
  return mapa;
}

function erroDoBanco(contexto, error) {
  if (error?.code === 'IS404') return new HttpError(404, 'clientes.naoEncontrado', 'nao_encontrada');
  if (error?.code === 'IS409' || error?.code === '23505') {
    return new HttpError(409, 'clientes.emailEmUso', 'email_em_uso');
  }
  return falhaNoBanco(contexto, error);
}

const tokenSchema = z.object({ token: texto('link', { max: 2000 }) });

export const clientesActions = {
  /**
   * Clientes da Administradora, por nome, com status (do proprietário), localidades e quantos usuários têm. Clientes e
   * localidades em paralelo; os usuários de todos os clientes numa consulta só (sem N+1).
   */
  listClientes: {
    papeis: ['pai'],
    run: async ({ sessao }) => {
      const [clientes, locs] = await Promise.all([
        supabase.from('empresas').select(COLUNAS_CLIENTE).eq('empresaPai_uuid', sessao.sub),
        supabase
          .from('localidades')
          .select('nome, filha_uuid')
          .eq('empresa', sessao.sub)
          .order('nome', { ascending: true }),
      ]);
      if (clientes.error) throw falhaNoBanco('Erro ao buscar os clientes', clientes.error);
      if (locs.error) throw falhaNoBanco('Erro ao buscar as localidades', locs.error);
      const lista = decifrarLinhas('empresas', clientes.data).filter((c) => c.destinataria !== true);
      const usuarios = await usuariosPorEmpresa(lista.map((c) => c.uuid));
      const porCliente = new Map();
      for (const l of locs.data ?? []) {
        if (!l.filha_uuid) continue;
        if (!porCliente.has(l.filha_uuid)) porCliente.set(l.filha_uuid, []);
        porCliente.get(l.filha_uuid).push(l.nome);
      }
      return lista
        .map((c) => {
          const u = usuarios.get(c.uuid);
          return clienteDaResposta(c, u?.dono ?? null, porCliente.get(c.uuid) ?? [], u?.total ?? 0);
        })
        .sort((a, b) => (a.nome ?? '').localeCompare(b.nome ?? '', 'pt-BR', { sensitivity: 'base' }));
    },
  },

  /** Cria o cliente e o usuário proprietário dele (pendente, com o nome do responsável) e envia o convite. */
  createCliente: {
    papeis: ['pai'],
    schema: z.object({
      nome: nomeCliente,
      nomeResponsavel: texto('nomeResponsavel', { max: 100, linha: true }),
      email: emailSchema,
      idioma: z.enum(IDIOMAS, { error: m('validacao.idioma') }),
    }),
    run: async ({ input, sessao, t }) => {
      await exigirLimiteHora(sessao.sub);
      const admin = await administradora(sessao);
      // E-mail cifrado + índice cego (010). A função confere o hash sob um lock; as linhas legadas (texto puro, sem
      // hash) são conferidas aqui antes, sem diferenciar maiúsculas.
      if (await emailEmUso(input.email)) throw new HttpError(409, 'clientes.emailEmUso', 'email_em_uso');
      const { email: emailEmpresa, email_hash: emailHash } = await paraGravar(supabase, 'empresas', {
        email: input.email,
      });
      const { email: emailUsuario } = await paraGravar(supabase, 'usuarios', { email: input.email });
      const senha = await senhaAleatoria();
      const { data, error } = await supabase.rpc('criar_cliente_com_usuario', {
        p_pai: sessao.sub,
        p_nome_empresa: input.nome,
        p_email_cifrado_empresa: emailEmpresa,
        p_email_cifrado_usuario: emailUsuario,
        p_email_hash: emailHash,
        p_nome_responsavel: input.nomeResponsavel,
        p_idioma: input.idioma,
        p_senha_hash: senha,
        p_convidado_por: sessao.usuario ?? null,
      });
      if (error) throw erroDoBanco('Erro ao criar o cliente', error);
      const cliente = { uuid: data.uuid, nome: data.nome, email: input.email, destinataria: false };
      const dono = {
        id: data.usuario,
        empresa_uuid: data.uuid,
        nome: input.nomeResponsavel,
        email: input.email,
        senha,
        perfil: 'admin',
        dono: true,
        idioma: input.idioma,
        convite_pendente: true,
      };
      const enviado = await enviarConvite({
        usuario: dono,
        contexto: { empresa: cliente, administradora: admin, convidante: admin, tipo: 'cliente' },
        trocarSenha: false,
      });
      return {
        cliente: clienteDaResposta(cliente, {
          ...dono,
          convite_enviado_em: enviado ? new Date().toISOString() : null,
        }),
        convite: { enviado },
        message: enviado ? t('clientes.criado', { email: input.email }) : t('clientes.criadoSemConvite'),
      };
    },
  },

  /**
   * Nome sempre; e-mail só com o convite do proprietário pendente (troca o e-mail do proprietário e o de contato da
   * empresa, e reenvia o convite para o endereço novo).
   */
  updateCliente: {
    papeis: ['pai'],
    schema: z.object({ uuid: uuidCliente, nome: nomeCliente.optional(), email: emailSchema.optional() }),
    run: async ({ input, sessao, t }) => {
      const atual = await clienteDa(sessao, input.uuid);
      const dono = await donoDe(atual.uuid);
      const emailAtual = (dono?.email ?? atual.email ?? '').toLowerCase();
      const novoEmail = input.email && input.email !== emailAtual ? input.email : null;
      if (novoEmail) {
        if (!dono?.convite_pendente) throw new HttpError(400, 'clientes.emailBloqueado', 'email_bloqueado');
        if (await emailEmUso(novoEmail, { empresa: atual.uuid, usuario: dono.id })) {
          throw new HttpError(409, 'clientes.emailEmUso', 'email_em_uso');
        }
        exigirIntervalo(dono);
        await exigirLimiteHora(sessao.sub);
      }
      const mudancas = {};
      if (input.nome && input.nome !== atual.nome) mudancas.nome = input.nome;
      // E-mail novo: cifrado, com o índice cego (010), na empresa (contato) e no proprietário (login).
      if (novoEmail) Object.assign(mudancas, await paraGravar(supabase, 'empresas', { email: novoEmail }));
      let cliente = atual;
      if (Object.keys(mudancas).length) {
        const { data, error } = await supabase
          .from('empresas')
          .update(mudancas)
          .eq('uuid', atual.uuid)
          .eq('empresaPai_uuid', sessao.sub)
          .select(COLUNAS_CLIENTE);
        if (error) throw falhaNoBanco('Erro ao atualizar o cliente', error);
        if (!data?.length) throw new HttpError(404, 'clientes.naoEncontrado', 'nao_encontrada');
        cliente = decifrarLinha('empresas', data[0]);
      }
      if (!novoEmail) {
        const u = await usuariosPorEmpresa([cliente.uuid]);
        return {
          cliente: clienteDaResposta(cliente, dono, [], u.get(cliente.uuid)?.total ?? 0),
          message: t('clientes.atualizado'),
        };
      }

      const doUsuario = await paraGravar(supabase, 'usuarios', { email: novoEmail });
      const { data: linhas, error } = await supabase
        .from('usuarios')
        .update(doUsuario)
        .eq('id', dono.id)
        .eq('convite_pendente', true)
        .select('id');
      if (error) throw erroDoBanco('Erro ao atualizar o e-mail do proprietário', error);
      if (!linhas?.length) throw new HttpError(400, 'clientes.emailBloqueado', 'email_bloqueado');

      const admin = await administradora(sessao);
      const enviado = await enviarConvite({
        usuario: { ...dono, email: novoEmail },
        contexto: { empresa: cliente, administradora: admin, convidante: admin, tipo: 'cliente' },
        trocarSenha: true,
      });
      const final = await donoDe(cliente.uuid);
      const u = await usuariosPorEmpresa([cliente.uuid]);
      return {
        cliente: clienteDaResposta(cliente, final, [], u.get(cliente.uuid)?.total ?? 0),
        convite: { enviado },
        message: enviado ? t('clientes.atualizadoConvite', { email: novoEmail }) : t('clientes.atualizadoSemConvite'),
      };
    },
  },

  /** Reenvia o convite do proprietário do cliente. */
  resendConvite: {
    papeis: ['pai'],
    schema: z.object({ uuid: uuidCliente }),
    run: async ({ input, sessao, t }) => {
      const cliente = await clienteDa(sessao, input.uuid);
      const dono = await donoDe(cliente.uuid);
      if (!dono?.convite_pendente) throw new HttpError(400, 'clientes.jaAtivo', 'ja_ativo');
      exigirIntervalo(dono);
      await exigirLimiteHora(sessao.sub);
      const admin = await administradora(sessao);
      const enviado = await enviarConvite({
        usuario: dono,
        contexto: { empresa: cliente, administradora: admin, convidante: admin, tipo: 'cliente' },
        trocarSenha: true,
      });
      return {
        convite: { enviado },
        message: enviado ? t('clientes.conviteReenviado', { email: dono.email }) : t('clientes.conviteFalhou'),
      };
    },
  },

  /**
   * Pedir com IA (025): liga ou desliga para um cliente. Ligar exige um provedor configurado (409 `ia_indisponivel`) e
   * grava quando e quem ligou; desligar funciona sempre e mantém esse registro. Os chamados já criados não mudam.
   */
  setClienteIa: {
    papeis: ['pai'],
    schema: z.object({ uuid: uuidCliente, ativa: z.boolean({ error: m('validacao.iaAtiva') }) }),
    run: async ({ input, sessao, t }) => {
      const cliente = await clienteDa(sessao, input.uuid);
      if (input.ativa && !provedorAtivo()) throw new HttpError(409, 'clientes.iaIndisponivel', 'ia_indisponivel');
      const mudancas = input.ativa
        ? { ia_ativa: true, ia_ativada_em: new Date().toISOString(), ia_ativada_por: sessao.usuario ?? null }
        : { ia_ativa: false };
      const { data, error } = await supabase
        .from('empresas')
        .update(mudancas)
        .eq('uuid', cliente.uuid)
        .eq('empresaPai_uuid', sessao.sub)
        .select('uuid, ia_ativa, ia_ativada_em');
      if (error) throw falhaNoBanco('Erro ao ligar ou desligar a IA do cliente', error);
      const linha = data?.[0];
      if (!linha) throw new HttpError(404, 'clientes.naoEncontrado', 'nao_encontrada');
      return {
        cliente: { uuid: linha.uuid, iaAtiva: linha.ia_ativa === true, iaAtivadaEm: linha.ia_ativada_em ?? null },
        message: t(input.ativa ? 'clientes.iaLigada' : 'clientes.iaDesligada', { nome: cliente.nome ?? '' }),
      };
    },
  },

  /**
   * Irreversível. Sem a caixa, as localidades ficam com a Administradora, sem cliente; com, saem junto. Os usuários do
   * cliente saem com a empresa (FK on delete cascade, 012): o token deles passa a dar 401.
   */
  deleteCliente: {
    papeis: ['pai'],
    schema: z.object({
      uuid: uuidCliente,
      excluirLocalidades: z.boolean({ error: m('validacao.excluirLocalidades') }).default(false),
    }),
    run: async ({ input, sessao, t }) => {
      const cliente = await clienteDa(sessao, input.uuid);
      const { data, error } = await supabase.rpc('excluir_cliente', {
        p_pai: sessao.sub,
        p_cliente: input.uuid,
        p_excluir_localidades: input.excluirLocalidades,
      });
      if (error) throw erroDoBanco('Erro ao excluir o cliente', error);
      const r = data ?? {};
      return {
        message: t('clientes.excluido', { nome: cliente.nome ?? '' }),
        localidadesExcluidas: r.localidades_excluidas ?? 0,
        localidadesSemCliente: r.localidades_sem_cliente ?? 0,
        interfaces: r.interfaces ?? 0,
        objetos: r.objetos ?? 0,
      };
    },
  },

  /**
   * Página do convite (de cliente ou de usuário): válido = dados para a tela; inválido = `{ valid: false }` (sem dizer
   * por quê). `nome` = nome da empresa (como antes), `email` = login do usuário, `administradora`, `idioma`; desde a 012
   * também `empresa` (nome da empresa do usuário), `convidadoPor` (quem convidou), `perfil` e `precisaNome` (o usuário
   * ainda não tem nome: a página pede). Desde a 013, `tipo`: 'cadastro' (confirmação do cadastro pelo site: o teste
   * começa ao criar a senha) ou 'convite'.
   */
  validateConvite: {
    auth: false,
    schema: tokenSchema,
    run: async ({ input }) => {
      const ok = await verificarTokenSenha(input.token, 'convite', hashDoPendente);
      if (!ok) return { valid: false };
      const { data: linha, error } = await supabase
        .from('usuarios')
        .select('id, empresa_uuid, nome, email, perfil, dono, idioma, convidado_por')
        .eq('id', ok.uuid)
        .maybeSingle();
      if (error) throw falhaNoBanco('Erro ao buscar o convite', error);
      const usuario = decifrarLinha('usuarios', linha);
      if (!usuario) return { valid: false };
      const ctx = await contextoDoConvite(usuario);
      if (!ctx) return { valid: false };
      return {
        valid: true,
        nome: ctx.empresa.nome,
        email: usuario.email,
        administradora: ctx.administradora?.nome ?? '',
        idioma: idiomaSalvo(usuario.idioma),
        empresa: ctx.empresa.nome,
        convidadoPor: ctx.convidante.nome,
        perfil: usuario.perfil,
        precisaNome: !usuario.nome,
        tipo: ctx.tipo === 'cadastro' ? 'cadastro' : 'convite',
      };
    },
  },

  /**
   * Define a senha (e o nome, se o usuário ainda não tem) e entra. Atômico: só vence quem ainda encontra o usuário
   * pendente com o hash que assinou o token.
   */
  acceptConvite: {
    auth: false,
    schema: tokenSchema.extend({ newPassword: novaSenha, nome: nomePessoa.optional() }),
    run: async ({ input, req }) => {
      const ok = await verificarTokenSenha(input.token, 'convite', hashDoPendente);
      if (!ok) throw new HttpError(400, 'clientes.conviteInvalido', 'convite_invalido');
      const { data: atual, error: e } = await supabase.from('usuarios').select('nome').eq('id', ok.uuid).maybeSingle();
      if (e) throw falhaNoBanco('Erro ao buscar o convite', e);
      if (!atual) throw new HttpError(400, 'clientes.conviteInvalido', 'convite_invalido');
      if (!atual.nome && !input.nome) throw new HttpError(400, 'usuarios.nomeObrigatorio', 'validacao');

      // 013: tudo numa transação (aceitar_convite): a senha e o pendente do usuário (só se ainda pendente com o hash
      // que assinou o link), o pendente da empresa (proprietário) e o início do teste (cadastro pelo site).
      const senha = await bcrypt.hash(input.newPassword, 10);
      const { data: r, error } = await supabase.rpc('aceitar_convite', {
        p_usuario: ok.uuid,
        p_hash_antigo: ok.senhaHash,
        p_senha_nova: senha,
        p_nome: atual.nome ? null : input.nome,
        p_dias_teste: DIAS_TESTE,
      });
      if (error) throw falhaNoBanco('Erro ao aceitar o convite', error);
      if (r?.ok !== true) throw new HttpError(400, 'clientes.conviteInvalido', 'convite_invalido');

      const { data: linha, error: e2 } = await supabase
        .from('usuarios')
        .select(COLUNAS_LOGIN)
        .eq('id', ok.uuid)
        .maybeSingle();
      if (e2) throw falhaNoBanco('Erro ao buscar o usuário', e2);
      const usuario = decifrarLinha('usuarios', linha);
      const empresa = usuario ? await empresaDoUsuario(usuario) : null;
      if (!empresa) throw new HttpError(400, 'clientes.conviteInvalido', 'convite_invalido');
      const conta = await contaDoUsuario(usuario, empresa);
      await registrarEvento({ usuario: usuario.id, tipo: 'login', req });
      return { ...respostaDeLogin({ usuario, empresa, conta }), iniciouTeste: r.iniciou_teste === true };
    },
  },
};
