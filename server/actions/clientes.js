import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { assinarConvite, CONVITE_EXPIRA_DIAS, verificarTokenSenha } from '../auth.js';
import { env } from '../env.js';
import { HttpError } from '../http.js';
import { bloco, IDIOMAS, m } from '../i18n.js';
import { enviarEmail, escapeHtml, mascararEmail } from '../mailer.js';
import { decifrarLinha, decifrarLinhas, paraGravar } from '../campos-cifrados.js';
import { empresasPorEmail } from '../empresas-por-email.js';
import { falhaNoBanco, supabase } from '../supabase.js';
import { texto } from '../validar.js';
import { COLUNAS_LOGIN, idiomaSalvo, novaSenha, respostaDeLogin } from './conta-comum.js';

/*
 * Clientes da Administradora (no banco: empresas com destinataria = false e "empresaPai_uuid" = Administradora).
 * Convite por e-mail: a conta nasce pendente (convite_pendente = true) com uma senha aleatória que ninguém conhece;
 * o link (JWT purpose 'convite', 7 dias, assinado com o hash dessa senha) leva à página que define a senha.
 * Migration 009. A Administradora vem sempre do token (`sessao.sub`); um uuid de cliente no body só vale depois
 * de conferido contra ela (senão, 404).
 */

/** Intervalo mínimo entre dois convites para o mesmo cliente. */
export const INTERVALO_REENVIO_S = 60;
/** Convites (criações + reenvios) por Administradora por hora: protege a reputação do domínio no Resend. */
export const LIMITE_CONVITES_HORA = 30;
const DIA_MS = 24 * 60 * 60 * 1000;
const COLUNAS_CLIENTE = 'uuid, nome, email, destinataria, idioma, convite_pendente, convite_enviado_em';

/** E-mail normalizado: sem espaços nas pontas, minúsculo, formato válido. */
const emailSchema = z
  .string({ error: m('validacao.informe', { rotulo: 'email' }) })
  .trim()
  .toLowerCase()
  .min(1, m('validacao.informe', { rotulo: 'email' }))
  .max(254, m('validacao.max', { rotulo: 'email', max: 254 }))
  .pipe(z.email({ error: m('validacao.emailInvalido') }));

const uuidCliente = z.guid({ error: m('validacao.clienteInvalido') }).transform((v) => v.toLowerCase());
const nomeCliente = texto('nomeCliente', { max: 100 });

/** ativo | pendente | expirado | nao_enviado (calculado aqui, a tela só mostra). */
export function statusDoCliente(c, agora = Date.now()) {
  if (!c.convite_pendente) return 'ativo';
  if (!c.convite_enviado_em) return 'nao_enviado';
  return agora - new Date(c.convite_enviado_em).getTime() >= CONVITE_EXPIRA_DIAS * DIA_MS ? 'expirado' : 'pendente';
}

const clienteDaResposta = (c, localidades = []) => ({
  uuid: c.uuid,
  nome: c.nome,
  email: c.email,
  status: statusDoCliente(c),
  conviteEnviadoEm: c.convite_enviado_em ?? null,
  localidades,
});

/** Senha que ninguém conhece (a coluna é NOT NULL); trocá-la invalida o link de convite anterior. */
const senhaAleatoria = () => bcrypt.hash(randomBytes(32).toString('hex'), 10);

/** E-mail já usado por outra empresa: pelo índice cego (010) ou, nas linhas legadas sem hash, sem diferenciar maiúsculas. */
async function emailEmUso(email, excetoUuid) {
  const linhas = await empresasPorEmail(email, 'uuid', { limite: 3, legado: 'ilike' });
  return linhas.some((e) => e.uuid !== excetoUuid);
}

async function administradora(sessao) {
  const { data, error } = await supabase
    .from('empresas')
    .select('uuid, nome, email')
    .eq('uuid', sessao.sub)
    .maybeSingle();
  if (error) throw falhaNoBanco('Erro ao buscar a administradora', error);
  if (!data) throw new HttpError(401, 'http.sessaoInvalida', 'sessao_invalida');
  return decifrarLinha('empresas', data);
}

