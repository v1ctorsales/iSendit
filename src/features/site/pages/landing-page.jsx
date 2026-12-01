import { Link } from 'react-router-dom';
import { ArrowRight, Building2, Check, CircleX, ClipboardList, Gift, Network, Users } from 'lucide-react';
import { DIAS_TESTE_PRO, RECURSOS_DISPONIVEIS, RECURSOS_EM_BREVE } from '@/config/planos';
import { SITE } from '@/config/site';
import { usePageMeta } from '../seo';
import { Container, EmBreveBadge, Section } from '../components/section';
import { Reveal } from '../components/reveal';
import { CtaLink } from '../components/cta';
import { contatoCom } from '../components/cta-classes';
import { PedidoMockup } from '../components/pedido-mockup';
import { PlanosGrid, PromoFundadores } from '../components/precos';
import { Faq } from '../components/faq';
import { FAQ_GERAL, PASSOS } from '../textos';

const ANTES = [
  'O pedido chega pelo WhatsApp ou por e-mail, cada um de um jeito.',
  'Ida e volta para descobrir o nome da interface e do objeto.',
  'CLI digitada à mão, uma regra de cada vez.',
  'Ninguém sabe o que foi pedido, aplicado ou cancelado.',
];

const DEPOIS = [
  'O pedido chega pelo formulário, sempre com os mesmos campos.',
  'Interfaces e objetos escolhidos do config importado do firewall.',
  'Script FortiOS gerado no mesmo formato, pronto para revisar e colar.',
  'Cada pedido vira uma tarefa com status e histórico.',
];

const PUBLICOS = [
  {
    icon: Network,
    titulo: 'MSPs e integradores Fortinet',
    texto: 'Para quem administra o firewall de vários clientes.',
    ganhos: [
      'Pedidos dos clientes numa fila só, com quem pediu, quando e para qual localidade.',
      'Menos ida e volta: o cliente escolhe objetos que já existem no firewall.',
      'O mesmo formato de script, não importa quem do time vai aplicar.',
    ],
  },
  {
    icon: Building2,
    titulo: 'TI interna com filiais',
    texto: 'Para o time de segurança que recebe pedidos de filiais e áreas.',
    ganhos: [
      'Filiais e áreas pedem pelo mesmo formulário, sem precisar saber CLI.',
      'Registro do que foi pedido e do status de cada mudança.',
      'Menos comando digitado à mão no dia a dia.',
    ],
  },
];

