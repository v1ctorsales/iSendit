import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import en from '@/i18n/dicionarios/en/app';
import pt from '@/i18n/dicionarios/pt-BR/app';
import { criarT } from '@/i18n/traduzir';
import { INITIAL as OBJETO } from '@/features/objetos/objeto-estado';
import { INITIAL as REGRA } from '@/features/regras/regra-estado';
import { INITIAL as VPN } from '@/features/vpn/vpn-estado';
import * as servidor from '../../../../server/ia/tipos/index.js';
import { cabeNoPainel, ehTipo, IDS, TIPOS } from './index';

const FORMS = { regra: REGRA, objeto: OBJETO, vpn: VPN };
const TEXTOS = 'aba nome um entendi trocar continuar pronta ver semMudanca varios'.split(' ');

it('os mesmos tipos do servidor', () => {
  expect([...IDS].sort()).toEqual([...servidor.IDS].sort());
  expect(ehTipo('regra')).toBe(true);
  for (const outro of ['fora', 'toString', null, undefined]) expect(ehTipo(outro)).toBe(false);
});

describe.each(IDS)('contrato do tipo %s', (id) => {
  const T = TIPOS[id];
  const { camposDoFormulario } = servidor.TIPOS[id];

  it('tem as peças que a página usa', () => {
    expect(T.id).toBe(id);
    for (const f of 'useFormulario Formulario preenchido mudancaVale faltas bloqueado idDoCampo apelido valor'.split(
      ' '
    ))
      expect(T[f], f).toBeTypeOf('function');
    for (const lista of ['interfaces', 'comAlias', 'comNoCampo', 'chips'])
      expect(T[lista], lista).toBeInstanceOf(Array);
    expect(T.icone).toBeTruthy();
    expect(T.preenchido(FORMS[id])).toBe(false);
  });

  it.each([
    ['pt-BR', pt],
    ['en-US', en],
  ])('todos os textos em %s', (locale, dicionario) => {
    const t = criarT({ dicionario, locale });
    const existe = (chave) => expect(t(chave), chave).not.toBe(chave);
    for (const chave of TEXTOS) existe(`ia.tipos.${id}.${chave}`);
    for (const campo of camposDoFormulario) existe(`ia.tipos.${id}.campos.${campo}`);
    for (const campo of T.comNoCampo) existe(`ia.tipos.${id}.noCampo.${campo}`);
    if (T.chips.length) existe(`ia.tipos.${id}.pedirSemSair`);
  });

  it('todo campo do servidor leva a um controle, e só o preenchedor o altera', () => {
    for (const campo of camposDoFormulario) expect(T.idDoCampo(campo), campo).toBeTruthy();
    for (const campo of [...T.interfaces, ...T.comAlias]) expect(camposDoFormulario).toContain(campo);
  });
});

it('só o objeto abre no painel, e só nos formulários que têm painel', () => {
  expect(cabeNoPainel('objeto', 'regra')).toBe(true);
  expect(cabeNoPainel('objeto', 'vpn')).toBe(true);
  expect(cabeNoPainel('vpn', 'regra')).toBe(false);
  expect(cabeNoPainel('objeto', 'objeto')).toBe(false);
  expect(cabeNoPainel('objeto', null)).toBe(false);
});

it('objeto no painel: o tipo, os valores e o nome sugerido', () => {
  const valor = (campo, v) => ({ campo, termo: 'x', situacao: 'valor', valor: v });
  const pedido = TIPOS.objeto.paraPainel([valor('tipo', 'ip'), valor('ip', { ip: '10.0.5.0', masc: '/24' })]);
  expect(pedido).toMatchObject({ tipo: 'ip', nome: 'REDE_10.0.5.0_24', valores: { ip: '10.0.5.0', masc: '/24' } });
  for (const chave of ['tipo', 'localidade', 'nomeObj', 'ia']) expect(pedido.valores).not.toHaveProperty(chave);
});

it('a página e a conversa não citam nenhum tipo', () => {
  for (const arquivo of [
    'pedir-com-ia-page.jsx',
    'conversa-estado.js',
    'mensagem.jsx',
    'use-painel.js',
    'nome-livre.js',
  ]) {
    const fonte = readFileSync(new URL(`../${arquivo}`, import.meta.url), 'utf8');
    for (const id of IDS) expect(fonte.match(new RegExp(`['"\x60.]${id}['"\x60\\]]`)), `${arquivo}: ${id}`).toBeNull();
  }
});
