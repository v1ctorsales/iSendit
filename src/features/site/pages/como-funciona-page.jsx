import { Building2, Check, Minus, UserRound } from 'lucide-react';
import { DIAS_TESTE_PRO } from '@/config/planos';
import { SCRIPT_EXPORTACAO } from '@/config/fortigate';
import { usePageMeta } from '../seo';
import { Container, Section } from '../components/section';
import { Reveal } from '../components/reveal';
import { CtaLink } from '../components/cta';
import { contatoCom } from '../components/cta-classes';
import { ScriptPreview } from '../components/pedido-mockup';
import { EXEMPLO_REGRA, SCRIPT_OBJETO, SCRIPT_REGRA } from '../exemplos';
import { PASSOS } from '../textos';

const DETALHES = [
  {
    quem: 'Empresa Pai',
    paragrafos: [
      'No console do FortiGate, rode os comandos de exportação (abaixo), salve a saída num arquivo .txt e importe na localidade correspondente.',
      'Importar de novo substitui as interfaces e os objetos daquela localidade pelos do arquivo novo.',
    ],
  },
  {
    quem: 'Empresa filha',
    paragrafos: [
      'Para uma regra: localidade, interfaces de origem e destino, objetos, usuários e grupos, portas e serviços, ação (permitir ou negar), NAT, nome, descrição e uma observação para quem vai aplicar.',
      'Para um objeto: endereço IP ou subnet, FQDN, ou grupo com membros que já existem na localidade.',
      'Interfaces e objetos aparecem num autocomplete com o que foi importado. As interfaces any e virtual-wan-link estão sempre disponíveis.',
    ],
  },
  {
    quem: 'iSendIt',
    paragrafos: [
      'O pedido vira uma tarefa aberta e um bloco de CLI do FortiOS, sempre no mesmo formato: portas em maiúsculas, NAT só quando a ação é permitir, a descrição como comentário da regra.',
      'A empresa Pai recebe um e-mail com o script e os detalhes do pedido.',
    ],
  },
  {
    quem: 'Empresa Pai',
    paragrafos: [
      'Revise o script, copie e aplique no firewall. O iSendIt não se conecta ao FortiGate: quem aplica é sempre o seu time.',
      'Depois, atualize o status da tarefa: aberto, em andamento, concluído ou cancelado. A filha vê o status na lista de tarefas dela.',
    ],
  },
];

const PAPEIS = [
  {
    icon: UserRound,
    titulo: 'Para quem pede (empresa filha)',
    itens: [
      'Pede regras e objetos num formulário guiado.',
      'Escolhe interfaces e objetos reais, sem precisar saber os nomes de cor.',
      'Acompanha o status de cada pedido.',
      'Não paga nada e não precisa saber CLI.',
    ],
  },
  {
    icon: Building2,
    titulo: 'Para quem administra (empresa Pai)',
    itens: [
      'Importa o config de cada firewall (localidade).',
      'Recebe cada pedido por e-mail, com o script pronto.',
      'Copia, revisa e aplica no FortiGate.',
      'Atualiza o status e mantém o histórico das mudanças.',
    ],
  },
];

const IMPORTADO = [
  'Zonas (as interfaces que fazem parte de uma zona não viram interfaces separadas)',
  'Interfaces, com o alias',
  'Objetos firewall address: subnet, intervalo de IP, FQDN e MAC',
  'Grupos de objetos (firewall addrgrp) e seus membros',
];

const NAO_IMPORTADO = [
  'Serviços customizados e grupos de serviço (portas e serviços são digitados no pedido)',
  'Objetos IPv6 (address6 e addrgrp6)',
  'VDOMs: importe um arquivo por localidade',
];

