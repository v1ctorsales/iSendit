/** Regra das senhas novas: igual à do servidor (server/regra-senha.js; senha.test.js compara as duas). */
export const SENHA_MIN = 8;
/** Caractere especial: qualquer um que não seja letra (com ou sem acento), número nem espaço. */
export const SENHA_ESPECIAL = /[^\p{L}\p{N}\s]/u;
