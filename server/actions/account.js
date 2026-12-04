import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { assinarReset, papelDe, verificarReset } from '../auth.js';
import { env } from '../env.js';
import { HttpError } from '../http.js';
import { enviarEmail, escapeHtml, mascararEmail } from '../mailer.js';
import { bloco, IDIOMAS, m } from '../i18n.js';
import { decifrarLinha, decifrarLinhas } from '../campos-cifrados.js';
import { empresasPorEmail } from '../empresas-por-email.js';
import { falhaNoBanco, supabase } from '../supabase.js';
import { texto } from '../validar.js';
import { clientesActions, reenviarConvitePorEsqueci, statusDoCliente } from './clientes.js';
import { COLUNAS_LOGIN, idiomaSalvo, novaSenha, respostaDeLogin, SENHA_MAX } from './conta-comum.js';

// Hash de comparação quando o e-mail não existe: o tempo de resposta não revela se a conta existe.
const HASH_FALSO = '$2a$10$dhxhqDtVlpouhGwbw2OFJ.WxmxttksPfHMNo1BgahxqEj9dAdmXUC';

/**
 * Busca uma única empresa por e-mail (índice cego + legado, server/empresas-por-email.js). Até 2 linhas: 0 ou 2 = null
 * (duplicado, como o .single() de antes).
 */
async function empresaPorEmail(email, colunas) {
  const linhas = await empresasPorEmail(email, colunas);
  return linhas.length === 1 ? linhas[0] : null;
}

/** Por que não há uma conta única para o e-mail (só para o log). */
function motivoSemConta(linhas) {
  if (linhas.length === 0) return '0 linhas';
  if (linhas.length > 1) return '2+ linhas';
  return 'sem senha';
}

/** E-mail de recuperação no idioma salvo da empresa; sem idioma salvo, no idioma da requisição. */
function emailDeReset(idioma, link) {
  const { assunto, intro, link: textoLink, rodape } = bloco(idioma, 'email.reset');
  return {
    subject: assunto,
    html: `
                <h1>${escapeHtml(assunto)}</h1>
                <p>${escapeHtml(intro)}</p>
                <a href="${escapeHtml(link)}" style="color: #4CAF50;">${escapeHtml(textoLink)}</a>
                <p>${escapeHtml(rodape)}</p>
            `,
    text: `${assunto}

${intro}
${link}

${rodape}
`,
  };
}

async function hashAtual(uuid) {
  const { data, error } = await supabase.from('empresas').select('senha').eq('uuid', uuid).limit(2);
  if (error) throw falhaNoBanco('Erro ao buscar a senha atual', error);
  return data?.length === 1 ? data[0].senha : null;
}

/** Duas letras maiúsculas (ex.: 'BR', 'US'); qualquer outra coisa, ou header ausente, = null. */
function paisDoHeader(valor) {
  const pais = Array.isArray(valor) ? valor[0] : valor;
  return typeof pais === 'string' && /^[A-Z]{2}$/.test(pais) ? pais : null;
}

const resetToken = z.object({ token: texto('link', { max: 2000 }) });

const validarReset = {
  auth: false,
  schema: resetToken,
  run: async ({ input }) => ({ valid: Boolean(await verificarReset(input.token, hashAtual)) }),
};

