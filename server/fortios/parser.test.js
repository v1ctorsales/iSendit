import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFortigateConfig } from './parser.js';

const nomes = (r) => r.interfaces.map((i) => i.nome);

/*
 * Config de exemplo com: zona (membros não viram interface), interface com alias e sub-bloco
 * "config ipv6", address subnet/fqdn/iprange/mac/sem info e addrgrp de várias linhas e sem membros.
 * A saída foi conferida contra o handler antigo (api/getInterfaceOuLocalidade.js) antes do snapshot.
 */
const exemplo = fs
  .readFileSync(path.join(__dirname, '__fixtures__', 'config-exemplo.txt'), 'utf8')
  .replace(/\r\n/g, '\n');

/** Retorno de um arquivo sem nada reconhecível. */
const VAZIO = {
  interfaces: [],
  objetos: [],
  regras: [],
  vpnNomes: [],
  zonas: [],
  sdwan: { habilitado: false, zonas: [] },
  contagem: {
    interfaces: 0,
    tuneis: 0,
    nomesVpn: 0,
    zonas: 0,
    sdwan: 0,
    enderecos: 0,
    gruposEndereco: 0,
    servicos: 0,
    gruposServico: 0,
    usuarios: 0,
    gruposUsuario: 0,
    regras: 0,
    gruposPerfis: 0,
    perfisSsl: 0,
    perfisAv: 0,
    perfisWeb: 0,
    perfisDns: 0,
    perfisApp: 0,
    perfisIps: 0,
    vips: 0,
    gruposVip: 0,
    ippools: 0,
  },
  ngfwModo: 'profile-based',
  settingsPresente: false,
  centralNat: null,
};

describe('parseFortigateConfig', () => {
  const resultado = parseFortigateConfig(exemplo);

  it('saída completa', () => {
    expect(resultado).toMatchSnapshot();
  });

  it('zonas entram primeiro e os membros de zona não viram interface', () => {
    expect(nomes(resultado).slice(0, 2)).toEqual(['ZONA_LAN', 'ZONA_DMZ']);
    for (const membro of ['port3', 'port4', 'port5']) expect(nomes(resultado)).not.toContain(membro);
  });

  it('alias vira sufixo no nome', () => {
    expect(nomes(resultado)).toContain('port1 (alias: WAN1)');
  });

  it('addrgrp de várias linhas junta os membros; grupo sem membros é ignorado', () => {
    const grande = resultado.objetos.find((o) => o.nome === 'GRP_GRANDE');
    expect(grande.info).toBe('set member REDE_FILIAL_RJ, FAIXA_DHCP, SRV_ERP, NOTEBOOK_TI');
    expect(resultado.objetos.find((o) => o.nome === 'GRP_VAZIO')).toBeUndefined();
  });

  it('CRLF dá o mesmo resultado que LF', () => {
    expect(parseFortigateConfig(exemplo.replace(/\n/g, '\r\n'))).toEqual(resultado);
  });

  it('texto sem nada reconhecível', () => {
    expect(parseFortigateConfig('qualquer coisa')).toEqual(VAZIO);
  });
});

