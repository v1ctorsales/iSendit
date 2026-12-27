import { decifrarLinha } from './campos-cifrados.js';
import { env } from './env.js';
import { bloco, IDIOMAS } from './i18n.js';
import { enviarEmail, escapeHtml, mascararEmail } from './mailer.js';
import { navegadorDaRequisicao } from './requisicao.js';
import { emSegundoPlano } from './segundo-plano.js';
import { supabase } from './supabase.js';

/** Avisos em que o navegador da requisição é o de outra pessoa (o Admin): fica de fora. */
const SEM_NAVEGADOR = new Set(['mfaDesativadaAdmin']);

/**
 * E-mail de um aviso de segurança (`aviso` = bloco `email.<aviso>`: senhaAlterada, mfaAtivada, mfaDesativada,
 * mfaDesativadaAdmin, mfaRecuperacao, mfaBloqueio): o que aconteceu, quando, em que navegador e o que fazer se não foi a
 * pessoa. Só o link do login, nenhum token nem código.
 */
export function emailDeSeguranca(idioma, aviso, { quando = new Date(), navegador = null, vars = {} } = {}) {
  const comum = bloco(idioma, 'email.seguranca');
  const b = bloco(idioma, `email.${aviso}`);
  const login = `${env.BASE_URL}/login`;
  const data = new Intl.DateTimeFormat(idioma, {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: 'America/Sao_Paulo',
  }).format(quando);
  const intro = b.intro.replace(/\{(\w+)\}/g, (inteiro, k) => (Object.hasOwn(vars, k) ? vars[k] : inteiro));
  const linhas = [
    intro,
    comum.quando.replace('{data}', () => data),
    ...(navegador && !SEM_NAVEGADOR.has(aviso) ? [comum.navegador.replace('{navegador}', () => navegador)] : []),
  ];
  return {
    subject: b.assunto,
    html: `
<div style="font-family: Arial, Helvetica, sans-serif; color: #1f1f1f; line-height: 1.5; max-width: 560px;">
  <h1 style="font-size: 20px; color: #7D33A3;">${escapeHtml(b.titulo)}</h1>
  ${linhas.map((l) => `<p>${escapeHtml(l)}</p>`).join('\n  ')}
  <p><strong>${escapeHtml(b.naoFoiVoce)}</strong></p>
  <p style="margin: 24px 0;">
    <a href="${escapeHtml(login)}" style="background: #AD49E1; color: #ffffff; padding: 12px 20px; border-radius: 6px; text-decoration: none; font-weight: bold; display: inline-block;">${escapeHtml(comum.botao)}</a>
  </p>
</div>`,
    text: `${b.titulo}\n\n${linhas.join('\n')}\n\n${b.naoFoiVoce}\n${login}\n`,
  };
}

async function enviarAviso({ usuario: id, req, idioma: idiomaDaTela, aviso, vars }) {
  let destino = '***';
  try {
    const { data, error } = await supabase.from('usuarios').select('id, email, idioma').eq('id', id).maybeSingle();
    if (error) throw error;
    const usuario = decifrarLinha('usuarios', data);
    if (!usuario?.email) return;
    destino = mascararEmail(usuario.email);
    const idioma = IDIOMAS.includes(usuario.idioma) ? usuario.idioma : idiomaDaTela;
    const info = await enviarEmail({
      to: usuario.email,
      ...emailDeSeguranca(idioma, aviso, { navegador: navegadorDaRequisicao(req), vars }),
      tipo: 'seguranca',
    });
    // eslint-disable-next-line no-console
    console.log(`[seguranca] ${aviso}: aviso enviado para ${destino} id=${info?.id}`);
  } catch (err) {
    console.error(`[seguranca] ${aviso}: falha no aviso para ${destino} (${err?.code ?? err?.name ?? 'erro'})`);
  }
}

/**
 * Avisa a pessoa de uma mudança de segurança na conta dela. `idioma` = o da requisição, para quem não salvou um. Não
 * depende das preferências de aviso. Depois da resposta; nunca lança.
 */
export const avisarSeguranca = (dados) => emSegundoPlano(enviarAviso(dados));
