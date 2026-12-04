import { randomBytes } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { cifrarLinha, decifrarLinha, pendenciasDaLinha } from './campos-cifrados.js';
import { lerChavesCripto } from './cripto-chaves.js';
import {
  CriptoError,
  cifrar,
  criarCripto,
  criptoPadrao,
  decifrar,
  ehCifrado,
  impressao,
  indiceEmail,
  indiceObjeto,
  indicesEmailParaBusca,
  kidDe,
} from './cripto.js';

const TASKS_SCRIPT = { tabela: 'tasks', coluna: 'script', id: 1 };
const silenciar = () => vi.spyOn(console, 'error').mockImplementation(() => {});

/** Troca uma das partes base64url do valor cifrado (iv=2, tag=3, dados=4). */
function adulterar(valor, parte) {
  const partes = valor.split(':');
  const buf = Buffer.from(partes[parte], 'base64url');
  buf[0] ^= 0xff;
  partes[parte] = buf.toString('base64url');
  return partes.join(':');
}

describe('cifrar / decifrar', () => {
  it('ida e volta, com o formato enc:<kid>:<iv>:<tag>:<dados> e kid ativo', () => {
    const texto = 'config firewall policy\n    edit 0\n    set name "a\\"b"\nend\nção 🔥';
    const c = cifrar(texto, TASKS_SCRIPT);
    expect(c).toMatch(/^enc:v1:[A-Za-z0-9_-]{16}:[A-Za-z0-9_-]{22}:[A-Za-z0-9_-]+$/);
    expect(ehCifrado(c)).toBe(true);
    expect(kidDe(c)).toBe('v1');
    expect(c).not.toContain('firewall');
    expect(decifrar(c, TASKS_SCRIPT)).toBe(texto);
  });

  it('dois cifrar do mesmo valor dão textos diferentes (IV aleatório)', () => {
    const a = cifrar('10.0.0.1', { tabela: 'tasks', coluna: 'ip' });
    const b = cifrar('10.0.0.1', { tabela: 'tasks', coluna: 'ip' });
    expect(a).not.toBe(b);
  });

  it('null, undefined e vazio não são cifrados', () => {
    expect(cifrar(null, TASKS_SCRIPT)).toBeNull();
    expect(cifrar(undefined, TASKS_SCRIPT)).toBeUndefined();
    expect(cifrar('', TASKS_SCRIPT)).toBe('');
    expect(decifrar(null, TASKS_SCRIPT)).toBeNull();
    expect(decifrar('', TASKS_SCRIPT)).toBe('');
  });

  it('legado (texto puro) passa direto', () => {
    expect(decifrar('set subnet 10.0.0.1 255.255.255.255', TASKS_SCRIPT)).toBe('set subnet 10.0.0.1 255.255.255.255');
    expect(decifrar(24, { tabela: 'tasks', coluna: 'mascara' })).toBe(24);
    expect(ehCifrado('a@b.com')).toBe(false);
    expect(kidDe('a@b.com')).toBeNull();
  });

  it.each([
    ['tag adulterada', (c) => adulterar(c, 3)],
    ['IV adulterado', (c) => adulterar(c, 2)],
    ['dados adulterados', (c) => adulterar(c, 4)],
    ['kid desconhecido', (c) => c.replace('enc:v1:', 'enc:v9:')],
    ['formato quebrado (partes faltando)', (c) => c.split(':').slice(0, 4).join(':')],
    ['formato quebrado (prefixo sem nada)', () => 'enc:'],
  ])('%s = CriptoError, sem devolver lixo nem o valor', (_, estragar) => {
    const log = silenciar();
    const c = estragar(cifrar('segredo-123', TASKS_SCRIPT));
    expect(() => decifrar(c, TASKS_SCRIPT)).toThrow(CriptoError);
    // O log cita só tabela, coluna, id e kid.
    const linhas = log.mock.calls.map((a) => a.join(' ')).join('\n');
    expect(linhas).toMatch(/^\[cripto\] falha ao decifrar tasks\.script id=1 kid=(v1|v9|\?)$/);
    expect(linhas).not.toContain('segredo');
    expect(linhas).not.toContain(c.split(':')[2] ?? '§');
    log.mockRestore();
  });

  it('AAD: o valor copiado para outra coluna não decifra', () => {
    const log = silenciar();
    const c = cifrar('10.0.0.1', { tabela: 'tasks', coluna: 'ip' });
    expect(() => decifrar(c, { tabela: 'tasks', coluna: 'fqdn' })).toThrow(CriptoError);
    expect(() => decifrar(c, { tabela: 'objetos', coluna: 'ip' })).toThrow(CriptoError);
    log.mockRestore();
  });

  it('lê com a chave antiga depois de trocar a ativa; escreve com a nova', () => {
    const comV2 = criarCripto({ ...criptoPadrao.config, ativa: 'v2' });
    const antigo = cifrar('x', TASKS_SCRIPT);
    const novo = comV2.cifrar('y', TASKS_SCRIPT);
    expect(kidDe(novo)).toBe('v2');
    expect(comV2.decifrar(antigo, TASKS_SCRIPT)).toBe('x');
    expect(decifrar(novo, TASKS_SCRIPT)).toBe('y');
    // Sem a v1 na lista, o antigo não decifra.
    const log = silenciar();
    const soV2 = criarCripto({
      ...criptoPadrao.config,
      chaves: new Map([['v2', criptoPadrao.config.chaves.get('v2')]]),
      ativa: 'v2',
    });
    expect(() => soV2.decifrar(antigo, TASKS_SCRIPT)).toThrow(CriptoError);
    log.mockRestore();
  });
});