describe('parseFortigateConfig: fase 2 (B13 e robustez)', () => {
  const cfg = (...linhas) => linhas.join('\n');

  it('addrgrp com membro "backend-srv" importa o grupo inteiro (antes cortava no "end" de backend)', () => {
    const r = parseFortigateConfig(
      cfg(
        'config firewall addrgrp',
        '    edit "GRP_APP"',
        '        set member "backend-srv" "frontend"',
        '    next',
        '    edit "GRP_DEPOIS"',
        '        set member "db"',
        '    next',
        'end'
      )
    );
    expect(r.objetos).toEqual([
      { nome: 'GRP_APP', categoria: 'grupo_endereco', info: 'set member backend-srv, frontend' },
      { nome: 'GRP_DEPOIS', categoria: 'grupo_endereco', info: 'set member db' },
    ]);
  });

  it('zona com "end" e "next" no nome e no comentário não corta a seção', () => {
    const r = parseFortigateConfig(
      cfg(
        'config system zone',
        '    edit "backend"',
        '        set description "next end"',
        '        set interface "port7"',
        '    next',
        '    edit "weekend"',
        '        set interface "port8"',
        '    next',
        'end',
        'config system interface',
        '    edit "port7"',
        '    next',
        '    edit "port8"',
        '    next',
        '    edit "port9"',
        '    next',
        'end'
      )
    );
    expect(r.zonas).toEqual(['backend', 'weekend']);
    expect(nomes(r)).toEqual(['backend', 'weekend', 'port9']);
  });

  it('comentário de várias linhas com "end" e "next" sozinhos numa linha', () => {
    const r = parseFortigateConfig(
      cfg(
        'config firewall address',
        '    edit "SRV1"',
        '        set comment "linha 1',
        'end',
        'next',
        'fim"',
        '        set subnet 10.0.0.1 255.255.255.255',
        '    next',
        '    edit "SRV2"',
        '        set subnet 10.0.0.2 255.255.255.255',
        '    next',
        'end'
      )
    );
    expect(r.objetos.map((o) => [o.nome, o.info])).toEqual([
      ['SRV1', 'set subnet 10.0.0.1 255.255.255.255'],
      ['SRV2', 'set subnet 10.0.0.2 255.255.255.255'],
    ]);
  });

  it('aspas escapadas no nome', () => {
    const r = parseFortigateConfig(
      cfg(
        'config firewall address',
        String.raw`    edit "SRV \"A\""`,
        '        set fqdn "a.com"',
        '    next',
        'end',
        'config firewall addrgrp',
        '    edit "G"',
        String.raw`        set member "SRV \"A\"" "x\\y"`,
        '    next',
        'end'
      )
    );
    expect(r.objetos[0]).toEqual({ nome: 'SRV "A"', categoria: 'endereco', info: 'set fqdn "a.com"' });
    expect(r.objetos[1].info).toBe(String.raw`set member SRV "A", x\y`);
  });

  it('set member em várias linhas', () => {
    const r = parseFortigateConfig(
      cfg(
        'config firewall addrgrp',
        '    edit "G"',
        '        set member "a" "b"',
        '            "c"',
        '            "d"',
        '        set comment "x"',
        '    next',
        'end'
      )
    );
    expect(r.objetos[0].info).toBe('set member a, b, c, d');
  });

  it('iprange com start-ip/end-ip', () => {
    const r = parseFortigateConfig(
      cfg(
        'config firewall address',
        '    edit "FAIXA"',
        '        set type iprange',
        '        set start-ip 10.0.0.10',
        '        set end-ip 10.0.0.20',
        '    next',
        'end'
      )
    );
    expect(r.objetos[0].info).toBe('set start-ip 10.0.0.10 set end-ip 10.0.0.20');
  });

  it('config sem alguma das seções', () => {
    const soAddrgrp = parseFortigateConfig(
      cfg('config firewall addrgrp', '    edit "G"', '        set member "a"', '    next', 'end')
    );
    expect(soAddrgrp).toEqual({
      ...VAZIO,
      objetos: [{ nome: 'G', categoria: 'grupo_endereco', info: 'set member a' }],
      contagem: { ...VAZIO.contagem, gruposEndereco: 1 },
    });
    const soInterface = parseFortigateConfig(cfg('config system interface', '    edit "port1"', '    next', 'end'));
    expect(soInterface).toEqual({
      ...VAZIO,
      interfaces: [{ nome: 'port1', tipo: 'interface', membros: [] }],
      contagem: { ...VAZIO.contagem, interfaces: 1 },
    });
  });

  it('address6 e addrgrp6 não se confundem com address e addrgrp', () => {
    const r = parseFortigateConfig(
      cfg(
        'config firewall address6',
        '    edit "V6"',
        '        set ip6 ::1/128',
        '    next',
        'end',
        'config firewall addrgrp6',
        '    edit "G6"',
        '        set member "V6"',
        '    next',
        'end'
      )
    );
    expect(r.objetos).toEqual([]);
  });

  it('edit dentro de sub-bloco da interface não vira interface', () => {
    const r = parseFortigateConfig(
      cfg(
        'config system interface',
        '    edit "port1"',
        '        set alias "WAN"',
        '        config ipv6',
        '            config ip6-extra-addr',
        '                edit "2001:db8::1/64"',
        '                next',
        '            end',
        '        end',
        '    next',
        '    edit "port2"',
        '    next',
        'end'
      )
    );
    expect(nomes(r)).toEqual(['port1 (alias: WAN)', 'port2']);
  });

  it('deduplica interfaces e objetos por nome (vale o primeiro) e lê seções repetidas (VDOMs)', () => {
    const r = parseFortigateConfig(
      cfg(
        'config system interface',
        '    edit "port1"',
        '    next',
        'end',
        'config firewall address',
        '    edit "A"',
        '        set subnet 10.0.0.1 255.255.255.255',
        '    next',
        'end',
        'config system interface',
        '    edit "port1"',
        '    next',
        '    edit "port2"',
        '    next',
        'end',
        'config firewall address',
        '    edit "A"',
        '        set subnet 10.9.9.9 255.255.255.255',
        '    next',
        '    edit "B"',
        '        set fqdn "b.com"',
        '    next',
        'end'
      )
    );
    expect(nomes(r)).toEqual(['port1', 'port2']);
    expect(r.objetos.map((o) => [o.nome, o.info])).toEqual([
      ['A', 'set subnet 10.0.0.1 255.255.255.255'],
      ['B', 'set fqdn "b.com"'],
    ]);
  });

  it('arquivo com CRLF e prompts do console', () => {
    const texto = cfg(
      'FGT # show firewall addrgrp',
      'config firewall addrgrp',
      '    edit "backend-pool"',
      '        set member "backend-srv"',
      '    next',
      'end',
      'FGT # '
    );
    const lf = parseFortigateConfig(texto);
    expect(parseFortigateConfig(texto.replace(/\n/g, '\r\n'))).toEqual(lf);
    expect(lf.objetos).toEqual([{ nome: 'backend-pool', categoria: 'grupo_endereco', info: 'set member backend-srv' }]);
  });
});

