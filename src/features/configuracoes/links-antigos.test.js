import { describe, expect, it } from 'vitest';
import { ehLinkAntigo, traduzirLinkAntigo } from './links-antigos';

const CLIENTE = '11111111-1111-4111-8111-111111111111';
const OUTRO = '22222222-2222-4222-8222-222222222222';
const dados = {
  localidades: [
    { nome: 'Matriz', filha: { uuid: CLIENTE, nome: 'Cliente A' } },
    { nome: 'Filial Sem Dono', filha: null },
  ],
  clientes: [CLIENTE],
};

describe('links antigos das Configurações (aba Localidades → Clientes)', () => {
  it('só as abas antigas são traduzidas', () => {
    expect(ehLinkAntigo('localidades')).toBe(true);
    expect(ehLinkAntigo('interfaces')).toBe(true);
    expect(ehLinkAntigo('importar')).toBe(true);
    expect(ehLinkAntigo('clientes')).toBe(false);
    expect(traduzirLinkAntigo({ aba: 'clientes' }, dados)).toBeNull();
    expect(traduzirLinkAntigo({ aba: null }, dados)).toBeNull();
  });

  it('?aba=localidades sem localidade vai para a aba Clientes', () => {
    expect(traduzirLinkAntigo({ aba: 'localidades' }, dados)).toEqual({ aba: 'clientes' });
  });

  it('?filha= vira o painel do cliente na seção Localidades, só se o cliente existir', () => {
    expect(traduzirLinkAntigo({ aba: 'localidades', filha: CLIENTE }, dados)).toEqual({
      aba: 'clientes',
      cliente: CLIENTE,
      secao: 'localidades',
    });
    expect(traduzirLinkAntigo({ aba: 'localidades', filha: OUTRO }, dados)).toEqual({ aba: 'clientes' });
    expect(traduzirLinkAntigo({ aba: 'localidades', filha: 'nenhuma' }, dados)).toEqual({ aba: 'clientes' });
  });

  it('localidade com cliente abre dentro do cliente, com a seção em lsecao', () => {
    expect(traduzirLinkAntigo({ aba: 'localidades', localidade: 'Matriz' }, dados)).toEqual({
      aba: 'clientes',
      cliente: CLIENTE,
      secao: 'localidades',
      localidade: 'Matriz',
    });
    expect(traduzirLinkAntigo({ aba: 'localidades', localidade: 'Matriz', secao: 'importar' }, dados)).toEqual({
      aba: 'clientes',
      cliente: CLIENTE,
      secao: 'localidades',
      localidade: 'Matriz',
      lsecao: 'importar',
    });
    // geral é o padrão e não entra na URL; seção desconhecida também não.
    expect(traduzirLinkAntigo({ aba: 'localidades', localidade: 'Matriz', secao: 'geral' }, dados)).not.toHaveProperty(
      'lsecao'
    );
    expect(traduzirLinkAntigo({ aba: 'localidades', localidade: 'Matriz', secao: 'xyz' }, dados)).not.toHaveProperty(
      'lsecao'
    );
  });

  it('localidade sem cliente abre sem cliente na URL', () => {
    expect(
      traduzirLinkAntigo({ aba: 'localidades', localidade: 'Filial Sem Dono', secao: 'interfaces' }, dados)
    ).toEqual({ aba: 'clientes', localidade: 'Filial Sem Dono', lsecao: 'interfaces' });
  });

  it('localidade inexistente vai só para a aba Clientes', () => {
    expect(traduzirLinkAntigo({ aba: 'localidades', localidade: 'Não Existe' }, dados)).toEqual({ aba: 'clientes' });
    expect(traduzirLinkAntigo({ aba: 'interfaces', localidade: 'Não Existe' }, dados)).toEqual({ aba: 'clientes' });
  });

  it('?aba=interfaces|importar&localidade=X viram lsecao', () => {
    expect(traduzirLinkAntigo({ aba: 'interfaces', localidade: 'Matriz' }, dados)).toEqual({
      aba: 'clientes',
      cliente: CLIENTE,
      secao: 'localidades',
      localidade: 'Matriz',
      lsecao: 'interfaces',
    });
    expect(traduzirLinkAntigo({ aba: 'importar', localidade: 'Filial Sem Dono' }, dados)).toEqual({
      aba: 'clientes',
      localidade: 'Filial Sem Dono',
      lsecao: 'importar',
    });
    expect(traduzirLinkAntigo({ aba: 'importar' }, dados)).toEqual({ aba: 'clientes' });
  });

  it('o nome da localidade é comparado exatamente (como no banco)', () => {
    expect(traduzirLinkAntigo({ aba: 'localidades', localidade: 'matriz' }, dados)).toEqual({ aba: 'clientes' });
  });
});
