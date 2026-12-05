// /precos page: billing period, comparison, calculator, page copy and FAQ.
// Keys: precos.periodo.*, precos.comparativo.*, precos.calculadora.*, precos.pagina.*, precos.faq.
export default {
  periodo: {
    rotulo: 'Billing period',
    mensal: 'Monthly',
    anual: 'Annual',
    mesesGratis: 'Annual: {n} months free',
  },
  comparativo: {
    regiao: 'Plan comparison',
    legenda: 'iSendIt plan comparison',
    recurso: 'Feature',
    aPartirDe: 'from ',
    incluido: 'Included',
    naoIncluido: 'Not included',
    grupos: {
      cobranca: 'Billing',
      uso: 'Usage',
      recursos: 'Features',
    },
    linhas: {
      firewallsIncluidos: 'Firewalls included',
      adicional: 'Extra firewall / month',
      precoEfetivo: 'Effective price per firewall / month',
      filhas: 'Clients and branches',
      usuariosPai: 'Provider users',
      tarefasPorMes: 'Tasks per month',
      historico: 'Task history',
      nucleo: 'Config import, requests and FortiOS script',
      avisos: 'Email notification and task status',
      aprovacao: 'Approval and audit export',
      marcaPai: 'Your logo and colors on client screens',
      ssoApi: 'SSO, API and support terms in the contract',
      selo: '"Made with iSendIt" on client screens',
    },
    ate: 'up to {n}',
    ilimitadas: 'Unlimited',
    ilimitados: 'Unlimited',
    comDominio: 'with custom domain',
    ouSobContrato: 'or under contract',
    sim: 'Yes',
    nao: 'No',
  },
  calculadora: {
    pergunta: 'How many firewalls do you manage?',
    ajuda: 'Each location with an imported FortiGate config counts as one firewall.',
    minimo: 'Enter at least 1 firewall.',
    maisBarato: { one: 'Cheapest plan for 1 firewall:', other: 'Cheapest plan for {n} firewalls:' },
    porMes: 'per month',
    porAno: 'per year',
    aPartirDe: 'from ',
    limiteGratis: 'Limited to 30 tasks per month and 1 user.',
    comAdicionais: {
      one: '{base} for the plan ({incluidos} firewalls) + {n} extra × {adicional}/mo{vezes12}.',
      other: '{base} for the plan ({incluidos} firewalls) + {n} extra × {adicional}/mo{vezes12}.',
    },
    vezes12: ' × 12',
    porFirewall: '{valor} per firewall {periodo}.',
  },
  pagina: {
    seo: {
      titulo: 'Pricing',
      descricao:
        'iSendIt plans are priced per managed firewall, with unlimited clients and branches. Free, Starter, Pro and Enterprise, billed monthly or annually with 2 months free.',
    },
    eyebrow: 'Pricing',
    titulo: 'Pay for the firewalls you manage',
    texto: 'Only the team that manages the firewall pays. Clients and branches are unlimited on every plan.',
    teste: 'Try Pro free for {dias} days, no credit card.',
    avisoUsd: 'Prices in US dollars. Taxes may apply.',
    calculadora: {
      titulo: 'What it costs you',
      descricao: 'Enter how many firewalls you manage to see the cheapest plan, extras included.',
    },
    comparativoTitulo: 'Full comparison',
    perguntasTitulo: 'Billing questions',
    falarEnterprise: 'Talk to us about Enterprise',
  },
  faq: [
    {
      pergunta: 'What counts as a firewall?',
      resposta:
        "Each location where the firewall team imports a FortiGate config. Clients, branches, users and requests don't count toward it.",
    },
    {
      pergunta: 'How does annual billing work?',
      resposta: "You pay for {meses} months and use it for 12: that's {gratis} months free.",
    },
    {
      pergunta: 'Can I manage more firewalls than my plan includes?',
      resposta:
        'Yes, on paid plans, with a monthly price per extra firewall ({adicionais}). The Free plan is limited to 1 firewall.',
    },
    {
      pergunta: 'Do clients and branches pay?',
      resposta:
        'No. Only the team that manages the firewall subscribes. Clients and branches are unlimited on every plan.',
    },
    {
      pergunta: 'How does the {dias}-day Pro trial work?',
      resposta:
        'No credit card needed: create your account under "Try Pro", confirm your e-mail and the trial starts right away. At the end, the account is paused (your data is kept) until you talk to us to subscribe. Nothing is charged automatically.',
    },
    {
      pergunta: 'Is Enterprise pricing fixed?',
      resposta:
        'The listed price is the starting point. Terms such as SSO, API and support terms set in the contract are agreed case by case.',
    },
  ],
};