describe('parseFortigateConfig: T0 (serviços, usuários, MAC, SD-WAN e nomes de regras)', () => {
  const t0 = fs.readFileSync(path.join(__dirname, '__fixtures__', 'config-t0.txt'), 'utf8').replace(/\r\n/g, '\n');
  const r = parseFortigateConfig(t0);
  const objeto = (categoria, nome) => r.objetos.find((o) => o.categoria === categoria && o.nome === nome);
  const cfg = (...linhas) => linhas.join('\n');

  it('saída completa', () => {
    expect(r).toMatchSnapshot();
  });

  it('serviços e grupos de serviço com info; os padrão (ALL, HTTPS) entram porque vêm do arquivo', () => {
    expect(objeto('servico', 'ALL').info).toBe('IP');
    expect(objeto('servico', 'HTTPS').info).toBe('TCP 443');
    expect(objeto('servico', 'DNS').info).toBe('TCP 53 · UDP 53');
    expect(objeto('servico', 'PING').info).toBe('ICMP tipo 8');
    expect(objeto('servico', 'GRE').info).toBe('IP 47');
    expect(objeto('servico', 'APP_8443').info).toBe('TCP 8443 9000-9100 · UDP 5000');
    expect(objeto('grupo_servico', 'Web Access').info).toBe('set member HTTPS, DNS');
    expect(r.contagem).toMatchObject({ servicos: 6, gruposServico: 1 });
  });

  it('serviço com TCP, UDP e SCTP juntos (com origem): todas as faixas de cada protocolo', () => {
    const s = parseFortigateConfig(
      cfg(
        'config firewall service custom',
        '    edit "APP_MULTI"',
        '        set tcp-portrange 2222 8443:1024-65535',
        '        set udp-portrange 2222',
        '        set sctp-portrange 2905',
        '    next',
        'end'
      )
    );
    expect(s.objetos).toEqual([
      { nome: 'APP_MULTI', categoria: 'servico', info: 'TCP 2222 8443:1024-65535 · UDP 2222 · SCTP 2905' },
    ]);
  });

  it('serviço sem nada reconhecível: info null; nenhum serviço fixo no código', () => {
    const s = parseFortigateConfig(
      cfg('config firewall service custom', '    edit "PROXY"', '        set protocol HTTP', '    next', 'end')
    );
    expect(s.objetos).toEqual([{ nome: 'PROXY', categoria: 'servico', info: null }]);
    expect(parseFortigateConfig(cfg('config firewall address', '    edit "A"', '    next', 'end')).objetos).toEqual([
      { nome: 'A', categoria: 'endereco', info: null },
    ]);
  });

  it('usuários e grupos importados sem nenhuma credencial', () => {
    expect(objeto('usuario', 'joao.silva')).toEqual({ nome: 'joao.silva', categoria: 'usuario', info: 'password' });
    expect(objeto('usuario', 'maria.ldap').info).toBe('ldap');
    expect(objeto('grupo_usuario', 'VPN_USERS').info).toBe('set member joao.silva, maria.ldap');
    // Grupo sem membros locais (FSSO/RADIUS) entra.
    expect(objeto('grupo_usuario', 'FSSO_GRUPO')).toEqual({
      nome: 'FSSO_GRUPO',
      categoria: 'grupo_usuario',
      info: null,
    });
    const json = JSON.stringify(r);
    for (const proibido of [
      'ENC',
      'passwd',
      'SH2c3VwZXJzZWNyZXRhLXNlbmhhLWRvLWpvYW8=',
      'fortitoken',
      'FTKMOB',
      'joao@example.com',
      '+5511999990000',
      'LDAP_CORP',
      'fsso-service',
    ]) {
      expect(json).not.toContain(proibido);
    }
  });

  it('MAC: categoria endereco, um ou vários MACs', () => {
    expect(objeto('endereco', 'IMPRESSORAS').info).toBe('set macaddr "00:11:22:33:44:55" "00:11:22:33:44:66"');
    expect(objeto('endereco', 'NOTEBOOK_TI').info).toBe('set macaddr "aa:bb:cc:dd:ee:ff"');
  });

  it('SD-WAN habilitado: membros saem da lista, a zona entra com tipo sdwan; sem set zone = virtual-wan-link', () => {
    expect(r.sdwan).toEqual({ habilitado: true, zonas: ['virtual-wan-link', 'SDWAN-INET'] });
    expect(r.interfaces.filter((i) => i.tipo !== 'interface')).toEqual([
      { nome: 'ZONA_LAN', tipo: 'zona', membros: ['port3', 'port4'] },
      {
        nome: 'virtual-wan-link',
        tipo: 'sdwan',
        membros: ['port1'],
        detalhes: { port1: { alias: 'INTERNET_A', ip: '203.0.113.10', tunel: false } },
      },
      {
        nome: 'SDWAN-INET',
        tipo: 'sdwan',
        membros: ['port2'],
        detalhes: { port2: { alias: null, ip: null, tunel: false } },
      },
      { nome: 'ssl.root (alias: SSL VPN interface)', tipo: 'vpn', membros: [] },
    ]);
    expect(nomes(r)).toEqual([
      'ZONA_LAN',
      'virtual-wan-link',
      'SDWAN-INET',
      'port5 (alias: DMZ)',
      'ssl.root (alias: SSL VPN interface)',
    ]);
    expect(r.contagem).toMatchObject({ interfaces: 1, tuneis: 1, zonas: 1, sdwan: 2 });
  });

  it('SD-WAN desabilitado ou ausente: nenhuma zona SD-WAN e nenhum membro removido', () => {
    const interfaces = cfg(
      'config system interface',
      '    edit "wan1"',
      '    next',
      '    edit "wan2"',
      '    next',
      'end'
    );
    const sdwan = (status) =>
      cfg(
        'config system sdwan',
        ...(status ? [`    set status ${status}`] : []),
        '    config members',
        '        edit 1',
        '            set interface "wan1"',
        '        next',
        '        edit 2',
        '            set interface "wan2"',
        '            set zone "INET"',
        '        next',
        '    end',
        'end',
        interfaces
      );
    for (const texto of [sdwan('disable'), sdwan(null), interfaces]) {
      const x = parseFortigateConfig(texto);
      expect(x.sdwan).toEqual({ habilitado: false, zonas: [] });
      expect(x.interfaces).toEqual([
        { nome: 'wan1', tipo: 'interface', membros: [] },
        { nome: 'wan2', tipo: 'interface', membros: [] },
      ]);
    }
    const ligado = parseFortigateConfig(sdwan('enable'));
    expect(nomes(ligado)).toEqual(['virtual-wan-link', 'INET']);
  });

  it('SD-WAN: status dentro de um sub-bloco não liga a seção', () => {
    const x = parseFortigateConfig(
      cfg(
        'config system sdwan',
        '    config health-check',
        '        edit "h"',
        '            set status enable',
        '        next',
        '    end',
        '    config members',
        '        edit 1',
        '            set interface "wan1"',
        '        next',
        '    end',
        'end'
      )
    );
    expect(x.sdwan.habilitado).toBe(false);
  });

  it('nomes de regras: só os do grep; set name do SD-WAN fora; prompt e --More-- ignorados; aspas escapadas', () => {
    expect(r.regras).toEqual(['LAN_PARA_INTERNET', 'DMZ_WEB', 'Regra "com aspas"']);
    expect(r.regras).not.toContain('SDWAN_REGRA_NAO_E_POLICY');
    expect(r.contagem.regras).toBe(3);
  });

  it('nomes de regras: set name dentro de config firewall policy (show completo) não conta', () => {
    const x = parseFortigateConfig(
      cfg(
        'config firewall policy',
        '    edit 1',
        '        set name "DENTRO"',
        '    next',
        'end',
        '    set name "SOLTO"'
      )
    );
    expect(x.regras).toEqual(['SOLTO']);
  });

  it('nomes de regras: --More-- apagado com backspaces na mesma linha', () => {
    const x = parseFortigateConfig(`    set name "A"
--More--${''.repeat(8)}        set name "B"
`);
    expect(x.regras).toEqual(['A', 'B']);
  });

  it('address e service com o mesmo nome entram os dois; dois address iguais: vale o primeiro', () => {
    expect(objeto('endereco', 'DNS').info).toBe('set subnet 10.20.0.53 255.255.255.255');
    expect(objeto('servico', 'DNS').info).toBe('TCP 53 · UDP 53');
    expect(r.objetos.filter((o) => o.nome === 'REDE_LAN')).toEqual([
      { nome: 'REDE_LAN', categoria: 'endereco', info: 'set subnet 10.10.0.0 255.255.255.0' },
    ]);
  });

  it('address e addrgrp dividem o espaço de nomes (vale o primeiro); usuário e grupo de usuário não', () => {
    const x = parseFortigateConfig(
      cfg(
        'config firewall address',
        '    edit "X"',
        '        set fqdn "x.com"',
        '    next',
        'end',
        'config firewall addrgrp',
        '    edit "X"',
        '        set member "a"',
        '    next',
        'end',
        'config user local',
        '    edit "Y"',
        '        set type password',
        '    next',
        'end',
        'config user group',
        '    edit "Y"',
        '    next',
        'end'
      )
    );
    expect(x.objetos.map((o) => [o.categoria, o.nome])).toEqual([
      ['endereco', 'X'],
      ['usuario', 'Y'],
      ['grupo_usuario', 'Y'],
    ]);
  });

  it('CRLF dá o mesmo resultado', () => {
    expect(parseFortigateConfig(t0.replace(/\n/g, '\r\n'))).toEqual(r);
  });
});

