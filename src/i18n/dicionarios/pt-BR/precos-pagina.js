// Página /precos (vai no chunk da página): período, comparativo, calculadora, textos da página e FAQ.
// Chaves: precos.periodo.*, precos.comparativo.*, precos.calculadora.*, precos.pagina.*, precos.faq.
export default {
  periodo: {
    rotulo: 'Período de cobrança',
    mensal: 'Mensal',
    anual: 'Anual',
    mesesGratis: 'Anual: {n} meses grátis',
  },
  comparativo: {
    regiao: 'Comparativo dos planos',
    legenda: 'Comparativo dos planos do iSendIt',
    recurso: 'Recurso',
    aPartirDe: 'a partir de ',
    incluido: 'Incluído',
    naoIncluido: 'Não incluído',
    grupos: {
      cobranca: 'Cobrança',
      uso: 'Uso',
      recursos: 'Recursos',
    },
    linhas: {
      firewallsIncluidos: 'Firewalls incluídos',
      adicional: 'Firewall adicional / mês',
      precoEfetivo: 'Preço efetivo por firewall / mês',
      filhas: 'Clientes',
      usuariosPai: 'Usuários da administradora',
      tarefasPorMes: 'Tarefas por mês',
      historico: 'Histórico de tarefas',
      nucleo: 'Importação do config, pedidos e script FortiOS',
      avisos: 'Aviso por e-mail e status da tarefa',
      aprovacao: 'Aprovação e exportação de auditoria',
      marcaPai: 'Logo e cores da administradora na tela do cliente',
      ssoApi: 'SSO, API e suporte com prazo em contrato',
      selo: '"Feito com iSendIt" na tela do cliente',
    },
    ate: 'até {n}',
    ilimitadas: 'Ilimitadas',
    ilimitados: 'Ilimitados',
    comDominio: 'com domínio próprio',
    ouSobContrato: 'ou sob contrato',
    sim: 'Sim',
    nao: 'Não',
  },
  calculadora: {
    pergunta: 'Quantos firewalls você gerencia?',
    ajuda: 'Cada localidade com config do FortiGate importado conta como um firewall.',
    minimo: 'Informe pelo menos 1 firewall.',
    maisBarato: { one: 'Plano mais barato para 1 firewall:', other: 'Plano mais barato para {n} firewalls:' },
    porMes: 'por mês',
    porAno: 'por ano',
    aPartirDe: 'a partir de ',
    limiteGratis: 'Limite de 30 tarefas por mês e 1 usuário.',
    comAdicionais: {
      one: '{base} do plano ({incluidos} firewalls) + {n} adicional × {adicional}/mês{vezes12}.',
      other: '{base} do plano ({incluidos} firewalls) + {n} adicionais × {adicional}/mês{vezes12}.',
    },
    vezes12: ' × 12',
    porFirewall: '{valor} por firewall {periodo}.',
  },
  pagina: {
    seo: {
      titulo: 'Preços',
      descricao:
        'Planos do iSendIt cobrados por firewall gerenciado, com clientes ilimitados. Grátis, Starter, Pro e Enterprise, no mensal ou anual com 2 meses grátis.',
    },
    eyebrow: 'Preços',
    titulo: 'Pague pelos firewalls que você gerencia',
    texto: 'Só a administradora paga. Clientes são ilimitados em todos os planos.',
    teste: 'Teste o Pro por {dias} dias, sem cartão.',
    // Só aparece com preços em dólar (fora do Brasil, mesmo com o site em português).
    avisoUsd: 'Preços em dólares americanos. Podem incidir impostos.',
    calculadora: {
      titulo: 'Quanto fica para você',
      descricao: 'Informe quantos firewalls você gerencia e veja o plano mais barato, já com os adicionais.',
    },
    comparativoTitulo: 'Comparativo completo',
    perguntasTitulo: 'Perguntas sobre cobrança',
    falarEnterprise: 'Falar sobre o Enterprise',
  },
  faq: [
    {
      pergunta: 'O que conta como firewall?',
      resposta:
        'Cada localidade em que a administradora importa o config de um FortiGate. Clientes, usuários e pedidos não entram nessa conta.',
    },
    {
      pergunta: 'Como funciona o plano anual?',
      resposta: 'Você paga {meses} mensalidades e usa por 12 meses: são {gratis} meses grátis.',
    },
    {
      pergunta: 'Posso gerenciar mais firewalls do que o plano inclui?',
      resposta:
        'Sim, nos planos pagos, com valor por firewall adicional por mês ({adicionais}). O plano Grátis é limitado a 1 firewall.',
    },
    {
      pergunta: 'Os clientes pagam?',
      resposta: 'Não. Só a administradora assina. Clientes são ilimitados em todos os planos.',
    },
    {
      pergunta: 'Como funciona o teste de {dias} dias do Pro?',
      resposta:
        'É sem cartão: crie a conta em "Testar o Pro", confirme o e-mail e o teste começa na hora. No fim, a conta é desativada (os dados ficam guardados) até você falar com a gente para assinar. Nada é cobrado automaticamente.',
    },
    {
      pergunta: 'O Enterprise tem preço fechado?',
      resposta:
        'O valor da tabela é o ponto de partida. Condições como SSO, API e suporte com prazo definido em contrato são combinadas caso a caso.',
    },
  ],
};
