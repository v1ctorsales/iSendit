import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFortigateConfig } from './parser.js';

/*
 * Config de exemplo com: zona (membros não viram interface), interface com alias e sub-bloco
 * "config ipv6", address subnet/fqdn/iprange/mac/sem info e addrgrp de várias linhas e sem membros.
 * A saída foi conferida contra o handler antigo (api/getInterfaceOuLocalidade.js) antes do snapshot.
 */
const exemplo = fs
  .readFileSync(path.join(__dirname, '__fixtures__', 'config-exemplo.txt'), 'utf8')
  .replace(/\r\n/g, '\n');

describe('parseFortigateConfig', () => {
  const resultado = parseFortigateConfig(exemplo);

  it('saída completa', () => {
    expect(resultado).toMatchSnapshot();
  });

  it('zonas entram primeiro e os membros de zona não viram interface', () => {
    expect(resultado.interfaces.slice(0, 2)).toEqual(['ZONA_LAN', 'ZONA_DMZ']);
    for (const membro of ['port3', 'port4', 'port5']) expect(resultado.interfaces).not.toContain(membro);
  });

  it('alias vira sufixo no nome', () => {
    expect(resultado.interfaces).toContain('port1 (alias: WAN1)');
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
    expect(parseFortigateConfig('qualquer coisa')).toEqual({ zonas: [], interfaces: [], objetos: [] });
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
      { nome: 'GRP_APP', tipo: 'origem/destino', info: 'set member backend-srv, frontend' },
      { nome: 'GRP_DEPOIS', tipo: 'origem/destino', info: 'set member db' },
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
    expect(r.interfaces).toEqual(['backend', 'weekend', 'port9']);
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
    expect(r.objetos[0]).toEqual({ nome: 'SRV "A"', tipo: 'origem/destino', info: 'set fqdn "a.com"' });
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
      zonas: [],
      interfaces: [],
      objetos: [{ nome: 'G', tipo: 'origem/destino', info: 'set member a' }],
    });
    const soInterface = parseFortigateConfig(cfg('config system interface', '    edit "port1"', '    next', 'end'));
    expect(soInterface).toEqual({ zonas: [], interfaces: ['port1'], objetos: [] });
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
    expect(r.interfaces).toEqual(['port1 (alias: WAN)', 'port2']);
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
    expect(r.interfaces).toEqual(['port1', 'port2']);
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
    expect(lf.objetos).toEqual([{ nome: 'backend-pool', tipo: 'origem/destino', info: 'set member backend-srv' }]);
  });
});