export function ComoFuncionaPage() {
  usePageMeta({
    title: 'Como funciona',
    description:
      'Veja como o iSendIt transforma um pedido de regra ou objeto em script FortiOS: importação do config, pedido com autocomplete, script gerado e status.',
    path: '/como-funciona',
  });

  return (
    <>
      <Container className="py-14 sm:py-20">
        <div className="max-w-2xl space-y-4">
          <p className="text-sm font-semibold tracking-wide text-brand-text uppercase">Como funciona</p>
          <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
            Do config importado ao script aplicado
          </h1>
          <p className="text-lg text-muted-foreground">
            A empresa filha pede. O iSendIt gera o script. A empresa Pai revisa, aplica e atualiza o status.
          </p>
        </div>
      </Container>

      <Section id="passos" tone="muted" title="Os 4 passos">
        <ol className="grid gap-6">
          {PASSOS.map(({ icon: Icon, titulo }, i) => (
            <Reveal as="li" key={titulo} className="grid gap-4 rounded-xl border bg-card p-6 md:grid-cols-[14rem_1fr]">
              <div className="flex items-start gap-3">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-secondary text-secondary-foreground">
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <div>
                  <p className="font-code text-sm text-muted-foreground">Passo {i + 1}</p>
                  <h3 className="font-semibold">{titulo}</h3>
                  <p className="text-sm text-brand-text">{DETALHES[i].quem}</p>
                </div>
              </div>
              <div className="space-y-2 text-[15px] text-muted-foreground">
                {DETALHES[i].paragrafos.map((p) => (
                  <p key={p}>{p}</p>
                ))}
              </div>
            </Reveal>
          ))}
        </ol>
      </Section>

      <Section id="papeis" title="Cada lado faz a sua parte">
        <div className="grid gap-4 md:grid-cols-2">
          {PAPEIS.map(({ icon: Icon, titulo, itens }) => (
            <Reveal key={titulo} className="rounded-xl border bg-card p-6">
              <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold">
                <Icon className="size-5 text-brand-text" aria-hidden="true" />
                {titulo}
              </h3>
              <ul className="space-y-2.5 text-[15px]">
                {itens.map((t) => (
                  <li key={t} className="flex gap-3">
                    <Check className="mt-0.5 size-4 shrink-0 text-brand-text" aria-hidden="true" />
                    {t}
                  </li>
                ))}
              </ul>
            </Reveal>
          ))}
        </div>
      </Section>

      <Section
        id="importacao"
        tone="muted"
        title="O que é importado do FortiGate"
        description="A importação lê um arquivo de texto com a saída do console. Nada é instalado no firewall."
      >
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="grid content-start gap-4">
            <Reveal className="rounded-xl border bg-card p-6">
              <h3 className="mb-3 font-semibold">Importado</h3>
              <ul className="space-y-2.5 text-[15px]">
                {IMPORTADO.map((t) => (
                  <li key={t} className="flex gap-3">
                    <Check className="mt-0.5 size-4 shrink-0 text-brand-text" aria-hidden="true" />
                    {t}
                  </li>
                ))}
              </ul>
            </Reveal>
            <Reveal className="rounded-xl border bg-card p-6">
              <h3 className="mb-3 font-semibold">Ainda não importado</h3>
              <ul className="space-y-2.5 text-[15px] text-muted-foreground">
                {NAO_IMPORTADO.map((t) => (
                  <li key={t} className="flex gap-3">
                    <Minus className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    {t}
                  </li>
                ))}
              </ul>
            </Reveal>
          </div>
          <Reveal className="space-y-3">
            <h3 className="font-semibold">Comandos de exportação</h3>
            <p className="text-sm text-muted-foreground">
              Rode no CLI Console do FortiGate (ou por SSH) e salve toda a saída num arquivo .txt.
            </p>
            <ScriptPreview script={SCRIPT_EXPORTACAO} titulo="Console do FortiGate" />
          </Reveal>
        </div>
      </Section>

      <Section
        id="exemplo"
        title="Exemplo: o pedido e o script"
        description="Dados fictícios. O formato do script é o mesmo que o iSendIt gera hoje."
      >
        <div className="grid gap-6 lg:grid-cols-2">
          <Reveal className="space-y-3">
            <h3 className="font-semibold">Pedido de regra</h3>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 rounded-xl border bg-card p-5 text-sm">
              <dt className="text-muted-foreground">Localidade</dt>
              <dd>{EXEMPLO_REGRA.localidade}</dd>
              <dt className="text-muted-foreground">Interfaces</dt>
              <dd className="font-code">
                {EXEMPLO_REGRA.origem.interface} → {EXEMPLO_REGRA.destino.interface}
              </dd>
              <dt className="text-muted-foreground">Origem</dt>
              <dd className="font-code">{EXEMPLO_REGRA.origem.objetos.join(', ')}</dd>
              <dt className="text-muted-foreground">Destino</dt>
              <dd className="font-code">{EXEMPLO_REGRA.destino.objetos.join(', ')}</dd>
              <dt className="text-muted-foreground">Serviço</dt>
              <dd className="font-code">{EXEMPLO_REGRA.portas.join(', ')}</dd>
              <dt className="text-muted-foreground">Ação</dt>
              <dd>Permitir, com NAT</dd>
              <dt className="text-muted-foreground">Descrição</dt>
              <dd>{EXEMPLO_REGRA.descricao}</dd>
            </dl>
            <ScriptPreview script={SCRIPT_REGRA} titulo="Script gerado" />
          </Reveal>
          <Reveal className="space-y-3">
            <h3 className="font-semibold">Pedido de objeto IP</h3>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 rounded-xl border bg-card p-5 text-sm">
              <dt className="text-muted-foreground">Nome</dt>
              <dd className="font-code">SRV_ERP</dd>
              <dt className="text-muted-foreground">IP</dt>
              <dd className="font-code">10.20.0.15/32</dd>
              <dt className="text-muted-foreground">Descrição</dt>
              <dd>Servidor do ERP</dd>
            </dl>
            <ScriptPreview script={SCRIPT_OBJETO} titulo="Script gerado" />
          </Reveal>
        </div>
      </Section>

      <section aria-labelledby="cf-cta" className="pb-20">
        <Container>
          <div className="flex flex-col items-start justify-between gap-6 rounded-2xl border bg-muted/50 p-8 md:flex-row md:items-center">
            <div className="space-y-1">
              <h2 id="cf-cta" className="text-2xl font-semibold tracking-tight">
                Quer ver com o seu config?
              </h2>
              <p className="text-muted-foreground">Teste o Pro por {DIAS_TESTE_PRO} dias, sem cartão.</p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row">
              <CtaLink to={contatoCom('teste-pro')}>Testar o Pro por {DIAS_TESTE_PRO} dias</CtaLink>
              <CtaLink to="/precos" variant="secondary">
                Ver preços
              </CtaLink>
            </div>
          </div>
        </Container>
      </section>
    </>
  );
}