/*
 * T1: system settings (ngfw-mode) e os perfis de segurança. config-t1.txt é a saída completa do SCRIPT_EXPORTACAO da
 * T1 (o da T0 + system settings sem ngfw-mode, como o `show` mostra o padrão, e os 7 shows de perfis, com edit internos
 * numéricos em config entries/filters/ssl-exempt, AV e Web Filter com e sem feature-set proxy, profile-group e
 * ssl-ssh-profile padrão e custom). As variações de system settings são montadas nos testes.
 */
describe('parseFortigateConfig: T1 (system settings e perfis de segurança)', () => {
  const lerFixture = (nome) => fs.readFileSync(path.join(__dirname, '__fixtures__', nome), 'utf8');
  const t1 = lerFixture('config-t1.txt');
  const r = parseFortigateConfig(t1);
  const daCategoria = (res, categoria) => res.objetos.filter((o) => o.categoria === categoria);
  const nomesDe = (categoria) => daCategoria(r, categoria).map((o) => o.nome);
  const settings = (...linhas) => ['config system settings', ...linhas, 'end'].join('\n');
  const ehPerfil = (o) => o.categoria.startsWith('perfil_') || o.categoria === 'grupo_perfis';

  it('saída completa', () => {
    expect(r).toMatchSnapshot();
  });

  it('o arquivo da T1 traz tudo o que a T0 trazia, igual', () => {
    const t0 = parseFortigateConfig(lerFixture('config-t0.txt'));
    expect(r.interfaces).toEqual(t0.interfaces);
    expect(r.regras).toEqual(t0.regras);
    expect(r.sdwan).toEqual(t0.sdwan);
    expect(r.objetos.filter((o) => !ehPerfil(o))).toEqual(t0.objetos);
  });

  it('nomes dos perfis de primeiro nível, por categoria; os edit internos numéricos ficam de fora', () => {
    expect(nomesDe('grupo_perfis')).toEqual(['PG_PADRAO', 'PG_WEB_PROXY']);
    expect(nomesDe('perfil_ssl')).toEqual(['certificate-inspection', 'deep-inspection', 'SSL_CUSTOM']);
    expect(nomesDe('perfil_av')).toEqual(['default', 'AV_FLOW', 'AV_PROXY']);
    expect(nomesDe('perfil_web')).toEqual(['default', 'WF_PROXY']);
    expect(nomesDe('perfil_dns')).toEqual(['default', 'DNS_FILIAL']);
    expect(nomesDe('perfil_app')).toEqual(['default', 'APP_BLOQUEIO']);
    // "default" repetido na mesma seção: vale o primeiro.
    expect(nomesDe('perfil_ips')).toEqual(['default', 'IPS_SERVIDORES']);
    expect(r.objetos.some((o) => /^\d+$/.test(o.nome))).toBe(false);
    // O edit "#" de um sub-bloco de system settings também não vira nada.
    expect(r.objetos.some((o) => o.nome === '#')).toBe(false);
  });

  it('feature-set proxy vira info "proxy" (AV e Web Filter); sem a linha, "flow"; os outros perfis, null', () => {
    expect(daCategoria(r, 'perfil_av').map((o) => o.info)).toEqual(['flow', 'flow', 'proxy']);
    expect(daCategoria(r, 'perfil_web').map((o) => o.info)).toEqual(['flow', 'proxy']);
    for (const c of ['grupo_perfis', 'perfil_ssl', 'perfil_dns', 'perfil_app', 'perfil_ips']) {
      expect(daCategoria(r, c).every((o) => o.info === null)).toBe(true);
    }
  });

  it('perfis com o mesmo nome em categorias diferentes entram todos', () => {
    const defaults = r.objetos.filter((o) => o.nome === 'default').map((o) => o.categoria);
    expect(defaults).toEqual(['perfil_av', 'perfil_web', 'perfil_dns', 'perfil_app', 'perfil_ips']);
  });

  it('contagens das 7 categorias', () => {
    expect(r.contagem).toMatchObject({
      gruposPerfis: 2,
      perfisSsl: 3,
      perfisAv: 3,
      perfisWeb: 2,
      perfisDns: 2,
      perfisApp: 2,
      perfisIps: 2,
    });
  });

  it('system settings sem a linha ngfw-mode: profile-based (padrão), com a seção presente', () => {
    expect(r.ngfwModo).toBe('profile-based');
    expect(r.settingsPresente).toBe(true);
  });

  it('system settings com ngfw-mode policy-based ou profile-based', () => {
    const comPolicy = t1.replace(
      '    set gui-dns-database enable',
      '    set ngfw-mode policy-based\n    set gui-dns-database enable'
    );
    expect(parseFortigateConfig(comPolicy)).toMatchObject({ ngfwModo: 'policy-based', settingsPresente: true });
    expect(parseFortigateConfig(settings('    set ngfw-mode profile-based')).ngfwModo).toBe('profile-based');
  });

  it('sem a seção system settings: profile-based e settingsPresente false', () => {
    expect(parseFortigateConfig(lerFixture('config-t0.txt'))).toMatchObject({
      ngfwModo: 'profile-based',
      settingsPresente: false,
    });
  });

  it('ngfw-mode só vale no nível da seção (sub-bloco não conta); valor desconhecido = padrão', () => {
    const sub = settings('    config gui-x', '        set ngfw-mode policy-based', '    end');
    expect(parseFortigateConfig(sub).ngfwModo).toBe('profile-based');
    expect(parseFortigateConfig(settings('    set ngfw-mode outro')).ngfwModo).toBe('profile-based');
  });

  it('edit de primeiro nível só com dígitos e sem aspas é ignorado; entre aspas, entra', () => {
    const texto = [
      'config ips sensor',
      '    edit 7',
      '    next',
      '    edit "2024"',
      '    next',
      '    edit "IPS_OK"',
      '        config entries',
      '            edit 1',
      '                set action block',
      '            next',
      '        end',
      '    next',
      'end',
    ].join('\n');
    expect(daCategoria(parseFortigateConfig(texto), 'perfil_ips').map((o) => o.nome)).toEqual(['2024', 'IPS_OK']);
  });

  it('feature-set dentro de um sub-bloco não conta', () => {
    const texto = [
      'config antivirus profile',
      '    edit "AV"',
      '        config http',
      '            set feature-set proxy',
      '        end',
      '    next',
      'end',
    ].join('\n');
    expect(daCategoria(parseFortigateConfig(texto), 'perfil_av')).toEqual([
      { nome: 'AV', categoria: 'perfil_av', info: 'flow' },
    ]);
  });

  it('CRLF dá o mesmo resultado', () => {
    expect(parseFortigateConfig(t1.replace(/\n/g, '\r\n'))).toEqual(r);
  });
});

