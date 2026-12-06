import { describe, expect, it } from 'vitest';
import appPtBR from '@/i18n/dicionarios/pt-BR/app';
import appEn from '@/i18n/dicionarios/en/app';
import { criarT } from '@/i18n/traduzir';
import {
  dependenciasPendentes,
  estaBloqueado,
  linkDoChamado,
  partesDaDependencia,
  partesDoEvento,
  textoDasPartes,
} from './dependencias.js';

const tPt = criarT({ dicionario: appPtBR, locale: 'pt-BR' });
const tEn = criarT({ dicionario: appEn, locale: 'en-US' });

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

  it('chamado referido apagado (null): frase sem link', () => {
    const partes = partesDoEvento({ tipo: 'dependencia', evento: 'cancelada', dependencia: null }, tPt);
    expect(partes.some((p) => p.link)).toBe(false);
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
