import { describe, expect, it, vi } from 'vitest';
import { parseFortigateConfig } from '../../server/fortios/parser.js';
import comGrep from '../../server/fortios/__fixtures__/config-t2.txt?raw';
import blocoInteiro from '../../server/fortios/__fixtures__/config-t2-bloco.txt?raw';
import { buildVpnScript, LINHA_PSK_PENDENTE as LINHA_DO_SERVIDOR } from '../../server/fortios/vpn.js';
import { gerarPsk, inserirPsk, LINHA_PSK_PENDENTE, problemaDaPsk, removerPsk } from './psk.js';

describe('removerPsk: a chave da VPN sai do arquivo antes do envio', () => {
  it.each([
    ['com grep', comGrep],
    ['bloco inteiro', blocoInteiro],
  ])('%s: nada da chave fica, e o parser lê o mesmo', (_caso, texto) => {
    const limpo = removerPsk(texto);
    expect(texto).toMatch(/psksecret/);
    expect(limpo).not.toMatch(/psksecret|ENC /);
    expect(parseFortigateConfig(limpo)).toEqual(parseFortigateConfig(texto));
  });

  it('psksecret e psksecret-remote, CRLF, texto aberto, paginador e caixa', () => {
    const linhas = [
      'edit "V"',
      '    set psksecret ENC abc==',
      '\tset psksecret-remote "minha chave"',
      '--More--\b\b\b\b        SET PSKSECRET xyz',
      '    set ike-version 2',
      'next',
    ];
    expect(removerPsk(linhas.join('\r\n'))).toBe('edit "V"\n    set ike-version 2\nnext');
  });

  it('valor quebrado em várias linhas pelo terminal sai inteiro; a estrutura fica', () => {
    const texto = 'set psksecret ENC AAAA\nBBBB+/\nCCCC==\nnext\nend\nABC';
    expect(removerPsk(texto)).toBe('next\nend\nABC');
  });

  it('sem chave: o texto volta idêntico (CRLF inclusive); "psksecret" num comentário não é tocado', () => {
    const texto = 'edit "V"\r\n  set comments "sem psksecret aqui"\r\nnext\r\n';
    expect(removerPsk(texto)).toBe(texto);
    expect(removerPsk('')).toBe('');
  });
});

const CHAVE = 'Abcdefgh12345678';

describe('problemaDaPsk', () => {
  it('de 16 a 128 caracteres', () => {
    expect(problemaDaPsk('')).toEqual({ motivo: 'vazia' });
    expect(problemaDaPsk(undefined)).toEqual({ motivo: 'vazia' });
    expect(problemaDaPsk('a'.repeat(15))).toEqual({ motivo: 'curta', vars: { min: 16, atual: 15 } });
    expect(problemaDaPsk('a'.repeat(16))).toBeNull();
    expect(problemaDaPsk('a'.repeat(128))).toBeNull();
    expect(problemaDaPsk('a'.repeat(129))).toEqual({ motivo: 'longa', vars: { max: 128, atual: 129 } });
  });

  it('diz qual caractere não pode, mesmo com a chave ainda curta', () => {
    for (const c of ['?', '"', '\\', 'ç', 'é', '€', '😀']) {
      expect(problemaDaPsk(CHAVE + c)).toEqual({ motivo: 'caractere', vars: { caractere: c } });
    }
    expect(problemaDaPsk('a?')).toEqual({ motivo: 'caractere', vars: { caractere: '?' } });
    for (const c of [' ', '\t', '\n', '\u00a0']) expect(problemaDaPsk(CHAVE + c)).toEqual({ motivo: 'espaco' });
    // Invisíveis: o código no lugar do caractere (o acento solto de um "é" decomposto também).
    expect(problemaDaPsk(`${CHAVE}\u200b`)).toEqual({ motivo: 'caractere', vars: { caractere: 'U+200B' } });
    expect(problemaDaPsk(`${CHAVE}\u0301`)).toEqual({ motivo: 'caractere', vars: { caractere: 'U+0301' } });
  });

  it('todo o resto do ASCII visível vale', () => {
    const visiveis = Array.from({ length: 94 }, (_, i) => String.fromCharCode(33 + i));
    const recusados = visiveis.filter((c) => problemaDaPsk(CHAVE + c));
    expect(recusados).toEqual(['"', '?', '\\']);
  });
});

