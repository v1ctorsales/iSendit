import { describe, expect, it } from 'vitest';
import ptBR from '@/i18n/dicionarios/pt-BR';
import en from '@/i18n/dicionarios/en';
import { criarT } from '@/i18n/traduzir';
import {
  PLANOS,
  custoParaFirewalls,
  formatarMoeda,
  melhorPlanoPara,
  montarComparativo,
  precoDoPeriodo,
  precoPorFirewall,
  precosDe,
} from './planos';

// Intl usa espaço não separável entre "R$" e o número.
const fmt = (valor, moeda, locale) => formatarMoeda(valor, moeda, locale).replace(/\u00a0/g, ' ');
const plano = (id) => PLANOS.find((p) => p.id === id);

const TABELA = {
  BRL: {
    gratis: { mensal: 0, anual: null, adicionalMensal: null },
    starter: { mensal: 149, anual: 1490, adicionalMensal: 35 },
    pro: { mensal: 449, anual: 4490, adicionalMensal: 25 },
    enterprise: { mensal: 1490, anual: 14900, adicionalMensal: 18 },
  },
  USD: {
    gratis: { mensal: 0, anual: null, adicionalMensal: null },
    starter: { mensal: 69, anual: 690, adicionalMensal: 15 },
    pro: { mensal: 199, anual: 1990, adicionalMensal: 10 },
    enterprise: { mensal: 599, anual: 5990, adicionalMensal: 8 },
  },
};

describe('preços por moeda', () => {
  for (const moeda of ['BRL', 'USD']) {
    it(`${moeda}: mensal, anual e adicional da tabela`, () => {
      for (const [id, esperado] of Object.entries(TABELA[moeda])) {
        expect(precosDe(plano(id), moeda), `${moeda} ${id}`).toEqual(esperado);
        expect(precoDoPeriodo(plano(id), 'mensal', moeda)).toBe(esperado.mensal);
        expect(precoDoPeriodo(plano(id), 'anual', moeda)).toBe(esperado.anual ?? 0);
      }
    });
  }

  it('limites iguais nas duas moedas', () => {
    expect(PLANOS.map((p) => p.firewallsIncluidos)).toEqual([1, 5, 20, 75]);
  });

  it('preço efetivo por firewall em USD: $13.80, $9.95, $7.99', () => {
    const efetivos = ['starter', 'pro', 'enterprise'].map((id) =>
      fmt(precoPorFirewall(plano(id), 'mensal', 'USD'), 'USD', 'en-US')
    );
    expect(efetivos).toEqual(['$13.80', '$9.95', '$7.99']);
    expect(precoPorFirewall(plano('gratis'), 'mensal', 'USD')).toBeNull();
  });

  it('formatarMoeda: sem centavos se inteiro, 2 casas se não', () => {
    expect(fmt(199, 'USD', 'en-US')).toBe('$199');
    expect(fmt(1990, 'USD', 'en-US')).toBe('$1,990');
    expect(fmt(1490, 'BRL', 'pt-BR')).toBe('R$ 1.490');
    expect(fmt(29.8, 'BRL', 'pt-BR')).toBe('R$ 29,80');
    expect(fmt(13.8, 'USD', 'en-US')).toBe('$13.80');
    expect(fmt(0, 'USD', 'en-US')).toBe('$0');
  });
});

describe('calculadora (melhorPlanoPara)', () => {
  it('USD, 14 firewalls → Pro $199 (Starter daria $204)', () => {
    const melhor = melhorPlanoPara(14, 'mensal', 'USD');
    expect(melhor.plano.id).toBe('pro');
    expect(melhor.total).toBe(199);
    expect(custoParaFirewalls(plano('starter'), 14, 'mensal', 'USD').total).toBe(204);
  });

  it('USD, 60 firewalls → Enterprise $599 (empate com Pro: vence o de mais recursos)', () => {
    expect(custoParaFirewalls(plano('pro'), 60, 'mensal', 'USD').total).toBe(599);
    const melhor = melhorPlanoPara(60, 'mensal', 'USD');
    expect(melhor.plano.id).toBe('enterprise');
    expect(melhor.total).toBe(599);
  });

  it('BRL, 14 firewalls → Pro R$ 449', () => {
    const melhor = melhorPlanoPara(14, 'mensal', 'BRL');
    expect(melhor.plano.id).toBe('pro');
    expect(melhor.total).toBe(449);
  });

  it('1 firewall → Grátis nas duas moedas; anual cobra adicionais × 12', () => {
    expect(melhorPlanoPara(1, 'mensal', 'USD').plano.id).toBe('gratis');
    expect(melhorPlanoPara(1, 'mensal', 'BRL').plano.id).toBe('gratis');
    expect(custoParaFirewalls(plano('starter'), 7, 'anual', 'USD')).toMatchObject({
      base: 690,
      extras: 2,
      adicionais: 2 * 15 * 12,
      total: 690 + 360,
    });
    expect(custoParaFirewalls(plano('gratis'), 2, 'mensal', 'USD')).toBeNull();
  });
});

describe('comparativo', () => {
  const montar = (dicionario, locale, moeda) =>
    montarComparativo({
      moeda,
      t: criarT({ dicionario, locale }),
      formatarMoeda: (valor, m) => fmt(valor, m, locale),
    });

  it('BRL em pt-BR: valores de hoje', () => {
    const [cobranca] = montar(ptBR, 'pt-BR', 'BRL');
    expect(cobranca.grupo).toBe('Cobrança');
    expect(cobranca.linhas[0].valores).toEqual(['1', 'até 5', 'até 20', 'até 75']);
    expect(cobranca.linhas[1].valores).toEqual([false, 'R$ 35', 'R$ 25', 'R$ 18']);
    expect(cobranca.linhas[2].valores).toEqual([false, 'R$ 29,80', 'R$ 22,45', 'R$ 19,87']);
  });

  it('USD em inglês', () => {
    const [cobranca, uso] = montar(en, 'en-US', 'USD');
    expect(cobranca.linhas[1].valores).toEqual([false, '$15', '$10', '$8']);
    expect(cobranca.linhas[2].valores).toEqual([false, '$13.80', '$9.95', '$7.99']);
    expect(uso.linhas[2].valores).toEqual(['30 days', '1 year', 'Unlimited', 'Unlimited']);
  });
});
