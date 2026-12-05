// Written for MSPs and network teams outside Brazil (tone: docs/marca.md, "Tom de voz em inglês").
export default {
  nav: {
    inicio: 'Home',
    comoFunciona: 'How it works',
    precos: 'Pricing',
    contato: 'Contact',
  },
  cabecalho: {
    navPrincipal: 'Main',
    navCelular: 'Main (mobile)',
    entrar: 'Log in',
    irParaApp: 'Go to the app',
    testarPro: 'Try Pro',
    abrirMenu: 'Open menu',
    menu: 'Menu',
    menuDescricao: '{nome} site navigation',
    pularConteudo: 'Skip to content',
  },
  rodape: {
    navegacao: 'Footer',
    produto: 'Product',
    contato: 'Contact',
    whatsapp: 'WhatsApp {telefone}',
  },

  passos: [
    {
      titulo: 'Import the config',
      texto: "The team that manages the firewall imports the config exported from each location's FortiGate.",
    },
    {
      titulo: 'The request comes in',
      texto: 'A rule or an object, built from interfaces and objects that exist on the firewall.',
    },
    {
      titulo: 'The script is generated',
      texto: 'iSendIt builds the FortiOS CLI and emails it to the firewall team.',
    },
    {
      titulo: 'Apply and update',
      texto: 'The firewall team reviews it, applies it and updates the status. The requester follows along.',
    },
  ],

  faqGeral: [
    {
      pergunta: 'What counts as a firewall?',
      resposta:
        'Each location where the firewall team imports a FortiGate config counts as one managed firewall. Your plan is based on that number.',
    },
    {
      pergunta: 'Do I need to install anything on the FortiGate?',
      resposta:
        'No. iSendIt never connects to your firewall. You export the config from the console, import the file into iSendIt, and your team applies the generated scripts the way it does today.',
    },
    {
      pergunta: 'Do clients and branches pay?',
      resposta:
        'No. Only the team that manages the firewall subscribes. The clients, branches or departments that send requests are unlimited and free on every plan.',
    },
    {
      pergunta: 'Does it work with other vendors?',
      resposta: 'Not today. Only FortiGate (FortiOS). The generated scripts are FortiOS CLI commands.',
    },
    {
      pergunta: 'How do I start the {dias}-day Pro trial?',
      resposta:
        'Click "Try Pro", enter your company name, your name and your work e-mail, then confirm the e-mail: your {dias}-day Pro trial starts right away, no credit card required.',
    },
  ],

  // Sample data (hero mockup and /como-funciona). Same script format as pt-BR; only names and comments change.
  exemplo: {
    regra: {
      localidade: 'HQ Chicago',
      nome: 'BRANCH-NYC-TO-ERP',
      objetoOrigem: 'NET_BRANCH_NYC',
      objetoDestino: 'SRV_ERP',
      descricao: 'NYC branch access to ERP',
    },
    objeto: { nome: 'SRV_ERP', descricao: 'ERP server' },
  },

  mockup: {
    rotulo: 'Example: a rule request and the generated script',
    pedidoDeRegra: 'Rule request',
    aberto: 'Open',
    localidade: 'Location',
    interfaces: 'Interfaces',
    para: 'to',
    origem: 'Source',
    destino: 'Destination',
    servico: 'Service',
    acao: 'Action',
    permitirComNat: 'Allow, with NAT',
    scriptFortios: 'FortiOS script',
    scriptGerado: 'Generated FortiOS script',
  },

  landing: {
    hero: {
      selo: 'For teams that run FortiGate',
      titulo: 'Firewall change requests that arrive with the script ready',
      texto:
        'Requesters pick interfaces and objects that exist on the FortiGate. The firewall team gets a standardized FortiOS CLI script, applies it and updates the status.',
      verComoFunciona: 'See how it works',
      semCartao: 'No credit card. Clients and branches never pay.',
    },
    problema: {
      eyebrow: 'The problem',
      titulo: "A firewall change shouldn't start as a chat message",
      descricao: 'Loose requests mean rework: missing details, extra typing and no record of what happened.',
      hoje: 'Today',
      comIsendit: 'With iSendIt',
      antes: [
        'Requests arrive by chat or email, each in a different shape.',
        'Back and forth to find the right interface and object names.',
        'CLI typed by hand, one rule at a time.',
        'Nobody knows what was requested, applied or canceled.',
      ],
      depois: [
        'Requests come in through a form, always with the same fields.',
        'Interfaces and objects picked from the imported firewall config.',
        'A FortiOS script in a consistent format, ready to review and paste.',
        'Every request becomes a task with a status and a history.',
      ],
    },
    comoFunciona: {
      eyebrow: 'How it works',
      titulo: 'From imported config to applied script, in 4 steps',
      verDetalhes: 'See each step in detail',
    },
    paraQuem: {
      eyebrow: "Who it's for",
      titulo: 'Built for the people who ask and the people who apply',
      publicos: [
        {
          titulo: 'MSPs and Fortinet partners',
          texto: 'For teams that manage firewalls for many clients.',
          ganhos: [
            'Client requests in a single queue, with who asked, when and for which location.',
            'Less back and forth: clients pick objects that already exist on the firewall.',
            'The same script format, no matter who on the team applies it.',
          ],
        },
        {
          titulo: 'In-house IT with branches',
          texto: 'For security teams that take requests from branches and departments.',
          ganhos: [
            'Branches and departments use the same form, no CLI knowledge needed.',
            'A record of what was requested and the status of every change.',
            'Fewer commands typed by hand every day.',
          ],
        },
      ],
    },
    recursos: {
      eyebrow: 'Features',
      titulo: 'What works today',
      emDesenvolvimento: 'In development',
    },
    filhas: {
      titulo: 'Unlimited clients and branches, on every plan',
      texto:
        'Only the team that manages the firewall pays. Invite as many clients, branches or departments as you need: each one gets its own access to submit and track requests, at no cost.',
    },
    precos: {
      eyebrow: 'Pricing',
      titulo: 'Priced per managed firewall',
      descricao:
        'Pick a plan by the number of firewalls you manage. Monthly prices shown; billed annually, you pay for 10 months.',
      comparar: 'Compare plans and estimate your cost',
    },
    perguntas: {
      eyebrow: 'FAQ',
      titulo: 'Before you start',
    },
    ctaFinal: {
      titulo: "Organize your clients' firewall requests",
      texto:
        'Try Pro free for {dias} days, no credit card. {nome} generates the script; you stay in control of what gets applied.',
    },
  },
};
