import { describe, expect, it } from 'vitest';
import { resolver } from './tipos/regra.js';

const VAZIA = {
  tipo: 'regra',
  assunto_fora: 'nenhum',
  origem: [],
  destino: [],
  servicos: [],
  interface_origem: '',
  interface_destino: '',
  usuarios: [],
  grupos_usuarios: [],
  acao: '',
  log_tudo: '',
  finalidade: '',
  varios_pedidos: false,
  pergunta: '',
};
const o = (nome, info = null, categoria = 'endereco', extra = {}) => ({
  nome,
  info,
  categoria,
  origem: 'import',
  ...extra,
});
const ip = (nome, endereco, mascara = '255.255.255.255') => o(nome, `set subnet ${endereco} ${mascara}`);
const i = (nome, extra = {}) => ({ nome, alias: null, tipo: 'interface', membros: [], detalhes: null, ...extra });
const vip = JSON.stringify({ tipo: 'static-nat', extip: '203.0.113.9', mappedip: '10.0.0.7', extintf: 'any' });

const inventario = {
  interfaces: [
    i('port3', { alias: 'Rede Interna' }),
    i('DMZ', { tipo: 'zona', membros: ['port5'] }),
    i('SDWAN', { tipo: 'sdwan', membros: ['wan1', 'wan2'], detalhes: { wan1: { alias: 'VIVO' } } }),
  ],
  objetos: [
    o('all'),
    ip('SRV-ERP', '10.0.0.5'),
    ip('SRV-BI', '10.0.0.6'),
    ip('SRV-BI-NOVO', '10.0.0.6'),
    ip('REDE-LAN', '10.0.0.0', '255.255.255.0'),
    ip('REDE-GRANDE', '10.0.0.0', '255.0.0.0'),
    o('FAIXA', 'set start-ip 10.9.0.1 set end-ip 10.9.0.9'),
    o('SITE', 'set fqdn "app.exemplo.com"'),
    o('CURINGA', 'set fqdn "*.exemplo.com"'),
    o('IMPRESSORA', 'set macaddr "00:11:22:33:44:55"'),
    o('GRP', 'set member SRV-ERP', 'grupo_endereco'),
    ip('PEDIDO-NOVO', '10.0.0.77'),
    o('VIP-SITE', vip, 'vip'),
    o('ALL', 'IP', 'servico'),
    o('HTTPS', 'TCP 443', 'servico'),
    o('WEB', 'TCP 80 443', 'servico'),
    o('DNS', 'TCP 53 · UDP 53', 'servico'),
    o('SYSLOG', 'UDP 514', 'servico'),
    o('RSH', 'TCP 514', 'servico'),
    o('ALTA', 'TCP 9000-9100', 'servico'),
    o('COM-ORIGEM', 'TCP 7000:1024-65535', 'servico'),
    o('PING', 'ICMP tipo 8', 'servico'),
    o('maria', 'password', 'usuario'),
    o('VENDAS', null, 'grupo_usuario'),
  ],
};
const rodar = (campos, extra = {}) =>
  resolver({ ...VAZIA, ...campos }, extra.anterior ?? null, { inventario, centralNat: false, ...extra });
/** A mudança de um campo (sem as interfaces em falta). */
const uma = (campos, extra) => rodar(campos, extra).mudancas.find((m) => m.termo !== '');
const nomes = (m) => m.opcoes.map((x) => x.nome);
const servico = (nome, protocolo = '', porta = '') => ({ servicos: [{ nome, protocolo, porta }] });

