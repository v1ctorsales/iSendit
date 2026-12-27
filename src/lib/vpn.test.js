/*
 * Pedido de VPN no front (T2 fase 3): opções iguais às do servidor, o que falta, avisos e o payload. As redes têm os casos
 * compartilhados com o servidor em redes.test.js.
 */
import { describe, expect, it } from 'vitest';
import appPtBR from '@/i18n/dicionarios/pt-BR/app';
import appEn from '@/i18n/dicionarios/en/app';
import { criarT } from '@/i18n/traduzir';
import * as servidor from '../../server/fortios/vpn.js';
import {
  camposDoErro,
  CRIPTO_INICIAL,
  criptoMudou,
  descricaoDaWan,
  DPDS,
  ehPeerValido,
  GRUPOS_DH,
  KEYLIFE,
  mudarCripto,
  NOME_VPN,
  parametrosParaPeer,
  payloadDaVpn,
  peerNaoPublico,
  problemasDaVpn,
  propostasDoIke,
  regrasDaVpn,
  SELETORES,
  SERVICO_PADRAO,
  servicosDoForm,
  textoDosParametros,
  VERSOES_IKE,
  VPN_INICIAL,
  wansDaLocalidade,
} from './vpn';

const objetos = [
  { nome: 'LAN', categoria: 'endereco', info: 'set subnet 10.0.0.0 255.255.255.0' },
  { nome: 'LAN2', categoria: 'endereco', info: 'set subnet 10.0.1.0 255.255.255.0' },
  { nome: 'REMOTA', categoria: 'endereco', info: 'set subnet 172.20.0.0 255.255.0.0' },
  { nome: 'DENTRO', categoria: 'endereco', info: 'set subnet 172.20.5.0 255.255.255.0' },
  { nome: 'PUBLICA', categoria: 'endereco', info: 'set subnet 200.9.9.0 255.255.255.0' },
  { nome: 'SITE', categoria: 'endereco', info: 'set fqdn "a.com"' },
  { nome: 'GRP', categoria: 'grupo_endereco', info: 'set member LAN, LAN2' },
];
const wans = [{ nome: 'wan1', zona: 'virtual-wan-link', alias: null, ip: '200.1.1.2' }];
const completo = {
  ...VPN_INICIAL,
  localidade: 'Matriz',
  nome: 'VPN1',
  wan: 'wan1',
  redesLocais: ['LAN'],
  interfaceLocal: 'lan',
  peer: '200.5.5.5',
  redesRemotas: ['REMOTA'],
  servicos: ['ALL'],
};
const listas = (form) => ({
  redesLocais: form.redesLocais,
  redesRemotas: form.redesRemotas,
  servicos: form.servicos ?? [],
});
const problemas = (mudancas = {}, extra = {}) => {
  const form = { ...completo, ...mudancas };
  return problemasDaVpn(form, { lists: listas(form), objetos, wans, ...extra });
};
const motivos = (...args) => problemas(...args).map((p) => `${p.campo}:${p.motivo}`);

describe('espelho do servidor', () => {
  it('mesmas opções e padrões', () => {
    expect(propostasDoIke(2)).toEqual(servidor.PROPOSTAS_VPN);
    expect(VERSOES_IKE).toEqual(servidor.VERSOES_IKE);
    expect(GRUPOS_DH).toEqual(servidor.GRUPOS_DH);
    expect(KEYLIFE).toEqual(servidor.KEYLIFE);
    expect(SELETORES).toEqual(servidor.SELETORES);
    expect(DPDS).toEqual(servidor.DPDS);
    expect(SERVICO_PADRAO).toBe(servidor.SERVICO_PADRAO);
    expect(NOME_VPN.source).toBe(servidor.NOME_VPN.source);
    expect(regrasDaVpn('X')).toEqual(servidor.regrasDaVpn('X'));
  });
});

