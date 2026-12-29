import { describe, expect, it } from 'vitest';
import { criptoFoiDita, formularioPreenchido, INITIAL, reducer } from './vpn-estado';

const rodar = (estado, ...eventos) => eventos.reduce(reducer, estado);
const base = { ...INITIAL, localidade: 'Matriz' };
const ia = (mudancas = [], removidos = []) => ({ type: 'aplicarIa', mudancas, removidos });
const valor = (campo, v, extra) => ({ campo, termo: 'x', situacao: 'valor', valor: v, ...extra });
const achou = (campo, termo, ...nomes) => ({ campo, termo, situacao: 'preenchido', via: 'nome', nomes });
const set = (field, value) => ({ type: 'set', field, value });

describe('aplicarIa', () => {
  it('peer, redes e tempos entram no formato do formulário', () => {
    const s = rodar(
      base,
      ia([valor('peer', '192.0.2.10'), achou('redesLocais', 'interna', 'REDE-INTERNA'), valor('fase1Keylife', 28800)])
    );
    expect(s).toMatchObject({ peer: '192.0.2.10', redesLocais: ['REDE-INTERNA'], fase1Keylife: '28800' });
  });

  it('o serviço pedido entra no lugar do padrão, e o padrão volta quando ele sai', () => {
    const s = rodar(base, ia([achou('servicos', 'https', 'HTTPS')]));
    expect(s.servicos).toEqual(['HTTPS']);
    expect(rodar(s, ia([], [{ campo: 'servicos', termo: 'HTTPS' }])).servicos).toBeNull();
  });

  it('o que a pessoa pôs à mão fica', () => {
    const meu = rodar(base, set('peer', '198.51.100.7'), set('redesLocais', ['LAN']));
    const s = rodar(meu, ia([valor('peer', '192.0.2.10'), achou('redesLocais', 'dmz', 'DMZ')]));
    expect(s).toMatchObject({ peer: '198.51.100.7', redesLocais: ['LAN', 'DMZ'] });
    expect(rodar(s, ia([], [{ campo: 'redesLocais', termo: 'dmz' }])).redesLocais).toEqual(['LAN']);
  });

  it('não existe campo para a chave', () => {
    expect(Object.keys(INITIAL).filter((k) => /psk|chave|secret|senha/i.test(k))).toEqual([]);
  });
});

it('criptografia: dita pela conversa (mesmo igual ao padrão) ou pela pessoa', () => {
  expect(criptoFoiDita(base)).toBe(false);
  expect(criptoFoiDita(rodar(base, ia([valor('ike', INITIAL.ike)])))).toBe(true);
  expect(criptoFoiDita(rodar(base, { type: 'cripto', field: 'fase1Dh', value: '19' }))).toBe(true);
});

it('só a localidade não conta como preenchido; o rascunho sai no reset', () => {
  expect(formularioPreenchido(base)).toBe(false);
  // O que useVpnForm mostra sem ninguém ter mexido.
  for (const servicos of [['ALL'], []]) expect(formularioPreenchido({ ...base, servicos })).toBe(false);
  expect(formularioPreenchido({ ...base, servicos: ['HTTPS'] })).toBe(true);
  const s = rodar(base, ia([valor('peer', '192.0.2.10')]));
  expect(formularioPreenchido(s)).toBe(true);
  expect(formularioPreenchido(rodar(s, { type: 'reset' }))).toBe(false);
});