/** Cliente desta Administradora, ou 404 (de outra Administradora, uma Administradora, inexistente). */
async function clienteDa(sessao, uuid, colunas = COLUNAS_CLIENTE) {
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

/** 60 s entre convites do mesmo cliente. */
function exigirIntervalo(cliente, agora = Date.now()) {
  if (!cliente.convite_enviado_em) return;
  const passados = (agora - new Date(cliente.convite_enviado_em).getTime()) / 1000;
  if (passados < INTERVALO_REENVIO_S) {
    const segundos = Math.ceil(INTERVALO_REENVIO_S - passados);
    throw new HttpError(429, 'clientes.aguardeReenvio', 'aguarde_reenvio', { segundos }, { segundos });
  }
}

/** No máximo 30 convites por hora por Administradora (pelo convite_enviado_em dos clientes dela). */
async function exigirLimiteHora(paiUuid, agora = Date.now()) {
  const desde = new Date(agora - 60 * 60 * 1000).toISOString();
  const { data, error } = await supabase
    .from('empresas')
    .select('uuid')
    .eq('empresaPai_uuid', paiUuid)
    .gte('convite_enviado_em', desde)
    .limit(LIMITE_CONVITES_HORA);
  if (error) throw falhaNoBanco('Erro ao contar os convites', error);
  if ((data?.length ?? 0) >= LIMITE_CONVITES_HORA) {
    throw new HttpError(429, 'clientes.limiteConvites', 'limite_convites', { max: LIMITE_CONVITES_HORA });
  }
}

/** E-mail do convite, no idioma do cliente. */
export function emailDeConvite(idioma, { administradora: admin, cliente, email, link }) {
  const b = bloco(idioma, 'email.convite');
  const f = (modelo) =>
    modelo
      .replace('{administradora}', admin)
      .replace('{cliente}', cliente)
      .replace('{email}', email)
      .replace('{dias}', String(CONVITE_EXPIRA_DIAS));
  const assunto = f(b.assunto);
  const linhas = [f(b.intro), f(b.oQueE), f(b.acao)];
  return {
    subject: assunto,
    html: `
<div style="font-family: Arial, Helvetica, sans-serif; color: #1f1f1f; line-height: 1.5; max-width: 560px;">
  <h1 style="font-size: 20px; color: #7D33A3;">${escapeHtml(b.titulo)}</h1>
  ${linhas.map((l) => `<p>${escapeHtml(l)}</p>`).join('\n  ')}
  <p style="margin: 24px 0;">
    <a href="${escapeHtml(link)}" style="background: #AD49E1; color: #ffffff; padding: 12px 20px; border-radius: 6px; text-decoration: none; font-weight: bold; display: inline-block;">${escapeHtml(b.botao)}</a>
  </p>
  <p>${escapeHtml(f(b.login))}</p>
  <p style="color: #555;">${escapeHtml(f(b.validade))}</p>
  <p style="color: #555;">${escapeHtml(b.ignore)}</p>
</div>`,
    text: `${b.titulo}

${linhas.join('\n\n')}
${link}

${f(b.login)}
${f(b.validade)}
${b.ignore}
`,
  };
}

/**
 * Envia o convite e espera o resultado. `trocarSenha`: troca a senha aleatória antes (reenvio: o link anterior
 * morre). Sucesso grava `convite_enviado_em`; falha só vai para o log (sem link nem token). Devolve `true`/`false`.
 */
export async function enviarConvite({ cliente, admin, trocarSenha }) {
  let senhaHash = cliente.senha;
  if (trocarSenha || !senhaHash) {
    senhaHash = await senhaAleatoria();
    const { data, error } = await supabase
      .from('empresas')
      .update({ senha: senhaHash })
      .eq('uuid', cliente.uuid)
      .eq('convite_pendente', true)
      .select('uuid');
    if (error) throw falhaNoBanco('Erro ao renovar o convite', error);
    if (!data?.length) throw new HttpError(400, 'clientes.jaAtivo', 'ja_ativo');
  }
  const token = assinarConvite({ uuid: cliente.uuid, senhaHash });
  const link = `${env.BASE_URL}/convite?token=${encodeURIComponent(token)}`;
  const destino = mascararEmail(cliente.email);
  try {
    const info = await enviarEmail({
      to: cliente.email,
      replyTo: admin.email || undefined,
      ...emailDeConvite(idiomaSalvo(cliente.idioma) ?? 'pt-BR', {
        administradora: admin.nome ?? '',
        cliente: cliente.nome ?? '',
        email: cliente.email,
        link,
      }),
      tipo: 'convite',
    });
    // eslint-disable-next-line no-console
    console.log(`[clientes] convite: enviado para ${destino} id=${info?.id}`);
  } catch (err) {
    console.error(`[clientes] convite: falha ao enviar para ${destino} code=${err?.code} status=${err?.status}`);
    return false;
  }
  const { error } = await supabase
    .from('empresas')
    .update({ convite_enviado_em: new Date().toISOString() })
    .eq('uuid', cliente.uuid);
  if (error) throw falhaNoBanco('Erro ao registrar o envio do convite', error);
  return true;
}

/**
 * "Esqueci a senha" de uma conta pendente: reenvia o convite (respeitando os 60 s), em vez do e-mail de reset.
 * Nunca lança: quem chama responde sempre a mesma mensagem genérica.
 */
export async function reenviarConvitePorEsqueci(empresa) {
  try {
    exigirIntervalo(empresa);
    const { data } = await supabase
      .from('empresas')
      .select('nome, email')
      .eq('uuid', empresa.empresaPai_uuid)
      .maybeSingle();
    if (!data) return;
    const admin = decifrarLinha('empresas', data);
    await enviarConvite({ cliente: empresa, admin, trocarSenha: true });
  } catch (err) {
    console.warn(`[clientes] esqueci (conta pendente) ${mascararEmail(empresa.email)}: ${err?.code ?? err?.name}`);
  }
}

/** Hash atual de uma conta AINDA pendente (para o token de convite); conta ativa = null (link inválido). */
async function hashDoPendente(uuid) {
  const { data, error } = await supabase.from('empresas').select('senha, convite_pendente').eq('uuid', uuid).limit(2);
  if (error) throw falhaNoBanco('Erro ao conferir o convite', error);
  return data?.length === 1 && data[0].convite_pendente === true ? data[0].senha : null;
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
  /** Clientes da Administradora, por nome, com status e localidades (duas consultas em paralelo, sem N+1). */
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
      const lista = decifrarLinhas('empresas', clientes.data);
      const porCliente = new Map();
      for (const l of locs.data ?? []) {
        if (!l.filha_uuid) continue;
        if (!porCliente.has(l.filha_uuid)) porCliente.set(l.filha_uuid, []);
        porCliente.get(l.filha_uuid).push(l.nome);
      }
      return lista
        .filter((c) => c.destinataria !== true)
        .map((c) => clienteDaResposta(c, porCliente.get(c.uuid) ?? []))
        .sort((a, b) => (a.nome ?? '').localeCompare(b.nome ?? '', 'pt-BR', { sensitivity: 'base' }));
    },
  },

  createCliente: {
    papeis: ['pai'],
    schema: z.object({
      nome: nomeCliente,
      email: emailSchema,
      idioma: z.enum(IDIOMAS, { error: m('validacao.idioma') }),
    }),
    run: async ({ input, sessao, t }) => {
      await exigirLimiteHora(sessao.sub);
      const admin = await administradora(sessao);
      // E-mail cifrado + índice cego (010). A função confere o hash sob um lock; as linhas legadas (texto puro, sem
      // hash) são conferidas aqui antes, sem diferenciar maiúsculas.
      if (await emailEmUso(input.email)) throw new HttpError(409, 'clientes.emailEmUso', 'email_em_uso');
      const { email: emailCifrado, email_hash: emailHash } = await paraGravar(supabase, 'empresas', {
        email: input.email,
      });
      const senha = await senhaAleatoria();
      const { data, error } = await supabase.rpc('criar_cliente_cifrado', {
        p_pai: sessao.sub,
        p_nome: input.nome,
        p_email_cifrado: emailCifrado,
        p_email_hash: emailHash,
        p_idioma: input.idioma,
        p_senha_hash: senha,
      });
      if (error) throw erroDoBanco('Erro ao criar o cliente', error);
      const cliente = { uuid: data.uuid, nome: data.nome, email: input.email, idioma: input.idioma, senha };
      const enviado = await enviarConvite({ cliente, admin, trocarSenha: false });
      return {
        cliente: clienteDaResposta({
          ...cliente,
          convite_pendente: true,
          convite_enviado_em: enviado ? new Date().toISOString() : null,
        }),
        convite: { enviado },
        message: enviado ? t('clientes.criado', { email: cliente.email }) : t('clientes.criadoSemConvite'),
      };
    },
  },

  /** Nome sempre; e-mail só com o convite pendente (reenvia o convite para o novo endereço). */
  updateCliente: {
    papeis: ['pai'],
    schema: z.object({ uuid: uuidCliente, nome: nomeCliente.optional(), email: emailSchema.optional() }),
    run: async ({ input, sessao, t }) => {
      const atual = await clienteDa(sessao, input.uuid, `${COLUNAS_CLIENTE}, senha`);
      const novoEmail = input.email && input.email !== (atual.email ?? '').toLowerCase() ? input.email : null;
      if (novoEmail) {
        if (!atual.convite_pendente) throw new HttpError(400, 'clientes.emailBloqueado', 'email_bloqueado');
        if (await emailEmUso(novoEmail, atual.uuid)) throw new HttpError(409, 'clientes.emailEmUso', 'email_em_uso');
        exigirIntervalo(atual);
        await exigirLimiteHora(sessao.sub);
      }
      const mudancas = {};
      if (input.nome && input.nome !== atual.nome) mudancas.nome = input.nome;
      // E-mail novo: cifrado, com o índice cego (010).
      if (novoEmail) Object.assign(mudancas, await paraGravar(supabase, 'empresas', { email: novoEmail }));
      let cliente = atual;
      if (Object.keys(mudancas).length) {
        const { data, error } = await supabase
          .from('empresas')
          .update(mudancas)
          .eq('uuid', atual.uuid)
          .eq('empresaPai_uuid', sessao.sub)
          .select(`${COLUNAS_CLIENTE}, senha`);
        if (error) throw falhaNoBanco('Erro ao atualizar o cliente', error);
        if (!data?.length) throw new HttpError(404, 'clientes.naoEncontrado', 'nao_encontrada');
        cliente = decifrarLinha('empresas', data[0]);
      }
      if (!novoEmail) return { cliente: clienteDaResposta(cliente), message: t('clientes.atualizado') };

      const enviado = await enviarConvite({ cliente, admin: await administradora(sessao), trocarSenha: true });
      const final = await clienteDa(sessao, cliente.uuid);
      return {
        cliente: clienteDaResposta(final),
        convite: { enviado },
        message: enviado
          ? t('clientes.atualizadoConvite', { email: cliente.email })
          : t('clientes.atualizadoSemConvite'),
      };
    },
  },

  resendConvite: {
    papeis: ['pai'],
    schema: z.object({ uuid: uuidCliente }),
    run: async ({ input, sessao, t }) => {
      const cliente = await clienteDa(sessao, input.uuid, `${COLUNAS_CLIENTE}, senha`);
      if (!cliente.convite_pendente) throw new HttpError(400, 'clientes.jaAtivo', 'ja_ativo');
      exigirIntervalo(cliente);
      await exigirLimiteHora(sessao.sub);
      const enviado = await enviarConvite({ cliente, admin: await administradora(sessao), trocarSenha: true });
      return {
        convite: { enviado },
        message: enviado ? t('clientes.conviteReenviado', { email: cliente.email }) : t('clientes.conviteFalhou'),
      };
    },
  },

  /** Irreversível. Sem a caixa, as localidades ficam com a Administradora, sem cliente; com, saem junto. */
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

  /** Página do convite: válido = dados para a tela; inválido = `{ valid: false }` (sem dizer por quê). */
  validateConvite: {
    auth: false,
    schema: tokenSchema,
    run: async ({ input }) => {
      const ok = await verificarTokenSenha(input.token, 'convite', hashDoPendente);
      if (!ok) return { valid: false };
      const { data: linha, error } = await supabase
        .from('empresas')
        .select('nome, email, idioma, empresaPai_uuid')
        .eq('uuid', ok.uuid)
        .maybeSingle();
      if (error) throw falhaNoBanco('Erro ao buscar o convite', error);
      const c = decifrarLinha('empresas', linha);
      if (!c) return { valid: false };
      const { data: admin } = await supabase
        .from('empresas')
        .select('nome')
        .eq('uuid', c.empresaPai_uuid)
        .maybeSingle();
      return {
        valid: true,
        nome: c.nome,
        email: c.email,
        administradora: admin?.nome ?? '',
        idioma: idiomaSalvo(c.idioma),
      };
    },
  },

  /** Define a senha e entra. Atômico: só vence quem ainda encontra a conta pendente com o hash que assinou o token. */
  acceptConvite: {
    auth: false,
    schema: tokenSchema.extend({ newPassword: novaSenha }),
    run: async ({ input }) => {
      const ok = await verificarTokenSenha(input.token, 'convite', hashDoPendente);
      if (!ok) throw new HttpError(400, 'clientes.conviteInvalido', 'convite_invalido');
      const senha = await bcrypt.hash(input.newPassword, 10);
      const { data, error } = await supabase
        .from('empresas')
        .update({ senha, convite_pendente: false })
        .eq('uuid', ok.uuid)
        .eq('convite_pendente', true)
        .eq('senha', ok.senhaHash)
        .select(COLUNAS_LOGIN);
      if (error) throw falhaNoBanco('Erro ao aceitar o convite', error);
      if (data?.length !== 1) throw new HttpError(400, 'clientes.conviteInvalido', 'convite_invalido');
      return respostaDeLogin(data[0]);
    },
  },
};