describe('criptografia', () => {
  it('IKEv1 não oferece GCM e troca a que estava escolhida; as outras ficam', () => {
    expect(propostasDoIke(1)).toEqual(['aes256-sha256', 'aes128-sha256']);
    const form = { ...completo, fase1Proposta: 'aes256gcm', fase2Proposta: 'aes128-sha256' };
    expect(mudarCripto(form, 'ike', 1)).toEqual({ ...form, ike: 1, fase1Proposta: 'aes256-sha256' });
    expect(mudarCripto({ ...form, fase2Proposta: 'aes256gcm' }, 'ike', 1).fase2Proposta).toBe('aes256-sha256');
    expect(mudarCripto(form, 'ike', 2).fase1Proposta).toBe('aes256gcm');
  });

  it('"Voltar ao padrão" só quando algo mudou', () => {
    expect(criptoMudou(completo)).toBe(false);
    expect(criptoMudou({ ...completo, fase1Dh: 19 })).toBe(true);
    expect(criptoMudou({ ...completo, pfs: false })).toBe(true);
    expect(criptoMudou({ ...completo, fase1Dh: 19, ...CRIPTO_INICIAL })).toBe(false);
  });
});

describe('WANs', () => {
  const zona = (extra) => ({ nome: 'virtual-wan-link', tipo: 'sdwan', membros: ['wan1', 'wan2', 'T1'], ...extra });
  it('membros de SD-WAN, sem os túneis; alias e IP quando houver', () => {
    const lista = wansDaLocalidade([
      { nome: 'lan', tipo: 'interface', membros: [] },
      { nome: 'DMZ', tipo: 'zona', membros: ['port5'] },
      zona({
        detalhes: { wan1: { alias: 'Vivo', ip: '200.1.1.2', tunel: false }, wan2: {}, T1: { tunel: true } },
      }),
    ]);
    expect(lista).toEqual([
      { nome: 'wan1', zona: 'virtual-wan-link', alias: 'Vivo', ip: '200.1.1.2' },
      { nome: 'wan2', zona: 'virtual-wan-link', alias: null, ip: null },
    ]);
    expect(lista.map(descricaoDaWan)).toEqual([
      'SD-WAN: virtual-wan-link · alias: Vivo · 200.1.1.2',
      'SD-WAN: virtual-wan-link',
    ]);
  });
  it('sem SD-WAN = nenhuma; importada antes da T2 (sem detalhes) = só os nomes', () => {
    expect(wansDaLocalidade([{ nome: 'wan1', tipo: 'interface', membros: [] }])).toEqual([]);
    expect(wansDaLocalidade([zona()]).map((w) => w.nome)).toEqual(['wan1', 'wan2', 'T1']);
  });
});

describe('peer', () => {
  it.each(['10.1.1.1', '172.16.0.1', '172.31.255.1', '192.168.0.1', '100.64.0.1', '100.127.9.9', '169.254.1.1'])(
    '%s: avisa, mas aceita',
    (ip) => {
      expect(peerNaoPublico(ip)).toBe(true);
      expect(motivos({ peer: ip })).toEqual([]);
    }
  );
  it.each(['200.1.1.1', '172.32.0.1', '100.128.0.1', '11.0.0.1'])('%s é público', (ip) => {
    expect(ehPeerValido(ip)).toBe(true);
    expect(peerNaoPublico(ip)).toBe(false);
  });
  it.each(['0.1.1.1', '127.0.0.1', '224.0.0.1', '255.255.255.255', '1.2.3', 'a.com', '1.2.3.4/32'])(
    '%s não vale',
    (ip) => expect(motivos({ peer: ip })).toEqual(['peer:peerInvalido'])
  );
  it('igual à WAN ou dentro da rede remota', () => {
    expect(motivos({ peer: '200.1.1.2' })).toEqual(['peer:peerIgualWan']);
    expect(problemas({ peer: '200.9.9.9', redesRemotas: ['PUBLICA'] })).toEqual([
      { campo: 'peer', motivo: 'peerNaRede', vars: { rede: 'PUBLICA' }, imediato: true },
    ]);
  });
});

