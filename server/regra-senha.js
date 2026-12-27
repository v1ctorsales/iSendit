/*
 * Regra das senhas NOVAS (convite, redefinição, troca e criar-administradora). Sem dependências: o script usa também.
 * O login e a senha atual não passam por aqui: quem tem senha antiga continua entrando.
 * Espelho no front: src/lib/senha.js (testado contra este arquivo).
 */
export const SENHA_MIN = 8;
export const SENHA_MAX = 200;
/** Caractere especial: qualquer um que não seja letra (com ou sem acento), número nem espaço. */
export const SENHA_ESPECIAL = /[^\p{L}\p{N}\s]/u;