export function LandingPage() {
  usePageMeta({ path: '/' });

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
              Para quem administra FortiGate
            </p>
            <h1
              id="hero-titulo"
              className="text-4xl leading-[1.1] font-semibold tracking-tight text-balance sm:text-5xl"
            >
              Pedidos de regra de firewall que já chegam com o script pronto
            </h1>
            <p className="max-w-xl text-lg text-pretty text-muted-foreground">
              Quem pede escolhe interfaces e objetos que existem no FortiGate. Quem administra recebe o script FortiOS
              padronizado, aplica e atualiza o status.
            </p>
            <div className="flex flex-col gap-3 sm:flex-row">
              <CtaLink to={contatoCom('teste-pro')}>Testar o Pro por {DIAS_TESTE_PRO} dias</CtaLink>
              <CtaLink to="/como-funciona" variant="secondary">
                Ver como funciona
              </CtaLink>
            </div>
            <p className="text-sm text-muted-foreground">Sem cartão. Empresas filhas não pagam.</p>
          </div>
          <PedidoMockup className="mx-auto w-full max-w-lg lg:max-w-none" />
        </Container>
      </section>

      {/* 2. O problema */}
      <Section
        id="problema"
        tone="muted"
        eyebrow="O problema"
        title="Mudança de firewall não devia começar numa conversa de WhatsApp"
        description="Pedido solto vira retrabalho: falta informação, sobra digitação e nada fica registrado."
      >
        <div className="grid gap-4 md:grid-cols-2">
          <Reveal className="rounded-xl border bg-card p-6">
            <h3 className="mb-4 flex items-center gap-2 font-semibold">
              <CircleX className="size-5 text-destructive" aria-hidden="true" />
              Hoje
            </h3>
            <ul className="space-y-3 text-[15px] text-muted-foreground">
              {ANTES.map((t) => (
                <li key={t} className="flex gap-3">
                  <span aria-hidden="true" className="mt-2.5 size-1.5 shrink-0 rounded-full bg-muted-foreground/50" />
                  {t}
                </li>
              ))}
            </ul>
          </Reveal>
          <Reveal className="rounded-xl border border-brand-solid/40 bg-card p-6 shadow-sm">
            <h3 className="mb-4 flex items-center gap-2 font-semibold">
              <ClipboardList className="size-5 text-brand-text" aria-hidden="true" />
              Com o iSendIt
            </h3>
            <ul className="space-y-3 text-[15px]">
              {DEPOIS.map((t) => (
                <li key={t} className="flex gap-3">
                  <Check className="mt-0.5 size-4 shrink-0 text-brand-text" aria-hidden="true" />
                  {t}
                </li>
              ))}
            </ul>
          </Reveal>
        </div>
      </Section>

      {/* 3. Como funciona */}
      <Section id="como-funciona" eyebrow="Como funciona" title="Do config importado ao script aplicado, em 4 passos">
        <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {PASSOS.map(({ icon: Icon, titulo, texto }, i) => (
            <Reveal as="li" key={titulo} className="rounded-xl border bg-card p-5">
              <div className="mb-4 flex items-center gap-3">
                <span className="flex size-10 items-center justify-center rounded-lg bg-secondary text-secondary-foreground">
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <span className="font-code text-sm text-muted-foreground">0{i + 1}</span>
              </div>
              <h3 className="mb-1 font-semibold">{titulo}</h3>
              <p className="text-sm text-muted-foreground">{texto}</p>
            </Reveal>
          ))}
        </ol>
        <Link
          to="/como-funciona"
          className="mt-8 inline-flex items-center gap-1.5 rounded-sm font-medium text-brand-text underline-offset-4 outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          Ver cada passo em detalhe
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </Section>

      {/* 4. Para quem */}
      <Section id="para-quem" tone="muted" eyebrow="Para quem" title="Feito para quem pede e para quem aplica">
        <div className="grid gap-4 md:grid-cols-2">
          {PUBLICOS.map(({ icon: Icon, titulo, texto, ganhos }) => (
            <Reveal key={titulo} className="rounded-xl border bg-card p-6">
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
            </Reveal>
          ))}
        </div>
      </Section>

      {/* 5. Recursos */}
      <Section id="recursos" eyebrow="Recursos" title="O que já funciona hoje">
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {RECURSOS_DISPONIVEIS.map((r) => (
            <Reveal as="li" key={r.id} className="rounded-xl border bg-card p-5">
              <h3 className="mb-1 flex items-start gap-2 font-semibold">
                <Check className="mt-1 size-4 shrink-0 text-brand-text" aria-hidden="true" />
                {r.titulo}
              </h3>
              <p className="pl-6 text-sm text-muted-foreground">{r.texto}</p>
            </Reveal>
          ))}
        </ul>
        <Reveal className="mt-8 rounded-xl border border-dashed p-5">
          <h3 className="mb-3 flex flex-wrap items-center gap-2 font-semibold">
            Em desenvolvimento <EmBreveBadge />
          </h3>
          <ul className="flex flex-wrap gap-2">
            {RECURSOS_EM_BREVE.map((r) => (
              <li key={r.id} className="rounded-full bg-muted px-3 py-1 text-sm text-muted-foreground">
                {r.titulo}
              </li>
            ))}
          </ul>
        </Reveal>
      </Section>

      {/* 6. Filhas ilimitadas */}
      <section aria-labelledby="filhas-titulo" className="py-4">
        <Container>
          <Reveal className="grid items-center gap-6 rounded-2xl bg-brand-solid px-6 py-10 text-white sm:px-10 md:grid-cols-[auto_1fr]">
            <span className="flex size-14 items-center justify-center rounded-xl bg-white/15">
              <Gift className="size-7" aria-hidden="true" />
            </span>
            <div className="space-y-2">
              <h2 id="filhas-titulo" className="text-2xl font-semibold tracking-tight">
                Empresas filhas ilimitadas, em todos os planos
              </h2>
              <p className="max-w-2xl text-white">
                Só a empresa Pai paga. Convide quantos clientes, filiais ou áreas precisar: cada empresa filha tem o
                próprio acesso para pedir e acompanhar, sem custo.
              </p>
            </div>
          </Reveal>
        </Container>
      </section>

      {/* 7. Preços resumidos */}
      <Section
        id="precos"
        eyebrow="Preços"
        title="Cobrança por firewall gerenciado"
        description="Escolha pelo número de firewalls que você administra. Valores mensais; no anual, você paga 10 meses."
      >
        <PromoFundadores className="mb-6" />
        <PlanosGrid periodo="mensal" compacto />
        <Link
          to="/precos"
          className="mt-8 inline-flex items-center gap-1.5 rounded-sm font-medium text-brand-text underline-offset-4 outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          Comparar os planos e calcular o seu
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </Section>

      {/* 8. FAQ */}
      <Section id="perguntas" tone="muted" eyebrow="Perguntas frequentes" title="Antes de começar">
        <Faq itens={FAQ_GERAL} className="max-w-3xl" />
      </Section>

      {/* 9. CTA final */}
      <section aria-labelledby="cta-final-titulo" className="py-20">
        <Container>
          <Reveal className="mx-auto max-w-2xl space-y-5 text-center">
            <Users className="mx-auto size-8 text-brand-text" aria-hidden="true" />
            <h2 id="cta-final-titulo" className="text-3xl font-semibold tracking-tight text-balance">
              Organize os pedidos de firewall dos seus clientes
            </h2>
            <p className="text-muted-foreground">
              Teste o Pro por {DIAS_TESTE_PRO} dias, sem cartão. {SITE.nome} gera o script; você continua no controle do
              que é aplicado.
            </p>
            <div className="flex flex-col justify-center gap-3 sm:flex-row">
              <CtaLink to={contatoCom('teste-pro')}>Testar o Pro por {DIAS_TESTE_PRO} dias</CtaLink>
              <CtaLink to={contatoCom('duvida')} variant="secondary">
                Fale com a gente
              </CtaLink>
            </div>
          </Reveal>
        </Container>
      </section>
    </>
  );
}
