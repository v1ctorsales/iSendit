import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { assinarConvite, CONVITE_EXPIRA_DIAS } from './auth.js';
import { decifrarLinha } from './campos-cifrados.js';
import { DIAS_TESTE } from './conta.js';
import { env } from './env.js';
import { HttpError } from './http.js';
import { bloco } from './i18n.js';
import { enviarEmail, escapeHtml, mascararEmail } from './mailer.js';
import { falhaNoBanco, supabase } from './supabase.js';

/*
 * Convites por e-mail (migrations 009 e 012). Desde a 012 o convite é de um USUÁRIO: a linha nasce pendente
 * (`usuarios.convite_pendente`) com uma senha aleatória que ninguém conhece; o link (JWT purpose 'convite', 7 dias,
 * `sub` = id do usuário, assinado com o hash dessa senha) leva à página que define a senha.
 *
 * Três textos de e-mail:
 * - `convite` (o de antes): o proprietário de um cliente novo, convidado pela Administradora;
 * - `conviteUsuario`: qualquer outro usuário, convidado por um admin (da própria empresa ou da Administradora);
 * - `cadastro` (013): o proprietário de uma Administradora cadastrada pelo site, ainda sem confirmar o e-mail. O mesmo
 *   token e a mesma página: criar a senha confirma o e-mail e começa o teste.
 */

/** Intervalo mínimo entre dois convites para o mesmo usuário. */
export const INTERVALO_REENVIO_S = 60;
/**
 * Convites (criações + reenvios) por hora por Administradora, somando os usuários dela e os dos clientes dela: protege a
 * reputação do domínio no Resend.
 */
export const LIMITE_CONVITES_HORA = 30;

/** Senha que ninguém conhece (a coluna é NOT NULL); trocá-la invalida o link de convite anterior. */
export const senhaAleatoria = () => bcrypt.hash(randomBytes(32).toString('hex'), 10);

/** 60 s entre convites do mesmo usuário. `chave`: a mensagem (cliente ou usuário). */
export function exigirIntervalo(linha, chave = 'clientes.aguardeReenvio', agora = Date.now()) {
  if (!linha?.convite_enviado_em) return;
  const passados = (agora - new Date(linha.convite_enviado_em).getTime()) / 1000;
  if (passados < INTERVALO_REENVIO_S) {
    const segundos = Math.ceil(INTERVALO_REENVIO_S - passados);
    throw new HttpError(429, chave, 'aguarde_reenvio', { segundos }, { segundos });
  }
}

/** No máximo 30 convites por hora por Administradora (RPC contar_convites_hora: ela e os clientes dela, numa consulta). */
export async function exigirLimiteHora(paiUuid) {
  const { data, error } = await supabase.rpc('contar_convites_hora', { p_pai: paiUuid });
  if (error) throw falhaNoBanco('Erro ao contar os convites', error);
  if ((Number(data) || 0) >= LIMITE_CONVITES_HORA) {
    throw new HttpError(429, 'clientes.limiteConvites', 'limite_convites', { max: LIMITE_CONVITES_HORA });
  }
}

/** Administradora cujo limite de convites um usuário de `empresa` consome: ela mesma, ou a Pai do cliente. */
export const administradoraDe = (empresa) => (empresa.destinataria === true ? empresa.uuid : empresa.empresaPai_uuid);

const html = ({ titulo, linhas, botao, link, rodape }) => `
<div style="font-family: Arial, Helvetica, sans-serif; color: #1f1f1f; line-height: 1.5; max-width: 560px;">
  <h1 style="font-size: 20px; color: #7D33A3;">${escapeHtml(titulo)}</h1>
  ${linhas.map((l) => `<p>${escapeHtml(l)}</p>`).join('\n  ')}
  <p style="margin: 24px 0;">
    <a href="${escapeHtml(link)}" style="background: #AD49E1; color: #ffffff; padding: 12px 20px; border-radius: 6px; text-decoration: none; font-weight: bold; display: inline-block;">${escapeHtml(botao)}</a>
  </p>
  ${rodape.map((l, i) => `<p${i === 0 ? '' : ' style="color: #555;"'}>${escapeHtml(l)}</p>`).join('\n  ')}
</div>`;

const substituir = (vars) => (modelo) => modelo.replace(/\{(\w+)\}/g, (inteiro, k) => (k in vars ? vars[k] : inteiro));

/** E-mail do convite do proprietário de um cliente novo, no idioma do cliente. */
export function emailDeConvite(idioma, { administradora: admin, cliente, email, link }) {
  const b = bloco(idioma, 'email.convite');
  const f = substituir({ administradora: admin, cliente, email, dias: String(CONVITE_EXPIRA_DIAS) });
  const assunto = f(b.assunto);
  const linhas = [f(b.intro), f(b.oQueE), f(b.acao)];
  const rodape = [f(b.login), f(b.validade), b.ignore];
  return {
    subject: assunto,
    html: html({ titulo: b.titulo, linhas, botao: b.botao, link, rodape }),
    text: `${b.titulo}\n\n${linhas.join('\n\n')}\n${link}\n\n${rodape.join('\n')}\n`,
  };
}