describe('índices cegos', () => {
  it('e-mail normalizado: espaços, maiúsculas e NFC', () => {
    expect(indiceEmail(' A@B.com ')).toBe(indiceEmail('a@b.com'));
    expect(indiceEmail('josé@x.com')).toBe(indiceEmail('josé@x.com'));
    expect(indiceEmail('a@b.com')).not.toBe(indiceEmail('a@b.co'));
    expect(indiceEmail('a@b.com')).toMatch(/^[0-9a-f]{64}$/);
  });

  it('objeto: diferencia maiúsculas e empresas', () => {
    expect(indiceObjeto('pai-a', 'SRV')).toBe(indiceObjeto('pai-a', 'SRV'));
    expect(indiceObjeto('pai-a', 'SRV')).not.toBe(indiceObjeto('pai-a', 'srv'));
    expect(indiceObjeto('pai-a', 'SRV')).not.toBe(indiceObjeto('pai-b', 'SRV'));
    expect(indiceObjeto('pai-a', 'SRV')).not.toBe(indiceEmail('SRV'));
  });

  it('com a chave de índice anterior, a busca procura pelos dois hashes', () => {
    expect(indicesEmailParaBusca('a@b.com')).toEqual([indiceEmail('a@b.com')]);
    const anterior = randomBytes(32);
    const troca = criarCripto({ ...criptoPadrao.config, indiceAnterior: anterior });
    const [novo, velho] = troca.indicesEmailParaBusca('A@b.com');
    expect(novo).toBe(indiceEmail('a@b.com'));
    expect(velho).toBe(troca.indiceEmail('a@b.com', anterior));
    expect(velho).not.toBe(novo);
  });

  it('impressão não é a chave e muda com ela', () => {
    const chave = criptoPadrao.config.chaves.get('v1');
    expect(impressao(chave)).toMatch(/^[0-9a-f]{64}$/);
    expect(impressao(chave)).not.toContain(chave.toString('hex'));
    expect(impressao(chave)).not.toBe(impressao(criptoPadrao.config.chaves.get('v2')));
  });
});