describe('endereço', () => {
  it.each([
    ['nome', 'SRV-ERP', 'SRV-ERP', 'nome'],
    ['nome com outra escrita', 'srv érp', 'SRV-ERP', 'nome'],
    ['IP', '10.0.0.5', 'SRV-ERP', 'ip'],
    ['IP com /32', '10.0.0.5/32', 'SRV-ERP', 'ip'],
    ['rede', '10.0.0.0/255.255.255.0', 'REDE-LAN', 'ip'],
    ['faixa', '10.9.0.1-9', 'FAIXA', 'ip'],
    ['domínio', 'APP.exemplo.com', 'SITE', 'dominio'],
    ['URL', 'https://app.exemplo.com/login', 'SITE', 'dominio'],
    ['grupo', 'grp', 'GRP', 'nome'],
    ['objeto pendente de chamado', '10.0.0.77', 'PEDIDO-NOVO', 'ip'],
  ])('exato por %s preenche', (_n, termo, nome, via) => {
    expect(uma({ origem: [termo] })).toEqual({ campo: 'origem', termo, situacao: 'preenchido', via, nomes: [nome] });
  });

  it('apelido preenche; o alvo que sumiu é ignorado; não vale de outro tipo', () => {
    const apelidos = [
      { tipo: 'endereco', termo: 'Financeiro', alvo: 'SRV-ERP' },
      { tipo: 'endereco', termo: 'Velho', alvo: 'SRV-SUMIU' },
      { tipo: 'servico', termo: 'Portal', alvo: 'HTTPS' },
    ];
    expect(uma({ destino: ['financeiro'] }, { apelidos })).toMatchObject({ via: 'apelido', nomes: ['SRV-ERP'] });
    expect(uma({ destino: ['velho'] }, { apelidos })).toEqual({
      campo: 'destino',
      termo: 'velho',
      situacao: 'nao_encontrado',
    });
    expect(uma({ destino: ['portal'] }, { apelidos }).situacao).toBe('nao_encontrado');
  });

  it('dois objetos com o mesmo IP: a pessoa escolhe', () => {
    expect(uma({ destino: ['10.0.0.6'] })).toEqual({
      campo: 'destino',
      termo: '10.0.0.6',
      situacao: 'escolher',
      opcoes: [
        { nome: 'SRV-BI', info: 'set subnet 10.0.0.6 255.255.255.255' },
        { nome: 'SRV-BI-NOVO', info: 'set subnet 10.0.0.6 255.255.255.255' },
      ],
      total: 2,
    });
  });

  it('IP sem objeto: as redes que o contêm, a mais específica primeiro, e o objeto para pedir', () => {
    const m = uma({ destino: ['10.0.0.50'] });
    expect(nomes(m)).toEqual(['REDE-LAN', 'REDE-GRANDE']);
    expect(m.novoObjeto).toEqual({ tipo: 'ip', ip: '10.0.0.50', masc: '/32' });
  });

  it.each([
    ['172.16.0.9', { tipo: 'ip', ip: '172.16.0.9', masc: '/32' }],
    ['172.16.5.1/24', { tipo: 'ip', ip: '172.16.5.0', masc: '/24' }],
    ['www.outro.com', { tipo: 'fqdn', fqdn: 'www.outro.com' }],
    ['AA-BB-CC-DD-EE-FF', { tipo: 'mac', macs: 'aa:bb:cc:dd:ee:ff' }],
  ])('nada para %s: dá para pedir', (termo, novoObjeto) => {
    expect(uma({ origem: [termo] })).toEqual({ campo: 'origem', termo, situacao: 'nao_encontrado', novoObjeto });
  });

  it('parecido nunca preenche, nem sendo um só', () => {
    expect(uma({ destino: ['erp'] })).toMatchObject({ situacao: 'escolher', total: 1, opcoes: [{ nome: 'SRV-ERP' }] });
    expect(uma({ destino: ['servidor SRV-ERP'] })).toMatchObject({
      situacao: 'escolher',
      opcoes: [{ nome: 'SRV-ERP' }],
    });
    expect(uma({ destino: ['novo.exemplo.com'] })).toMatchObject({
      situacao: 'escolher',
      opcoes: [{ nome: 'CURINGA' }],
    });
    expect(uma({ destino: ['srv'] }).total).toBe(3);
  });

  it('no máximo 8 opções, com o total', () => {
    const muitos = { ...inventario, objetos: Array.from({ length: 11 }, (_, n) => o(`PC-${n}`)) };
    const m = uma({ origem: ['pc'] }, { inventario: muitos });
    expect(m.opcoes).toHaveLength(8);
    expect(m.total).toBe(11);
  });

  it('MAC só na origem', () => {
    expect(uma({ origem: ['00-11-22-33-44-55'] })).toMatchObject({ via: 'mac', nomes: ['IMPRESSORA'] });
    expect(uma({ destino: ['00-11-22-33-44-55'] })).toEqual({
      campo: 'destino',
      termo: '00-11-22-33-44-55',
      situacao: 'nao_encontrado',
    });
    expect(uma({ destino: ['IMPRESSORA'] }).situacao).toBe('nao_encontrado');
  });

  it('VIP só no destino e só com o Central NAT desligado', () => {
    expect(uma({ destino: ['VIP-SITE'] })).toMatchObject({ situacao: 'preenchido', nomes: ['VIP-SITE'] });
    expect(uma({ origem: ['VIP-SITE'] }).situacao).toBe('nao_encontrado');
    for (const centralNat of [true, null]) {
      expect(uma({ destino: ['VIP-SITE'] }, { centralNat }).situacao).toBe('nao_encontrado');
    }
    // Pelo IP dele, é só uma opção, e o JSON do inventário não aparece.
    const m = uma({ destino: ['203.0.113.9'] });
    expect(m.opcoes).toEqual([{ nome: 'VIP-SITE', info: '203.0.113.9 → 10.0.0.7' }]);
  });

  it('dois nomes que só diferem na caixa: o igual preenche, outro jeito de escrever pergunta', () => {
    const inv = { ...inventario, objetos: [o('Srv1'), o('SRV1')] };
    expect(uma({ origem: ['SRV1'] }, { inventario: inv }).nomes).toEqual(['SRV1']);
    expect(uma({ origem: ['srv1'] }, { inventario: inv }).total).toBe(2);
  });
});

