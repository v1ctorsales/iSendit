export default {
  planos: {
    gratis: { nome: 'Free', resumo: 'To try the workflow with one firewall.' },
    starter: { nome: 'Starter', resumo: 'For teams managing a few firewalls.' },
    pro: { nome: 'Pro', resumo: 'For MSPs and integrators with many clients.' },
    enterprise: { nome: 'Enterprise', resumo: 'For large operations, with contract terms.' },
  },
  historico: {
    dias30: '30 days',
    ano1: '1 year',
    ilimitado: 'Unlimited',
  },
  recursos: {
    importacao: {
      titulo: 'Config import',
      texto: 'Interfaces, zones, objects and groups read from the config exported from the FortiGate, per location.',
    },
    pedidos: {
      titulo: 'Rule and object requests',
      texto: 'Firewall policies and IP, FQDN and group objects, in a single form.',
    },
    autocomplete: {
      titulo: 'Autocomplete with real objects',
      texto: 'Requesters pick interfaces and objects that exist on the firewall, no guessing names.',
    },
    script: {
      titulo: 'Generated FortiOS script',
      texto: 'Every request becomes a standardized CLI block, ready to review and paste.',
    },
    email: {
      titulo: 'Email notification',
      texto: "The firewall team gets the request and its script as soon as it's submitted.",
    },
    status: {
      titulo: 'Task status',
      texto: 'Open, in progress, waiting on client, done or canceled, visible to the requester.',
    },
    historico: {
      titulo: 'Task history',
      texto: 'Requests stay on record, with date, location and requester.',
    },
    filhas: {
      titulo: 'Unlimited clients and branches',
      texto: 'Invite every client, branch or department at no extra cost.',
    },
    responsivo: {
      titulo: 'Works on mobile, with dark mode',
      texto: 'Responsive interface, with light and dark themes.',
    },
    usuarios: {
      titulo: 'Multiple users per company',
      texto: 'Each person signs in with their own email, as Admin or Analyst, and signs their task messages.',
    },
    aprovacao: { titulo: 'Approval before applying' },
    auditoria: { titulo: 'Audit export (CSV/PDF)' },
    marcaPai: { titulo: 'Your logo and colors on client screens' },
    dominio: { titulo: 'Custom domain' },
    sso: { titulo: 'SSO' },
    api: { titulo: 'API' },
    selfService: {
      titulo: 'Self-service sign-up and trial',
      texto: 'Create your provider account on the website and try Pro without talking to anyone.',
    },
  },
  promo: {
    titulo: 'Founders offer',
    texto: '{desconto}% off for life for the first {vagas} MSPs that subscribe.',
  },

  card: {
    recomendado: 'Recommended',
    aPartirDe: 'from',
    porMes: '/mo',
    porAno: '/yr',
    semCartao: 'No credit card',
    porFirewall: '{valor} per firewall{sufixo}',
    mensalidades: 'billed as {n} months',
    firewalls: { one: '1 firewall', other: 'Up to {n} firewalls' },
    filhasIlimitadas: 'Unlimited clients and branches',
    usuarios: { one: '{n} provider user', other: '{n} provider users' },
    usuariosIlimitados: 'Unlimited team users',
    tarefas: '{n} tasks per month',
    tarefasIlimitadas: 'Unlimited tasks',
    historico: 'History: {valor}',
    adicional: 'Extra firewall: {valor}/mo',
    compacto: '{firewalls} · unlimited clients',
    emBreve: {
      pro: ['Approval and audit export', 'Your logo and colors on client screens'],
      enterprise: ['Approval and audit export', 'Logo, colors and custom domain', 'SSO and API'],
    },
  },
};
