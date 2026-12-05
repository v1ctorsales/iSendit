import { z } from 'zod';
import { paraGravar } from '../campos-cifrados.js';
import {
  contextoDoConvite,
  enviarConvite,
  exigirIntervalo,
  reenviarConvitePorEsqueci,
  senhaAleatoria,
} from '../convites.js';
import { indiceIp } from '../cripto.js';
import { emailEmUso, usuariosPorEmail } from '../empresas-por-email.js';
import { env } from '../env.js';
import { HttpError } from '../http.js';
import { bloco, IDIOMAS, m } from '../i18n.js';
import { enviarEmail, escapeHtml, mascararEmail } from '../mailer.js';
import { emSegundoPlano } from '../segundo-plano.js';
import { falhaNoBanco, supabase } from '../supabase.js';
import { texto } from '../validar.js';
import { emailSchema } from './clientes.js';
import { nomePessoa } from './conta-comum.js';

/*
 * Cadastro de Administradora pelo site (migration 013). Sem senha aqui: a senha é criada pelo link de confirmação (a
 * página /convite, o mesmo token do convite da 012), o que confirma o e-mail e começa o teste de 14 dias do Pro.
 *
 * A resposta é SEMPRE a mesma (200 "Enviamos um link para {email}…"): nunca revela se o e-mail já existe. Os casos ficam
 * só no log (com o e-mail mascarado):
 * - e-mail novo → cria a Administradora + o proprietário pendente (cadastrar_administradora) e manda a confirmação;
 * - proprietário de um cadastro ainda não confirmado → reenvia a confirmação (60 s; o link anterior morre);
 * - outro usuário pendente (convidado) → reenvia o convite dele (a regra do "Esqueci a senha" da 012);
 * - usuário ativo → e-mail "você já tem uma conta" (no máximo 1 por hora: usuarios.aviso_conta_em).
 *
 * Anti-abuso sem serviço externo: honeypot (`site`) e formulário enviado em menos de 3 s = descartado com o mesmo 200;
 * 3 cadastros por hora por IP (HMAC do IP com a chave de índice; o IP nunca é gravado nem logado) e 30 por hora no total
 * = 429 `limite_cadastros`.
 */

/** Tempo mínimo entre abrir o formulário e enviar (ms): menos que isso é robô. */
export const MIN_ABERTO_MS = 3000;
export const LIMITE_CADASTROS_IP_HORA = 3;
export const LIMITE_CADASTROS_HORA = 30;
/** No máximo um e-mail "você já tem uma conta" por hora por e-mail. */
const INTERVALO_JA_TEM_CONTA_MS = 60 * 60 * 1000;

const NOME_EMPRESA_MIN = 2;

/** Primeiro IP de `x-forwarded-for` (a Vercel preenche) ou `x-real-ip`; formato estranho ou ausente = null. */
export function ipDaRequisicao(req) {
  const h = req?.headers ?? {};
  const bruto = [h['x-forwarded-for'], h['x-real-ip']].map((v) => (Array.isArray(v) ? v[0] : v)).find(Boolean);
  const ip = String(bruto ?? '')
    .split(',')[0]
    .trim();
  return /^[0-9a-fA-F:.]{2,45}$/.test(ip) ? ip : null;
}

/** 429 acima de 30 cadastros por hora no total ou 3 por hora deste IP (sem IP: só o total). */
async function exigirLimiteCadastros(ipHash) {
  const { data, error } = await supabase.rpc('contar_cadastros', { p_ip_hash: ipHash });
  if (error) throw falhaNoBanco('Erro ao contar os cadastros', error);
  const total = Number(data?.total_hora) || 0;
  const doIp = Number(data?.ip_hora) || 0;
  if (total >= LIMITE_CADASTROS_HORA || (ipHash && doIp >= LIMITE_CADASTROS_IP_HORA)) {
    console.warn(`[cadastro] limite atingido (${total >= LIMITE_CADASTROS_HORA ? 'total' : 'ip'})`);
    throw new HttpError(429, 'conta.limiteCadastros', 'limite_cadastros');
  }
}

