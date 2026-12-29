/*
 * Registro dos tipos de pedido do "Pedir com IA". O motor (server/ia/motor.js) não cita tipo nenhum: percorre o registro.
 * Tipo novo = um arquivo aqui, um no front e os casos em scripts/avaliar-ia-casos.mjs; tipos.test.js confere o contrato.
 *
 * Cada arquivo exporta só dados e funções puras:
 * - `id`; `resumo`: uma frase para a IA reconhecer o tipo (vai em toda chamada);
 * - `pistas`: expressões sobre o texto mascarado, em minúsculas e sem acento (`palpite`);
 * - `instrucoes` e `exemplos`: o bloco do prompt, só na chamada deste tipo. ⚠ Nenhuma frase da avaliação pode aparecer aqui;
 * - `campos({ termo, lista })`: os campos zod, todos obrigatórios (vazio = '' ou []). `termo` é texto livre;
 * - `soEndereco`: os campos em que "notebook IP_1" vale só o endereço;
 * - `camposDoFormulario`: todo `campo` que pode aparecer em `mudancas`;
 * - `resolver(interpretacao, anterior, { inventario, apelidos, centralNat })` → `{ mudancas, removidos, variosPedidos?,
 *   aviso?, motivo? }`, só do que mudou desde a `anterior` (null na primeira).
 */
import { dobrar } from '../termos.js';
import * as objeto from './objeto.js';
import * as regra from './regra.js';
import * as vpn from './vpn.js';

/** O primeiro é o padrão: vale no palpite sem pista e no empate. */
const REGISTRO = [regra, objeto, vpn];

export const TIPOS = Object.freeze(Object.fromEntries(REGISTRO.map((t) => [t.id, t])));
export const IDS = Object.freeze(Object.keys(TIPOS));
export const TIPO_PADRAO = IDS[0];
export const ehTipo = (id) => typeof id === 'string' && Object.hasOwn(TIPOS, id);

/** O tipo mais provável de um texto mascarado. ⚠ Só escolhe o bloco do prompt: quem diz o tipo é a IA. */
export function palpite(texto) {
  const dobrado = dobrar(texto);
  const pontos = REGISTRO.map((t) => ({ id: t.id, n: t.pistas.filter((p) => p.test(dobrado)).length }));
  const maior = Math.max(...pontos.map((p) => p.n));
  const primeiros = pontos.filter((p) => p.n === maior);
  return maior > 0 && primeiros.length === 1 ? primeiros[0].id : TIPO_PADRAO;
}