/** E-mail de confirmação do cadastro pelo site (013), no idioma da tela do cadastro. */
export function emailDeCadastro(idioma, { nome, empresa, email, link }) {
  const b = bloco(idioma, 'email.cadastro');
  const f = substituir({
    nome,
    empresa,
    email,
    dias: String(DIAS_TESTE),
    validade: String(CONVITE_EXPIRA_DIAS),
  });
  const linhas = [f(b.ola), f(b.intro), f(b.teste)];
  const rodape = [f(b.login), f(b.validade), b.ignore];
  return {
    subject: b.assunto,
    html: html({ titulo: b.titulo, linhas, botao: b.botao, link, rodape }),
    text: `${b.titulo}\n\n${linhas.join('\n\n')}\n${link}\n\n${rodape.join('\n')}\n`,
  };
}

/** E-mail do convite de um usuário (Admin ou Analista) para uma empresa, no idioma escolhido por quem convidou. */
export function emailDeConviteUsuario(idioma, { quem, empresa, perfil, email, link }) {
  const b = bloco(idioma, 'email.conviteUsuario');
  const f = substituir({ quem, empresa, email, dias: String(CONVITE_EXPIRA_DIAS) });
  const assunto = f(b.assunto);
  const linhas = [f(b.intro), f(perfil === 'admin' ? b.perfilAdmin : b.perfilAnalista), f(b.acao)];
  const rodape = [f(b.login), f(b.validade), b.ignore];
  return {
    subject: assunto,
    html: html({ titulo: f(b.titulo), linhas, botao: b.botao, link, rodape }),
    text: `${f(b.titulo)}\n\n${linhas.join('\n\n')}\n${link}\n\n${rodape.join('\n')}\n`,
  };
}

const COLUNAS_EMPRESA_CONVITE = 'uuid, nome, email, destinataria, empresaPai_uuid, origem, plano, acesso_ate';

/**
 * Cadastro pelo site ainda não confirmado (013): proprietário de uma Administradora com origem 'cadastro', em teste e
 * sem prazo começado. O convite dele é a confirmação do e-mail.
 */
export const ehCadastroPendente = (usuario, empresa) =>
  usuario?.dono === true &&
  empresa?.destinataria === true &&
  empresa.origem === 'cadastro' &&
  empresa.plano === 'teste' &&
  !empresa.acesso_ate;

async function empresaPorUuid(uuid) {
  if (!uuid) return null;
  const { data, error } = await supabase
    .from('empresas')
    .select(COLUNAS_EMPRESA_CONVITE)
    .eq('uuid', uuid)
    .maybeSingle();
  if (error) throw falhaNoBanco('Erro ao buscar a empresa do convite', error);
  return decifrarLinha('empresas', data);
}

/**
 * Quem e de onde, para o e-mail e a página do convite: a empresa do usuário, a Administradora (ela mesma ou a Pai do
 * cliente) e quem convidou (`convidado_por`: o nome dele, ou o da empresa dele se ainda não tem nome; sem
 * `convidado_por`, a Administradora do cliente ou a própria empresa). `tipo`: 'cliente' (proprietário de um cliente),
 * 'cadastro' (proprietário de um cadastro pelo site ainda não confirmado, 013) ou 'usuario'.
 */
export async function contextoDoConvite(usuario) {
  const empresa = await empresaPorUuid(usuario.empresa_uuid);
  if (!empresa) return null;
  const administradora = empresa.destinataria === true ? empresa : await empresaPorUuid(empresa.empresaPai_uuid);

  let convidante = null;
  if (usuario.convidado_por) {
    const { data, error } = await supabase
      .from('usuarios')
      .select('id, nome, email, empresa_uuid')
      .eq('id', usuario.convidado_por)
      .maybeSingle();
    if (error) throw falhaNoBanco('Erro ao buscar quem convidou', error);
    const u = decifrarLinha('usuarios', data);
    if (u) {
      const daEmpresa =
        u.empresa_uuid === empresa.uuid
          ? empresa
          : u.empresa_uuid === administradora?.uuid
            ? administradora
            : await empresaPorUuid(u.empresa_uuid);
      convidante = { nome: u.nome || daEmpresa?.nome || '', email: u.email };
    }
  }
  if (!convidante) {
    const origem = empresa.destinataria === true ? empresa : (administradora ?? empresa);
    convidante = { nome: origem.nome ?? '', email: origem.email };
  }

  const tipo = ehCadastroPendente(usuario, empresa)
    ? 'cadastro'
    : usuario.dono === true && empresa.destinataria !== true
      ? 'cliente'
      : 'usuario';
  return { empresa, administradora, convidante, tipo };
}

