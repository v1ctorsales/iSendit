import { z } from 'zod';
import { m } from './i18n.js';

/*
 * Helpers zod. As mensagens são marcadores de server/i18n.js (`m(...)`): o defineEndpoint as traduz no idioma
 * da requisição. `rotulo` é a chave de um rótulo em `rotulos.*` de server/i18n.js (ex.: 'porta', 'nomeRegra').
 */

/** Quebra de linha, tab e outros caracteres de controle (C0 e DEL). */
// eslint-disable-next-line no-control-regex -- casar caracteres de controle é o objetivo desta regex
export const CONTROLE = /[\u0000-\u001f\u007f]/;

/**
 * `linha: true` = o valor vai para uma linha do script FortiOS: quebra de linha ou caractere de
 * controle quebraria o script (ou injetaria comandos: S8), então é recusado com 400.
 */
const umaLinha = (schema, rotulo) => schema.refine((v) => !CONTROLE.test(v), m('validacao.umaLinha', { rotulo }));

/** String obrigatória, com trim e tamanho máximo. */
export function texto(rotulo, { max = 200, linha = false } = {}) {
  const schema = z
    .string({ error: m('validacao.informe', { rotulo }) })
    .trim()
    .min(1, m('validacao.informe', { rotulo }))
    .max(max, m('validacao.max', { rotulo, max }));
  return linha ? umaLinha(schema, rotulo) : schema;
}

/** String opcional (ausente/null vira ''), com trim e tamanho máximo. */
export function textoOpcional(rotulo, { max = 2000, linha = false } = {}) {
  const base = z
    .string({ error: m('validacao.deveSerTexto', { rotulo }) })
    .trim()
    .max(max, m('validacao.max', { rotulo, max }));
  return (linha ? umaLinha(base, rotulo) : base).nullish().transform((v) => v ?? '');
}

/** Id numérico de tarefa (aceita "12" ou 12). */
export const taskId = z.coerce
  .number({ error: m('validacao.tarefaInvalida') })
  .int(m('validacao.tarefaInvalida'))
  .positive(m('validacao.tarefaInvalida'));

export const STATUS = ['aberto', 'em_andamento', 'aguardando_cliente', 'concluido', 'cancelado'];

/** Caracteres de controle, menos quebra de linha (\n, \r) e tab: o texto da conversa aceita várias linhas. */
// eslint-disable-next-line no-control-regex -- casar caracteres de controle é o objetivo desta regex
const CONTROLE_SEM_LINHA = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

/**
 * Texto livre de várias linhas (mensagem da conversa, comentário de status): `\r\n` vira `\n`, trim, 1 a `max`
 * caracteres, aceita quebra de linha e tab e recusa os outros caracteres de controle.
 */
export function textoLivre(rotulo, { max = 4000 } = {}) {
  return z
    .string({ error: m('validacao.informe', { rotulo }) })
    .transform((v) => v.replace(/\r\n?/g, '\n').trim())
    .pipe(
      z
        .string()
        .min(1, m('validacao.informe', { rotulo }))
        .max(max, m('validacao.max', { rotulo, max }))
        .refine((v) => !CONTROLE_SEM_LINHA.test(v), m('validacao.controle', { rotulo }))
    );
}

/**
 * Nome usado para ACHAR um registro existente (localidade, nome antigo, item a excluir).
 * Sem trim: precisa bater exatamente com o que está no banco, mesmo com espaços legados.
 */
export function chave(rotulo, { max = 200 } = {}) {
  return z
    .string({ error: m('validacao.informe', { rotulo }) })
    .min(1, m('validacao.informe', { rotulo }))
    .max(max, m('validacao.max', { rotulo, max }))
    .refine((v) => v.trim().length > 0, m('validacao.informe', { rotulo }));
}