describe('gerarPsk', () => {
  it('32 letras e números, sempre válida e diferente', () => {
    const chaves = Array.from({ length: 200 }, gerarPsk);
    for (const c of chaves) {
      expect(c).toMatch(/^[A-Za-z0-9]{32}$/);
      expect(problemaDaPsk(c)).toBeNull();
    }
    expect(new Set(chaves).size).toBe(200);
  });

  it('sem viés de módulo: os bytes de 248 a 255 são descartados; nunca Math.random', () => {
    const math = vi.spyOn(Math, 'random');
    // 0..255 em ordem: 248 aproveitados = 4 voltas exatas no alfabeto de 62.
    let proximo = 0;
    const falso = vi.spyOn(crypto, 'getRandomValues').mockImplementation((a) => {
      for (let i = 0; i < a.length; i++) a[i] = proximo++ % 256;
      return a;
    });
    try {
      // Começando em 248, os 8 primeiros caem fora e a chave começa no primeiro caractere do alfabeto.
      proximo = 248;
      expect(gerarPsk()).toBe('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef');
      expect(math).not.toHaveBeenCalled();
    } finally {
      falso.mockRestore();
      math.mockRestore();
    }
  });

  it('distribuição uniforme (qui-quadrado folgado: não falha por acaso)', () => {
    const conta = new Map();
    const n = 5000 * 32;
    for (let i = 0; i < 5000; i++) for (const c of gerarPsk()) conta.set(c, (conta.get(c) ?? 0) + 1);
    expect(conta.size).toBe(62);
    const esperado = n / 62;
    const qui = [...conta.values()].reduce((s, v) => s + (v - esperado) ** 2 / esperado, 0);
    // 61 graus de liberdade: média 61, desvio 11. Com o viés de `byte % 62`, passaria de 1000.
    expect(qui).toBeLessThan(150);
  });
});

describe('inserirPsk', () => {
  const script = buildVpnScript({
    nome: 'VPN-A',
    numeroChamado: 7,
    desc: LINHA_PSK_PENDENTE, // no comentário não conta como a linha pendente
    info: {
      wan: { interface: 'wan1' },
      peer: '198.51.100.7',
      ike: 2,
      dpd: 'on-idle',
      seletores: 'todos',
      gerarRegras: false,
      cidrRemotas: ['10.2.0.0/24'],
      fase1: { proposta: 'aes256-sha256', dh: 14, keylife: 86400 },
      fase2: { proposta: 'aes256-sha256', pfs: true, dh: 14, keylife: 43200 },
    },
  });

  it('a linha pendente é a mesma do servidor', () => {
    expect(LINHA_PSK_PENDENTE).toBe(LINHA_DO_SERVIDOR);
  });

  it('no script real, troca só aquela linha, com o mesmo recuo', () => {
    const antes = script.split('\n');
    const depois = inserirPsk(script, CHAVE).split('\n');
    const mudou = antes.flatMap((l, i) => (l === depois[i] ? [] : [i]));
    expect(depois).toHaveLength(antes.length);
    expect(mudou).toHaveLength(1);
    expect(antes[mudou[0]]).toBe(`    ${LINHA_PSK_PENDENTE}`);
    expect(depois[mudou[0]]).toBe(`    set psksecret "${CHAVE}"`);
  });

  it.each(['$&$&$&$&$&$&$&$&', '$1$2$$$1$2$$$1$2', "$`$'$`$'$`$'$`$'"])('%s entra literalmente', (chave) => {
    expect(inserirPsk(script, chave)).toContain(`    set psksecret "${chave}"\n`);
  });

  it('linha ausente, repetida ou chave inválida: erro, sem a chave na mensagem', () => {
    const erro = (...args) => {
      try {
        inserirPsk(...args);
      } catch (e) {
        return e.message;
      }
      return null;
    };
    expect(erro('config x\nend', CHAVE)).toMatch(/0 vezes/);
    expect(erro(`${script}\n${LINHA_PSK_PENDENTE}`, CHAVE)).toMatch(/2 vezes/);
    expect(erro(script, 'chave-curta')).toBe('PSK inválida');
    expect(erro('', CHAVE)).not.toContain(CHAVE);
  });
});
