import { useState } from 'react';
import { ROTA_CADASTRO } from '@/config/site';
import { DIAS_TESTE_PRO, MESES_PAGOS_NO_ANUAL, PLANOS, precosDe } from '@/config/planos';
import { adicionarTextos, useI18n } from '@/i18n';
import { TEXTOS_PRECOS } from '@/i18n/dicionarios/pt-BR/paginas';
import { usePageMeta } from '../seo';
import { Container, Section } from '../components/section';
import { CtaLink } from '../components/cta';
import { contatoCom } from '../components/cta-classes';
import { Calculadora, Comparativo, PeriodoToggle, PlanosGrid, PromoFundadores } from '../components/precos';
import { Faq } from '../components/faq';

adicionarTextos('pt-BR', TEXTOS_PRECOS);

export function PrecosPage() {
  const { t, formatarMoeda, moeda } = useI18n();
  const p = (chave, vars) => t(`precos.pagina.${chave}`, vars);
  const [periodo, setPeriodo] = useState('mensal');
  usePageMeta({ title: p('seo.titulo'), description: p('seo.descricao'), path: '/precos' });

  // "Starter: R$ 35; Pro: R$ 25; Enterprise: R$ 18" (na moeda da região).
  const adicionais = PLANOS.filter((plano) => precosDe(plano, moeda).adicionalMensal !== null)
    .map((plano) => `${t(`precos.planos.${plano.id}.nome`)}: ${formatarMoeda(precosDe(plano, moeda).adicionalMensal)}`)
    .join('; ');
  const faq = t('precos.faq', {
    dias: DIAS_TESTE_PRO,
    meses: MESES_PAGOS_NO_ANUAL,
    gratis: 12 - MESES_PAGOS_NO_ANUAL,
    adicionais,
  });

  return (
    <>
      <Container className="pt-14 pb-10 text-center sm:pt-20">
        <div className="mx-auto max-w-2xl space-y-4">
          <p className="text-sm font-semibold tracking-wide text-brand-text uppercase">{p('eyebrow')}</p>
          <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">{p('titulo')}</h1>
          <p className="text-lg text-muted-foreground">{p('texto')}</p>
        </div>
        <PeriodoToggle periodo={periodo} onChange={setPeriodo} className="mt-8" />
      </Container>

      <Container className="pb-16">
        <PromoFundadores className="mb-6" />
        <PlanosGrid periodo={periodo} />
        <p className="mt-4 text-center text-sm text-muted-foreground">{p('teste', { dias: DIAS_TESTE_PRO })}</p>
        {moeda === 'USD' && <p className="mt-1 text-center text-xs text-muted-foreground">{p('avisoUsd')}</p>}
      </Container>

      <Section id="calculadora" tone="muted" title={p('calculadora.titulo')} description={p('calculadora.descricao')}>
        <Calculadora periodo={periodo} />
      </Section>

      <Section id="comparativo" title={p('comparativoTitulo')}>
        <Comparativo periodo={periodo} />
      </Section>

      <Section id="perguntas" tone="muted" title={p('perguntasTitulo')}>
        <Faq itens={faq} className="max-w-3xl" />
        <div className="mt-10 flex flex-col gap-3 sm:flex-row">
          <CtaLink to={ROTA_CADASTRO}>{t('comum.cta.testarPro', { dias: DIAS_TESTE_PRO })}</CtaLink>
          <CtaLink to={contatoCom('enterprise')} variant="secondary">
            {p('falarEnterprise')}
          </CtaLink>
        </div>
      </Section>
    </>
  );
}
