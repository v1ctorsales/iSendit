import { describe, expect, it } from 'vitest';
import { lerDpd, lerGruposDh, lerPropostas, lerTempo, lerVersoesIke } from './cripto-vpn.js';

describe('criptografia colada', () => {
  it.each([
    ['AES-256 / SHA-256', ['aes256-sha256']],
    ['aes256-sha256', ['aes256-sha256']],
    ['AES 256 bits, SHA2-256', ['aes256-sha256']],
    ['AES-CBC-256 + HMAC-SHA256-128', ['aes256-sha256']],
    ['aes-128-cbc sha256', ['aes128-sha256']],
    ['AES256-GCM', ['aes256gcm']],
    ['AES-GCM-256', ['aes256gcm']],
    ['aes-gcm-16-256', ['aes256gcm']],
    ['aes256gcm-prfsha384', ['aes256gcm']],
    // Não oferecidas: voltam com outro nome, nunca com o de uma aceita.
    ['AES256-GCM SHA256', ['aes256gcm-sha256']],
    ['AES128-GCM', ['aes128gcm']],
    ['AES-GCM', ['aesgcm']],
    ['AES-256 / SHA1', ['aes256-sha1']],
    ['AES256-SHA', ['aes256-sha1']],
    ['AES-256 SHA-512', ['aes256-sha512']],
    ['AES-192 SHA-256', ['aes192-sha256']],
    ['3DES / SHA-256', ['3des']],
    ['DES-MD5', ['des']],
    ['aes256-sha256, aes128-sha1', ['aes256-sha256', 'aes128-sha1']],
    ['AES-256, AES-128 / SHA-256', ['aes256-sha256', 'aes128-sha256']],
    // Incompletas ou ilegíveis.
    ['AES-256', []],
    ['SHA-256', []],
    ['AES / SHA-256', []],
    ['a padrão', []],
  ])('proposta %s', (texto, esperado) => expect(lerPropostas(texto)).toEqual(esperado));

  it.each([
    ['Group 14', [14]],
    ['DH14', [14]],
    ['14', [14]],
    ['modp2048', [14]],
    ['group14 (2048-bit)', [14]],
    ['Group 14 (modp2048)', [14]],
    ['2048 bits', [14]],
    ['ecp384', [20]],
    ['Diffie-Hellman grupo 19', [19]],
    ['DH 2', [2]],
    ['modp1536', [5]],
    ['modp999', [0]],
    ['14, 5', [14, 5]],
    ['o padrão', []],
  ])('DH %s', (texto, esperado) => expect(lerGruposDh(texto)).toEqual(esperado));

  it.each([
    ['8h', 28800],
    ['8 horas', 28800],
    ['480 min', 28800],
    ['28800 s', 28800],
    ['28800', 28800],
    ['28.800 segundos', 28800],
    ['86,400 seconds', 86400],
    ['28800 (8 hours)', 28800],
    ['1 day', 86400],
    ['3600 s / 4608000 KB', 3600],
    ['1h30', null],
    ['longo', null],
  ])('tempo %s', (texto, esperado) => expect(lerTempo(texto)).toBe(esperado));

  it('IKE e DPD', () => {
    expect(['IKEv2', 'v1', '2', 'IKEv1/IKEv2', 'ike'].map(lerVersoesIke)).toEqual([[2], [1], [2], [1, 2], []]);
    expect(['On Idle', 'on-demand', 'periodic'].map(lerDpd)).toEqual([['on-idle'], ['on-demand'], ['periodic']]);
  });
});
