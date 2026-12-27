import { describe, expect, it } from 'vitest';
import appPtBR from '@/i18n/dicionarios/pt-BR/app';
import appEn from '@/i18n/dicionarios/en/app';
import { criarT } from '@/i18n/traduzir';
import {
  dependenciasPendentes,
  estaBloqueado,
  linkDoChamado,
  partesDaCascata,
  partesDaDependencia,
  partesDoEvento,
  textoDasPartes,
} from './dependencias.js';

const tPt = criarT({ dicionario: appPtBR, locale: 'pt-BR' });
const tEn = criarT({ dicionario: appEn, locale: 'en-US' });
const cascataDe = (...numeros) => numeros.map((n) => ({ id: n * 100, numero: n, nome: `X${n}`, type: 'regrafw' }));

const ABERTA = { id: 41, numero: 7, nome: 'SRV1', type: 'ip', status: 'aberto' };
const CANCELADA = { ...ABERTA, status: 'cancelado' };

describe('partesDaDependencia', () => {
  it('pendente, numa regra: a frase da especificação, com o #N como link e o objeto em negrito (pt-BR)', () => {
    const partes = partesDaDependencia(ABERTA, 'regrafw', tPt);
    expect(textoDasPartes(partes)).toBe(
      'Este chamado depende do chamado #7 (criação do objeto SRV1), ainda não concluído. ' +
        'Conclua-o antes de aplicar esta regra.'
    );
    expect(partes).toContainEqual({ link: 41, texto: '#7' });
    expect(partes).toContainEqual({ negrito: 'SRV1' });
    expect(linkDoChamado(41)).toBe('/tarefas?chamado=41');
  });

  it('pendente, num grupo: "este grupo"; em inglês', () => {
    expect(textoDasPartes(partesDaDependencia(ABERTA, 'addressGroup', tPt))).toMatch(/aplicar este grupo\.$/);
    expect(textoDasPartes(partesDaDependencia(ABERTA, 'regrafw', tEn))).toBe(
      'This ticket depends on ticket #7 (creation of object SRV1), which is not completed yet. ' +
        'Complete it before applying this policy.'
    );
    expect(textoDasPartes(partesDaDependencia(ABERTA, 'grupoServico', tEn))).toMatch(/applying this group\.$/);
  });

  it('cancelada: "O objeto X foi cancelado (chamado #N)…" nos dois idiomas, com o link', () => {
    const pt = partesDaDependencia(CANCELADA, 'regrafw', tPt);
    expect(textoDasPartes(pt)).toBe(
      'O objeto SRV1 foi cancelado (chamado #7). Escolha outro objeto ou solicite novamente.'
    );
    expect(pt).toContainEqual({ link: 41, texto: '#7' });
    expect(textoDasPartes(partesDaDependencia(CANCELADA, 'regrafw', tEn))).toBe(
      'Object SRV1 was cancelled (ticket #7). Choose another object or request it again.'
    );
  });

  it('nome com chaves não é tratado como marcador', () => {
    const partes = partesDaDependencia({ ...ABERTA, nome: '{chamado}' }, 'regrafw', tPt);
    expect(partes).toContainEqual({ negrito: '{chamado}' });
    expect(partes.filter((p) => p.link)).toHaveLength(1);
  });
});

describe('partesDoEvento', () => {
  const evento = (tipo) => ({ tipo: 'dependencia', evento: tipo, dependencia: { id: 41, numero: 7, nome: 'SRV1' } });

  it('desbloqueada, cancelada e religada, com o link do chamado referido', () => {
    expect(textoDasPartes(partesDoEvento(evento('desbloqueada'), tPt))).toBe(
      'O chamado #7 (criação do objeto SRV1) foi concluído: este chamado não depende mais de nenhum chamado pendente.'
    );
    expect(textoDasPartes(partesDoEvento(evento('cancelada'), tEn))).toBe(
      'Object SRV1 was cancelled (ticket #7). Choose another object or request it again.'
    );
    expect(partesDoEvento(evento('religada'), tPt)).toContainEqual({ link: 41, texto: '#7' });
  });

  it('cancelada_cascata (021): a frase da especificação nos dois idiomas, com o link', () => {
    const pt = partesDoEvento(evento('cancelada_cascata'), tPt);
    expect(textoDasPartes(pt)).toBe(
      'Cancelado automaticamente porque o chamado #7 (objeto SRV1), do qual este dependia, foi cancelado.'
    );
    expect(pt).toContainEqual({ link: 41, texto: '#7' });
    expect(pt).toContainEqual({ negrito: 'SRV1' });
    expect(textoDasPartes(partesDoEvento(evento('cancelada_cascata'), tEn))).toBe(
      'Canceled automatically because ticket #7 (object SRV1), which this one depended on, was canceled.'
    );
  });

  it('chamado referido apagado (null): frase sem link', () => {
    const partes = partesDoEvento({ tipo: 'dependencia', evento: 'cancelada', dependencia: null }, tPt);
    expect(partes.some((p) => p.link)).toBe(false);
  });
});

