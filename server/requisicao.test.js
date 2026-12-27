import { describe, expect, it } from 'vitest';
import { ipDaRequisicao, paisDaRequisicao, resumoDoNavegador } from './requisicao.js';

const WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)';
const LINUX = 'Mozilla/5.0 (X11; Linux x86_64)';
const ANDROID = 'Mozilla/5.0 (Linux; Android 10; K)';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X)';
const IPAD = 'Mozilla/5.0 (iPad; CPU OS 17_7 like Mac OS X)';
const KHTML = 'AppleWebKit/537.36 (KHTML, like Gecko)';
const WEBKIT = 'AppleWebKit/605.1.15 (KHTML, like Gecko)';

describe('resumoDoNavegador', () => {
  it.each([
    [`${WIN} ${KHTML} Chrome/143.0.0.0 Safari/537.36`, 'Chrome · Windows'],
    [`${WIN} ${KHTML} Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0`, 'Edge · Windows'],
    [`${WIN} ${KHTML} Chrome/143.0.0.0 Safari/537.36 OPR/124.0.0.0`, 'Opera · Windows'],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:145.0) Gecko/20100101 Firefox/145.0', 'Firefox · Windows'],
    [`${MAC} ${KHTML} Chrome/143.0.0.0 Safari/537.36`, 'Chrome · macOS'],
    [`${MAC} ${WEBKIT} Version/18.5 Safari/605.1.15`, 'Safari · macOS'],
    [`${LINUX} ${KHTML} Chrome/143.0.0.0 Safari/537.36`, 'Chrome · Linux'],
    ['Mozilla/5.0 (X11; Linux x86_64; rv:145.0) Gecko/20100101 Firefox/145.0', 'Firefox · Linux'],
    [`${ANDROID} ${KHTML} Chrome/143.0.0.0 Mobile Safari/537.36`, 'Chrome · Android'],
    [`${ANDROID} ${KHTML} Chrome/143.0.0.0 Mobile Safari/537.36 EdgA/143.0.0.0`, 'Edge · Android'],
    ['Mozilla/5.0 (Android 15; Mobile; rv:145.0) Gecko/145.0 Firefox/145.0', 'Firefox · Android'],
    [`${IPHONE} ${WEBKIT} Version/18.5 Mobile/15E148 Safari/604.1`, 'Safari · iPhone'],
    [`${IPHONE} ${WEBKIT} CriOS/143.0.0.0 Mobile/15E148 Safari/604.1`, 'Chrome · iPhone'],
    [`${IPHONE} ${WEBKIT} FxiOS/145.0 Mobile/15E148 Safari/605.1.15`, 'Firefox · iPhone'],
    [`${IPHONE} ${WEBKIT} Version/18.0 EdgiOS/143.0.0.0 Mobile/15E148 Safari/604.1`, 'Edge · iPhone'],
    [`${IPAD} ${WEBKIT} Version/17.7 Mobile/15E148 Safari/604.1`, 'Safari · iPad'],
    ['Mozilla/5.0 (Windows NT 10.0)', 'Windows'],
    ['curl/8.9.1', null],
    ['', null],
    [undefined, null],
  ])('%s → %s', (ua, esperado) => {
    expect(resumoDoNavegador(ua)).toBe(esperado);
  });
});

describe('IP e país', () => {
  it('primeiro IP do x-forwarded-for; formato estranho = null', () => {
    expect(ipDaRequisicao({ headers: { 'x-forwarded-for': '203.0.113.7, 10.0.0.1' } })).toBe('203.0.113.7');
    expect(ipDaRequisicao({ headers: { 'x-real-ip': '2001:db8::1' } })).toBe('2001:db8::1');
    expect(ipDaRequisicao({ headers: { 'x-forwarded-for': '<script>' } })).toBeNull();
    expect(ipDaRequisicao({})).toBeNull();
  });
  it('país só com duas letras maiúsculas', () => {
    expect(paisDaRequisicao({ headers: { 'x-vercel-ip-country': 'BR' } })).toBe('BR');
    expect(paisDaRequisicao({ headers: { 'x-vercel-ip-country': 'br' } })).toBeNull();
    expect(paisDaRequisicao({})).toBeNull();
  });
});
