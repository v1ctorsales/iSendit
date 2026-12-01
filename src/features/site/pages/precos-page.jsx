import { useState } from 'react';
import { DIAS_TESTE_PRO, MESES_PAGOS_NO_ANUAL, PLANOS, formatarReais } from '@/config/planos';
import { usePageMeta } from '../seo';
import { Container, Section } from '../components/section';
import { CtaLink } from '../components/cta';
import { contatoCom } from '../components/cta-classes';
import { Calculadora, Comparativo, PeriodoToggle, PlanosGrid, PromoFundadores } from '../components/precos';
import { Faq } from '../components/faq';

const adicionais = PLANOS.filter((p) => p.adicionalMensal !== null)
  .map((p) => `${p.nome}: ${formatarReais(p.adicionalMensal)}`)
  .join('; ');

const FAQ_COBRANCA = [
  {
    pergunta: 'O que conta como firewall?',
    resposta:
      'Cada localidade em que a empresa Pai importa o config de um FortiGate. Empresas filhas, usuários e pedidos não entram nessa conta.',
  },
  {
    pergunta: 'Como funciona o plano anual?',
    resposta: `Você paga ${MESES_PAGOS_NO_ANUAL} mensalidades e usa por 12 meses: são ${12 - MESES_PAGOS_NO_ANUAL} meses grátis.`,
  },
  {
    pergunta: 'Posso gerenciar mais firewalls do que o plano inclui?',
    resposta: `Sim, nos planos pagos, com valor por firewall adicional por mês (${adicionais}). O plano Grátis é limitado a 1 firewall.`,
  },
  {
    pergunta: 'As empresas filhas pagam?',
    resposta: 'Não. Só a empresa Pai assina. Empresas filhas são ilimitadas em todos os planos.',
  },
  {
    pergunta: `Como funciona o teste de ${DIAS_TESTE_PRO} dias do Pro?`,
    resposta: `É sem cartão. Como ainda não há cadastro automático, fale com a gente pelo contato e liberamos o teste. Sem cartão, nada é cobrado automaticamente no fim.`,
  },
  {
    pergunta: 'O Enterprise tem preço fechado?',
    resposta:
      'O valor da tabela é o ponto de partida. Condições como SSO, API e suporte com prazo definido em contrato são combinadas caso a caso.',
  },
];

export function PrecosPage() {
  const [periodo, setPeriodo] = useState('mensal');
  usePageMeta({
    title: 'Preços',
    description:
      'Planos do iSendIt cobrados por firewall gerenciado, com empresas filhas ilimitadas. Grátis, Starter, Pro e Enterprise, no mensal ou anual com 2 meses grátis.',
    path: '/precos',
  });

  return (
    <>
      <Container className="pt-14 pb-10 text-center sm:pt-20">
        <div className="mx-auto max-w-2xl space-y-4">
          <p className="text-sm font-semibold tracking-wide text-brand-text uppercase">Preços</p>
          <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
            Pague pelos firewalls que você gerencia
          </h1>
          <p className="text-lg text-muted-foreground">
            Só a empresa Pai paga. Empresas filhas são ilimitadas em todos os planos.
          </p>
        </div>
        <PeriodoToggle periodo={periodo} onChange={setPeriodo} className="mt-8" />
      </Container>

      <Container className="pb-16">
        <PromoFundadores className="mb-6" />
        <PlanosGrid periodo={periodo} />
        <p className="mt-4 text-center text-sm text-muted-foreground">
          Teste o Pro por {DIAS_TESTE_PRO} dias, sem cartão.
        </p>
      </Container>

      <Section
        id="calculadora"
        tone="muted"
        title="Quanto fica para você"
        description="Informe quantos firewalls você gerencia e veja o plano mais barato, já com os adicionais."
      >
        <Calculadora periodo={periodo} />
      </Section>

      <Section id="comparativo" title="Comparativo completo">
        <Comparativo periodo={periodo} />
      </Section>

      <Section id="perguntas" tone="muted" title="Perguntas sobre cobrança">
        <Faq itens={FAQ_COBRANCA} className="max-w-3xl" />
        <div className="mt-10 flex flex-col gap-3 sm:flex-row">
          <CtaLink to={contatoCom('teste-pro')}>Testar o Pro por {DIAS_TESTE_PRO} dias</CtaLink>
          <CtaLink to={contatoCom('enterprise')} variant="secondary">
            Falar sobre o Enterprise
          </CtaLink>
        </div>
      </Section>
    </>
  );
}