describe('campos-cifrados', () => {
  it('tasks: cifra só as colunas da lista; mascara vai para mascara_cifrada e volta número', () => {
    const linha = {
      id: 7,
      nome: 'OBJ',
      localidade: 'MATRIZ',
      type: 'ip',
      status: 'aberto',
      ip: '10.0.0.0',
      mascara: 24,
      fqdn: '',
      autor: 'a@filha',
      script: 'config firewall address',
    };
    const gravar = cifrarLinha('tasks', linha);
    expect(gravar).toMatchObject({
      nome: 'OBJ',
      localidade: 'MATRIZ',
      type: 'ip',
      status: 'aberto',
      mascara: null,
      fqdn: '',
    });
    for (const c of ['ip', 'mascara_cifrada', 'autor', 'script']) expect(ehCifrado(gravar[c])).toBe(true);
    const lida = decifrarLinha('tasks', gravar);
    expect(lida).toEqual(linha);
    expect(lida).not.toHaveProperty('mascara_cifrada');
  });

  it('legado: mascara smallint sem mascara_cifrada continua número', () => {
    expect(decifrarLinha('tasks', { id: 1, ip: '10.0.0.0', mascara: 16, mascara_cifrada: null })).toEqual({
      id: 1,
      ip: '10.0.0.0',
      mascara: 16,
    });
  });

  it('empresas e objetos ganham o índice cego', () => {
    expect(cifrarLinha('empresas', { email: 'A@b.com' }).email_hash).toBe(indiceEmail('a@b.com'));
    expect(cifrarLinha('objetos', { empresa: 'p', nome: 'X', info: 'i' }).nome_hash).toBe(indiceObjeto('p', 'X'));
  });

  it('pendências: legado vira patch; linha já cifrada = nada', () => {
    const legado = { id: 1, empresa: 'p', nome: 'X', info: 'set fqdn "a"', nome_hash: null };
    const patch = pendenciasDaLinha('objetos', legado);
    expect(Object.keys(patch).sort()).toEqual(['info', 'nome', 'nome_hash']);
    expect(pendenciasDaLinha('objetos', { ...legado, ...patch })).toEqual({});
    const tarefa = { id: 2, ip: '1.1.1.1', mascara: 32, mascara_cifrada: null, fqdn: '' };
    const p2 = pendenciasDaLinha('tasks', tarefa);
    expect(p2.mascara).toBeNull();
    expect(decifrarLinha('tasks', { ...tarefa, ...p2 })).toEqual({ id: 2, ip: '1.1.1.1', mascara: 32, fqdn: '' });
    expect(pendenciasDaLinha('tasks', { ...tarefa, ...p2 })).toEqual({});
  });
});

describe('validação das variáveis (cripto-chaves)', () => {
  const b64 = (n = 32) => randomBytes(n).toString('base64');
  const ok = { CRIPTO_CHAVES: `v1:${b64()},v2:${b64()}`, CRIPTO_CHAVE_ATIVA: 'v2', CRIPTO_INDICE_CHAVE: b64() };

  it('configuração certa: sem problemas, chaves decodificadas', () => {
    const r = lerChavesCripto(ok);
    expect(r.problemas).toEqual([]);
    expect([...r.chaves.keys()]).toEqual(['v1', 'v2']);
    expect(r.chaves.get('v1')).toHaveLength(32);
    expect(r.ativa).toBe('v2');
    expect(r.indiceAnterior).toBeNull();
  });

  it.each([
    ['tudo faltando', {}, ['CRIPTO_CHAVES', 'CRIPTO_CHAVE_ATIVA', 'CRIPTO_INDICE_CHAVE']],
    [
      'chave curta',
      { ...ok, CRIPTO_CHAVES: `v1:${b64(16)}`, CRIPTO_CHAVE_ATIVA: 'v1' },
      ['CRIPTO_CHAVES (a chave v1 não tem 32 bytes em base64)', 'CRIPTO_CHAVE_ATIVA (não está em CRIPTO_CHAVES)'],
    ],
    [
      'kid repetido',
      { ...ok, CRIPTO_CHAVES: `v1:${b64()},v1:${b64()}`, CRIPTO_CHAVE_ATIVA: 'v1' },
      ['CRIPTO_CHAVES (kid v1 repetido)'],
    ],
    [
      'kid inválido',
      { ...ok, CRIPTO_CHAVES: `chave1:${b64()}`, CRIPTO_CHAVE_ATIVA: 'v1' },
      ['CRIPTO_CHAVES (kid inválido: use v1, v2…)', 'CRIPTO_CHAVE_ATIVA (não está em CRIPTO_CHAVES)'],
    ],
    ['ativa fora da lista', { ...ok, CRIPTO_CHAVE_ATIVA: 'v3' }, ['CRIPTO_CHAVE_ATIVA (não está em CRIPTO_CHAVES)']],
    [
      'índice inválido',
      { ...ok, CRIPTO_INDICE_CHAVE: 'nao-e-base64!' },
      ['CRIPTO_INDICE_CHAVE (não tem 32 bytes em base64)'],
    ],
    [
      'índice anterior curto',
      { ...ok, CRIPTO_INDICE_CHAVE_ANTERIOR: b64(31) },
      ['CRIPTO_INDICE_CHAVE_ANTERIOR (não tem 32 bytes em base64)'],
    ],
  ])('%s', (_, vars, esperado) => {
    const { problemas } = lerChavesCripto(vars);
    expect(problemas).toEqual(esperado);
    // Nenhum valor de variável aparece nas mensagens.
    for (const v of Object.values(vars)) {
      for (const pedaco of String(v)
        .split(/[,:]/)
        .filter((p) => p.length > 8)) {
        expect(problemas.join(' ')).not.toContain(pedaco);
      }
    }
  });
});
