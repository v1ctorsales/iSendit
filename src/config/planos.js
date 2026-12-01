// Planos e recursos do iSendIt: fonte única para a landing, /precos e a calculadora.
// Cobrança da empresa Pai por firewall gerenciado (cada localidade com config importado).
// Empresas filhas são ilimitadas e gratuitas em todos os planos.
// Valores em reais (número). `null` em limites = ilimitado.

/** Anual = 10 mensalidades ("2 meses grátis"). */
export const MESES_PAGOS_NO_ANUAL = 10;

/** Dias do teste do Pro, sem cartão. Enquanto não há cadastro self-service, o CTA leva ao contato. */
export const DIAS_TESTE_PRO = 14;

/**
 * Oferta de fundadores: 30% de desconto vitalício para os 20 primeiros MSPs.
 * Desligada por padrão; com `ativo: true` aparece uma faixa na landing e em /precos.
 */
export const PROMO_FUNDADORES = {
  ativo: false,
  desconto: 0.3,
  vagas: 20,
  titulo: 'Oferta de fundadores',
  texto: '30% de desconto vitalício para os 20 primeiros MSPs que assinarem.',
};

export const PLANOS = [
  {
    id: 'gratis',
    nome: 'Grátis',
    resumo: 'Para conhecer o fluxo com um firewall.',
    mensal: 0,
    anual: null, // não tem cobrança anual
    aPartirDe: false,
    firewallsIncluidos: 1,
    adicionalMensal: null, // não permite firewall adicional
    usuariosPai: 1,
    tarefasPorMes: 30,
    historico: '30 dias',
    seloFeitoComIsendit: true,
    recomendado: false,
    cta: { label: 'Fale com a gente', interesse: 'duvida' },
  },
  {
    id: 'starter',
    nome: 'Starter',
    resumo: 'Para quem gerencia poucos firewalls.',
    mensal: 149,
    anual: 1490,
    aPartirDe: false,
    firewallsIncluidos: 5,
    adicionalMensal: 35,
    usuariosPai: 3,
    tarefasPorMes: null,
    historico: '1 ano',
    seloFeitoComIsendit: true,
    recomendado: false,
    cta: { label: 'Fale com a gente', interesse: 'duvida' },
  },
  {
    id: 'pro',
    nome: 'Pro',
    resumo: 'Para MSPs e integradores com vários clientes.',
    mensal: 449,
    anual: 4490,
    aPartirDe: false,
    firewallsIncluidos: 20,
    adicionalMensal: 25,
    usuariosPai: null,
    tarefasPorMes: null,
    historico: 'Ilimitado',
    seloFeitoComIsendit: false,
    recomendado: true,
    cta: { label: `Testar o Pro por ${DIAS_TESTE_PRO} dias`, interesse: 'teste-pro' },
  },
  {
    id: 'enterprise',
    nome: 'Enterprise',
    resumo: 'Para operações grandes, com condições sob contrato.',
    mensal: 1490,
    anual: 14900,
    aPartirDe: true,
    firewallsIncluidos: 75,
    adicionalMensal: 18,
    usuariosPai: null,
    tarefasPorMes: null,
    historico: 'Ilimitado',
    seloFeitoComIsendit: false,
    recomendado: false,
    cta: { label: 'Fale com a gente', interesse: 'enterprise' },
  },
];

export const PLANO_RECOMENDADO = PLANOS.find((p) => p.recomendado);

/** Preço do período: 'mensal' | 'anual'. Grátis no anual continua 0. */
export function precoDoPeriodo(plano, periodo) {
  if (periodo === 'anual') return plano.anual ?? plano.mensal;
  return plano.mensal;
}

/** Preço por firewall no período (mensal: por mês; anual: por ano). null no Grátis. */
export function precoPorFirewall(plano, periodo) {
  const preco = precoDoPeriodo(plano, periodo);
  if (!preco) return null;
  return preco / plano.firewallsIncluidos;
}

/**
 * Custo de um plano para N firewalls no período, com adicionais.
 * Adicionais são cobrados por mês (no anual: × 12). Devolve null se o plano não comporta N.
 */
export function custoParaFirewalls(plano, n, periodo = 'mensal') {
  const extras = Math.max(0, n - plano.firewallsIncluidos);
  if (extras > 0 && plano.adicionalMensal === null) return null;
  const base = precoDoPeriodo(plano, periodo);
  const adicionais = extras * (plano.adicionalMensal ?? 0) * (periodo === 'anual' ? 12 : 1);
  return { plano, extras, base, adicionais, total: base + adicionais };
}

/** Plano mais barato para N firewalls (empate: o de mais recursos). */
export function melhorPlanoPara(n, periodo = 'mensal') {
  const opcoes = PLANOS.map((p) => custoParaFirewalls(p, n, periodo)).filter(Boolean);
  return opcoes.reduce((melhor, atual) => (atual.total <= melhor.total ? atual : melhor));
}

/** Formata reais: 'R$ 1.490' (sem centavos se inteiro) ou 'R$ 29,80'. */
export function formatarReais(valor) {
  const inteiro = Number.isInteger(valor);
  return valor.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: inteiro ? 0 : 2,
    maximumFractionDigits: 2,
  });
}