describe('parseFortigateConfig: NAT (023: VIP, grupo de VIP, IP pool e central-nat)', () => {
  const ler = (nome) => fs.readFileSync(path.join(__dirname, '__fixtures__', nome), 'utf8');
  const config = ler('config-nat.txt');
  const r = parseFortigateConfig(config);
  const info = (nome) => JSON.parse(r.objetos.find((o) => o.nome === nome).info);
  const SEM_PF = { portforward: false, protocolo: null, extport: null, mappedport: null };

  it('contagens e centralNat desligado (system settings e as seções novas no arquivo)', () => {
    expect(r.contagem).toMatchObject({ vips: 6, gruposVip: 2, ippools: 4, enderecos: 2, gruposEndereco: 1 });
    expect(r.centralNat).toBe(false);
  });

  it('VIP: os padrões que o show omite são completados', () => {
    expect(info('VIP_SIMPLES')).toEqual({
      tipo: 'static-nat',
      extip: '203.0.113.10',
      mappedip: '10.0.0.5',
      extintf: 'any',
      ...SEM_PF,
    });
    // Sem a linha `protocol`: TCP.
    expect(info('VIP_TCP')).toMatchObject({
      extintf: 'wan1',
      portforward: true,
      protocolo: 'TCP',
      extport: '443',
      mappedport: '8443',
    });
    // Sem `mappedport`: a mesma faixa externa.
    expect(info('VIP_UDP_FAIXA')).toMatchObject({ protocolo: 'UDP', extport: '5000-5010', mappedport: '5000-5010' });
  });

  it('server-load-balance: os realservers não viram VIP nem mudam o IP; access-proxy entra pelo nome', () => {
    expect(info('VIP_BALANCEADO')).toEqual({
      tipo: 'server-load-balance',
      extip: '203.0.113.14',
      mappedip: null,
      extintf: 'wan1',
      ...SEM_PF,
    });
    expect(info('VIP_ZTNA').tipo).toBe('access-proxy');
    expect(r.objetos.some((o) => o.nome === '1' || o.nome === '2')).toBe(false);
  });

  it('vários mappedip são juntados; sem mappedip vale o mapped-addr', () => {
    const vip = (linhas) => {
      const saida = parseFortigateConfig(`config firewall vip\nedit "V"\n${linhas}\nnext\nend`);
      return JSON.parse(saida.objetos[0].info);
    };
    expect(vip('set mappedip "10.0.0.1" "10.0.0.2"')).toMatchObject({ extip: null, mappedip: '10.0.0.1, 10.0.0.2' });
    expect(vip('set type fqdn\nset mapped-addr "SRV"')).toMatchObject({ tipo: 'fqdn', mappedip: 'SRV' });
  });

  it('grupo de VIP e IP pool (os 4 tipos; sem a linha type = overload)', () => {
    expect(info('GRP_VIP_WAN1')).toEqual({ extintf: 'wan1', membros: ['VIP_TCP', 'VIP_BALANCEADO'] });
    expect(info('GRP_VIP_QUALQUER')).toEqual({ extintf: 'any', membros: ['VIP_SIMPLES'] });
    expect(info('POOL_OVERLOAD')).toEqual({ tipo: 'overload', inicio: '203.0.113.20', fim: '203.0.113.30' });
    expect(['POOL_1_1', 'POOL_FPR', 'POOL_PBA'].map((n) => info(n).tipo)).toEqual([
      'one-to-one',
      'fixed-port-range',
      'port-block-allocation',
    ]);
  });

  it('centralNat: enable em qualquer VDOM, seções vazias e arquivos antigos', () => {
    const ligado = config.replace('    set gui-dns-database enable', '    set central-nat enable');
    expect(parseFortigateConfig(ligado).centralNat).toBe(true);
    const settings = (linha = '') => `config system settings\n${linha}\nend\n`;
    const vazias = 'config firewall vip\nend\nconfig firewall ippool\nend\n';
    expect(parseFortigateConfig(settings() + settings('set central-nat enable') + vazias).centralNat).toBe(true);
    expect(parseFortigateConfig(settings('set central-nat disable') + vazias).centralNat).toBe(false);
    // Tabelas vazias: o show traz só `config ... end`.
    expect(parseFortigateConfig(settings() + vazias)).toMatchObject({
      centralNat: false,
      contagem: { vips: 0, gruposVip: 0, ippools: 0 },
    });
    // Sem system settings ou sem uma das seções: não se sabe.
    expect(parseFortigateConfig(vazias).centralNat).toBeNull();
    expect(parseFortigateConfig(`${settings()}config firewall vip\nend`).centralNat).toBeNull();
    for (const antigo of ['config-exemplo.txt', 'config-t0.txt', 'config-t1.txt']) {
      expect(parseFortigateConfig(ler(antigo)).centralNat).toBeNull();
    }
  });

  it('VIP divide o espaço de nomes com os endereços (vale o endereço); IP pool tem o próprio', () => {
    const saida = parseFortigateConfig(
      ['address', 'vip', 'ippool'].map((s) => `config firewall ${s}\nedit "X"\nnext\nend`).join('\n')
    );
    expect(saida.objetos.map((o) => o.categoria)).toEqual(['endereco', 'ippool']);
  });
});