/**
 * Envia o convite de um usuário pendente e espera o resultado. `trocarSenha`: troca a senha aleatória antes (reenvio: o
 * link anterior morre). Sucesso grava `usuarios.convite_enviado_em`; falha só vai para o log (sem link nem token).
 * Devolve `true`/`false`. `usuario` precisa de id, email, senha (ou trocarSenha), perfil, dono, idioma, empresa_uuid.
 * `idioma`: o do e-mail, no lugar do salvo no usuário (o reenvio do cadastro, no idioma da tela).
 */
export async function enviarConvite({ usuario, contexto, trocarSenha, idioma: idiomaPedido }) {
  const ctx = contexto ?? (await contextoDoConvite(usuario));
  if (!ctx) throw new HttpError(404, 'usuarios.naoEncontrado', 'nao_encontrada');

  let senhaHash = usuario.senha;
  if (trocarSenha || !senhaHash) {
    senhaHash = await senhaAleatoria();
    const { data, error } = await supabase
      .from('usuarios')
      .update({ senha: senhaHash })
      .eq('id', usuario.id)
      .eq('convite_pendente', true)
      .select('id');
    if (error) throw falhaNoBanco('Erro ao renovar o convite', error);
    if (!data?.length) throw new HttpError(400, 'usuarios.jaAtivo', 'ja_ativo');
  }
  const token = assinarConvite({ uuid: usuario.id, senhaHash });
  const link = `${env.BASE_URL}/convite?token=${encodeURIComponent(token)}`;
  const idioma = ['pt-BR', 'en'].includes(idiomaPedido)
    ? idiomaPedido
    : ['pt-BR', 'en'].includes(usuario.idioma)
      ? usuario.idioma
      : 'pt-BR';
  const cliente = ctx.tipo === 'cliente';
  const cadastro = ctx.tipo === 'cadastro';
  let conteudo;
  if (cadastro) {
    conteudo = emailDeCadastro(idioma, {
      nome: usuario.nome ?? '',
      empresa: ctx.empresa.nome ?? '',
      email: usuario.email,
      link,
    });
  } else if (cliente) {
    conteudo = emailDeConvite(idioma, {
      administradora: ctx.administradora?.nome ?? '',
      cliente: ctx.empresa.nome ?? '',
      email: usuario.email,
      link,
    });
  } else {
    conteudo = emailDeConviteUsuario(idioma, {
      quem: ctx.convidante.nome,
      empresa: ctx.empresa.nome ?? '',
      perfil: usuario.perfil,
      email: usuario.email,
      link,
    });
  }
  // Cadastro: sem replyTo próprio (cai no EMAIL_REPLY_TO do iSendIt).
  const replyTo = cadastro ? undefined : (cliente ? ctx.administradora?.email : ctx.convidante.email) || undefined;
  const destino = mascararEmail(usuario.email);
  try {
    const info = await enviarEmail({
      to: usuario.email,
      replyTo,
      ...conteudo,
      tipo: cadastro ? 'cadastro' : cliente ? 'convite' : 'convite_usuario',
    });
    // eslint-disable-next-line no-console
    console.log(`[convites] ${ctx.tipo}: enviado para ${destino} id=${info?.id}`);
  } catch (err) {
    console.error(`[convites] ${ctx.tipo}: falha ao enviar para ${destino} code=${err?.code} status=${err?.status}`);
    return false;
  }
  const { error } = await supabase
    .from('usuarios')
    .update({ convite_enviado_em: new Date().toISOString() })
    .eq('id', usuario.id);
  if (error) throw falhaNoBanco('Erro ao registrar o envio do convite', error);
  return true;
}

/**
 * "Esqueci a senha" de um usuário pendente: reenvia o convite (respeitando os 60 s e o limite por hora), em vez do
 * e-mail de reset. Nunca lança: quem chama responde sempre a mesma mensagem genérica.
 */
export async function reenviarConvitePorEsqueci(usuario) {
  try {
    exigirIntervalo(usuario);
    const contexto = await contextoDoConvite(usuario);
    if (!contexto?.administradora) return;
    await exigirLimiteHora(contexto.administradora.uuid);
    await enviarConvite({ usuario, contexto, trocarSenha: true });
  } catch (err) {
    console.warn(`[convites] esqueci (convite pendente) ${mascararEmail(usuario.email)}: ${err?.code ?? err?.name}`);
  }
}

/** Hash atual de um usuário AINDA pendente (para o token de convite); usuário ativo ou inexistente = null. */
export async function hashDoPendente(id) {
  const { data, error } = await supabase.from('usuarios').select('senha, convite_pendente').eq('id', id).limit(2);
  if (error) throw falhaNoBanco('Erro ao conferir o convite', error);
  return data?.length === 1 && data[0].convite_pendente === true ? data[0].senha : null;
}
