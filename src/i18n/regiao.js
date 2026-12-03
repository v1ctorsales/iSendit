// Região (decide a moeda) e idioma (decide o texto) do visitante. Ordem em docs/i18n.md.
//   região: ?regiao= na URL > resposta salva da API (7 dias) > palpite pelo fuso e pelos idiomas do navegador
//   idioma: escolha manual (localStorage) > padrão da região (br → pt-BR, intl → en)
// Todo acesso ao storage é protegido: em modo privado ele pode lançar.

export const CHAVE_REGIAO = 'isendit:regiao'; // localStorage: { regiao, pais, em }
export const CHAVE_IDIOMA = 'isendit:idioma'; // localStorage: escolha manual
const CHAVE_REGIAO_TESTE = 'isendit:regiao-teste'; // sessionStorage: ?regiao=br|intl
const CHAVE_CONSULTADA = 'isendit:regiao-consultada'; // sessionStorage: a API já respondeu nesta sessão

const VALIDADE_MS = 7 * 24 * 60 * 60 * 1000;
const REGIOES = ['br', 'intl'];

/** Fusos do Brasil (IANA). Sem fonte de rede: é o palpite imediato. */
const FUSOS_BR = new Set(
  [
    'Sao_Paulo',
    'Fortaleza',
    'Recife',
    'Bahia',
    'Belem',
    'Maceio',
    'Araguaina',
    'Santarem',
    'Manaus',
    'Cuiaba',
    'Campo_Grande',
    'Porto_Velho',
    'Boa_Vista',
    'Rio_Branco',
    'Eirunepe',
    'Noronha',
  ].map((cidade) => `America/${cidade}`)
);

function ler(storage, chave) {
  try {
    return storage?.getItem(chave) ?? null;
  } catch {
    return null;
  }
}

function gravar(storage, chave, valor) {
  try {
    if (valor === null) storage?.removeItem(chave);
    else storage?.setItem(chave, valor);
  } catch {
    // storage indisponível: fica só em memória
  }
}

const local = () => (typeof window === 'undefined' ? null : window.localStorage);
const sessao = () => (typeof window === 'undefined' ? null : window.sessionStorage);

export const regiaoDoPais = (pais) => (pais === 'BR' ? 'br' : 'intl');
export const idiomaDaRegiao = (regiao) => (regiao === 'br' ? 'pt-BR' : 'en');
export const moedaDaRegiao = (regiao) => (regiao === 'br' ? 'BRL' : 'USD');

/** Palpite sem rede: fuso brasileiro → br; senão, pt-BR entre os idiomas do navegador → br; senão, intl. */
export function palpiteDeRegiao({ fuso, idiomas = [] } = {}) {
  if (fuso && FUSOS_BR.has(fuso)) return 'br';
  if (idiomas.some((i) => String(i).toLowerCase() === 'pt-br')) return 'br';
  return 'intl';
}

function palpiteDoNavegador() {
  let fuso = null;
  try {
    fuso = Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    // sem Intl: segue sem fuso
  }
  const idiomas = typeof navigator === 'undefined' ? [] : navigator.languages || [navigator.language];
  return palpiteDeRegiao({ fuso, idiomas });
}

/** `?regiao=br|intl` guarda a região de teste na sessão; `?regiao=auto` apaga. */
function regiaoDaUrl(search) {
  const valor = new URLSearchParams(search || '').get('regiao');
  if (REGIOES.includes(valor)) gravar(sessao(), CHAVE_REGIAO_TESTE, valor);
  else if (valor === 'auto') gravar(sessao(), CHAVE_REGIAO_TESTE, null);
  const salva = ler(sessao(), CHAVE_REGIAO_TESTE);
  return REGIOES.includes(salva) ? salva : null;
}

function regiaoSalvaDaApi(agora) {
  try {
    const salvo = JSON.parse(ler(local(), CHAVE_REGIAO) || 'null');
    if (salvo && REGIOES.includes(salvo.regiao) && agora - salvo.em < VALIDADE_MS) return salvo.regiao;
  } catch {
    // JSON inválido: ignora
  }
  return null;
}

/** Região inicial, sem esperar rede. `fonte`: 'url' | 'api' | 'palpite'. */
export function decidirRegiao({ search = typeof window === 'undefined' ? '' : window.location.search } = {}) {
  const daUrl = regiaoDaUrl(search);
  if (daUrl) return { regiao: daUrl, fonte: 'url' };
  const daApi = regiaoSalvaDaApi(Date.now());
  if (daApi) return { regiao: daApi, fonte: 'api' };
  return { regiao: palpiteDoNavegador(), fonte: 'palpite' };
}

/** A API já foi consultada nesta sessão (ou a região veio da URL)? Então não precisa chamar de novo. */
export const regiaoJaConsultada = () => ler(sessao(), CHAVE_CONSULTADA) === '1';

/** Guarda a resposta da API. `pais` null (vercel dev, header ausente) não muda nada. Devolve a região ou null. */
export function salvarPaisDaApi(pais) {
  gravar(sessao(), CHAVE_CONSULTADA, '1');
  if (!pais) return null;
  const regiao = regiaoDoPais(pais);
  gravar(local(), CHAVE_REGIAO, JSON.stringify({ regiao, pais, em: Date.now() }));
  return regiao;
}

export function lerIdiomaManual(idiomas) {
  const salvo = ler(local(), CHAVE_IDIOMA);
  return idiomas.includes(salvo) ? salvo : null;
}

export const salvarIdiomaManual = (idioma) => gravar(local(), CHAVE_IDIOMA, idioma);

/**
 * Idioma salvo da empresa logada (`empresas.idioma`), guardado com a sessão pelo AuthContext (chave
 * `idiomaEmpresa`). Só vale com sessão (`authToken`); "automático" (null) ou sem login = null.
 */
export const CHAVE_IDIOMA_EMPRESA = 'idiomaEmpresa';
export function lerIdiomaDaSessao(idiomas) {
  if (!ler(local(), 'authToken')) return null;
  const salvo = ler(local(), CHAVE_IDIOMA_EMPRESA);
  return idiomas.includes(salvo) ? salvo : null;
}
