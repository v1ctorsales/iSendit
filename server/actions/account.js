import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { assinarReset, assinarSessao, papelDe, verificarReset } from '../auth.js';
import { env } from '../env.js';
import { HttpError } from '../http.js';
import { enviarEmail, escapeHtml } from '../mailer.js';
import { falhaNoBanco, supabase } from '../supabase.js';
import { texto } from '../validar.js';

/** Mesma regra do front (src/components/ResetPassword.jsx). */
const SENHA_MIN = 6;
const SENHA_MAX = 200;

const MSG_LOGIN_INVALIDO = 'Usuário ou senha incorretos';
const MSG_ESQUECI = 'Se esse email estiver cadastrado, as instruções de recuperação foram enviadas com sucesso!';
const MSG_LINK_INVALIDO = 'Link inválido ou expirado. Peça um novo em "Esqueci minha senha".';

// Hash de comparação quando o e-mail não existe: o tempo de resposta não revela se a conta existe.
const HASH_FALSO = '$2a$10$dhxhqDtVlpouhGwbw2OFJ.WxmxttksPfHMNo1BgahxqEj9dAdmXUC';

/** Busca uma única empresa por e-mail. 0 ou mais de 1 linha = null (como o .single() de antes). */
async function empresaPorEmail(email, colunas) {
  const { data, error } = await supabase.from('empresas').select(colunas).eq('email', email).limit(2);
  if (error) throw falhaNoBanco('Erro ao buscar a empresa por e-mail', error);
  return data?.length === 1 ? data[0] : null;
}

async function hashAtual(uuid) {
  const { data, error } = await supabase.from('empresas').select('senha').eq('uuid', uuid).limit(2);
  if (error) throw falhaNoBanco('Erro ao buscar a senha atual', error);
  return data?.length === 1 ? data[0].senha : null;
}

const resetToken = z.object({ token: texto('o link', { max: 2000 }) });

const validarReset = {
  auth: false,
  schema: resetToken,
  run: async ({ input }) => ({ valid: Boolean(await verificarReset(input.token, hashAtual)) }),
};

export const accountActions = {
  login: {
    auth: false,
    schema: z.object({
      username: texto('o e-mail', { max: 254 }),
      password: z
        .string({ error: 'A senha é obrigatória.' })
        .min(1, 'A senha é obrigatória.')
        .max(SENHA_MAX, MSG_LOGIN_INVALIDO),
    }),
    run: async ({ input }) => {
      const empresa = await empresaPorEmail(input.username, 'uuid, nome, email, destinataria, senha, empresaPai_uuid');
      const senhaOk = await bcrypt.compare(input.password, empresa?.senha || HASH_FALSO);
      if (!empresa || !senhaOk) throw new HttpError(401, MSG_LOGIN_INVALIDO, 'login_invalido');

      return {
        success: true,
        token: assinarSessao(empresa),
        uuid: empresa.uuid,
        destinataria: empresa.destinataria === true,
        empresaPai_uuid: empresa.empresaPai_uuid || null,
        nome: empresa.nome,
      };
    },
  },

  forgotPassword: {
    auth: false,
    schema: z.object({ email: texto('o e-mail', { max: 254 }) }),
    run: async ({ input }) => {
      const empresa = await empresaPorEmail(input.email, 'uuid, email, senha');
      if (empresa?.senha) {
        const token = assinarReset({ uuid: empresa.uuid, senhaHash: empresa.senha });
        const link = `${env.BASE_URL}/reset-password?token=${encodeURIComponent(token)}`;
        try {
          await enviarEmail({
            to: empresa.email,
            subject: 'Recuperação de Senha',
            html: `
                <h1>Recuperação de Senha</h1>
                <p>Você solicitou a recuperação de senha. Clique no link abaixo para resetar sua senha:</p>
                <a href="${escapeHtml(link)}" style="color: #4CAF50;">Resetar senha</a>
                <p>Este link é válido por 30 minutos e só pode ser usado uma vez. Se você não fez essa solicitação, ignore este e-mail.</p>
            `,
          });
        } catch (err) {
          // Responde igual mesmo com falha no envio: a resposta não pode revelar se o e-mail existe.
          console.error(`[account] forgotPassword: falha ao enviar o e-mail (${err?.code || err?.name || 'erro'})`);
        }
      }
      return { message: MSG_ESQUECI };
    },
  },

  validateResetToken: validarReset,
  // Alias do nome antigo, até todo cliente usar validateResetToken.
  validateToken: validarReset,

  setNewPassword: {
    auth: false,
    schema: resetToken.extend({
      newPassword: z
        .string({ error: 'Informe a nova senha.' })
        .min(SENHA_MIN, `A senha deve ter pelo menos ${SENHA_MIN} caracteres.`)
        .max(SENHA_MAX, `A senha deve ter no máximo ${SENHA_MAX} caracteres.`),
    }),
    run: async ({ input }) => {
      const uuid = await verificarReset(input.token, hashAtual);
      if (!uuid) throw new HttpError(400, MSG_LINK_INVALIDO, 'reset_invalido');

      const senha = await bcrypt.hash(input.newPassword, 10);
      const { error } = await supabase.from('empresas').update({ senha }).eq('uuid', uuid);
      if (error) throw falhaNoBanco('Erro ao atualizar a senha', error);

      return { message: 'Senha redefinida com sucesso!' };
    },
  },

  me: {
    papeis: ['pai', 'filha'],
    run: async ({ sessao }) => {
      const { data: empresa, error } = await supabase
        .from('empresas')
        .select('uuid, nome, email, destinataria, empresaPai_uuid')
        .eq('uuid', sessao.sub)
        .maybeSingle();
      if (error) throw falhaNoBanco('Erro ao buscar a empresa', error);
      if (!empresa) throw new HttpError(404, 'Empresa não encontrada.', 'nao_encontrada');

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

      return { uuid: empresa.uuid, nome: empresa.nome, email: empresa.email, papel, pai, filhas };
    },
  },
};