describe('parseFortigateConfig: VPN (024: nomes, túneis e detalhes das WANs)', () => {
  const ler = (nome) => fs.readFileSync(path.join(__dirname, '__fixtures__', nome), 'utf8');
  const comGrep = ler('config-t2.txt');
  const r = parseFortigateConfig(comGrep);
  /** Todo segredo do arquivo e o nome do campo. */
  const segredos = (texto) => ['psksecret', 'ENC ', ...[...texto.matchAll(/ENC (\S+)/g)].map((m) => m[1])];

  it('com grep: só as linhas que são exatamente edit "<nome>"; phase1 e phase2 numa lista, sem repetir', () => {
    expect(r.vpnNomes).toEqual(['VPN-FILIAL', 'VPN-SDWAN', 'VPN-FILIAL_P2 "edit"']);
    expect(r.contagem).toMatchObject({ nomesVpn: 3, regras: 1 });
  });

  it('sem grep (bloco inteiro): só os edit de primeiro nível', () => {
    const bloco = parseFortigateConfig(ler('config-t2-bloco.txt'));
    expect(bloco.vpnNomes).toEqual(['VPN-MATRIZ', 'VPN-BACKUP', 'VPN-MATRIZ_P2']);
    expect(bloco.interfaces.map((i) => [i.nome, i.tipo])).toEqual([
      ['wan1', 'interface'],
      ['VPN-MATRIZ', 'vpn'],
    ]);
    expect(bloco.contagem.servicos).toBe(1);
  });

  it.each(['config-t2.txt', 'config-t2-bloco.txt'])('%s: nenhum psksecret nem o valor dele no retorno', (nome) => {
    const texto = ler(nome);
    const lista = segredos(texto);
    expect(lista.length).toBeGreaterThan(2);
    const saida = JSON.stringify(parseFortigateConfig(texto));
    for (const s of lista) expect(saida).not.toContain(s);
  });

  it('uma aspa sem par fora das seções não engole as linhas seguintes', () => {
    const texto = [
      '    set comments "linha 1 edit',
      '    edit "A"',
      'config system zone',
      'edit "Z"',
      'next',
      'end',
    ].join('\n');
    expect(parseFortigateConfig(texto)).toMatchObject({ vpnNomes: ['A'], zonas: ['Z'] });
  });

  it('túneis: tipo vpn, com alias; membro de SD-WAN não vira interface', () => {
    expect(r.interfaces.map((i) => [i.nome, i.tipo])).toEqual([
      ['ZONA_LAN', 'zona'],
      ['virtual-wan-link', 'sdwan'],
      ['SDWAN-VPN', 'sdwan'],
      ['port5 (alias: DMZ)', 'interface'],
      ['VPN-FILIAL (alias: Filial SP)', 'vpn'],
      ['ssl.root', 'vpn'],
    ]);
    expect(r.contagem).toMatchObject({ interfaces: 1, tuneis: 2, zonas: 1, sdwan: 2 });
  });

  it('detalhes só nas zonas SD-WAN: IP estático com alias, DHCP sem IP e túnel', () => {
    const detalhes = (nome) => r.interfaces.find((i) => i.nome === nome).detalhes;
    expect(detalhes('virtual-wan-link')).toEqual({
      wan1: { alias: 'LINK_FIBRA', ip: '203.0.113.2', tunel: false },
      wan2: { alias: null, ip: null, tunel: false },
    });
    expect(detalhes('SDWAN-VPN')).toEqual({ 'VPN-SDWAN': { alias: null, ip: '10.255.0.1', tunel: true } });
    expect(r.interfaces.filter((i) => i.tipo !== 'sdwan').every((i) => !('detalhes' in i))).toBe(true);
  });

  it.each([
    ['set mode static', '203.0.113.9 255.255.255.0', '203.0.113.9'],
    ['set mode pppoe', '203.0.113.9 255.255.255.0', null],
    ['', '0.0.0.0 0.0.0.0', null],
  ])('IP da WAN: "%s" com %s = %s', (modo, ip, esperado) => {
    const texto = [
      `config system interface\nedit "wan1"\n${modo}\nset ip ${ip}\nnext\nend`,
      'config system sdwan\nset status enable\nconfig members\nedit 1\nset interface "wan1"\nnext',
      'edit 2\nset interface "sumiu"\nnext\nend\nend',
    ].join('\n');
    expect(parseFortigateConfig(texto).interfaces[0].detalhes).toEqual({
      wan1: { alias: null, ip: esperado, tunel: false },
      sumiu: { alias: null, ip: null, tunel: false },
    });
  });

  it('fixtures antigas: nenhum nome de VPN', () => {
    for (const antigo of ['config-exemplo.txt', 'config-t0.txt', 'config-t1.txt', 'config-nat.txt']) {
      expect(parseFortigateConfig(ler(antigo)).vpnNomes).toEqual([]);
    }
  });
});
