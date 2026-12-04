import { z } from 'zod';
import { assinarSessao } from '../auth.js';
import { IDIOMAS, m } from '../i18n.js';

/** Mesma regra do front (src/components/auth/campos-senha.jsx). */
export const SENHA_MIN = 6;
export const SENHA_MAX = 200;

export const novaSenha = z
  .string({ error: m('validacao.novaSenha') })
  .min(SENHA_MIN, m('validacao.senhaMin', { min: SENHA_MIN }))
  .max(SENHA_MAX, m('validacao.senhaMax', { max: SENHA_MAX }));

/** `empresas.idioma` (pt-BR | en | null) como gravado; qualquer valor fora da lista vira null (automático). */
export const idiomaSalvo = (valor) => (IDIOMAS.includes(valor) ? valor : null);

/** Colunas que o login (e o aceite do convite) precisam. */
export const COLUNAS_LOGIN = 'uuid, nome, email, destinataria, senha, empresaPai_uuid, idioma, convite_pendente';

/** Resposta do login: o front grava a sessão a partir dela (login e aceite do convite). */
export const respostaDeLogin = (empresa) => ({
  success: true,
  token: assinarSessao(empresa),
  uuid: empresa.uuid,
  destinataria: empresa.destinataria === true,
  empresaPai_uuid: empresa.empresaPai_uuid || null,
  nome: empresa.nome,
  idioma: idiomaSalvo(empresa.idioma),
});
