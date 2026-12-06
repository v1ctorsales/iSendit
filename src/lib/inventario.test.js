import { describe, expect, it } from 'vitest';
import { resolvedorDeNomes, mergeTokens } from '../components/forms/chips.js';
import { sugestoesDoCampo } from './inventario.js';

const OBJETOS = [
  { nome: 'REDE', info: 'set subnet 10.0.0.0 255.255.255.0', categoria: 'endereco' },
  { nome: 'LEGADO', info: 'set fqdn "x"' },
  { nome: 'MAC', info: 'set macaddr "aa"', categoria: 'endereco' },
  { nome: 'GRP', info: 'set member REDE, LEGADO', categoria: 'grupo_endereco' },
  { nome: 'HTTPS', info: 'TCP 443', categoria: 'servico' },
  { nome: 'Web Access', info: 'set member HTTPS', categoria: 'grupo_servico' },
  { nome: 'joao', info: 'password', categoria: 'usuario' },
  { nome: 'VPN', info: null, categoria: 'grupo_usuario' },
];

describe('sugestoesDoCampo (T0)', () => {
  const nomes = (campo) => sugestoesDoCampo(OBJETOS, campo).map((o) => o.nome);
  it('cada campo só com a sua categoria; destino sem MAC; legado = endereço', () => {
    expect(nomes('enderecoOrigem')).toEqual(['REDE', 'LEGADO', 'MAC', 'GRP']);
    expect(nomes('enderecoDestino')).toEqual(['REDE', 'LEGADO', 'GRP']);
    expect(nomes('servico')).toEqual(['HTTPS', 'Web Access']);
    expect(nomes('usuario')).toEqual(['joao']);
    expect(nomes('grupoUsuario')).toEqual(['VPN']);
  });
  it('grupo marcado e membros legíveis', () => {
    expect(sugestoesDoCampo(OBJETOS, 'servico')).toEqual([
      { nome: 'HTTPS', info: 'TCP 443', grupo: false },
      { nome: 'Web Access', info: 'HTTPS', grupo: true },
    ]);
  });
});

describe('resolvedorDeNomes', () => {
  it('exato, depois o único sem diferenciar maiúsculas; ambíguo ou inexistente = undefined', () => {
    const r = resolvedorDeNomes(['HTTPS', 'DNS', 'Dns', 'Web-8443']);
    expect(r('HTTPS')).toBe('HTTPS');
    expect(r('https')).toBe('HTTPS');
    expect(r('web-8443')).toBe('Web-8443');
    expect(r('Dns')).toBe('Dns');
    expect(r('dns')).toBeUndefined();
    expect(r('FTP')).toBeUndefined();
  });
  it('colar "a, b, c": entram os que existem (com o nome do inventário), o resto volta como rejeitado', () => {
    const resolve = resolvedorDeNomes(['HTTPS', 'SSH']);
    expect(mergeTokens([], 'https, FTP, SSH, x', { resolve })).toEqual({
      value: ['HTTPS', 'SSH'],
      rejected: ['FTP', 'x'],
    });
  });
});