describe('o que falta', () => {
  it('formulário vazio: na ordem da tela; completo: nada', () => {
    const vazio = { ...VPN_INICIAL };
    const r = problemasDaVpn(vazio, { lists: listas(vazio), objetos: [], wans: [] });
    expect(r.map((p) => p.campo)).toEqual([
      'localidade',
      'nome',
      'wan',
      'redesLocais',
      'interfaceLocal',
      'peer',
      'redesRemotas',
      'servicos',
    ]);
    expect(r.every((p) => p.motivo === 'obrigatorio' && !p.imediato)).toBe(true);
    expect(problemas()).toEqual([]);
  });

  it('sem gerar regras, interface local e serviços não são pedidos', () => {
    expect(motivos({ interfaceLocal: '', servicos: [] })).toEqual([
      'interfaceLocal:obrigatorio',
      'servicos:obrigatorio',
    ]);
    expect(motivos({ interfaceLocal: '', servicos: [], gerarRegras: false })).toEqual([]);
  });

  it('nome: caracteres, tamanho e cada motivo de repetido', () => {
    for (const nome of ['com espaço', 'ação', 'A'.repeat(16)]) expect(motivos({ nome })).toEqual(['nome:nomeInvalido']);
    const repetido = (motivo) => motivos({}, { nome: { livre: false, motivo } });
    expect(repetido('firewall')).toEqual(['nome:nomeFirewall']);
    expect(repetido('chamado')).toEqual(['nome:nomeChamado']);
    expect(repetido('regra')).toEqual(['nome:nomeRegra']);
  });

  it('comentário, keylife, texto não encontrado', () => {
    expect(motivos({ desc: 'x isendit#1' })).toEqual(['desc:marcador']);
    expect(motivos({ desc: '"'.repeat(120) })).toEqual(['desc:tamanho']);
    for (const k of ['', '119', '172801', '1.5', 'abc']) {
      expect(motivos({ fase2Keylife: k })).toEqual(['fase2Keylife:keylife']);
    }
    expect(motivos({}, { rejeitados: { redesLocais: ['X'], servicos: ['Y'] } })).toEqual([
      'redesLocais:naoEncontrado',
      'servicos:naoEncontrado',
    ]);
  });

  it('WAN que saiu do inventário', () => expect(motivos({ wan: 'wan9' })).toEqual(['wan:obrigatorio']));

  it('redes: objeto que não serve, e sobreposição nos dois campos com o nome dos dois objetos', () => {
    expect(motivos({ redesRemotas: ['SITE'] })).toEqual(['redesRemotas:redeInvalida']);
    for (const [local, remota] of [
      ['REMOTA', 'DENTRO'],
      ['DENTRO', 'REMOTA'],
      ['GRP', 'LAN2'],
    ]) {
      const vars = { local, remota };
      expect(problemas({ redesLocais: [local], redesRemotas: [remota] })).toEqual([
        { campo: 'redesLocais', motivo: 'sobrepostas', vars, imediato: true },
        { campo: 'redesRemotas', motivo: 'sobrepostas', vars, imediato: true },
      ]);
    }
  });

  it('enquanto o inventário carrega, as redes não são julgadas', () => {
    expect(motivos({}, { objetos: [], carregando: true })).toEqual([]);
  });

  it('mais de 100 redes de um lado', () => {
    const muitas = Array.from({ length: 101 }, (_, i) => ({
      nome: `N${i}`,
      categoria: 'endereco',
      info: `set subnet 10.9.${i}.0 255.255.255.0`,
    }));
    const nomes = muitas.map((o) => o.nome);
    const extra = { objetos: [...objetos, ...muitas] };
    expect(motivos({ redesLocais: nomes }, extra)).toEqual(['redesLocais:redesDemais']);
    expect(motivos({ redesLocais: nomes.slice(1) }, extra)).toEqual([]);
  });

  it('seletores específicos: um objeto ou grupo por lado e, no IKEv1, uma rede só', () => {
    const especificos = { seletores: 'especificos' };
    expect(motivos({ redesLocais: ['LAN', 'LAN2'] })).toEqual([]);
    expect(motivos({ ...especificos, redesLocais: ['LAN', 'LAN2'] })).toEqual(['redesLocais:seletorUnico']);
    expect(motivos({ ...especificos, redesLocais: ['GRP'] })).toEqual([]);
    expect(motivos({ ...especificos, ike: 1, redesLocais: ['GRP'] })).toEqual(['redesLocais:seletorIkev1']);
    expect(motivos({ ...especificos, ike: 1 })).toEqual([]);
  });
});