export const accountActions = {
  ...clientesActions,

  login: {
    auth: false,
    schema: z.object({
      username: texto('email', { max: 254 }),
      password: z
        .string({ error: m('validacao.senhaObrigatoria') })
        .min(1, m('validacao.senhaObrigatoria'))
        .max(SENHA_MAX, m('conta.loginInvalido')),
    }),
    run: async ({ input }) => {
      const empresa = await empresaPorEmail(input.username, COLUNAS_LOGIN);
      const senhaOk = await bcrypt.compare(input.password, empresa?.senha || HASH_FALSO);
      // Conta de convite ainda pendente: a mesma resposta genérica (não revela que a conta existe).
      if (!empresa || !senhaOk || empresa.convite_pendente === true) {
        throw new HttpError(401, 'conta.loginInvalido', 'login_invalido');
      }
      return respostaDeLogin(empresa);
    },
  },

  forgotPassword: {
    auth: false,
    schema: z.object({ email: texto('email', { max: 254 }) }),
    run: async ({ input, idioma, t }) => {
      // A resposta é sempre a mesma: não pode revelar se o e-mail existe. Os detalhes ficam só no log.
      const linhas = await empresasPorEmail(
        input.email,
        'uuid, nome, email, senha, idioma, empresaPai_uuid, convite_pendente, convite_enviado_em'
      );
      const empresa = linhas.length === 1 ? linhas[0] : null;
      if (!empresa?.senha) {
        console.warn(
          `[account] forgotPassword: nenhuma conta única para ${mascararEmail(input.email)} (${motivoSemConta(linhas)})`
        );
        return { message: t('conta.esqueci') };
      }

      // Conta de convite pendente: reenvia o convite (60 s entre envios) em vez do reset. Mesma resposta.
      if (empresa.convite_pendente === true) {
        await reenviarConvitePorEsqueci(empresa);
        return { message: t('conta.esqueci') };
      }

      const destino = mascararEmail(empresa.email);
      const token = assinarReset({ uuid: empresa.uuid, senhaHash: empresa.senha });
      const link = `${env.BASE_URL}/reset-password?token=${encodeURIComponent(token)}`;
      try {
        const info = await enviarEmail({
          to: empresa.email,
          ...emailDeReset(idiomaSalvo(empresa.idioma) ?? idioma, link),
          tipo: 'reset_senha',
        });
        // Sucesso também vai para o log (sem token nem link): o id acha o e-mail no painel do Resend.
        // eslint-disable-next-line no-console
        console.log(`[account] forgotPassword: enviado para ${destino} id=${info?.id}`);
      } catch (err) {
        console.error(
          `[account] forgotPassword: falha ao enviar para ${destino} code=${err?.code} status=${err?.status} ` +
            `message="${err?.message ?? ''}"`
        );
      }
      return { message: t('conta.esqueci') };
    },
  },

  /**
   * País do visitante (só para escolher a moeda e o idioma padrão do site). A Vercel preenche
   * `x-vercel-ip-country` com o ISO 3166-1 alfa-2; fora da Vercel (vercel dev, testes) o header não existe.
   */
  regiao: {
    auth: false,
    schema: z.object({}),
    run: ({ req }) => ({ pais: paisDoHeader(req.headers?.['x-vercel-ip-country']) }),
  },

  validateResetToken: validarReset,
  // Alias do nome antigo, até todo cliente usar validateResetToken.
  validateToken: validarReset,

  setNewPassword: {
    auth: false,
    schema: resetToken.extend({
      newPassword: novaSenha,
    }),
    run: async ({ input, t }) => {
      const uuid = await verificarReset(input.token, hashAtual);
      if (!uuid) throw new HttpError(400, 'conta.linkInvalido', 'reset_invalido');

      const senha = await bcrypt.hash(input.newPassword, 10);
      const { error } = await supabase.from('empresas').update({ senha }).eq('uuid', uuid);
      if (error) throw falhaNoBanco('Erro ao atualizar a senha', error);

      return { message: t('conta.senhaRedefinida') };
    },
  },

  me: {
    papeis: ['pai', 'filha'],
    run: async ({ sessao }) => {
      const { data: linha, error } = await supabase
        .from('empresas')
        .select('uuid, nome, email, destinataria, empresaPai_uuid, idioma, email_mensagens')
        .eq('uuid', sessao.sub)
        .maybeSingle();
      if (error) throw falhaNoBanco('Erro ao buscar a empresa', error);
      const empresa = decifrarLinha('empresas', linha);
      // Empresa da sessão apagada (cliente excluído pela Administradora): 401, e o front desloga.
      if (!empresa) throw new HttpError(401, 'http.sessaoInvalida', 'sessao_invalida');

      const papel = papelDe(empresa);
      let pai = null;
      let filhas = [];
      let localidades;

      // Localidades de cada Filha (migration 008: localidades.filha_uuid), numa consulta só, em paralelo.
      const buscarLocalidades = async (filtros, colunas) => {
        let q = supabase.from('localidades').select(colunas);
        for (const [coluna, valor] of Object.entries(filtros)) q = q.eq(coluna, valor);
        const { data, error: e } = await q.order('nome', { ascending: true });
        if (e) throw falhaNoBanco('Erro ao buscar as localidades', e);
        return data ?? [];
      };

      if (papel === 'pai') {
        const buscarFilhas = async () => {
          const { data, error: e } = await supabase
            .from('empresas')
            .select('uuid, nome, email, destinataria, convite_pendente, convite_enviado_em')
            .eq('empresaPai_uuid', empresa.uuid);
          if (e) throw falhaNoBanco('Erro ao buscar os clientes', e);
          return decifrarLinhas('empresas', data);
        };
        const [lista, locs] = await Promise.all([
          buscarFilhas(),
          buscarLocalidades({ empresa: empresa.uuid }, 'filha_uuid'),
        ]);
        const contagem = new Map();
        for (const l of locs) if (l.filha_uuid) contagem.set(l.filha_uuid, (contagem.get(l.filha_uuid) ?? 0) + 1);
        filhas = lista
          .filter((f) => f.destinataria !== true)
          .map((f) => ({
            uuid: f.uuid,
            nome: f.nome,
            email: f.email,
            status: statusDoCliente(f),
            localidades: contagem.get(f.uuid) ?? 0,
          }));
      } else if (empresa.empresaPai_uuid) {
        const buscarPai = async () => {
          const { data, error: e } = await supabase
            .from('empresas')
            .select('nome, email')
            .eq('uuid', empresa.empresaPai_uuid)
            .maybeSingle();
          if (e) throw falhaNoBanco('Erro ao buscar a administradora', e);
          return decifrarLinha('empresas', data);
        };
        const [dadosPai, locs] = await Promise.all([
          buscarPai(),
          buscarLocalidades({ empresa: empresa.empresaPai_uuid, filha_uuid: empresa.uuid }, 'nome'),
        ]);
        pai = dadosPai ? { nome: dadosPai.nome, email: dadosPai.email } : null;
        localidades = locs.map((l) => l.nome);
      } else {
        localidades = [];
      }

      return {
        uuid: empresa.uuid,
        nome: empresa.nome,
        email: empresa.email,
        papel,
        idioma: idiomaSalvo(empresa.idioma),
        // Aviso por e-mail de mensagens nos chamados (migration 011; null/ausente = ligado).
        emailMensagens: empresa.email_mensagens !== false,
        pai,
        filhas,
        ...(papel === 'filha' ? { localidades } : {}),
      };
    },
  },

  /**
   * Preferências da empresa logada: `idioma` (`null` = automático: segue o navegador e a região; vale para todos que
   * entram com este login e para os e-mails que a empresa recebe) e `emailMensagens` (aviso por e-mail de mensagens nos
   * chamados). Os dois são opcionais (ausente = não mexe), mas pelo menos um tem que vir. Sempre a empresa da sessão: um
   * uuid no body é descartado pelo schema.
   */
  updatePreferencias: {
    papeis: ['pai', 'filha'],
    schema: z
      .object({
        idioma: z
          .enum(IDIOMAS, { error: m('validacao.idioma') })
          .nullable()
          .optional(),
        emailMensagens: z.boolean({ error: m('validacao.emailMensagens') }).optional(),
      })
      .refine((v) => v.idioma !== undefined || v.emailMensagens !== undefined, m('validacao.preferenciaVazia')),
    run: async ({ input, sessao, t }) => {
      const mudancas = {};
      if (input.idioma !== undefined) mudancas.idioma = input.idioma;
      if (input.emailMensagens !== undefined) mudancas.email_mensagens = input.emailMensagens;
      const { data, error } = await supabase
        .from('empresas')
        .update(mudancas)
        .eq('uuid', sessao.sub)
        .select('idioma, email_mensagens');
      if (error) throw falhaNoBanco('Erro ao salvar as preferências', error);
      if (!data?.length) throw new HttpError(404, 'empresa.naoEncontrada', 'nao_encontrada');
      // Mudou o idioma: a mensagem já sai no idioma novo (com "automático", no da requisição).
      const idioma = idiomaSalvo(data[0].idioma);
      const noIdiomaNovo = input.idioma !== undefined && idioma;
      return {
        idioma,
        emailMensagens: data[0].email_mensagens !== false,
        message: noIdiomaNovo ? bloco(idioma, 'conta.preferenciasSalvas') : t('conta.preferenciasSalvas'),
      };
    },
  },
};
