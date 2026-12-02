import jwt from 'jsonwebtoken';
import { describe, expect, it } from 'vitest';
import { assinarReset, assinarSessao, verificarReset, verificarSessao } from './auth.js';
import { cidrToMask } from './net.js';

const pai = { uuid: 'uuid-pai', destinataria: true, empresaPai_uuid: null };
const filha = { uuid: 'uuid-filha', destinataria: false, empresaPai_uuid: 'uuid-pai' };

describe('sessão', () => {
  it('assina e verifica Pai e Filha', () => {
    expect(verificarSessao(assinarSessao(pai))).toEqual({ sub: 'uuid-pai', papel: 'pai', pai: null });
    expect(verificarSessao(assinarSessao(filha))).toEqual({ sub: 'uuid-filha', papel: 'filha', pai: 'uuid-pai' });
  });

  it('expira em 8h', () => {
    const { iat, exp } = jwt.decode(assinarSessao(pai));
    expect(exp - iat).toBe(8 * 60 * 60);
  });

  it('recusa token antigo (sem purpose), assinatura errada e lixo', () => {
    const antigo = jwt.sign({ userId: 'uuid-pai', email: 'a@b', destinataria: true }, process.env.JWT_SECRET);
    expect(verificarSessao(antigo)).toBeNull();
    expect(verificarSessao(jwt.sign({ sub: 'x', papel: 'pai', purpose: 'session' }, 'outro-segredo'))).toBeNull();
    expect(verificarSessao('nao-e-jwt')).toBeNull();
  });

  it('recusa token expirado', () => {
    const vencido = jwt.sign({ sub: 'x', papel: 'pai', purpose: 'session' }, process.env.JWT_SECRET, {
      expiresIn: -10,
    });
    expect(verificarSessao(vencido)).toBeNull();
  });

  it('token de reset não vale como sessão', () => {
    expect(verificarSessao(assinarReset({ uuid: 'uuid-pai', senhaHash: 'hash-1' }))).toBeNull();
  });
});

describe('reset de senha', () => {
  const buscar = (hash) => async (uuid) => (uuid === 'uuid-pai' ? hash : null);

  it('vale com o hash atual', async () => {
    const token = assinarReset({ uuid: 'uuid-pai', senhaHash: 'hash-1' });
    expect(await verificarReset(token, buscar('hash-1'))).toBe('uuid-pai');
  });

  it('morre depois da troca de senha (hash mudou)', async () => {
    const token = assinarReset({ uuid: 'uuid-pai', senhaHash: 'hash-1' });
    expect(await verificarReset(token, buscar('hash-2'))).toBeNull();
  });

  it('token de sessão (login) não vale como reset', async () => {
    expect(await verificarReset(assinarSessao(pai), buscar('hash-1'))).toBeNull();
  });

  it('token no formato antigo ({ email } com JWT_SECRET) não vale como reset', async () => {
    const antigo = jwt.sign({ email: 'a@b' }, process.env.JWT_SECRET, { expiresIn: '30m' });
    expect(await verificarReset(antigo, buscar('hash-1'))).toBeNull();
  });

  it('forjado com purpose reset mas só com JWT_SECRET é recusado', async () => {
    const forjado = jwt.sign({ sub: 'uuid-pai', purpose: 'reset' }, process.env.JWT_SECRET);
    expect(await verificarReset(forjado, buscar('hash-1'))).toBeNull();
  });

  it('expira em 30 minutos', () => {
    const { iat, exp } = jwt.decode(assinarReset({ uuid: 'u', senhaHash: 'h' }));
    expect(exp - iat).toBe(30 * 60);
  });
});

describe('cidrToMask', () => {
  it('converte prefixos', () => {
    expect(cidrToMask('/24')).toBe('255.255.255.0');
    expect(cidrToMask('/32')).toBe('255.255.255.255');
    expect(cidrToMask('/8')).toBe('255.0.0.0');
    expect(cidrToMask('/33')).toBeNull();
  });
});
