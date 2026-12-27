import { describe, expect, it } from 'vitest';
import * as servidor from '../../server/regra-senha.js';
import { SENHA_ESPECIAL, SENHA_MIN } from './senha.js';

describe('regra de senha: front igual ao servidor', () => {
  it('mesmo mínimo e mesma regex', () => {
    expect(SENHA_MIN).toBe(servidor.SENHA_MIN);
    expect(String(SENHA_ESPECIAL)).toBe(String(servidor.SENHA_ESPECIAL));
  });

  it('acento, número e espaço não são especiais', () => {
    for (const s of ['senhaçãé1', 'abc def 1', '12345678']) expect(SENHA_ESPECIAL.test(s), s).toBe(false);
    for (const s of ['abcdefg!', 'a-b', 'a_b', 'a€']) expect(SENHA_ESPECIAL.test(s), s).toBe(true);
  });
});
