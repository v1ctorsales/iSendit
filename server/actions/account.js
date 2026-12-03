import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { assinarReset, assinarSessao, papelDe, verificarReset } from '../auth.js';
import { env } from '../env.js';
import { HttpError } from '../http.js';
import { enviarEmail, escapeHtml, mascararEmail } from '../mailer.js';
import { bloco, IDIOMAS, m } from '../i18n.js';
import { falhaNoBanco, supabase } from '../supabase.js';
import { texto } from '../validar.js';

/** Mesma regra do front (src/components/ResetPassword.jsx). */
const SENHA_MIN = 6;
const SENHA_MAX = 200;

// Hash de comparação quando o e-mail não existe: o tempo de resposta não revela se a conta existe.
const HASH_FALSO = '$2a$10$dhxhqDtVlpouhGwbw2OFJ.WxmxttksPfHMNo1BgahxqEj9dAdmXUC';

/** Até 2 empresas com o e-mail (2 = duplicado). */
async function empresasPorEmail(email, colunas) {
  const { data, error } = await supabase.from('empresas').select(colunas).eq('email', email).limit(2);
  if (error) throw falhaNoBanco('Erro ao buscar a empresa por e-mail', error);
  return data || [];
}

/** Busca uma única empresa por e-mail. 0 ou mais de 1 linha = null (como o .single() de antes). */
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

/** `empresas.idioma` (pt-BR | en | null) como gravado; qualquer valor fora da lista vira null (automático). */
const idiomaSalvo = (valor) => (IDIOMAS.includes(valor) ? valor : null);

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
      const empresa = await empresaPorEmail(
        input.username,
        'uuid, nome, email, destinataria, senha, empresaPai_uuid, idioma'
      );
      const senhaOk = await bcrypt.compare(input.password, empresa?.senha || HASH_FALSO);
      if (!empresa || !senhaOk) throw new HttpError(401, 'conta.loginInvalido', 'login_invalido');

      return {
        success: true,
        token: assinarSessao(empresa),
        uuid: empresa.uuid,
        destinataria: empresa.destinataria === true,
        empresaPai_uuid: empresa.empresaPai_uuid || null,
        nome: empresa.nome,
        idioma: idiomaSalvo(empresa.idioma),
      };
    },
  },

  forgotPassword: {
    auth: false,
    schema: z.object({ email: texto('email', { max: 254 }) }),
    run: async ({ input, idioma, t }) => {
      // A resposta é sempre a mesma: não pode revelar se o e-mail existe. Os detalhes ficam só no log.
      const linhas = await empresasPorEmail(input.email, 'uuid, email, senha, idioma');
      const empresa = linhas.length === 1 ? linhas[0] : null;
      if (!empresa?.senha) {
        console.warn(
          `[account] forgotPassword: nenhuma conta única para ${mascararEmail(input.email)} (${motivoSemConta(linhas)})`
        );
        return { message: t('conta.esqueci') };
      }

      const destino = mascararEmail(empresa.email);
      if (String(empresa.email).trim().toLowerCase() === String(env.EMAIL).trim().toLowerCase()) {
        console.warn(
          `[account] forgotPassword: o destinatário é a própria conta remetente; o Gmail guarda esse e-mail só em Enviados (${destino})`
        );
      }

      const token = assinarReset({ uuid: empresa.uuid, senhaHash: empresa.senha });
      const link = `${env.BASE_URL}/reset-password?token=${encodeURIComponent(token)}`;
      try {
        const info = await enviarEmail({
          to: empresa.email,
          ...emailDeReset(idiomaSalvo(empresa.idioma) ?? idioma, link),
        });
        // Sucesso também vai para o log (sem token nem link): é o que mostra se o Gmail aceitou a mensagem.
        // eslint-disable-next-line no-console
        console.log(
          `[account] forgotPassword: enviado para ${destino} messageId=${info?.messageId} ` +
            `accepted=${info?.accepted?.length ?? 0} rejected=${info?.rejected?.length ?? 0} response="${info?.response ?? ''}"`
        );
      } catch (err) {
        console.error(
          `[account] forgotPassword: falha ao enviar para ${destino} code=${err?.code} responseCode=${err?.responseCode} ` +
            `command=${err?.command} response="${err?.response ?? ''}"`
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
      newPassword: z
        .string({ error: m('validacao.novaSenha') })
        .min(SENHA_MIN, m('validacao.senhaMin', { min: SENHA_MIN }))
        .max(SENHA_MAX, m('validacao.senhaMax', { max: SENHA_MAX })),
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
      const { data: empresa, error } = await supabase
        .from('empresas')
        .select('uuid, nome, email, destinataria, empresaPai_uuid, idioma')
        .eq('uuid', sessao.sub)
        .maybeSingle();
      if (error) throw falhaNoBanco('Erro ao buscar a empresa', error);
      if (!empresa) throw new HttpError(404, 'empresa.naoEncontrada', 'nao_encontrada');

      const papel = papelDe(empresa);
      let pai = null;
      let filhas = [];

      if (papel === 'pai') {
        const { data, error: e } = await supabase
          .from('empresas')
          .select('nome, email')
          .eq('empresaPai_uuid', empresa.uuid);
        if (e) throw falhaNoBanco('Erro ao buscar as empresas filhas', e);
        filhas = data ?? [];
      } else if (empresa.empresaPai_uuid) {
        const { data, error: e } = await supabase
          .from('empresas')
          .select('nome, email')
          .eq('uuid', empresa.empresaPai_uuid)
          .maybeSingle();
        if (e) throw falhaNoBanco('Erro ao buscar a empresa Pai', e);
        pai = data ? { nome: data.nome, email: data.email } : null;
      }

      return {
        uuid: empresa.uuid,
        nome: empresa.nome,
        email: empresa.email,
        papel,
        idioma: idiomaSalvo(empresa.idioma),
        pai,
        filhas,
      };
    },
  },

  /**
   * Idioma salvo da empresa logada (`null` = automático: segue o navegador e a região). Vale para todos que
   * entram com este login e para os e-mails que a empresa recebe. Sempre a empresa da sessão: um uuid no
   * body é descartado pelo schema.
   */
  updatePreferencias: {
    papeis: ['pai', 'filha'],
    schema: z.object({
      idioma: z.enum(IDIOMAS, { error: m('validacao.idioma') }).nullable(),
    }),
    run: async ({ input, sessao, t }) => {
      const { data, error } = await supabase
        .from('empresas')
        .update({ idioma: input.idioma })
        .eq('uuid', sessao.sub)
        .select('idioma');
      if (error) throw falhaNoBanco('Erro ao salvar as preferências', error);
      if (!data?.length) throw new HttpError(404, 'empresa.naoEncontrada', 'nao_encontrada');
      // A mensagem já sai no idioma novo (com "automático", no da requisição).
      const idioma = idiomaSalvo(data[0].idioma);
      return { idioma, message: idioma ? bloco(idioma, 'conta.preferenciasSalvas') : t('conta.preferenciasSalvas') };
    },
  },
};