describe('qualquer', () => {
  it.each(['*', 'any', '0.0.0.0/0'])('%s', (termo) => {
    expect(uma({ origem: [termo] })).toMatchObject({ via: 'qualquer', nomes: ['all'] });
    expect(uma({ interface_origem: termo })).toMatchObject({ via: 'qualquer', nomes: ['any'] });
  });
  it('serviço, e sem o objeto all', () => {
    expect(uma(servico('*'))).toMatchObject({ campo: 'portas', via: 'qualquer', nomes: ['ALL'] });
    expect(uma({ origem: ['*'] }, { inventario: { ...inventario, objetos: [] } }).situacao).toBe('nao_encontrado');
  });
  it('apelido que aponta para all também avisa', () => {
    const apelidos = [{ tipo: 'endereco', termo: 'todo mundo', alvo: 'all' }];
    expect(uma({ origem: ['todo mundo'] }, { apelidos }).via).toBe('qualquer');
  });
});

describe('internet', () => {
  const opcaoAll = { situacao: 'escolher', opcoes: [{ nome: 'all', info: null }], total: 1 };

  it.each([
    ['origem', 'interfaceOrigem'],
    ['destino', 'interfaceDestino'],
  ])('na %s: `all` é só uma opção, com o sinal da interface, que continua em falta', (campo, conferirInterface) => {
    const { mudancas } = rodar({ [campo]: ['internet'] });
    expect(mudancas[0]).toEqual({ campo, termo: 'internet', ...opcaoAll, conferirInterface });
    expect(mudancas.find((m) => m.campo === conferirInterface)).toMatchObject({ termo: '', situacao: 'escolher' });
  });

  it('o sinal vem mesmo com a interface informada, e com artigo ou outra caixa', () => {
    for (const termo of ['Internet', 'a internet']) {
      const { mudancas } = rodar({ destino: [termo], interface_destino: 'SDWAN' });
      expect(mudancas[0]).toMatchObject({ ...opcaoAll, conferirInterface: 'interfaceDestino' });
      expect(mudancas.find((m) => m.campo === 'interfaceDestino')).toMatchObject({ nomes: ['SDWAN'] });
    }
  });

  it('nome exato e apelido preenchem sem sinal; apelido para `all` avisa', () => {
    const inv = { ...inventario, objetos: [...inventario.objetos, o('INTERNET')] };
    const nome = uma({ destino: ['a internet'] }, { inventario: inv });
    expect(nome).toEqual({
      campo: 'destino',
      termo: 'a internet',
      situacao: 'preenchido',
      via: 'nome',
      nomes: ['INTERNET'],
    });
    const apelido = (alvo) => ({ apelidos: [{ tipo: 'endereco', termo: 'internet', alvo }] });
    const outro = uma({ destino: ['internet'] }, apelido('GRP'));
    expect(outro).toMatchObject({ situacao: 'preenchido', via: 'apelido', nomes: ['GRP'] });
    expect(outro).not.toHaveProperty('conferirInterface');
    expect(uma({ destino: ['internet'] }, apelido('all'))).toMatchObject({
      via: 'qualquer',
      nomes: ['all'],
      conferirInterface: 'interfaceDestino',
    });
  });

  it('sem o objeto `all`: escolher sem opções; parecidos não entram', () => {
    const inv = { ...inventario, objetos: [o('REDE-INTERNET')] };
    expect(uma({ destino: ['internet'] }, { inventario: inv })).toMatchObject({
      situacao: 'escolher',
      opcoes: [],
      total: 0,
      conferirInterface: 'interfaceDestino',
    });
  });

  it('"*" continua sendo qualquer um, sem o sinal', () => {
    expect(uma({ destino: ['*'] })).not.toHaveProperty('conferirInterface');
  });
});

