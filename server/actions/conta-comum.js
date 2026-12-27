import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { assinarSessao, CONVITE_EXPIRA_DIAS, papelDe } from '../auth.js';
import { estadoDaConta } from '../conta.js';
import { HttpError } from '../http.js';
import { IDIOMAS, m } from '../i18n.js';
import { falhaNoBanco, supabase } from '../supabase.js';
import { SENHA_ESPECIAL, SENHA_MAX, SENHA_MIN } from '../regra-senha.js';
import { contarTentativa, liberarTentativas, limitesDaSenhaAtual } from '../tentativas.js';
import { texto } from '../validar.js';

export { SENHA_MAX, SENHA_MIN };

/** Senha nova (convite, redefinição e troca). Mesma regra do front (src/lib/senha.js). */
export const novaSenha = z
  .string({ error: m('validacao.novaSenha') })
  .min(SENHA_MIN, m('validacao.senhaMin', { min: SENHA_MIN }))
  .max(SENHA_MAX, m('validacao.senhaMax', { max: SENHA_MAX }))
  .refine((v) => SENHA_ESPECIAL.test(v), m('validacao.senhaEspecial'));

/** Senha atual digitada de novo por quem está logado. Pode ser antiga (fora da regra nova). */
export const senhaAtual = z
  .string({ error: m('validacao.senhaObrigatoria') })
  .min(1, m('validacao.senhaObrigatoria'))
  .max(SENHA_MAX, m('usuarios.senhaAtualIncorreta'));

/** Ações sobre a própria pessoa: qualquer papel e perfil, também com a conta inativa (013). */
export const DA_PESSOA = Object.freeze({
  papeis: ['pai', 'filha'],
  perfis: ['admin', 'analista'],
  contaInativa: true,
});

export const sessaoInvalida = () => new HttpError(401, 'http.sessaoInvalida', 'sessao_invalida');
export const senhaAtualIncorreta = () => new HttpError(400, 'usuarios.senhaAtualIncorreta', 'senha_atual_incorreta');

/**
 * Confere a senha de quem está logado (até 10 tentativas em 15 min) e devolve `{ id, senha }`. Errada = 400
 * `senha_atual_incorreta` (e não 401: um 401 desloga o front).
 */
export async function conferirSenhaAtual(sessao, senha) {
  const limites = limitesDaSenhaAtual(sessao.usuario);
  await contarTentativa(limites);
  const { data: linha, error } = await supabase
    .from('usuarios')
    .select('id, senha')
    .eq('id', sessao.usuario)
    .eq('empresa_uuid', sessao.sub)
    .maybeSingle();
  if (error) throw falhaNoBanco('Erro ao buscar o usuário', error);
  if (!linha) throw sessaoInvalida();
  if (!(await bcrypt.compare(senha, linha.senha))) throw senhaAtualIncorreta();
  await liberarTentativas(limites);
  return linha;
}

/** Hash atual da senha de um usuário (assina reset e desafio: trocar a senha mata os dois). */
export async function hashAtual(id) {
  const { data, error } = await supabase.from('usuarios').select('senha').eq('id', id).limit(2);
  if (error) throw falhaNoBanco('Erro ao buscar a senha atual', error);
  return data?.length === 1 ? data[0].senha : null;
}

/** Nome da pessoa (usuarios.nome, migration 012): 1 a 100 caracteres, uma linha. */
export const nomePessoa = texto('nomePessoa', { max: 100, linha: true });

/** `idioma` (pt-BR | en | null) como gravado; qualquer valor fora da lista vira null (automático). */
export const idiomaSalvo = (valor) => (IDIOMAS.includes(valor) ? valor : null);

/** Colunas de `usuarios` que o login (e o aceite do convite) precisam. */
export const COLUNAS_LOGIN =
  'id, empresa_uuid, nome, email, senha, perfil, dono, convite_pendente, idioma, sessao_versao, mfa_ativado_em';

/** Colunas da empresa do usuário para a resposta do login. */
const COLUNAS_EMPRESA_LOGIN = 'uuid, nome, destinataria, empresaPai_uuid';