describe('serviços', () => {
  it('ALL escolhido só se existir e só enquanto a pessoa não mexe', () => {
    expect(servicosDoForm(VPN_INICIAL, ['ALL', 'HTTPS'])).toEqual(['ALL']);
    expect(servicosDoForm(VPN_INICIAL, ['HTTPS'])).toEqual([]);
    expect(servicosDoForm({ ...VPN_INICIAL, servicos: [] }, ['ALL'])).toEqual([]);
  });
});

describe('payload', () => {
  const payload = (mudancas = {}) => {
    const form = { ...completo, ...mudancas };
    return payloadDaVpn(form, listas(form));
  };

  it('padrões', () => {
    expect(payload({ nome: ' VPN1 ', peer: ' 200.5.5.5 ', redesLocais: ['LAN', 'LAN2'] })).toEqual({
      localidade: 'Matriz',
      nome: 'VPN1',
      desc: '',
      obs: '',
      wan: 'wan1',
      redesLocais: 'LAN,LAN2',
      peer: '200.5.5.5',
      redesRemotas: 'REMOTA',
      ike: 2,
      fase1Proposta: 'aes256-sha256',
      fase1Dh: 14,
      fase1Keylife: 86400,
      fase2Proposta: 'aes256-sha256',
      pfs: true,
      fase2Dh: 14,
      fase2Keylife: 43200,
      seletores: 'todos',
      dpd: 'on-idle',
      gerarRegras: true,
      interfaceLocal: 'lan',
      servicos: 'ALL',
    });
  });

  it('sem PFS e sem regras, os campos que não valem não vão', () => {
    expect(payload({ pfs: false, fase2Dh: 21 })).not.toHaveProperty('fase2Dh');
    const semRegras = payload({ gerarRegras: false });
    expect(semRegras.gerarRegras).toBe(false);
    expect(semRegras).not.toHaveProperty('interfaceLocal');
    expect(semRegras).not.toHaveProperty('servicos');
  });

  it('parâmetros alterados', () => {
    const cripto = { ike: 1, fase1Dh: 19, fase1Keylife: '28800', seletores: 'especificos', dpd: 'on-demand' };
    expect(payload(cripto)).toMatchObject({ ...cripto, fase1Keylife: 28800 });
  });

  it('nenhuma chave pré-compartilhada', () => {
    expect(Object.keys({ ...VPN_INICIAL, ...payload() }).filter((k) => /psk|secret|chave/i.test(k))).toEqual([]);
  });
});

describe('erro do servidor → campos da tela', () => {
  it('na ordem da tela; nome duplicado vai para o nome', () => {
    expect(camposDoErro({ code: 'nome_duplicado' })).toEqual(['nome']);
    expect(
      camposDoErro({ code: 'redes_sobrepostas', campos: [{ campo: 'redesRemotas' }, { campo: 'redesLocais' }] })
    ).toEqual(['redesLocais', 'redesRemotas']);
    expect(camposDoErro({ code: 'interno' })).toEqual([]);
  });
});

