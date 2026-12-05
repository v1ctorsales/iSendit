import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { assinarReset, papelDe, verificarTokenSenha } from '../auth.js';
import { reenviarConvitePorEsqueci } from '../convites.js';
import { env } from '../env.js';
import { HttpError } from '../http.js';
import { enviarEmail, escapeHtml, mascararEmail } from '../mailer.js';
import { bloco, IDIOMAS, m } from '../i18n.js';
import { decifrarLinha, decifrarLinhas } from '../campos-cifrados.js';
import { usuariosPorEmail } from '../empresas-por-email.js';
import { emSegundoPlano } from '../segundo-plano.js';
import { falhaNoBanco, supabase } from '../supabase.js';
import { texto } from '../validar.js';
import { clientesActions, usuariosPorEmpresa } from './clientes.js';
import { cadastroActions } from './cadastro.js';
import {
  COLUNAS_LOGIN,
  contaDoUsuario,
  empresaDoUsuario,
  gravarSenha,
  idiomaSalvo,
  novaSenha,
  respostaDeLogin,
  SENHA_MAX,
  statusDoConvite,
} from './conta-comum.js';
import { usuariosActions } from './usuarios.js';

// Hash de comparação quando o e-mail não existe: o tempo de resposta não revela se a conta existe.
const HASH_FALSO = '$2a$10$dhxhqDtVlpouhGwbw2OFJ.WxmxttksPfHMNo1BgahxqEj9dAdmXUC';

/**
 * Busca um único usuário por e-mail (índice cego, server/empresas-por-email.js; migration 012). Até 2 linhas: 0 ou 2 =
 * null (o unique de email_hash impede 2, mas a regra de antes fica).
 */
async function usuarioPorEmail(email, colunas) {
  const linhas = await usuariosPorEmail(email, colunas);
  return linhas.length === 1 ? linhas[0] : null;
}

/** Grava o último acesso sem atrasar o login (falha só no log). */
function registrarAcesso(id) {
  return emSegundoPlano(
    Promise.resolve(supabase.from('usuarios').update({ ultimo_acesso_em: new Date().toISOString() }).eq('id', id)).then(
      ({ error } = {}) => {
        if (error) console.error(`[account] login: último acesso não gravado (${error.code || 'sem código'})`);
      }
    )
  );
}

/** Por que não há uma conta única para o e-mail (só para o log). */
function motivoSemConta(linhas) {
  if (linhas.length === 0) return '0 linhas';
  if (linhas.length > 1) return '2+ linhas';
  return 'sem senha';
}

/** E-mail de recuperação no idioma salvo do usuário; sem idioma salvo, no idioma da requisição. */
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

/** Hash atual da senha de um usuário (assina o token de reset: trocar a senha mata o link). */
async function hashAtual(id) {
  const { data, error } = await supabase.from('usuarios').select('senha').eq('id', id).limit(2);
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
  run: async ({ input }) => ({ valid: Boolean(await verificarTokenSenha(input.token, 'reset', hashAtual)) }),
};

