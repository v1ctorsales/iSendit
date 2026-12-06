/*
 * Serviço com vários protocolos (ajuste da T0): o front (src/lib/servico.js) espelha o servidor
 * (server/fortios/servico.js) com os mesmos casos; linhas do formulário (mínimo de 1) e a leitura do detalhe.
 */
import { describe, expect, it } from 'vitest';
import * as front from './servico.js';
import * as servidor from '../../server/fortios/servico.js';

const L = (protocolo, portas, portaOrigem = '') => ({ protocolo, portas, portaOrigem });

describe.each([
  ['front', front],
  ['servidor', servidor],
])('regras das linhas (%s)', (_lado, m) => {
  it('só TCP', () => {
    const linhas = [L('TCP', '443 8443')];
    expect(m.problemasDasLinhas(linhas)).toEqual([]);
    expect(m.resumoDasLinhas(linhas)).toBe('TCP 443 8443');
  });

  it('TCP + UDP (e a mesma porta em protocolos diferentes)', () => {
    const linhas = [L('TCP', '53'), L('UDP', '53')];
    expect(m.problemasDasLinhas(linhas)).toEqual([]);
    expect(m.entradasPorProtocolo(linhas)).toEqual([
      ['TCP', ['53']],
      ['UDP', ['53']],
    ]);
  });

  it('TCP + UDP + SCTP, na ordem TCP, UDP, SCTP', () => {
    const linhas = [L('SCTP', '2905'), L('UDP', '53'), L('TCP', '443')];
    expect(m.resumoDasLinhas(linhas)).toBe('TCP 443 · UDP 53 · SCTP 2905');
  });

  it('duas linhas TCP com origens diferentes juntam no mesmo protocolo', () => {
    const linhas = [L('TCP', '2222'), L('UDP', '2222'), L('TCP', '8443', '1024-65535')];
    expect(m.problemasDasLinhas(linhas)).toEqual([]);
    expect(m.resumoDasLinhas(linhas)).toBe('TCP 2222 8443:1024-65535 · UDP 2222');
  });

  it('porta repetida no mesmo protocolo (na linha ou entre linhas)', () => {
    expect(m.problemasDasLinhas([L('TCP', '443 443')])).toEqual([
      { linha: 0, campo: 'portas', motivo: 'repetida', valor: '443', protocolo: 'TCP' },
    ]);
    expect(m.problemasDasLinhas([L('TCP', '443'), L('TCP', '80 443')])).toEqual([
      { linha: 1, campo: 'portas', motivo: 'repetida', valor: '443', protocolo: 'TCP' },
    ]);
    // Mesma porta de destino com outra origem não é repetida.
    expect(m.problemasDasLinhas([L('TCP', '443', '1000'), L('TCP', '443', '2000')])).toEqual([]);
  });

  it('16 por protocolo', () => {
    const portas = (inicio, n) => Array.from({ length: n }, (_, i) => inicio + i).join(' ');
    expect(m.problemasDasLinhas([L('TCP', portas(1, 16)), L('UDP', portas(1, 16))])).toEqual([]);
    expect(m.problemasDasLinhas([L('TCP', portas(1, 10)), L('TCP', portas(100, 7))])).toEqual([
      { linha: 1, campo: 'portas', motivo: 'max', protocolo: 'TCP' },
    ]);
  });

  it('obrigatório, inválida e origem inválida', () => {
    expect(m.problemasDasLinhas([L('TCP', ''), L('UDP', '53 70000'), L('TCP', '80', 'x')])).toEqual([
      { linha: 0, campo: 'portas', motivo: 'obrigatorio' },
      { linha: 1, campo: 'portas', motivo: 'invalida', valor: '70000' },
      { linha: 2, campo: 'portaOrigem', motivo: 'origem' },
    ]);
  });
});

describe('linhas do formulário', () => {
  it('adicionar cria uma linha TCP vazia com id novo', () => {
    const linhas = front.adicionarLinha([front.novaLinha(1)]);
    expect(linhas).toEqual([front.novaLinha(1), front.novaLinha(2)]);
  });

  it('remover tira a linha; remover a última que sobra é bloqueado', () => {
    const duas = [front.novaLinha(1), front.novaLinha(2, 'UDP')];
    const uma = front.removerLinha(duas, 1);
    expect(uma).toEqual([front.novaLinha(2, 'UDP')]);
    expect(front.removerLinha(uma, 2)).toBe(uma);
  });

  it('adicionar para no limite (16 por protocolo × 3)', () => {
    let linhas = [front.novaLinha(1)];
    for (let i = 0; i < 60; i++) linhas = front.adicionarLinha(linhas);
    expect(linhas).toHaveLength(front.MAX_LINHAS_SERVICO);
  });
});

describe('portasDoChamado (detalhe)', () => {
  it('chamado antigo / um protocolo: o protocolo do chamado', () => {
    expect(front.portasDoChamado('TCP', '8443:1024-2000 9000-9100:1024-2000')).toEqual([
      { protocolo: 'TCP', destino: '8443', origem: '1024-2000' },
      { protocolo: 'TCP', destino: '9000-9100', origem: '1024-2000' },
    ]);
  });

  it('vários protocolos', () => {
    expect(front.portasDoChamado('TCP/UDP', 'TCP 2222 8443:1024-65535 · UDP 2222')).toEqual([
      { protocolo: 'TCP', destino: '2222', origem: '' },
      { protocolo: 'TCP', destino: '8443', origem: '1024-65535' },
      { protocolo: 'UDP', destino: '2222', origem: '' },
    ]);
  });

  it('vazio', () => {
    expect(front.portasDoChamado('TCP', '')).toEqual([]);
  });
});
