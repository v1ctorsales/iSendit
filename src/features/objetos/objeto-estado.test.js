import { describe, expect, it } from 'vitest';
import { formularioPreenchido, INITIAL, MAX_NOME_OBJETO, nomeSugerido, reducer } from './objeto-estado';

const rodar = (estado, ...eventos) => eventos.reduce(reducer, estado);
const base = { ...INITIAL, localidade: 'Matriz' };
const ia = (mudancas = [], removidos = []) => ({ type: 'aplicarIa', mudancas, removidos });
const valor = (campo, v, extra) => ({ campo, termo: 'x', situacao: 'valor', valor: v, ...extra });
const set = (field, value) => ({ type: 'set', field, value });

describe('aplicarIa', () => {
  it('IP e máscara andam juntos, e saem com o termo', () => {
    const s = rodar(base, ia([valor('tipo', 'ip'), valor('ip', { ip: '10.0.5.0', masc: '/24' })]));
    expect(s).toMatchObject({ tipo: 'ip', tipoDecidido: true, ip: '10.0.5.0', masc: '/24' });
    expect(rodar(s, ia([], [{ campo: 'ip', termo: 'X' }]))).toMatchObject({ ip: '', masc: '/32', tipo: 'ip' });
  });

  it('o que a pessoa escreveu não é trocado, a não ser que ela clique', () => {
    const meu = rodar(base, set('fqdn', 'meu.com'));
    expect(rodar(meu, ia([valor('fqdn', 'dela.com')])).fqdn).toBe('meu.com');
    expect(rodar(meu, ia([valor('fqdn', 'dela.com', { escolha: true })])).fqdn).toBe('dela.com');
    expect(rodar(meu, set('fqdn', ''), ia([valor('fqdn', 'dela.com')])).fqdn).toBe('dela.com');
  });

  it('serviço: as linhas no formato do formulário', () => {
    const linhas = [{ protocolo: 'UDP', portas: '53', portaOrigem: '' }];
    const s = rodar(base, ia([valor('tipo', 'servico'), valor('linhasServico', linhas)]));
    expect(s.linhasServico).toEqual([{ id: 1, protocolo: 'UDP', portas: '53', portaOrigem: '' }]);
  });

  it('VIP: a porta interna acompanha a externa até ser dita', () => {
    const s = rodar(base, ia([valor('tipo', 'vip'), valor('vip.portForward', true), valor('vip.extport', '443')]));
    expect(s.vip).toMatchObject({ portForward: true, extport: '443', mappedport: '443' });
    expect(rodar(s, ia([valor('vip.mappedport', '8443')])).vip.mappedport).toBe('8443');
  });

  it('MACs: a lista nova toma o lugar da anterior e o que é da pessoa fica', () => {
    const s = rodar(base, set('macs', ['aa:aa:aa:aa:aa:aa']), ia([valor('macs', ['bb:bb:bb:bb:bb:bb'])]));
    expect(rodar(s, ia([valor('macs', ['cc:cc:cc:cc:cc:cc'])])).macs).toEqual([
      'aa:aa:aa:aa:aa:aa',
      'cc:cc:cc:cc:cc:cc',
    ]);
  });
});

describe('formularioPreenchido', () => {
  it('localidade, tipo e nome só sugerido não contam', () => {
    const s = rodar(base, { type: 'tipo', value: 'vip' }, { type: 'sugerirNome', value: 'VIP_1' });
    expect(formularioPreenchido(s)).toBe(false);
    expect(formularioPreenchido(rodar(s, set('nomeObj', 'MEU')))).toBe(true);
    expect(formularioPreenchido(rodar(s, set('obs', 'x')))).toBe(true);
  });
  it('a sugestão para quando a pessoa edita', () => {
    expect(rodar(base, set('nomeObj', 'MEU'), { type: 'sugerirNome', value: 'HOST_1' }).nomeObj).toBe('MEU');
  });
});

describe('nomeSugerido', () => {
  const linha = (protocolo, portas) => ({ id: 1, protocolo, portas, portaOrigem: '' });
  it.each([
    [{ tipo: 'ip', ip: '10.0.5.7' }, 'HOST_10.0.5.7'],
    [{ tipo: 'ip', ip: '10.0.5.0', masc: '/24' }, 'REDE_10.0.5.0_24'],
    [{ tipo: 'ip', ip: '10.0.5.0/24' }, 'REDE_10.0.5.0_24'],
    [{ tipo: 'ip', ip: '10.0.5' }, ''],
    [{ tipo: 'fqdn', fqdn: 'portal.exemplo.com' }, 'FQDN_portal.exemplo.com'],
    [{ tipo: 'mac', macs: ['aa:bb:cc:dd:ee:ff'] }, 'MAC_ddeeff'],
    [{ tipo: 'servico', linhasServico: [linha('TCP', '8443')] }, 'TCP_8443'],
    [{ tipo: 'vip', vip: { ...INITIAL.vip, extip: '203.0.113.10' } }, 'VIP_203.0.113.10'],
    [{ tipo: 'addressGroup', membros: ['A'] }, ''],
    [{ tipo: 'grupoServico', membros: ['A'] }, ''],
  ])('%j → %s', (form, nome) => {
    expect(nomeSugerido({ ...INITIAL, ...form })).toBe(nome);
  });
  it('cabe no limite do nome', () => {
    expect(nomeSugerido({ ...INITIAL, tipo: 'fqdn', fqdn: `${'a'.repeat(120)}.com` }).length).toBe(MAX_NOME_OBJETO);
  });
});