describe('serviço', () => {
  it.each([
    ['nome', servico('https'), 'HTTPS', 'nome', 'https'],
    ['porta sem protocolo', servico('', '', '443'), 'HTTPS', 'porta', '443'],
    ['porta nos dois protocolos', servico('', '', '53'), 'DNS', 'porta', '53'],
    ['porta e protocolo', servico('', 'UDP', '514'), 'SYSLOG', 'porta', 'UDP 514'],
    ['faixa', servico('', 'TCP', '9000-9100'), 'ALTA', 'porta', 'TCP 9000-9100'],
    ['nome com a porta dele', servico('HTTPS', '', '443'), 'HTTPS', 'nome', 'HTTPS 443'],
  ])('%s', (_n, campos, nome, via, termo) => {
    expect(uma(campos)).toEqual({ campo: 'portas', termo, situacao: 'preenchido', via, nomes: [nome] });
  });

  it('a mesma porta em TCP e em UDP: escolher', () => {
    expect(nomes(uma(servico('', '', '514')))).toEqual(['SYSLOG', 'RSH']);
  });

  it('porta só dentro de outro serviço, de uma faixa ou com porta de origem: nunca preenche', () => {
    expect(nomes(uma(servico('', '', '80')))).toEqual(['WEB']);
    expect(nomes(uma(servico('', '', '9050')))).toEqual(['ALTA']);
    expect(nomes(uma(servico('', '', '7000')))).toEqual(['COM-ORIGEM']);
    expect(uma(servico('', 'UDP', '53')).situacao).toBe('escolher');
  });

  it('nome com outra porta não preenche ("HTTPS na 8443")', () => {
    expect(uma(servico('HTTPS', '', '8443'))).toMatchObject({
      termo: 'HTTPS 8443',
      situacao: 'escolher',
      opcoes: [{ nome: 'HTTPS', info: 'TCP 443' }],
      novoObjeto: { tipo: 'servico', linhas: [{ protocolo: '', portas: '8443', portaOrigem: '' }] },
    });
  });

  it('porta sem serviço: dá para pedir; várias portas viram vários termos; porta inválida sai', () => {
    expect(uma(servico('', 'TCP', '1234'))).toMatchObject({
      situacao: 'nao_encontrado',
      novoObjeto: { tipo: 'servico', linhas: [{ protocolo: 'TCP', portas: '1234', portaOrigem: '' }] },
    });
    const { mudancas } = rodar(servico('', '', '443, 53, 99999'));
    expect(mudancas.filter((m) => m.campo === 'portas').map((m) => m.termo)).toEqual(['443', '53']);
  });

  it('ICMP e nome desconhecido', () => {
    for (const campos of [servico('', 'ICMP'), servico('ICMP', 'ICMP'), servico('icmp')]) {
      expect(nomes(uma(campos))).toEqual(['PING']);
    }
    expect(uma(servico('ping')).nomes).toEqual(['PING']);
    expect(uma(servico('ping', 'ICMP')).nomes).toEqual(['PING']);
    expect(uma(servico('RDP'))).toEqual({ campo: 'portas', termo: 'RDP', situacao: 'nao_encontrado' });
  });
});

