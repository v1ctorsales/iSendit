import { describe, expect, it } from 'vitest';
import { detalheDaInterface, tuneisPorNome } from './interfaces.js';

describe('túneis de VPN (024)', () => {
  it('tuneisPorNome: interfaces vpn (sem o alias) e membros de SD-WAN que são túneis', () => {
    const pendente = { tarefaId: 7, numero: 3, status: 'aberto' };
    const tuneis = tuneisPorNome([
      { nome: 'wan1', tipo: 'interface', membros: [] },
      { nome: 'VPN-A (alias: Filial)', tipo: 'vpn', membros: [] },
      { nome: 'VPN-B', tipo: 'vpn', membros: [], pendente },
      {
        nome: 'SD',
        tipo: 'sdwan',
        membros: ['wan2', 'VPN-C'],
        detalhes: { wan2: { tunel: false }, 'VPN-C': { tunel: true } },
      },
    ]);
    expect([...tuneis]).toEqual([
      ['VPN-A', null],
      ['VPN-B', pendente],
      ['VPN-C', null],
    ]);
  });

  it('detalheDaInterface: texto do túnel; interface comum, null', () => {
    const t = (chave) => chave;
    expect(detalheDaInterface(t, 'vpn')).toBe('formularios.interfaceBadge.tunel');
    expect(detalheDaInterface(t, 'interface')).toBeNull();
  });
});
