import { describe, expect, it } from 'vitest';
import { cidrToMask } from '../net.js';
import { testarRedes } from './__fixtures__/casos-redes.js';
import * as redes from './redes.js';

// Os mesmos casos rodam contra o espelho do front (src/lib/redes.test.js).
testarRedes(redes);

describe('só do servidor', () => {
  it('máscara ↔ prefixo, só contíguas', () => {
    for (let p = 0; p <= 32; p++) expect(redes.prefixoDaMascara(cidrToMask(p))).toBe(p);
    for (const m of ['255.0.255.0', '0.0.0.255', '255.255.255.1', 'x', '']) {
      expect(redes.prefixoDaMascara(m)).toBeNull();
    }
  });

  it('IPv4 estrito', () => {
    expect(redes.ehIpv4('200.1.2.3')).toBe(true);
    for (const ip of ['1.2.3', '1.2.3.4.5', '01.2.3.4', '256.1.1.1', '1.2.3.4/32', ' 1.2.3.4']) {
      expect(redes.ehIpv4(ip)).toBe(false);
    }
  });
});