describe('chamado de VPN (T2)', () => {
  const VPN = { id: 50, numero: 9, nome: 'VPN-SP', type: 'vpn', status: 'aberto' };

  it('a frase diz "VPN" quando o chamado referido é de VPN, e "esta VPN" quando o bloqueado é uma VPN', () => {
    expect(textoDasPartes(partesDaDependencia(VPN, 'regrafw', tPt))).toBe(
      'Este chamado depende do chamado #9 (criação da VPN VPN-SP), ainda não concluído. ' +
        'Conclua-o antes de aplicar esta regra.'
    );
    expect(textoDasPartes(partesDaDependencia(ABERTA, 'vpn', tPt))).toMatch(/objeto SRV1.*aplicar esta VPN\.$/);
    expect(textoDasPartes(partesDaDependencia({ ...VPN, status: 'cancelado' }, 'regrafw', tPt))).toMatch(
      /^A VPN VPN-SP foi cancelada \(chamado #9\)/
    );
    expect(textoDasPartes(partesDaDependencia(VPN, 'vpn', tEn))).toMatch(
      /creation of VPN VPN-SP.*applying this VPN\.$/
    );
  });

  it('eventos da conversa e aviso da cascata', () => {
    for (const tipo of ['cancelada', 'cancelada_cascata', 'religada', 'desbloqueada']) {
      const evento = { tipo: 'dependencia', evento: tipo, dependencia: VPN };
      expect(textoDasPartes(partesDoEvento(evento, tPt))).toMatch(/VPN VPN-SP/);
      expect(textoDasPartes(partesDoEvento(evento, tEn))).toMatch(/VPN VPN-SP/);
    }
    expect(textoDasPartes(partesDaCascata(cascataDe(11, 12), tPt, 'pt-BR', 'vpn'))).toBe(
      'Os chamados #11 e #12 dependem desta VPN e também serão cancelados.'
    );
  });
});

describe('bloqueio', () => {
  it('pendentes = não concluídas (cancelada conta); bloqueado pelo campo ou pelas dependências', () => {
    const deps = [ABERTA, { ...ABERTA, id: 2, status: 'concluido' }, CANCELADA];
    expect(dependenciasPendentes(deps).map((d) => d.status)).toEqual(['aberto', 'cancelado']);
    expect(estaBloqueado({ dependencias: [{ ...ABERTA, status: 'concluido' }] })).toBe(false);
    expect(estaBloqueado({ dependencias: deps })).toBe(true);
    expect(estaBloqueado({ bloqueado: true })).toBe(true);
    expect(estaBloqueado(undefined)).toBe(false);
  });
});

describe('partesDaCascata (021, diálogo de cancelar)', () => {
  it('1 chamado', () => {
    const pt = partesDaCascata(cascataDe(11), tPt, 'pt-BR');
    expect(textoDasPartes(pt)).toBe('O chamado #11 depende deste objeto e também será cancelado.');
    expect(pt).toContainEqual({ link: 1100, texto: '#11' });
    expect(textoDasPartes(partesDaCascata(cascataDe(11), tEn, 'en-US'))).toBe(
      'Ticket #11 depends on this object and will also be canceled.'
    );
  });

  it('2 chamados: "e" / "and"', () => {
    expect(textoDasPartes(partesDaCascata(cascataDe(11, 12), tPt, 'pt-BR'))).toBe(
      'Os chamados #11 e #12 dependem deste objeto e também serão cancelados.'
    );
    expect(textoDasPartes(partesDaCascata(cascataDe(11, 12), tEn, 'en-US'))).toBe(
      'Tickets #11 and #12 depend on this object and will also be canceled.'
    );
  });

  it('3 chamados: vírgulas e "e"/"and" antes do último, cada #N com link', () => {
    const pt = partesDaCascata(cascataDe(11, 12, 13), tPt, 'pt-BR');
    expect(textoDasPartes(pt)).toBe('Os chamados #11, #12 e #13 dependem deste objeto e também serão cancelados.');
    expect(pt.filter((p) => p.link != null).map((p) => p.link)).toEqual([1100, 1200, 1300]);
    expect(textoDasPartes(partesDaCascata(cascataDe(11, 12, 13), tEn, 'en-US'))).toBe(
      'Tickets #11, #12, and #13 depend on this object and will also be canceled.'
    );
  });

  it('vazia ou ausente: nenhuma parte', () => {
    expect(partesDaCascata([], tPt, 'pt-BR')).toEqual([]);
    expect(partesDaCascata(undefined, tPt, 'pt-BR')).toEqual([]);
  });
});