// ---------------------------------------------------------------------------
// Recursos do produto. `status`: 'disponivel' | 'em_breve'.
// ---------------------------------------------------------------------------
export const RECURSOS = [
  {
    id: 'importacao',
    titulo: 'Importação do config',
    texto: 'Interfaces, zonas, objetos e grupos lidos do config exportado do FortiGate, por localidade.',
    status: 'disponivel',
  },
  {
    id: 'pedidos',
    titulo: 'Pedidos de regra e de objeto',
    texto: 'Regras de firewall e objetos IP, FQDN e grupo, num formulário só.',
    status: 'disponivel',
  },
  {
    id: 'autocomplete',
    titulo: 'Autocomplete com os objetos reais',
    texto: 'Quem pede escolhe interfaces e objetos que existem no firewall, sem adivinhar nomes.',
    status: 'disponivel',
  },
  {
    id: 'script',
    titulo: 'Script FortiOS gerado',
    texto: 'Cada pedido vira um bloco de CLI padronizado, pronto para revisar e colar.',
    status: 'disponivel',
  },
  {
    id: 'email',
    titulo: 'Aviso por e-mail',
    texto: 'A empresa Pai recebe o pedido com o script assim que ele é enviado.',
    status: 'disponivel',
  },
  {
    id: 'status',
    titulo: 'Status da tarefa',
    texto: 'Aberto, em andamento, concluído ou cancelado, visível para quem pediu.',
    status: 'disponivel',
  },
  {
    id: 'historico',
    titulo: 'Histórico de tarefas',
    texto: 'Os pedidos ficam registrados, com data, localidade e quem pediu.',
    status: 'disponivel',
  },
  {
    id: 'filhas',
    titulo: 'Empresas filhas ilimitadas',
    texto: 'Convide todos os clientes, filiais ou áreas sem custo adicional.',
    status: 'disponivel',
  },
  {
    id: 'responsivo',
    titulo: 'Funciona no celular, com tema escuro',
    texto: 'Interface responsiva, com tema claro e escuro.',
    status: 'disponivel',
  },
  { id: 'usuarios', titulo: 'Vários usuários por empresa', status: 'em_breve' },
  { id: 'aprovacao', titulo: 'Aprovação antes de aplicar', status: 'em_breve' },
  { id: 'auditoria', titulo: 'Exportação de auditoria (CSV/PDF)', status: 'em_breve' },
  { id: 'marca-pai', titulo: 'Logo e cores da Pai na tela da filha', status: 'em_breve' },
  { id: 'dominio', titulo: 'Domínio próprio', status: 'em_breve' },
  { id: 'sso', titulo: 'SSO', status: 'em_breve' },
  { id: 'api', titulo: 'API', status: 'em_breve' },
  { id: 'self-service', titulo: 'Cadastro e teste self-service', status: 'em_breve' },
];

export const RECURSOS_DISPONIVEIS = RECURSOS.filter((r) => r.status === 'disponivel');
export const RECURSOS_EM_BREVE = RECURSOS.filter((r) => r.status === 'em_breve');

// ---------------------------------------------------------------------------
// Tabela comparativa. Cada célula: string | true | false | { emBreve: true, texto? }.
// A ordem dos valores segue PLANOS (gratis, starter, pro, enterprise).
// ---------------------------------------------------------------------------
const ilimitado = (v, rotulo) => (v === null ? rotulo : String(v));
const EM_BREVE = { emBreve: true };

export const COMPARATIVO = [
  {
    grupo: 'Cobrança',
    linhas: [
      {
        rotulo: 'Firewalls incluídos',
        valores: PLANOS.map((p) => (p.firewallsIncluidos === 1 ? '1' : `até ${p.firewallsIncluidos}`)),
      },
      {
        rotulo: 'Firewall adicional / mês',
        valores: PLANOS.map((p) => (p.adicionalMensal === null ? false : formatarReais(p.adicionalMensal))),
      },
      {
        rotulo: 'Preço efetivo por firewall / mês',
        valores: PLANOS.map((p) => (p.mensal ? formatarReais(p.mensal / p.firewallsIncluidos) : false)),
      },
      { rotulo: 'Empresas filhas', valores: PLANOS.map(() => 'Ilimitadas') },
    ],
  },
  {
    grupo: 'Uso',
    linhas: [
      { rotulo: 'Usuários da Pai', valores: PLANOS.map((p) => ilimitado(p.usuariosPai, 'Ilimitados')) },
      { rotulo: 'Tarefas por mês', valores: PLANOS.map((p) => ilimitado(p.tarefasPorMes, 'Ilimitadas')) },
      { rotulo: 'Histórico de tarefas', valores: PLANOS.map((p) => p.historico) },
    ],
  },
  {
    grupo: 'Recursos',
    linhas: [
      { rotulo: 'Importação do config, pedidos e script FortiOS', valores: PLANOS.map(() => true) },
      { rotulo: 'Aviso por e-mail e status da tarefa', valores: PLANOS.map(() => true) },
      { rotulo: 'Aprovação e exportação de auditoria', valores: [false, false, EM_BREVE, EM_BREVE] },
      {
        rotulo: 'Logo e cores da Pai na tela da filha',
        valores: [false, false, EM_BREVE, { emBreve: true, texto: 'com domínio próprio' }],
      },
      {
        rotulo: 'SSO, API e suporte com prazo em contrato',
        valores: [false, false, false, { emBreve: true, texto: 'ou sob contrato' }],
      },
      {
        rotulo: '"Feito com iSendIt" na tela da filha',
        valores: PLANOS.map((p) => (p.seloFeitoComIsendit ? 'Sim' : 'Não')),
      },
    ],
  },
];
