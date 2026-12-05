// Planos e recursos do iSendIt: fonte única para a landing, /precos e a calculadora.
// Cobrança da empresa Pai por firewall gerenciado (cada localidade com config importado).
// Empresas filhas são ilimitadas e gratuitas em todos os planos.
// Aqui ficam só números, ids, limites e chaves de texto: os textos estão nos dicionários
// (src/i18n/dicionarios/<idioma>/precos.js). `null` em limites = ilimitado.

/** Moedas: BRL para quem está no Brasil, USD para o resto (decidido pela região, não pelo idioma). */
export const MOEDAS = ['BRL', 'USD'];

/** Anual = 10 mensalidades ("2 meses grátis"). */
export const MESES_PAGOS_NO_ANUAL = 10;

/**
 * Dias do teste do Pro, sem cartão. O CTA do teste leva ao cadastro (/cadastro, migration 013); o servidor tem a
 * própria constante (`DIAS_TESTE` em server/conta.js) e um teste confere que as duas são iguais.
 */
export const DIAS_TESTE_PRO = 14;

/**
 * Oferta de fundadores: 30% de desconto vitalício para os 20 primeiros MSPs (nas duas moedas).
 * Desligada por padrão; com `ativo: true` aparece uma faixa na landing e em /precos.
 * Textos: `precos.promo.*`.
 */
export const PROMO_FUNDADORES = {
  ativo: false,
  desconto: 0.3,
  vagas: 20,
};

/**
 * `historico`: chave de `precos.historico.*`. `cta`: chave de `precos.cta.*` + interesse do contato.
 * Nome e resumo: `precos.planos.<id>.nome` / `.resumo`.
 */
export const PLANOS = [
  {
    id: 'gratis',
    precos: {
      BRL: { mensal: 0, anual: null, adicionalMensal: null }, // sem cobrança anual nem firewall adicional
      USD: { mensal: 0, anual: null, adicionalMensal: null },
    },
    aPartirDe: false,
    firewallsIncluidos: 1,
    usuariosPai: 1,
    tarefasPorMes: 30,
    historico: 'dias30',
    seloFeitoComIsendit: true,
    recomendado: false,
    cta: { chave: 'faleConosco', interesse: 'duvida' },
  },
  {
    id: 'starter',
    precos: {
      BRL: { mensal: 149, anual: 1490, adicionalMensal: 35 },
      USD: { mensal: 69, anual: 690, adicionalMensal: 15 },
    },
    aPartirDe: false,
    firewallsIncluidos: 5,
    usuariosPai: 3,
    tarefasPorMes: null,
    historico: 'ano1',
    seloFeitoComIsendit: true,
    recomendado: false,
    cta: { chave: 'faleConosco', interesse: 'duvida' },
  },
  {
    id: 'pro',
    precos: {
      BRL: { mensal: 449, anual: 4490, adicionalMensal: 25 },
      USD: { mensal: 199, anual: 1990, adicionalMensal: 10 },
    },
    aPartirDe: false,
    firewallsIncluidos: 20,
    usuariosPai: null,
    tarefasPorMes: null,
    historico: 'ilimitado',
    seloFeitoComIsendit: false,
    recomendado: true,
    // `to`: o teste começa pelo cadastro (o interesse do contato continua para links antigos).
    cta: { chave: 'testarPro', interesse: 'teste-pro', to: '/cadastro' },
  },
  {
    id: 'enterprise',
    precos: {
      BRL: { mensal: 1490, anual: 14900, adicionalMensal: 18 },
      USD: { mensal: 599, anual: 5990, adicionalMensal: 8 },
    },
    aPartirDe: true,
    firewallsIncluidos: 75,
    usuariosPai: null,
    tarefasPorMes: null,
    historico: 'ilimitado',
    seloFeitoComIsendit: false,
    recomendado: false,
    cta: { chave: 'faleConosco', interesse: 'enterprise' },
  },
];

export const PLANO_RECOMENDADO = PLANOS.find((p) => p.recomendado);

/** Preços do plano na moeda: `{ mensal, anual, adicionalMensal }`. */
export function precosDe(plano, moeda) {
  const precos = plano.precos[moeda];
  if (!precos) throw new Error(`Moeda sem preço: ${moeda}`);
  return precos;
}

/** O plano tem cobrança anual nessa moeda? (O Grátis não tem.) */
export const temAnual = (plano, moeda) => precosDe(plano, moeda).anual !== null;

/** Preço do período: 'mensal' | 'anual'. Grátis no anual continua 0. */
export function precoDoPeriodo(plano, periodo, moeda) {
  const { mensal, anual } = precosDe(plano, moeda);
  if (periodo === 'anual') return anual ?? mensal;
  return mensal;
}

/** Preço por firewall no período (mensal: por mês; anual: por ano). null no Grátis. */
export function precoPorFirewall(plano, periodo, moeda) {
  const preco = precoDoPeriodo(plano, periodo, moeda);
  if (!preco) return null;
  return preco / plano.firewallsIncluidos;
}

/**
 * Custo de um plano para N firewalls no período, com adicionais.
 * Adicionais são cobrados por mês (no anual: × 12). Devolve null se o plano não comporta N.
 */
export function custoParaFirewalls(plano, n, periodo = 'mensal', moeda = 'BRL') {
  const { adicionalMensal } = precosDe(plano, moeda);
  const extras = Math.max(0, n - plano.firewallsIncluidos);
  if (extras > 0 && adicionalMensal === null) return null;
  const base = precoDoPeriodo(plano, periodo, moeda);
  const adicionais = extras * (adicionalMensal ?? 0) * (periodo === 'anual' ? 12 : 1);
  return { plano, extras, base, adicionais, total: base + adicionais };
}

