// Planos, recursos, cards de preço, calculadora, comparativo e a página /precos.
// Os números ficam em src/config/planos.js; aqui só o texto.
export default {
  planos: {
    gratis: { nome: 'Grátis', resumo: 'Para conhecer o fluxo com um firewall.' },
    starter: { nome: 'Starter', resumo: 'Para quem gerencia poucos firewalls.' },
    pro: { nome: 'Pro', resumo: 'Para MSPs e integradores com vários clientes.' },
    enterprise: { nome: 'Enterprise', resumo: 'Para operações grandes, com condições sob contrato.' },
  },
  historico: {
    dias30: '30 dias',
    ano1: '1 ano',
    ilimitado: 'Ilimitado',
  },
  recursos: {
    importacao: {
      titulo: 'Importação do config',
      texto: 'Interfaces, zonas, objetos e grupos lidos do config exportado do FortiGate, por localidade.',
    },
    pedidos: {
      titulo: 'Pedidos de regra e de objeto',
      texto: 'Regras de firewall e objetos IP, FQDN e grupo, num formulário só.',
    },
    autocomplete: {
      titulo: 'Autocomplete com os objetos reais',
      texto: 'Quem pede escolhe interfaces e objetos que existem no firewall, sem adivinhar nomes.',
    },
    script: {
      titulo: 'Script FortiOS gerado',
      texto: 'Cada pedido vira um bloco de CLI padronizado, pronto para revisar e colar.',
    },
    email: {
      titulo: 'Aviso por e-mail',
      texto: 'A administradora recebe o pedido com o script assim que ele é enviado.',
    },
    status: {
      titulo: 'Status da tarefa',
      texto: 'Aberto, em andamento, aguardando cliente, concluído ou cancelado, visível para quem pediu.',
    },
    historico: {
      titulo: 'Histórico de tarefas',
      texto: 'Os pedidos ficam registrados, com data, localidade e quem pediu.',
    },
    filhas: {
      titulo: 'Clientes ilimitados',
      texto: 'Convide todos os clientes, filiais ou áreas sem custo adicional.',
    },
    responsivo: {
      titulo: 'Funciona no celular, com tema escuro',
      texto: 'Interface responsiva, com tema claro e escuro.',
    },
    usuarios: {
      titulo: 'Vários usuários por empresa',
      texto: 'Cada pessoa entra com o próprio e-mail, como Admin ou Analista, e assina as mensagens dos chamados.',
    },
    aprovacao: { titulo: 'Aprovação antes de aplicar' },
    auditoria: { titulo: 'Exportação de auditoria (CSV/PDF)' },
    marcaPai: { titulo: 'Logo e cores da administradora na tela do cliente' },
    dominio: { titulo: 'Domínio próprio' },
    sso: { titulo: 'SSO' },
    api: { titulo: 'API' },
    selfService: {
      titulo: 'Cadastro e teste self-service',
      texto: 'Crie a conta da administradora pelo site e teste o Pro sem falar com ninguém.',
    },
  },
  promo: {
    titulo: 'Oferta de fundadores',
    texto: '{desconto}% de desconto vitalício para os {vagas} primeiros MSPs que assinarem.',
  },

  card: {
    recomendado: 'Recomendado',
    aPartirDe: 'a partir de',
    porMes: '/mês',
    porAno: '/ano',
    semCartao: 'Sem cartão',
    porFirewall: '{valor} por firewall{sufixo}',
    mensalidades: '{n} mensalidades',
    firewalls: { one: '1 firewall', other: 'Até {n} firewalls' },
    filhasIlimitadas: 'Clientes ilimitados',
    usuarios: { one: '{n} usuário da administradora', other: '{n} usuários da administradora' },
    usuariosIlimitados: 'Usuários ilimitados',
    tarefas: '{n} tarefas por mês',
    tarefasIlimitadas: 'Tarefas ilimitadas',
    historico: 'Histórico: {valor}',
    adicional: 'Firewall adicional: {valor}/mês',
    compacto: '{firewalls} · clientes ilimitados',
    emBreve: {
      pro: ['Aprovação e exportação de auditoria', 'Logo e cores da administradora na tela do cliente'],
      enterprise: ['Aprovação e exportação de auditoria', 'Logo, cores e domínio próprio', 'SSO e API'],
    },
  },
};
