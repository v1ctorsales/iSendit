/*
 * T1 fase 3: regras puras do painel Novo objeto (item 2 / testes 5.2 da especificação, a parte sem DOM): nome da pesquisa,
 * tipo sugerido pelo campo, o objeto novo selecionado no campo (com o `pendente` do selo) e o aviso quando o tipo não cabe.
 */
import { describe, expect, it } from 'vitest';
import { sugestoesDoCampo } from '@/lib/inventario';
import {
  contextoDoCampo,
  motivoNaoCabeNaVpn,
  nomeDaPesquisa,
  resultadoDoPainel,
  selecionarNoCampo,
} from './novo-objeto';

const CAMPO = {
  origem: { chave: 'origem', id: 'regra-obj-origem', campo: 'enderecoOrigem', pedir: 'ip' },
  destino: { chave: 'destino', id: 'regra-obj-destino', campo: 'enderecoDestino', pedir: 'ip' },
  portas: { chave: 'portas', id: 'regra-portas', campo: 'servico', pedir: 'servico' },
};
const resposta = { taskId: 41, numero: 7 };

describe('abertura: nome pesquisado e tipo sugerido', () => {
  it('o nome é o texto da pesquisa, aparado (o último item, se houver vírgulas); sem texto, vazio', () => {
    expect(nomeDaPesquisa('  SRV-NOVO  ')).toBe('SRV-NOVO');
    expect(nomeDaPesquisa('all, SRV-NOVO ')).toBe('SRV-NOVO');
    expect(nomeDaPesquisa('')).toBe('');
    expect(nomeDaPesquisa(undefined)).toBe('');
  });

  it('endereço sugere IP/sub-rede; serviço sugere Serviço', () => {
    expect(contextoDoCampo(CAMPO.origem, ' web01 ')).toEqual({
      chave: 'origem',
      id: 'regra-obj-origem',
      campo: 'enderecoOrigem',
      tipo: 'ip',
      nome: 'web01',
    });
    expect(contextoDoCampo(CAMPO.destino, '').tipo).toBe('ip');
    expect(contextoDoCampo(CAMPO.portas, 'HTTPS-8443')).toMatchObject({ tipo: 'servico', nome: 'HTTPS-8443' });
  });
});