/** E-mail "você já tem uma conta": só links (login e esqueci a senha), nenhum token. */
export function emailJaTemConta(idioma, { email }) {
  const b = bloco(idioma, 'email.jaTemConta');
  const login = `${env.BASE_URL}/login`;
  const f = (s) => s.replace('{email}', email).replace('{link}', login);
  const linhas = [f(b.intro), b.entrar];
  return {
    subject: b.assunto,
    html: `
<div style="font-family: Arial, Helvetica, sans-serif; color: #1f1f1f; line-height: 1.5; max-width: 560px;">
  <h1 style="font-size: 20px; color: #7D33A3;">${escapeHtml(b.titulo)}</h1>
  ${linhas.map((l) => `<p>${escapeHtml(l)}</p>`).join('\n  ')}
  <p style="margin: 24px 0;">
    <a href="${escapeHtml(login)}" style="background: #AD49E1; color: #ffffff; padding: 12px 20px; border-radius: 6px; text-decoration: none; font-weight: bold; display: inline-block;">${escapeHtml(b.botao)}</a>
  </p>
  <p>${escapeHtml(f(b.esqueci))}</p>
  <p style="color: #555;">${escapeHtml(b.ignore)}</p>
</div>`,
    text: `${b.titulo}\n\n${linhas.join('\n\n')}\n${login}\n\n${f(b.esqueci)}\n\n${b.ignore}\n`,
  };
}

/** Falhas do e-mail em segundo plano só vão para o log (a resposta já saiu igual para todos). */
const semFalhar = (rotulo, email) => (err) =>
  console.error(`[cadastro] ${rotulo}: falha para ${mascararEmail(email)} (${err?.code ?? err?.name ?? 'erro'})`);

async function avisarJaTemConta(usuario, idiomaDaTela) {
  const agora = new Date();
  const limite = new Date(agora.getTime() - INTERVALO_JA_TEM_CONTA_MS).toISOString();
  // Reserva atômica: só um aviso por hora, mesmo com pedidos simultâneos.
  const { data, error } = await supabase
    .from('usuarios')
    .update({ aviso_conta_em: agora.toISOString() })
    .eq('id', usuario.id)
    .or(`aviso_conta_em.is.null,aviso_conta_em.lt."${limite}"`)
    .select('id');
  if (error) throw falhaNoBanco('Erro ao reservar o aviso de conta', error);
  if (!data?.length) {
    console.warn(`[cadastro] já tem conta ${mascararEmail(usuario.email)}: aviso enviado há menos de 1 h`);
    return;
  }
  const idioma = IDIOMAS.includes(usuario.idioma) ? usuario.idioma : idiomaDaTela;
  const envio = enviarEmail({
    to: usuario.email,
    ...emailJaTemConta(idioma, { email: usuario.email }),
    tipo: 'ja_tem_conta',
  })
    .then((info) => {
      // eslint-disable-next-line no-console
      console.log(`[cadastro] ja_tem_conta: enviado para ${mascararEmail(usuario.email)} id=${info?.id}`);
    })
    .catch(semFalhar('ja_tem_conta', usuario.email));
  await emSegundoPlano(envio);
}

async function tratarExistente(usuario, input) {
  if (usuario.convite_pendente !== true) return avisarJaTemConta(usuario, input.idioma);

  const contexto = await contextoDoConvite(usuario);
  if (contexto?.tipo !== 'cadastro') {
    // Convidado por alguém: a regra do "Esqueci a senha" (reenvia o convite dele; nunca lança).
    await emSegundoPlano(reenviarConvitePorEsqueci(usuario));
    return;
  }
  try {
    exigirIntervalo(usuario);
  } catch {
    console.warn(`[cadastro] reenvio para ${mascararEmail(usuario.email)}: aguardando os 60 s`);
    return;
  }
  // Nomes da empresa e da pessoa NÃO mudam; o link anterior morre (senha aleatória nova).
  await emSegundoPlano(
    enviarConvite({ usuario, contexto, trocarSenha: true, idioma: input.idioma })
      .then(() => undefined)
      .catch(semFalhar('reenvio', usuario.email))
  );
}

