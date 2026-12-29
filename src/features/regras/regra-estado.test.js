import { describe, expect, it } from 'vitest';
import { avisoDaInterface, formularioPreenchido, INITIAL, missingFields, mudancaVale, reducer } from './regra-estado';

const rodar = (estado, ...eventos) => eventos.reduce(reducer, estado);
const base = { ...INITIAL, localidade: 'Matriz' };
const ia = (mudancas = [], removidos = []) => ({ type: 'aplicarIa', mudancas, removidos });
const achou = (campo, termo, ...nomes) => ({ campo, termo, situacao: 'preenchido', via: 'nome', nomes });
const set = (field, value) => ({ type: 'set', field, value });

describe('aplicarIa', () => {
  it('acrescenta ao que já está no campo, sem repetir', () => {
    const s = rodar(
      base,
      ia([achou('origem', 'LAN', 'LAN')]),
      ia([achou('origem', 'dmz', 'DMZ'), achou('origem', 'lan', 'LAN')])
    );
    expect(s.origem).toEqual(['LAN', 'DMZ']);
  });

  it('interface e valores simples entram no lugar do anterior', () => {
    const s = rodar(
      base,
      ia([
        achou('interfaceOrigem', 'porta 1', 'port1'),
        { campo: 'logTodo', termo: 'log', situacao: 'preenchido', valor: true },
        { campo: 'desc', termo: 'x', situacao: 'preenchido', valor: 'fechamento do mês' },
      ]),
      ia([achou('interfaceOrigem', 'porta 2', 'port2')])
    );
    expect(s).toMatchObject({ interfaceOrigem: 'port2', logTodo: true, desc: 'fechamento do mês' });
  });

  it('remove por termo só o que veio dele, sem diferenciar caixa e acento', () => {
    const s = rodar(
      base,
      ia([achou('destino', 'Produção', 'SRV-1', 'SRV-2'), achou('destino', 'ERP', 'SRV-2', 'SRV-3')]),
      ia([], [{ campo: 'destino', termo: 'producao' }])
    );
    // SRV-2 também veio de ERP: fica.
    expect(s.destino).toEqual(['SRV-2', 'SRV-3']);
  });

  it('corrigir troca o termo antigo pelo novo na mesma resposta', () => {
    const s = rodar(
      base,
      ia([achou('interfaceDestino', 'dmz', 'dmz'), achou('destino', 'ERP', 'SRV-1')]),
      ia(
        [achou('interfaceDestino', 'wan', 'wan1'), achou('destino', 'BI', 'SRV-9')],
        [
          { campo: 'interfaceDestino', termo: 'dmz' },
          { campo: 'destino', termo: 'ERP' },
        ]
      )
    );
    expect(s).toMatchObject({ interfaceDestino: 'wan1', destino: ['SRV-9'] });
  });

  it('mantém o que a pessoa pôs à mão, mesmo que o termo saia depois', () => {
    const s = rodar(
      base,
      set('origem', ['LAN']),
      ia([achou('origem', 'rede interna', 'LAN', 'VISITANTES')]),
      ia([], [{ campo: 'origem', termo: 'rede interna' }])
    );
    expect(s.origem).toEqual(['LAN']);
  });

  it('não devolve o que a pessoa tirou, nem tira o que ela pôs de volta', () => {
    const s = rodar(
      base,
      ia([achou('origem', 'LAN', 'LAN')]),
      set('origem', []),
      set('origem', ['LAN']),
      ia([], [{ campo: 'origem', termo: 'LAN' }])
    );
    expect(s.origem).toEqual(['LAN']);
  });

  it('interface posta à mão só muda se a pessoa clicar numa opção', () => {
    const minha = rodar(base, set('interfaceOrigem', 'port9'));
    const dela = achou('interfaceOrigem', 'lan', 'port1');
    expect(mudancaVale(minha, dela)).toBe(false);
    expect(rodar(minha, ia([dela])).interfaceOrigem).toBe('port9');
    expect(rodar(minha, ia([{ ...dela, escolha: true }])).interfaceOrigem).toBe('port1');
  });

  it('descrição escrita não é trocada', () => {
    const mudanca = { campo: 'desc', termo: 'x', situacao: 'preenchido', valor: 'da IA' };
    const s = rodar(base, set('desc', 'minha'), ia([mudanca]));
    expect(s.desc).toBe('minha');
    expect(s.ia.recentes.campos).toEqual([]);
    expect(mudancaVale(base, mudanca)).toBe(true);
  });

  it('Negar limpa NAT e perfis, como no formulário', () => {
    const s = rodar(
      base,
      set('natOpcao', 'pool'),
      set('natPool', 'POOL-1'),
      set('perfis', { ...INITIAL.perfis, ativo: true }),
      ia([{ campo: 'action', termo: 'bloquear', situacao: 'preenchido', valor: 'deny' }])
    );
    expect(s).toMatchObject({ action: 'deny', natOpcao: 'sem', natPool: '', perfis: INITIAL.perfis });
  });

  it('`escolher` e `nao_encontrado` não preenchem; o destaque só marca o que entrou e acaba', () => {
    const s = rodar(
      base,
      ia([
        achou('portas', 'https', 'HTTPS'),
        { campo: 'destino', termo: 'ERP', situacao: 'escolher', opcoes: [{ nome: 'SRV-1' }], total: 1 },
        { campo: 'origem', termo: '10.0.0.50', situacao: 'nao_encontrado' },
      ])
    );
    expect(s).toMatchObject({ portas: ['HTTPS'], destino: [], origem: [] });
    expect(s.ia.recentes).toEqual({ seq: 1, campos: ['portas'] });
    expect(reducer(s, { type: 'fimDoRealce' }).ia.recentes).toEqual({ seq: 1, campos: [] });
  });
});