describe('parâmetros para o peer (fase 4)', () => {
  const tPt = criarT({ dicionario: appPtBR, locale: 'pt-BR' });
  const tEn = criarT({ dicionario: appEn, locale: 'en-US' });
  const INFO = {
    v: 1,
    wan: { interface: 'wan1-interna', zona: 'ZONA_SDWAN', ip: '200.1.1.2' },
    peer: '198.51.100.7',
    interfaceLocal: 'IF_LAN',
    servicos: ['SERVICO_X'],
    gerarRegras: true,
    redesLocais: ['OBJ_LOCAL'],
    redesRemotas: ['GRP_REMOTO'],
    cidrLocais: ['10.0.0.0/24'],
    cidrRemotas: ['172.20.0.0/16', '172.30.1.0/24'],
    ike: 2,
    dpd: 'on-idle',
    seletores: 'todos',
    fase1: { proposta: 'aes256gcm-prfsha384', dh: 19, keylife: 86400 },
    fase2: { proposta: 'aes256gcm', pfs: true, dh: 20, keylife: 43200 },
  };
  const texto = (mudancas, t = tPt) => textoDosParametros(parametrosParaPeer({ ...INFO, ...mudancas }, t), t);

  it('do ponto de vista do outro lado: gateway = a nossa WAN, redes invertidas (IKEv2)', () => {
    expect(texto()).toBe(
      [
        'Parâmetros da VPN IPsec para o seu lado do túnel',
        '',
        'Conexão',
        '- Gateway remoto: 200.1.1.2',
        '- IP público do seu lado: 198.51.100.7',
        '',
        'Phase1',
        '- Versão IKE: 2',
        '- Proposta: aes256gcm-prfsha384',
        '- Grupo DH: 19',
        '- Keylife: 86400 s',
        '- DPD: on-idle',
        '',
        'Phase2',
        '- Proposta: aes256gcm',
        '- PFS: habilitado',
        '- Grupo DH: 20',
        '- Keylife: 43200 s',
        '- Seletor local: 0.0.0.0/0',
        '- Seletor remoto: 0.0.0.0/0',
        '',
        'Redes',
        '- Redes locais (do seu lado): 172.20.0.0/16, 172.30.1.0/24',
        '- Redes remotas (do outro lado): 10.0.0.0/24',
        '',
        'A chave pré-compartilhada deve ser combinada por outro canal.',
      ].join('\n')
    );
  });

  it('IKEv1 (main mode), sem PFS (sem o DH da phase2) e seletores específicos invertidos', () => {
    const saida = texto({
      ike: 1,
      seletores: 'especificos',
      cidrRemotas: ['172.20.0.0/16'],
      fase2: { proposta: 'aes128-sha256', pfs: false, dh: null, keylife: 3600 },
    });
    expect(saida).toContain('- Versão IKE: 1 (main mode)');
    expect(saida).toContain('- PFS: desabilitado\n- Keylife: 3600 s');
    expect(saida).toContain('- Seletor local: 172.20.0.0/16\n- Seletor remoto: 10.0.0.0/24');
    expect(saida).not.toMatch(/null|undefined/);
  });

  it('WAN sem IP e com IP que não é público: diz o que fazer, sem mostrar o IP interno', () => {
    const comWan = (ip, t) => texto({ wan: { ...INFO.wan, ip } }, t);
    expect(comWan(null)).toContain(
      'Gateway remoto: Não identificado (dinâmico ou não importado). Informe manualmente.'
    );
    for (const ip of ['192.168.0.2', '100.64.1.1', '169.254.1.1']) {
      expect(comWan(ip)).toContain('Gateway remoto: IP privado: informe o IP público por onde esta WAN sai.');
      expect(comWan(ip)).not.toContain(ip);
    }
    expect(comWan(null, tEn)).toContain('Remote gateway: Not identified');
  });

  it('nenhum nome de objeto, interface, zona ou serviço, nos dois idiomas', () => {
    for (const t of [tPt, tEn]) {
      for (const seletores of ['todos', 'especificos']) {
        expect(texto({ seletores }, t)).not.toMatch(
          /OBJ_LOCAL|GRP_REMOTO|IF_LAN|SERVICO_X|wan1-interna|ZONA_SDWAN|tarefas\./
        );
      }
    }
  });
});