export const accountActions = {
  ...clientesActions,
  ...usuariosActions,
  ...cadastroActions,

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
      // Desde a 012 quem entra é o usuário (cada um com o seu e-mail e a sua senha); a empresa vem dele.
      const usuario = await usuarioPorEmail(input.username, COLUNAS_LOGIN);
      const senhaOk = await bcrypt.compare(input.password, usuario?.senha || HASH_FALSO);
      // Convite ainda pendente: a mesma resposta genérica (não revela que a conta existe).
      if (!usuario || !senhaOk || usuario.convite_pendente === true) {
        throw new HttpError(401, 'conta.loginInvalido', 'login_invalido');
      }
      const empresa = await empresaDoUsuario(usuario);
      if (!empresa) throw new HttpError(401, 'conta.loginInvalido', 'login_invalido');
      // Conta expirada (013): o login continua funcionando; o front mostra o aviso a partir de `conta`.
      const conta = await contaDoUsuario(usuario, empresa);
      await registrarAcesso(usuario.id);
      return respostaDeLogin({ usuario, empresa, conta });
    },
  },

  forgotPassword: {
    auth: false,
    schema: z.object({ email: texto('email', { max: 254 }) }),
    run: async ({ input, idioma, t }) => {
      // A resposta é sempre a mesma: não pode revelar se o e-mail existe. Os detalhes ficam só no log.
      const linhas = await usuariosPorEmail(
        input.email,
        'id, empresa_uuid, nome, email, senha, perfil, dono, idioma, convidado_por, convite_pendente, convite_enviado_em'
      );
      const usuario = linhas.length === 1 ? linhas[0] : null;
      if (!usuario?.senha) {
        console.warn(
          `[account] forgotPassword: nenhuma conta única para ${mascararEmail(input.email)} (${motivoSemConta(linhas)})`
        );
        return { message: t('conta.esqueci') };
      }

      // Convite pendente: reenvia o convite (60 s entre envios) em vez do reset. Mesma resposta.
      if (usuario.convite_pendente === true) {
        await reenviarConvitePorEsqueci(usuario);
        return { message: t('conta.esqueci') };
      }

      const destino = mascararEmail(usuario.email);
      const token = assinarReset({ uuid: usuario.id, senhaHash: usuario.senha });
      const link = `${env.BASE_URL}/reset-password?token=${encodeURIComponent(token)}`;
      try {
        const info = await enviarEmail({
          to: usuario.email,
          ...emailDeReset(idiomaSalvo(usuario.idioma) ?? idioma, link),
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
      const ok = await verificarTokenSenha(input.token, 'reset', hashAtual);
      if (!ok) throw new HttpError(400, 'conta.linkInvalido', 'reset_invalido');
      await gravarSenha(
        ok.uuid,
        ok.senhaHash,
        input.newPassword,
        () => new HttpError(400, 'conta.linkInvalido', 'reset_invalido')
      );
      return { message: t('conta.senhaRedefinida') };
    },
  },

  me: {
    papeis: ['pai', 'filha'],
    perfis: ['admin', 'analista'],
    contaInativa: true,
    run: async ({ sessao }) => {
      const [{ data: linha, error }, { data: linhaUsuario, error: erroUsuario }] = await Promise.all([
        supabase
          .from('empresas')
          .select('uuid, nome, email, destinataria, empresaPai_uuid')
          .eq('uuid', sessao.sub)
          .maybeSingle(),
        supabase
          .from('usuarios')
          .select('id, nome, email, perfil, dono, idioma, email_mensagens, email_tarefas')
          .eq('id', sessao.usuario)
          .maybeSingle(),
      ]);
      if (error) throw falhaNoBanco('Erro ao buscar a empresa', error);
      if (erroUsuario) throw falhaNoBanco('Erro ao buscar o usuário', erroUsuario);
      const empresa = decifrarLinha('empresas', linha);
      const usuario = decifrarLinha('usuarios', linhaUsuario);
      // Empresa ou usuário apagados (cliente excluído, acesso removido): 401, e o front desloga.
      if (!empresa || !usuario) throw new HttpError(401, 'http.sessaoInvalida', 'sessao_invalida');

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
            .select('uuid, nome, email, destinataria')
            .eq('empresaPai_uuid', empresa.uuid);
          if (e) throw falhaNoBanco('Erro ao buscar os clientes', e);
          return decifrarLinhas('empresas', data).filter((f) => f.destinataria !== true);
        };
        const [lista, locs] = await Promise.all([
          buscarFilhas(),
          buscarLocalidades({ empresa: empresa.uuid }, 'filha_uuid'),
        ]);
        // Status (do proprietário) e quantos usuários cada cliente tem: uma consulta para todos.
        const usuarios = await usuariosPorEmpresa(lista.map((f) => f.uuid));
        const contagem = new Map();
        for (const l of locs) if (l.filha_uuid) contagem.set(l.filha_uuid, (contagem.get(l.filha_uuid) ?? 0) + 1);
        filhas = lista.map((f) => {
          const u = usuarios.get(f.uuid);
          return {
            uuid: f.uuid,
            nome: f.nome,
            email: u?.dono?.email ?? f.email,
            status: statusDoConvite(u?.dono ?? { convite_pendente: false }),
            localidades: contagem.get(f.uuid) ?? 0,
            usuarios: u?.total ?? 0,
          };
        });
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
        // Preferências pessoais (012): as do usuário logado. Os campos de antes continuam para o front.
        idioma: idiomaSalvo(usuario.idioma),
        emailMensagens: usuario.email_mensagens !== false,
        usuario: {
          id: usuario.id,
          nome: usuario.nome ?? null,
          email: usuario.email,
          perfil: usuario.perfil,
          dono: usuario.dono === true,
          idioma: idiomaSalvo(usuario.idioma),
          emailMensagens: usuario.email_mensagens !== false,
          emailTarefas: usuario.email_tarefas !== false,
        },
        pai,
        filhas,
        // 013: o estado da conta da Administradora (lido na sessão, sem consulta a mais).
        conta: sessao.conta,
        ...(papel === 'filha' ? { localidades } : {}),
      };
    },
  },

  /**
   * Preferências PESSOAIS do usuário logado (012): `idioma` (`null` = automático: segue o navegador e a região; vale
   * para a tela dele e para os e-mails que ele recebe), `emailMensagens` (aviso de mensagens nos chamados) e
   * `emailTarefas` (aviso de chamado novo, para usuários da Administradora). Todos opcionais (ausente = não mexe), mas
   * pelo menos um tem que vir. Sempre o usuário da sessão: um uuid no body é descartado pelo schema.
   */
  updatePreferencias: {
    papeis: ['pai', 'filha'],
    perfis: ['admin', 'analista'],
    contaInativa: true,
    schema: z
      .object({
        idioma: z
          .enum(IDIOMAS, { error: m('validacao.idioma') })
          .nullable()
          .optional(),
        emailMensagens: z.boolean({ error: m('validacao.emailMensagens') }).optional(),
        emailTarefas: z.boolean({ error: m('validacao.emailMensagens') }).optional(),
      })
      .refine(
        (v) => v.idioma !== undefined || v.emailMensagens !== undefined || v.emailTarefas !== undefined,
        m('validacao.preferenciaVazia')
      ),
    run: async ({ input, sessao, t }) => {
      const mudancas = {};
      if (input.idioma !== undefined) mudancas.idioma = input.idioma;
      if (input.emailMensagens !== undefined) mudancas.email_mensagens = input.emailMensagens;
      if (input.emailTarefas !== undefined) mudancas.email_tarefas = input.emailTarefas;
      const { data, error } = await supabase
        .from('usuarios')
        .update(mudancas)
        .eq('id', sessao.usuario)
        .eq('empresa_uuid', sessao.sub)
        .select('idioma, email_mensagens, email_tarefas');
      if (error) throw falhaNoBanco('Erro ao salvar as preferências', error);
      if (!data?.length) throw new HttpError(404, 'empresa.naoEncontrada', 'nao_encontrada');
      // Mudou o idioma: a mensagem já sai no idioma novo (com "automático", no da requisição).
      const idioma = idiomaSalvo(data[0].idioma);
      const noIdiomaNovo = input.idioma !== undefined && idioma;
      return {
        idioma,
        emailMensagens: data[0].email_mensagens !== false,
        emailTarefas: data[0].email_tarefas !== false,
        message: noIdiomaNovo ? bloco(idioma, 'conta.preferenciasSalvas') : t('conta.preferenciasSalvas'),
      };
    },
  },
};