/** Empresa de um usuário (para o login, o convite e o reset). `null` se não existe. */
export async function empresaDoUsuario(usuario) {
  if (!usuario?.empresa_uuid) return null;
  const { data, error } = await supabase
    .from('empresas')
    .select(COLUNAS_EMPRESA_LOGIN)
    .eq('uuid', usuario.empresa_uuid)
    .maybeSingle();
  if (error) throw falhaNoBanco('Erro ao buscar a empresa do usuário', error);
  return data ?? null;
}

/**
 * Estado da conta da Administradora de um usuário (013), pela mesma `sessao_usuario` que a sessão usa: o login e o
 * aceite do convite devolvem `conta` para o front decidir a tela sem esperar o `me`.
 */
export async function contaDoUsuario(usuario, empresa) {
  const { data, error } = await supabase.rpc('sessao_usuario', { p_usuario: usuario.id });
  if (error) throw falhaNoBanco('Erro ao ler o estado da conta', error);
  return estadoDaConta(data?.conta, papelDe(empresa));
}

/**
 * Resposta do login: o front grava a sessão a partir dela (login, aceite do convite). Os campos de antes continuam
 * (o front usa) e `usuario` é novo (012). `idioma` = o do usuário (preferência pessoal). `conta` (013): o estado da
 * conta (`estadoDaConta`).
 */
export const respostaDeLogin = ({ usuario, empresa, conta }) => ({
  success: true,
  token: assinarSessao({ usuario, empresa }),
  uuid: empresa.uuid,
  destinataria: empresa.destinataria === true,
  empresaPai_uuid: empresa.empresaPai_uuid || null,
  nome: empresa.nome,
  idioma: idiomaSalvo(usuario.idioma),
  usuario: {
    id: usuario.id,
    nome: usuario.nome ?? null,
    perfil: usuario.perfil,
    dono: usuario.dono === true,
  },
  conta: conta ?? estadoDaConta(null, papelDe(empresa)),
});

/**
 * Token novo para a pessoa da sessão continuar logada depois de `sessao_versao` mudar (troca de senha, sair dos outros
 * dispositivos).
 */
export const tokenDaMesmaSessao = (sessao, sessaoVersao) =>
  assinarSessao({
    usuario: { id: sessao.usuario, perfil: sessao.perfil, sessao_versao: sessaoVersao },
    empresa: { uuid: sessao.sub, destinataria: sessao.papel === 'pai', empresaPai_uuid: sessao.pai },
  });

const DIA_MS = 24 * 60 * 60 * 1000;

/**
 * Status do convite de um usuário (ou do cliente, pelo proprietário dele): ativo | pendente | expirado | nao_enviado.
 * Calculado aqui; a tela só mostra.
 */
export function statusDoConvite(linha, agora = Date.now()) {
  if (!linha?.convite_pendente) return 'ativo';
  if (!linha.convite_enviado_em) return 'nao_enviado';
  return agora - new Date(linha.convite_enviado_em).getTime() >= CONVITE_EXPIRA_DIAS * DIA_MS ? 'expirado' : 'pendente';
}

/**
 * Grava a senha nova de um usuário e incrementa `sessao_versao` (as sessões abertas dele caem; 012). Atômico: só vale se
 * a senha ainda é a que foi conferida (`hashAnterior`); senão lança `erroInvalido()`. Devolve a linha nova (`id, sessao_versao`).
 */
export async function gravarSenha(id, hashAnterior, senhaNova, erroInvalido) {
  const { data: atual, error: e } = await supabase.from('usuarios').select('sessao_versao').eq('id', id).maybeSingle();
  if (e) throw falhaNoBanco('Erro ao buscar o usuário', e);
  if (!atual) throw erroInvalido();
  const senha = await bcrypt.hash(senhaNova, 10);
  const { data, error } = await supabase
    .from('usuarios')
    .update({ senha, sessao_versao: (Number(atual.sessao_versao) || 1) + 1 })
    .eq('id', id)
    .eq('senha', hashAnterior)
    .select('id, sessao_versao');
  if (error) throw falhaNoBanco('Erro ao atualizar a senha', error);
  if (data?.length !== 1) throw erroInvalido();
  return data[0];
}
