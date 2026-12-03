import { Link } from 'react-router-dom';
import { ArrowRight, Building2, Check, CircleX, ClipboardList, Gift, Network, Users } from 'lucide-react';
import { DIAS_TESTE_PRO, RECURSOS_DISPONIVEIS, RECURSOS_EM_BREVE } from '@/config/planos';
import { SITE } from '@/config/site';
import { useI18n } from '@/i18n';
import { usePageMeta } from '../seo';
import { Container, EmBreveBadge, Section } from '../components/section';
import { CtaLink } from '../components/cta';
import { contatoCom } from '../components/cta-classes';
import { PedidoMockup } from '../components/pedido-mockup';
import { PlanosGrid, PromoFundadores } from '../components/precos';
import { Faq } from '../components/faq';
import { ICONES_PASSOS } from '../textos';

const ICONES_PUBLICOS = [Network, Building2];

export function LandingPage() {
  const { t } = useI18n();
  usePageMeta({ path: '/' });
  const l = (chave, vars) => t(`site.landing.${chave}`, vars);
  const dias = { dias: DIAS_TESTE_PRO };
  const passos = t('site.passos');
  const publicos = l('paraQuem.publicos');

  return (
    <>
      {/* 1. Hero */}
      <section aria-labelledby="hero-titulo" className="relative overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[520px] bg-gradient-to-b from-secondary/70 to-transparent dark:from-secondary/40"
        />
        <Container className="grid items-center gap-12 py-14 sm:py-20 lg:grid-cols-[1.05fr_1fr] lg:gap-16">
          <div className="space-y-6">
            <p className="inline-flex items-center gap-2 rounded-full border bg-background/70 px-3 py-1 text-xs font-medium text-muted-foreground">
              {l('hero.selo')}
            </p>
            <h1
              id="hero-titulo"
              className="text-4xl leading-[1.1] font-semibold tracking-tight text-balance sm:text-5xl"
            >
              {l('hero.titulo')}
            </h1>
            <p className="max-w-xl text-lg text-pretty text-muted-foreground">{l('hero.texto')}</p>
            <div className="flex flex-col gap-3 sm:flex-row">
              <CtaLink to={contatoCom('teste-pro')}>{t('comum.cta.testarPro', dias)}</CtaLink>
              <CtaLink to="/como-funciona" variant="secondary">
                {l('hero.verComoFunciona')}
              </CtaLink>
            </div>
            <p className="text-sm text-muted-foreground">{l('hero.semCartao')}</p>
          </div>
          <PedidoMockup className="mx-auto w-full max-w-lg lg:max-w-none" />
        </Container>
      </section>

      {/* 2. O problema */}
      <Section
        id="problema"
        tone="muted"
        eyebrow={l('problema.eyebrow')}
        title={l('problema.titulo')}
        description={l('problema.descricao')}
      >
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-xl border bg-card p-6">
            <h3 className="mb-4 flex items-center gap-2 font-semibold">
              <CircleX className="size-5 text-destructive" aria-hidden="true" />
              {l('problema.hoje')}
            </h3>
            <ul className="space-y-3 text-[15px] text-muted-foreground">
              {l('problema.antes').map((texto) => (
                <li key={texto} className="flex gap-3">
                  <span aria-hidden="true" className="mt-2.5 size-1.5 shrink-0 rounded-full bg-muted-foreground/50" />
                  {texto}
                </li>
              ))}
            </ul>
          </div>
          <div className="rounded-xl border border-brand-solid/40 bg-card p-6 shadow-sm">
            <h3 className="mb-4 flex items-center gap-2 font-semibold">
              <ClipboardList className="size-5 text-brand-text" aria-hidden="true" />
              {l('problema.comIsendit')}
            </h3>
            <ul className="space-y-3 text-[15px]">
              {l('problema.depois').map((texto) => (
                <li key={texto} className="flex gap-3">
                  <Check className="mt-0.5 size-4 shrink-0 text-brand-text" aria-hidden="true" />
                  {texto}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Section>

      {/* 3. Como funciona */}
      <Section id="como-funciona" eyebrow={l('comoFunciona.eyebrow')} title={l('comoFunciona.titulo')}>
        <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {passos.map(({ titulo, texto }, i) => {
            const Icon = ICONES_PASSOS[i];
            return (
              <li key={titulo} className="rounded-xl border bg-card p-5">
                <div className="mb-4 flex items-center gap-3">
                  <span className="flex size-10 items-center justify-center rounded-lg bg-secondary text-secondary-foreground">
                    <Icon className="size-5" aria-hidden="true" />
                  </span>
                  <span className="font-code text-sm text-muted-foreground">0{i + 1}</span>
                </div>
                <h3 className="mb-1 font-semibold">{titulo}</h3>
                <p className="text-sm text-muted-foreground">{texto}</p>
              </li>
            );
          })}
        </ol>
        <Link
          to="/como-funciona"
          className="mt-8 inline-flex items-center gap-1.5 rounded-sm font-medium text-brand-text underline-offset-4 outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          {l('comoFunciona.verDetalhes')}
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </Section>

      {/* 4. Para quem */}
      <Section id="para-quem" tone="muted" eyebrow={l('paraQuem.eyebrow')} title={l('paraQuem.titulo')}>
        <div className="grid gap-4 md:grid-cols-2">
          {publicos.map(({ titulo, texto, ganhos }, i) => {
            const Icon = ICONES_PUBLICOS[i];
            return (
              <div key={titulo} className="rounded-xl border bg-card p-6">
                <Icon className="mb-4 size-6 text-brand-text" aria-hidden="true" />
                <h3 className="text-lg font-semibold">{titulo}</h3>
                <p className="mb-4 text-sm text-muted-foreground">{texto}</p>
                <ul className="space-y-2.5 text-[15px]">
                  {ganhos.map((g) => (
                    <li key={g} className="flex gap-3">
                      <Check className="mt-0.5 size-4 shrink-0 text-brand-text" aria-hidden="true" />
                      {g}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </Section>

      {/* 5. Recursos */}
      <Section id="recursos" eyebrow={l('recursos.eyebrow')} title={l('recursos.titulo')}>
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {RECURSOS_DISPONIVEIS.map((r) => (
            <li key={r.id} className="rounded-xl border bg-card p-5">
              <h3 className="mb-1 flex items-start gap-2 font-semibold">
                <Check className="mt-1 size-4 shrink-0 text-brand-text" aria-hidden="true" />
                {t(`precos.recursos.${r.id}.titulo`)}
              </h3>
              <p className="pl-6 text-sm text-muted-foreground">{t(`precos.recursos.${r.id}.texto`)}</p>
            </li>
          ))}
        </ul>
        <div className="mt-8 rounded-xl border border-dashed p-5">
          <h3 className="mb-3 flex flex-wrap items-center gap-2 font-semibold">
            {l('recursos.emDesenvolvimento')} <EmBreveBadge />
          </h3>
          <ul className="flex flex-wrap gap-2">
            {RECURSOS_EM_BREVE.map((r) => (
              <li key={r.id} className="rounded-full bg-muted px-3 py-1 text-sm text-muted-foreground">
                {t(`precos.recursos.${r.id}.titulo`)}
              </li>
            ))}
          </ul>
        </div>
      </Section>

      {/* 6. Filhas ilimitadas */}
      <section aria-labelledby="filhas-titulo" className="py-4">
        <Container>
          <div className="grid items-center gap-6 rounded-2xl bg-brand-solid px-6 py-10 text-white sm:px-10 md:grid-cols-[auto_1fr]">
            <span className="flex size-14 items-center justify-center rounded-xl bg-white/15">
              <Gift className="size-7" aria-hidden="true" />
            </span>
            <div className="space-y-2">
              <h2 id="filhas-titulo" className="text-2xl font-semibold tracking-tight">
                {l('filhas.titulo')}
              </h2>
              <p className="max-w-2xl text-white">{l('filhas.texto')}</p>
            </div>
          </div>
        </Container>
      </section>

      {/* 7. Preços resumidos */}
      <Section id="precos" eyebrow={l('precos.eyebrow')} title={l('precos.titulo')} description={l('precos.descricao')}>
        <PromoFundadores className="mb-6" />
        <PlanosGrid periodo="mensal" compacto />
        <Link
          to="/precos"
          className="mt-8 inline-flex items-center gap-1.5 rounded-sm font-medium text-brand-text underline-offset-4 outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          {l('precos.comparar')}
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </Section>

      {/* 8. FAQ */}
      <Section id="perguntas" tone="muted" eyebrow={l('perguntas.eyebrow')} title={l('perguntas.titulo')}>
        <Faq itens={t('site.faqGeral', dias)} className="max-w-3xl" />
      </Section>

      {/* 9. CTA final */}
      <section aria-labelledby="cta-final-titulo" className="py-20">
        <Container>
          <div className="mx-auto max-w-2xl space-y-5 text-center">
            <Users className="mx-auto size-8 text-brand-text" aria-hidden="true" />
            <h2 id="cta-final-titulo" className="text-3xl font-semibold tracking-tight text-balance">
              {l('ctaFinal.titulo')}
            </h2>
            <p className="text-muted-foreground">{l('ctaFinal.texto', { ...dias, nome: SITE.nome })}</p>
            <div className="flex flex-col justify-center gap-3 sm:flex-row">
              <CtaLink to={contatoCom('teste-pro')}>{t('comum.cta.testarPro', dias)}</CtaLink>
              <CtaLink to={contatoCom('duvida')} variant="secondary">
                {t('comum.cta.faleConosco')}
              </CtaLink>
            </div>
          </div>
        </Container>
      </section>
    </>
  );
}
