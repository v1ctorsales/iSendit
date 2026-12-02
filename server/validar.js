import { z } from 'zod';

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** Quebra de linha, tab e outros caracteres de controle (C0 e DEL). */
// eslint-disable-next-line no-control-regex -- casar caracteres de controle é o objetivo desta regex
export const CONTROLE = /[\u0000-\u001f\u007f]/;

/**
 * `linha: true` = o valor vai para uma linha do script FortiOS: quebra de linha ou caractere de
 * controle quebraria o script (ou injetaria comandos: S8), então é recusado com 400.
 */
const umaLinha = (schema, rotulo) =>
  schema.refine((v) => !CONTROLE.test(v), `${cap(rotulo)} não pode ter quebra de linha nem caracteres de controle.`);

/** String obrigatória, com trim e tamanho máximo. `rotulo` com artigo: 'a porta', 'o nome da regra'. */
export function texto(rotulo, { max = 200, linha = false } = {}) {
  const schema = z
    .string({ error: `Informe ${rotulo}.` })
    .trim()
    .min(1, `Informe ${rotulo}.`)
    .max(max, `${cap(rotulo)} deve ter no máximo ${max} caracteres.`);
  return linha ? umaLinha(schema, rotulo) : schema;
}

/** String opcional (ausente/null vira ''), com trim e tamanho máximo. */
export function textoOpcional(rotulo, { max = 2000, linha = false } = {}) {
  const base = z
    .string({ error: `${cap(rotulo)} deve ser um texto.` })
    .trim()
    .max(max, `${cap(rotulo)} deve ter no máximo ${max} caracteres.`);
  return (linha ? umaLinha(base, rotulo) : base).nullish().transform((v) => v ?? '');
}

/** Id numérico de tarefa (aceita "12" ou 12). */
export const taskId = z.coerce
  .number({ error: 'Tarefa inválida.' })
  .int('Tarefa inválida.')
  .positive('Tarefa inválida.');

export const STATUS = ['aberto', 'em_andamento', 'concluido', 'cancelado'];

/**
 * Nome usado para ACHAR um registro existente (localidade, nome antigo, item a excluir).
 * Sem trim: precisa bater exatamente com o que está no banco, mesmo com espaços legados.
 */
export function chave(rotulo, { max = 200 } = {}) {
  return z
    .string({ error: `Informe ${rotulo}.` })
    .min(1, `Informe ${rotulo}.`)
    .max(max, `${cap(rotulo)} deve ter no máximo ${max} caracteres.`)
    .refine((v) => v.trim().length > 0, `Informe ${rotulo}.`);
}