const COLUNAS_USUARIO =
  'id, empresa_uuid, nome, email, senha, perfil, dono, idioma, convidado_por, convite_pendente, convite_enviado_em';

export const cadastroActions = {
  signup: {
    auth: false,
    schema: z.object({
      empresa: texto('nomeEmpresa', { max: 100, linha: true }).refine(
        (v) => v.length >= NOME_EMPRESA_MIN,
        m('validacao.nomeEmpresaMin', { min: NOME_EMPRESA_MIN })
      ),
      nome: nomePessoa,
      email: emailSchema,
      idioma: z.enum(IDIOMAS, { error: m('validacao.idioma') }),
      // Honeypot: um campo escondido que só robôs preenchem.
      site: z.string().max(500).nullish(),
      abertoHa: z.number().finite().nullish(),
    }),
    run: async ({ input, req, t }) => {
      const resposta = { message: t('conta.signupEnviado', { email: input.email }) };
      if (input.site) {
        console.warn('[cadastro] descartado (honeypot)');
        return resposta;
      }
      if (!(Number(input.abertoHa) >= MIN_ABERTO_MS)) {
        console.warn('[cadastro] descartado (rapido)');
        return resposta;
      }

      const ip = ipDaRequisicao(req);
      const ipHash = ip ? indiceIp(ip) : null;
      await exigirLimiteCadastros(ipHash);

      const existentes = await usuariosPorEmail(input.email, COLUNAS_USUARIO);
      if (existentes.length) {
        await tratarExistente(existentes[0], input);
        return resposta;
      }
      // Empresa com o e-mail e sem usuário (janela da migração da 012): não cria nada.
      if (await emailEmUso(input.email)) {
        console.warn(`[cadastro] ${mascararEmail(input.email)}: e-mail de uma empresa sem usuário`);
        return resposta;
      }

      const { email: emailEmpresa, email_hash: emailHash } = await paraGravar(supabase, 'empresas', {
        email: input.email,
      });
      const { email: emailUsuario } = await paraGravar(supabase, 'usuarios', { email: input.email });
      const senha = await senhaAleatoria();
      const { data, error } = await supabase.rpc('cadastrar_administradora', {
        p_nome_empresa: input.empresa,
        p_email_cifrado_empresa: emailEmpresa,
        p_email_cifrado_usuario: emailUsuario,
        p_email_hash: emailHash,
        p_nome: input.nome,
        p_idioma: input.idioma,
        p_senha_hash: senha,
        p_ip_hash: ipHash,
      });
      if (error?.code === 'IS409' || error?.code === '23505') {
        // Corrida com outro pedido do mesmo e-mail: o primeiro já mandou o link.
        console.warn(`[cadastro] ${mascararEmail(input.email)}: e-mail ficou em uso durante o cadastro`);
        return resposta;
      }
      if (error) throw falhaNoBanco('Erro ao cadastrar a administradora', error);

      const empresa = {
        uuid: data.uuid,
        nome: input.empresa,
        email: input.email,
        destinataria: true,
        empresaPai_uuid: null,
        origem: 'cadastro',
        plano: 'teste',
        acesso_ate: null,
      };
      const usuario = {
        id: data.uuid,
        empresa_uuid: data.uuid,
        nome: input.nome,
        email: input.email,
        senha,
        perfil: 'admin',
        dono: true,
        idioma: input.idioma,
        convite_pendente: true,
      };
      // eslint-disable-next-line no-console
      console.log(`[cadastro] administradora criada (${data.uuid}) para ${mascararEmail(input.email)}`);
      await emSegundoPlano(
        enviarConvite({
          usuario,
          contexto: {
            empresa,
            administradora: empresa,
            convidante: { nome: input.nome, email: input.email },
            tipo: 'cadastro',
          },
          trocarSenha: false,
        })
          .then(() => undefined)
          .catch(semFalhar('confirmacao', input.email))
      );
      return resposta;
    },
  },
};