describe('aviso da interface que sai para a internet (conferirInterface)', () => {
  const internet = {
    campo: 'destino',
    termo: 'internet',
    situacao: 'escolher',
    opcoes: [{ nome: 'all' }],
    total: 1,
    conferirInterface: 'interfaceDestino',
  };
  const aviso = (s) => avisoDaInterface(s, 'interfaceDestino');

  it('aparece com o sinal e só no lado dele', () => {
    expect(aviso(base)).toBeNull();
    const s = rodar(base, ia([internet]));
    expect(aviso(s)).toEqual({ destacar: true });
    expect(avisoDaInterface(s, 'interfaceOrigem')).toBeNull();
  });

  it('permanece com a interface já preenchida, na escolha de `all` e nas respostas seguintes sem o sinal', () => {
    const s = rodar(
      base,
      set('interfaceDestino', 'wan1 (alias: Link)'),
      ia([internet]),
      ia([achou('destino', 'internet', 'all')]),
      ia([achou('origem', 'LAN', 'LAN')])
    );
    expect(aviso(s)).toEqual({ destacar: false });
  });

  it('destaca com a interface vazia ou `any`', () => {
    const s = rodar(base, ia([internet]));
    expect(aviso(rodar(s, set('interfaceDestino', 'any')))).toEqual({ destacar: true });
    expect(aviso(rodar(s, set('interfaceDestino', 'wan1')))).toEqual({ destacar: false });
  });

  it('some quando o termo sai: pela IA, por "Nenhuma destas" ou pela pessoa', () => {
    const escolhido = rodar(base, ia([internet]), ia([achou('destino', 'internet', 'all')]));
    expect(aviso(escolhido)).not.toBeNull();
    expect(aviso(rodar(escolhido, ia([], [{ campo: 'destino', termo: 'Internet' }])))).toBeNull();
    expect(aviso(rodar(escolhido, set('destino', [])))).toBeNull();
    expect(aviso(rodar(base, ia([internet]), ia([], [{ campo: 'destino', termo: 'internet' }])))).toBeNull();
  });

  it('some ao trocar de localidade e depois do envio', () => {
    const s = rodar(base, ia([internet]));
    expect(aviso(reducer(s, { type: 'localidade', value: 'Filial' }))).toBeNull();
    expect(aviso(reducer(s, { type: 'reset' }))).toBeNull();
  });

  it('não entra no que impede o envio', () => {
    const s = rodar(
      { ...base, interfaceOrigem: 'port1', interfaceDestino: 'any', nomeRegra: 'R' },
      ia([
        achou('origem', 'LAN', 'LAN'),
        achou('portas', 'https', 'HTTPS'),
        { ...internet, ...achou('destino', 'internet', 'all') },
      ])
    );
    expect(aviso(s)).toEqual({ destacar: true });
    const listas = { origem: s.origem, destino: s.destino, portas: s.portas, users: [], grupos: [] };
    expect(missingFields(s, listas, { rejeitados: {}, faltasPerfis: [] })).toEqual([]);
  });
});

describe('nome sugerido e formulário preenchido', () => {
  it('a sugestão para quando a pessoa edita e volta depois do envio', () => {
    const sugerir = { type: 'sugerirNome', value: 'LIBERA_X' };
    expect(rodar(base, sugerir).nomeRegra).toBe('LIBERA_X');
    const editado = rodar(base, set('nomeRegra', 'MEU'), sugerir);
    expect(editado.nomeRegra).toBe('MEU');
    expect(rodar(editado, { type: 'reset' }, sugerir)).toMatchObject({ localidade: 'Matriz', nomeRegra: 'LIBERA_X' });
  });

  it('só a localidade não conta como preenchido', () => {
    expect(formularioPreenchido(base)).toBe(false);
    expect(formularioPreenchido(rodar(base, ia([achou('origem', 'LAN', 'LAN')])))).toBe(true);
  });
});