/** Plano mais barato para N firewalls (empate: o de mais recursos, o último da lista). */
export function melhorPlanoPara(n, periodo = 'mensal', moeda = 'BRL') {
  const opcoes = PLANOS.map((p) => custoParaFirewalls(p, n, periodo, moeda)).filter(Boolean);
  return opcoes.reduce((melhor, atual) => (atual.total <= melhor.total ? atual : melhor));
}

/**
 * Formata dinheiro: sem centavos se inteiro ('$199', 'R$ 1.490'), com 2 casas se não ('$13.80', 'R$ 29,80').
 * `locale` é o do idioma ativo ('pt-BR' | 'en-US'); a moeda vem da região.
 */
export function formatarMoeda(valor, moeda, locale) {
  const inteiro = Number.isInteger(valor);
  return valor.toLocaleString(locale, {
    style: 'currency',
    currency: moeda,
    minimumFractionDigits: inteiro ? 0 : 2,
    maximumFractionDigits: 2,
  });
}

// ---------------------------------------------------------------------------
// Recursos do produto. `status`: 'disponivel' | 'em_breve'.
// Textos: `precos.recursos.<id>.titulo` e `.texto` (só os disponíveis têm texto).
// ---------------------------------------------------------------------------
export const RECURSOS = [
  { id: 'importacao', status: 'disponivel' },
  { id: 'pedidos', status: 'disponivel' },
  { id: 'autocomplete', status: 'disponivel' },
  { id: 'script', status: 'disponivel' },
  { id: 'email', status: 'disponivel' },
  { id: 'status', status: 'disponivel' },
  { id: 'historico', status: 'disponivel' },
  { id: 'filhas', status: 'disponivel' },
  { id: 'responsivo', status: 'disponivel' },
  // Desde a migration 012. Os limites `usuariosPai` dos planos ainda não são aplicados.
  { id: 'usuarios', status: 'disponivel' },
  { id: 'aprovacao', status: 'em_breve' },
  { id: 'auditoria', status: 'em_breve' },
  { id: 'marcaPai', status: 'em_breve' },
  { id: 'dominio', status: 'em_breve' },
  { id: 'sso', status: 'em_breve' },
  { id: 'api', status: 'em_breve' },
  // Desde a migration 013 (/cadastro).
  { id: 'selfService', status: 'disponivel' },
];

export const RECURSOS_DISPONIVEIS = RECURSOS.filter((r) => r.status === 'disponivel');
export const RECURSOS_EM_BREVE = RECURSOS.filter((r) => r.status === 'em_breve');

// ---------------------------------------------------------------------------
// Tabela comparativa. Cada célula: string | true | false | { emBreve: true, texto? }.
// A ordem dos valores segue PLANOS (gratis, starter, pro, enterprise).
// ---------------------------------------------------------------------------

/**
 * Monta o comparativo no idioma e na moeda ativos.
 * `t` e `formatarMoeda(valor, moeda)` vêm do useI18n().
 */
export function montarComparativo({ moeda, t, formatarMoeda: fmt }) {
  const c = (chave, vars) => t(`precos.comparativo.${chave}`, vars);
  const ilimitado = (v, chave) => (v === null ? c(chave) : String(v));
  const EM_BREVE = { emBreve: true };

  return [
    {
      grupo: c('grupos.cobranca'),
      linhas: [
        {
          rotulo: c('linhas.firewallsIncluidos'),
          valores: PLANOS.map((p) => (p.firewallsIncluidos === 1 ? '1' : c('ate', { n: p.firewallsIncluidos }))),
        },
        {
          rotulo: c('linhas.adicional'),
          valores: PLANOS.map((p) => {
            const { adicionalMensal } = precosDe(p, moeda);
            return adicionalMensal === null ? false : fmt(adicionalMensal, moeda);
          }),
        },
        {
          rotulo: c('linhas.precoEfetivo'),
          valores: PLANOS.map((p) => {
            const { mensal } = precosDe(p, moeda);
            return mensal ? fmt(mensal / p.firewallsIncluidos, moeda) : false;
          }),
        },
        { rotulo: c('linhas.filhas'), valores: PLANOS.map(() => c('ilimitadas')) },
      ],
    },
    {
      grupo: c('grupos.uso'),
      linhas: [
        { rotulo: c('linhas.usuariosPai'), valores: PLANOS.map((p) => ilimitado(p.usuariosPai, 'ilimitados')) },
        { rotulo: c('linhas.tarefasPorMes'), valores: PLANOS.map((p) => ilimitado(p.tarefasPorMes, 'ilimitadas')) },
        { rotulo: c('linhas.historico'), valores: PLANOS.map((p) => t(`precos.historico.${p.historico}`)) },
      ],
    },
    {
      grupo: c('grupos.recursos'),
      linhas: [
        { rotulo: c('linhas.nucleo'), valores: PLANOS.map(() => true) },
        { rotulo: c('linhas.avisos'), valores: PLANOS.map(() => true) },
        { rotulo: c('linhas.aprovacao'), valores: [false, false, EM_BREVE, EM_BREVE] },
        {
          rotulo: c('linhas.marcaPai'),
          valores: [false, false, EM_BREVE, { emBreve: true, texto: c('comDominio') }],
        },
        {
          rotulo: c('linhas.ssoApi'),
          valores: [false, false, false, { emBreve: true, texto: c('ouSobContrato') }],
        },
        {
          rotulo: c('linhas.selo'),
          valores: PLANOS.map((p) => (p.seloFeitoComIsendit ? c('sim') : c('nao'))),
        },
      ],
    },
  ];
}