describe('interface, usuários e valores', () => {
  it('interface por nome, alias e membro de zona', () => {
    expect(uma({ interface_origem: 'rede interna' })).toMatchObject({
      campo: 'interfaceOrigem',
      nomes: ['port3'],
      via: 'nome',
    });
    expect(uma({ interface_destino: 'dmz' }).nomes).toEqual(['DMZ']);
    expect(uma({ interface_destino: 'wan1' })).toMatchObject({ situacao: 'escolher', opcoes: [{ nome: 'SDWAN' }] });
    expect(uma({ interface_destino: 'vivo' })).toMatchObject({ situacao: 'escolher', opcoes: [{ nome: 'SDWAN' }] });
  });

  it('interface não informada: as da localidade; acima de 8, só o total', () => {
    const falta = rodar({}).mudancas;
    expect(falta.map((m) => [m.campo, m.termo, m.situacao, m.total])).toEqual([
      ['interfaceOrigem', '', 'escolher', 3],
      ['interfaceDestino', '', 'escolher', 3],
    ]);
    expect(falta[0].opcoes[0]).toEqual({ nome: 'port3', info: 'Rede Interna' });
    const muitas = { ...inventario, interfaces: Array.from({ length: 9 }, (_, n) => i(`port${n}`)) };
    expect(rodar({}, { inventario: muitas }).mudancas[0]).toMatchObject({ opcoes: [], total: 9 });
  });

  it('usuários e grupos', () => {
    expect(uma({ usuarios: ['Maria'] })).toMatchObject({ campo: 'users', nomes: ['maria'] });
    expect(uma({ grupos_usuarios: ['vendas'] })).toMatchObject({ campo: 'grupos', nomes: ['VENDAS'] });
    expect(uma({ usuarios: ['*'] })).toBeUndefined();
  });

  it('ação, log e descrição já vêm com o valor do formulário', () => {
    const { mudancas } = rodar({ acao: 'negar', log_tudo: 'nao', finalidade: 'auditoria' });
    expect(mudancas.filter((m) => 'valor' in m).map((m) => [m.campo, m.valor])).toEqual([
      ['action', 'deny'],
      ['logTodo', false],
      ['desc', 'auditoria'],
    ]);
  });
});

describe('nova x anterior', () => {
  const anterior = {
    ...VAZIA,
    origem: ['REDE-LAN'],
    destino: ['SRV-ERP'],
    interface_origem: 'port3',
    interface_destino: 'DMZ',
  };

  it('o termo mantido não gera mudança; o trocado sai e entra', () => {
    const r = rodar({ ...anterior, origem: ['rede-lan'], destino: ['10.0.0.77'] }, { anterior });
    expect(r.mudancas.map((m) => [m.campo, m.termo])).toEqual([['destino', '10.0.0.77']]);
    expect(r.removidos).toEqual([{ campo: 'destino', termo: 'SRV-ERP' }]);
  });

  it('campo único: trocar é mudança, esvaziar é remoção', () => {
    const r = rodar({ ...anterior, interface_origem: 'DMZ', interface_destino: '' }, { anterior });
    expect(r.mudancas.map((m) => [m.campo, m.termo])).toEqual([
      ['interfaceOrigem', 'DMZ'],
      ['interfaceDestino', ''],
    ]);
    expect(r.removidos).toEqual([{ campo: 'interfaceDestino', termo: 'DMZ' }]);
  });
});