describe('depois de enviar: seleção no campo', () => {
  const estado = {
    origem: ['all'],
    origemText: 'srv-novo, outro',
    destino: [],
    destinoText: 'x',
    portas: ['HTTPS'],
    portasText: '',
    nomeRegra: 'R1',
    obs: 'preservada',
  };

  it('entra nos chips, sai do texto pendente (sem diferenciar maiúsculas) e o resto da regra não muda', () => {
    const novo = selecionarNoCampo(estado, 'origem', 'SRV-NOVO');
    expect(novo.origem).toEqual(['all', 'SRV-NOVO']);
    expect(novo.origemText).toBe('outro');
    expect(novo).toMatchObject({
      destino: [],
      destinoText: 'x',
      portas: ['HTTPS'],
      nomeRegra: 'R1',
      obs: 'preservada',
    });
    // Sem repetir.
    expect(selecionarNoCampo(novo, 'origem', 'SRV-NOVO').origem).toEqual(['all', 'SRV-NOVO']);
  });

  it('serviço criado pelo campo Serviço cabe; o objeto vem com o pendente do selo', () => {
    const r = resultadoDoPainel(contextoDoCampo(CAMPO.portas, ''), {
      formType: 'servico',
      nome: 'WEB-8443',
      resposta,
    });
    expect(r.cabe).toBe(true);
    expect(r.objeto).toEqual({
      nome: 'WEB-8443',
      info: null,
      categoria: 'servico',
      pendente: { tarefaId: 41, numero: 7, status: 'aberto' },
    });
    // A sugestão do campo leva o pendente (o ChipsInput mostra "Pendente – chamado #7" na lista e no chip).
    expect(sugestoesDoCampo([r.objeto], 'servico')).toEqual([
      { nome: 'WEB-8443', info: null, grupo: false, pendente: { tarefaId: 41, numero: 7, status: 'aberto' } },
    ]);
  });

  it('cada tipo no campo certo: endereços e grupo nos endereços; MAC só na origem; serviços no Serviço', () => {
    const cabe = (cfg, formType) =>
      resultadoDoPainel(contextoDoCampo(cfg, ''), { formType, nome: 'N', macs: 'aa:bb:cc:dd:ee:ff', resposta });
    for (const tipo of ['ip', 'fqdn', 'addressGroup']) {
      expect(cabe(CAMPO.origem, tipo).cabe).toBe(true);
      expect(cabe(CAMPO.destino, tipo).cabe).toBe(true);
      expect(cabe(CAMPO.portas, tipo)).toMatchObject({ cabe: false, outroCampo: 'endereco' });
    }
    expect(cabe(CAMPO.origem, 'mac').cabe).toBe(true);
    expect(cabe(CAMPO.destino, 'mac')).toMatchObject({ cabe: false, outroCampo: 'enderecoOrigem' });
    for (const tipo of ['servico', 'grupoServico']) {
      expect(cabe(CAMPO.portas, tipo).cabe).toBe(true);
      expect(cabe(CAMPO.origem, tipo)).toMatchObject({ cabe: false, outroCampo: 'servico' });
    }
  });

  it('NAT (023): VIP cabe no destino e pool no campo dele; senão, o aviso diz em que campo escolher', () => {
    const POOL = { chave: 'natPool', id: 'regra-ippool', campo: 'ippool', pedir: 'ippool' };
    const vip = { extip: '200.1.1.10', mappedip: '10.0.0.5', extintf: 'wan1', portForward: false };
    const ippool = { tipo: 'overload', inicio: '200.1.1.20', fim: '200.1.1.30' };
    const criar = (cfg, formType) =>
      resultadoDoPainel(contextoDoCampo(cfg), { formType, nome: 'N', vip, ippool, resposta });

    expect(contextoDoCampo(POOL)).toMatchObject({ chave: 'natPool', tipo: 'ippool', nome: '' });
    expect(criar(CAMPO.destino, 'vip')).toMatchObject({ cabe: true, outroCampo: null });
    expect(criar(CAMPO.destino, 'vip').objeto.nat).toEqual({ tipo: 'static-nat', extintf: 'wan1' });
    expect(criar(CAMPO.origem, 'vip')).toMatchObject({ cabe: false, outroCampo: 'enderecoDestino' });
    expect(criar(POOL, 'vip')).toMatchObject({ cabe: false, outroCampo: 'enderecoDestino' });
    expect(criar(POOL, 'ippool').cabe).toBe(true);
    expect(criar(CAMPO.destino, 'ippool')).toMatchObject({ cabe: false, outroCampo: 'ippool' });
    expect(criar(POOL, 'ip')).toMatchObject({ cabe: false, outroCampo: 'endereco' });

    // O pool entra no lugar do anterior e o resto da regra fica.
    const novo = selecionarNoCampo({ ...estado, natOpcao: 'pool', natPool: 'ANTIGO' }, 'natPool', 'N');
    expect(novo).toEqual({ ...estado, natOpcao: 'pool', natPool: 'N' });
  });

  it('VPN (T2): nas redes só cabem sub-redes e grupos só de sub-redes; senão, o motivo', () => {
    const REDES = { chave: 'redesLocais', id: 'vpn-redesLocais', campo: 'redeVpn', pedir: 'ip' };
    const SERVICOS = { chave: 'servicos', id: 'vpn-servicos', campo: 'servico', pedir: 'servico' };
    const inventario = [
      { nome: 'LAN', info: 'set subnet 10.0.0.0 255.255.255.0', categoria: 'endereco' },
      { nome: 'SITE', info: 'set fqdn "a.com"', categoria: 'endereco' },
    ];
    const criar = (cfg, formType, campos) => {
      const contexto = contextoDoCampo(cfg);
      const { cabe, objeto } = resultadoDoPainel(contexto, { formType, nome: 'N', resposta, ...campos }, inventario);
      return { info: objeto.info, cabe, ...(cabe ? {} : { motivo: motivoNaoCabeNaVpn(contexto, formType) }) };
    };

    expect(criar(REDES, 'ip', { ip: '10.5.0.0', masc: '/16' })).toEqual({
      info: 'set subnet 10.5.0.0 255.255.0.0',
      cabe: true,
    });
    expect(criar(REDES, 'ip', { ip: '0.0.0.0', masc: '/0' })).toMatchObject({ cabe: false, motivo: 'internet' });
    expect(criar(REDES, 'addressGroup', { membros: 'LAN' })).toEqual({ info: 'set member LAN', cabe: true });
    expect(criar(REDES, 'addressGroup', { membros: 'LAN, SITE' })).toMatchObject({ cabe: false, motivo: 'grupo' });
    for (const tipo of ['fqdn', 'mac', 'vip', 'ippool']) {
      const campos = {
        macs: 'aa:bb:cc:dd:ee:ff',
        vip: { extip: '200.1.1.10', mappedip: '10.0.0.5' },
        ippool: { tipo: 'overload', inicio: '200.1.1.20', fim: '200.1.1.30' },
      };
      expect(criar(REDES, tipo, campos)).toMatchObject({ cabe: false, motivo: tipo });
    }
    expect(criar(REDES, 'servico')).toMatchObject({ cabe: false, motivo: 'servico' });
    expect(criar(SERVICOS, 'servico')).toMatchObject({ cabe: true });
    expect(criar(SERVICOS, 'ip', { ip: '10.5.0.0', masc: '/16' })).toMatchObject({ motivo: 'soServicos' });
  });

  it('objetos importados não têm pendente', () => {
    const lista = sugestoesDoCampo(
      [{ nome: 'all', info: 'set subnet 0.0.0.0 0.0.0.0', categoria: 'endereco' }],
      'enderecoOrigem'
    );
    expect(lista[0]).not.toHaveProperty('pendente');
  });
});
